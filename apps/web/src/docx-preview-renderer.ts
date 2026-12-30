import {
  DOCX_PREVIEW_LIMITS,
  DocxPreviewError,
  inspectPreviewArchive,
} from './docx-preview-archive.ts';
import type JSZip from 'jszip';

export const DOCX_PREVIEW_ENGINE = 'docx-preview';
export const DOCX_PREVIEW_VERSION = '0.4.1';
export const DOCX_PREVIEW_POLICY = 'browser-docx-preview-v1';

function fail(): never {
  throw new DocxPreviewError();
}

const officeRelationship = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const xmlRelationships = new Set([
  ...[
    'officeDocument',
    'fontTable',
    'numbering',
    'styles',
    'theme',
    'footnotes',
    'endnotes',
    'footer',
    'header',
    'extended-properties',
    'settings',
    'comments',
  ].map((name) => `${officeRelationship}${name}`),
  'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
  'http://schemas.openxmlformats.org/package/2006/relationships/metadata/custom-properties',
  'http://schemas.microsoft.com/office/2011/relationships/commentsExtended',
]);
const binaryRelationships = new Set([
  `${officeRelationship}image`,
  `${officeRelationship}font`,
  'http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail',
]);

/** XML consumers must not escape XML admission by naming their target as a binary part. */
export function assertPreviewRelationship(
  type: string | null,
  target: string | null,
  targetMode: string | null,
): void {
  if (!type || !target) fail();
  // The pinned loader does not honor TargetMode when dispatching its recognized XML types.
  if (targetMode === 'External' && !xmlRelationships.has(type)) return;
  if (!target.endsWith('.xml') && !binaryRelationships.has(type)) fail();
}

function relationshipAttribute(element: Element, name: string): string | null {
  // Mirror the pinned XmlParser.attr: the first attribute with this local name wins.
  return [...element.attributes].find((attribute) => attribute.localName === name)?.value ?? null;
}

const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});

/** Streamed admission checks actual expansion, not only attacker-controlled ZIP sizes. */
async function admit(bytes: Uint8Array, signal: AbortSignal): Promise<void> {
  const entries = inspectPreviewArchive(bytes);
  const { default: JSZip } = await import('jszip');
  const archive = await JSZip.loadAsync(bytes);
  if (Object.keys(archive.files).length !== entries.length) fail();
  let total = 0;
  let xmlNodes = 0;
  for (const entry of entries) {
    if (signal.aborted) fail();
    const file = archive.files[entry.name];
    if (!file || (!file.dir && file.unsafeOriginalName !== entry.name)) fail();
    const xml = /\.(?:xml|rels)$/iu.test(entry.name);
    const chunks: Uint8Array[] = [];
    let size = 0;
    let crc = 0xffffffff;
    await new Promise<void>((resolve, reject) => {
      // Documented public API omitted from JSZip's declarations, pinned and tested here.
      const stream = (
        file as unknown as {
          internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>;
        }
      ).internalStream('uint8array');
      const stop = () => {
        stream.pause();
        signal.removeEventListener('abort', stop);
        reject(new DocxPreviewError());
      };
      signal.addEventListener('abort', stop, { once: true });
      stream.on('data', (chunk: Uint8Array) => {
        size += chunk.length;
        total += chunk.length;
        if (
          signal.aborted ||
          size > entry.expandedBytes ||
          total > DOCX_PREVIEW_LIMITS.expandedBytes
        ) {
          stop();
          return;
        }
        if (xml) chunks.push(chunk);
        for (const byte of chunk) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff]!;
      });
      stream.on('error', () => {
        signal.removeEventListener('abort', stop);
        reject(new DocxPreviewError());
      });
      stream.on('end', () => {
        signal.removeEventListener('abort', stop);
        if (size !== entry.expandedBytes || (crc ^ 0xffffffff) >>> 0 !== entry.crc32)
          reject(new DocxPreviewError());
        else resolve();
      });
      if (signal.aborted) stop();
      else stream.resume();
    });
    if (!xml) continue;
    const body = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.length;
    }
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(body);
    } catch {
      fail();
    }
    if (/<!\s*(?:DOCTYPE|ENTITY)/iu.test(text)) fail();
    const parsed = new DOMParser().parseFromString(text, 'application/xml');
    if (parsed.getElementsByTagName('parsererror').length || !parsed.documentElement) fail();
    const pending: [Element, number][] = [[parsed.documentElement, 1]];
    while (pending.length) {
      const [element, depth] = pending.pop()!;
      xmlNodes++;
      if (
        xmlNodes > DOCX_PREVIEW_LIMITS.xmlNodes ||
        depth > DOCX_PREVIEW_LIMITS.xmlDepth ||
        element.attributes.length > 128
      )
        fail();
      // Legacy VML performs direct SVG mutations and deferred layout outside the factory.
      // Preserve the original; require external inspection instead of executing that path.
      // The pinned parser dispatches pict by localName without checking its namespace.
      if (element.namespaceURI === 'urn:schemas-microsoft-com:vml' || element.localName === 'pict')
        fail();
      if (
        element.localName === 'Relationship' ||
        (/\.rels$/iu.test(entry.name) && element.parentElement === parsed.documentElement)
      )
        assertPreviewRelationship(
          relationshipAttribute(element, 'Type'),
          relationshipAttribute(element, 'Target'),
          relationshipAttribute(element, 'TargetMode'),
        );
      for (const child of element.children) pending.push([child, depth + 1]);
    }
  }
}

const htmlTags = new Set([
  'div',
  'section',
  'article',
  'header',
  'footer',
  'p',
  'span',
  'br',
  'table',
  'tr',
  'td',
  'th',
  'colgroup',
  'col',
  'sup',
  'sub',
  'ins',
  'del',
  'img',
  'style',
  'ol',
  'ul',
  'li',
]);
const svgTags = new Set([
  'svg',
  'g',
  'path',
  'rect',
  'ellipse',
  'circle',
  'line',
  'polyline',
  'polygon',
  'defs',
  'clippath',
  'text',
  'tspan',
]);
const mathTags = new Set([
  'math',
  'mrow',
  'mi',
  'mn',
  'mo',
  'ms',
  'mtext',
  'mfrac',
  'msqrt',
  'mroot',
  'msup',
  'msub',
  'msubsup',
  'munder',
  'mover',
  'munderover',
  'mtable',
  'mtr',
  'mtd',
  'menclose',
  'mspace',
  'mpadded',
  'mphantom',
  'semantics',
]);
const htmlNamespace = 'http://www.w3.org/1999/xhtml';
const svgNamespace = 'http://www.w3.org/2000/svg';
const mathNamespace = 'http://www.w3.org/1998/Math/MathML';
// Escaped identifiers can spell resource functions without matching their literal names.
// Omit escaped styles rather than treating this filter as a general CSS parser.
const resourceCss = /\\|@import|@font-face|url\s*\(|expression\s*\(|-moz-binding/iu;
export const hasUnsafePreviewCss = (value: string): boolean => resourceCss.test(value);

function allowedElement(namespace: string, name: string) {
  return namespace === htmlNamespace
    ? htmlTags.has(name)
    : namespace === svgNamespace
      ? svgTags.has(name)
      : namespace === mathNamespace && mathTags.has(name);
}

/** Raster image admission avoids SVG active content and extremely large pixel surfaces. */
function allowedImage(value: string): boolean {
  const match = /^data:image\/(png|jpeg|gif);base64,([a-zA-Z0-9+/=]+)$/u.exec(value);
  if (!match || value.length > 12 * 1024 * 1024) return false;
  let raw: string;
  try {
    raw = atob(match[2]!);
  } catch {
    return false;
  }
  const u16 = (at: number) => (raw.charCodeAt(at) << 8) | raw.charCodeAt(at + 1);
  const u32 = (at: number) => u16(at) * 65_536 + u16(at + 2);
  let width = 0;
  let height = 0;
  if (match[1] === 'png' && raw.length >= 24 && raw.slice(1, 4) === 'PNG') {
    width = u32(16);
    height = u32(20);
  } else if (match[1] === 'gif' && raw.length >= 10 && /^GIF8[79]a/u.test(raw)) {
    width = raw.charCodeAt(6) | (raw.charCodeAt(7) << 8);
    height = raw.charCodeAt(8) | (raw.charCodeAt(9) << 8);
  } else if (match[1] === 'jpeg' && u16(0) === 0xffd8) {
    for (let at = 2; at + 8 < raw.length;) {
      if (raw.charCodeAt(at) !== 0xff) return false;
      const marker = raw.charCodeAt(at + 1);
      if ([0xc0, 0xc1, 0xc2].includes(marker)) {
        height = u16(at + 5);
        width = u16(at + 7);
        break;
      }
      const length = u16(at + 2);
      if (length < 2) return false;
      at += length + 2;
    }
  }
  return width > 0 && height > 0 && width * height <= 20_000_000;
}

/** All renderer-created nodes belong to an inactive document, never the application DOM. */
function safeFactory(owner: Document): (input: unknown) => Node {
  const create = (input: unknown): Node => {
    if (typeof input === 'string') return owner.createTextNode(input);
    if (!input || typeof input !== 'object') return owner.createTextNode('');
    if ('nodeType' in input) return input as Node;
    const descriptor = input as Record<string, unknown>;
    const children = Array.isArray(descriptor.children) ? descriptor.children : [];
    if (descriptor.tagName === '#comment') return owner.createComment('DOCX preview');
    if (descriptor.tagName === '#fragment') {
      const fragment = owner.createDocumentFragment();
      for (const child of children) fragment.appendChild(create(child));
      return fragment;
    }
    const namespace = typeof descriptor.ns === 'string' ? descriptor.ns : htmlNamespace;
    const name = typeof descriptor.tagName === 'string' ? descriptor.tagName.toLowerCase() : '';
    const permitted = allowedElement(namespace, name);
    const element = permitted
      ? owner.createElementNS(namespace, name)
      : owner.createElement('span');
    if (typeof descriptor.className === 'string')
      element.setAttribute('class', descriptor.className);
    const css = descriptor.style;
    if (typeof css === 'string' && !hasUnsafePreviewCss(css)) element.setAttribute('style', css);
    else if (css && typeof css === 'object' && 'style' in element) {
      const style = (element as HTMLElement).style;
      for (const [key, value] of Object.entries(css)) {
        if (typeof value === 'string' && !hasUnsafePreviewCss(value) && /^[a-zA-Z-]+$/u.test(key))
          style.setProperty(
            key.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`),
            value,
          );
      }
    }
    for (const key of ['id', 'title', 'colSpan', 'rowSpan', 'dateTime']) {
      const value = descriptor[key];
      if (typeof value === 'string' || typeof value === 'number')
        element.setAttribute(key.toLowerCase(), String(value));
    }
    if (namespace === htmlNamespace && name === 'img' && permitted) {
      // The library assigns image.src asynchronously. Gate it before any possible image fetch.
      Object.defineProperty(element, 'src', {
        get: () => element.getAttribute('src') ?? '',
        set: (value: unknown) => {
          if (typeof value === 'string' && allowedImage(value)) element.setAttribute('src', value);
        },
      });
      element.setAttribute('alt', 'Embedded document image');
    }
    for (const child of children) element.appendChild(create(child));
    return element;
  };
  return create;
}

/** Defense in depth for direct attribute mutations performed outside the renderer factory. */
function sanitize(container: HTMLElement): void {
  for (const element of container.querySelectorAll('*')) {
    if (!allowedElement(element.namespaceURI ?? '', element.localName.toLowerCase())) {
      element.replaceWith(...element.childNodes);
      continue;
    }
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (
        name.startsWith('on') ||
        ['href', 'xlink:href', 'srcdoc', 'srcset', 'action', 'formaction', 'target'].includes(
          name,
        ) ||
        (name === 'src' && !allowedImage(attribute.value)) ||
        (name === 'style' && hasUnsafePreviewCss(attribute.value))
      )
        element.removeAttribute(attribute.name);
    }
    if (element.localName === 'style' && hasUnsafePreviewCss(element.textContent)) element.remove();
  }
}

/** No renderer-returned model or generated HTML enters evidence identities or extraction text. */
export async function renderDocxPreview(
  bytes: Uint8Array,
  frameDocument: Document,
  signal: AbortSignal,
): Promise<void> {
  try {
    await admit(bytes, signal);
    if (signal.aborted) return;
    const owner = frameDocument.implementation.createHTMLDocument('DOCX comparison preview');
    const body = owner.createElement('div');
    const styles = owner.createElement('div');
    const { renderAsync } = await import('docx-preview');
    await renderAsync(bytes, body, styles, {
      h: safeFactory(owner),
      className: 'docx',
      ignoreFonts: true,
      useBase64URL: true,
      renderAltChunks: false,
      renderComments: false,
      renderChanges: true,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
      experimental: false,
      debug: false,
    });
    if (signal.aborted) return;
    sanitize(body);
    sanitize(styles);
    if (!body.querySelector('section')) fail();
    const layout = frameDocument.createElement('style');
    layout.textContent =
      'html{color-scheme:light}body{margin:0;background:#ecebe7;color:#242421} .docx-wrapper{padding:16px!important;zoom:var(--preview-zoom,1);background:#ecebe7!important}section.docx{margin:0 auto 16px!important;box-shadow:none!important}';
    frameDocument.head.replaceChildren(layout, ...styles.childNodes);
    frameDocument.body.replaceChildren(...body.childNodes);
  } catch {
    if (!signal.aborted) throw new DocxPreviewError();
  }
}
