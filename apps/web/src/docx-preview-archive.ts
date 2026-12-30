/** Preview admission is deliberately narrower than general ZIP/OPC support. */
export const DOCX_PREVIEW_LIMITS = {
  inputBytes: 8 * 1024 * 1024,
  entries: 256,
  expandedBytes: 16 * 1024 * 1024,
  xmlBytes: 4 * 1024 * 1024,
  compressionRatio: 100,
  xmlDepth: 128,
  xmlNodes: 100_000,
} as const;

export interface PreviewArchiveEntry {
  readonly name: string;
  readonly expandedBytes: number;
  readonly compressedBytes: number;
  readonly crc32: number;
}

export class DocxPreviewError extends Error {
  constructor() {
    super('This DOCX cannot be safely previewed in this browser.');
    this.name = 'DocxPreviewError';
  }
}

function reject(): never {
  throw new DocxPreviewError();
}

/** Inspect both directories before JSZip may allocate entries or inflate content. */
function inspect(bytes: Uint8Array): readonly PreviewArchiveEntry[] {
  if (bytes.length < 22 || bytes.length > DOCX_PREVIEW_LIMITS.inputBytes) reject();
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => data.getUint16(at, true);
  const u32 = (at: number) => data.getUint32(at, true);
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65_557) && u32(end) !== 0x06054b50) end--;
  if (end < 0 || u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length) reject();
  const count = u16(end + 10);
  const directorySize = u32(end + 12);
  const directoryStart = u32(end + 16);
  if (
    u32(0) !== 0x04034b50 ||
    u16(end + 4) !== 0 ||
    u16(end + 6) !== 0 ||
    u16(end + 8) !== count ||
    count < 1 ||
    count > DOCX_PREVIEW_LIMITS.entries ||
    directoryStart + directorySize !== end
  )
    reject();
  const entries: PreviewArchiveEntry[] = [];
  const names = new Set<string>();
  const ranges: [number, number][] = [];
  let cursor = directoryStart;
  let expanded = 0;
  const nameAt = (at: number, size: number) => {
    if (size < 1 || size > 512 || at + size > bytes.length) reject();
    const part = bytes.subarray(at, at + size);
    // ASCII OPC part names avoid alternate filename encodings and case-folding ambiguity.
    if (part.some((value) => value < 32 || value > 126)) reject();
    const name = new TextDecoder().decode(part);
    const parts = (name.endsWith('/') ? name.slice(0, -1) : name).split('/');
    if (
      name.startsWith('/') ||
      /[\\:%?#]/u.test(name) ||
      parts.some((component) => !component || component === '.' || component === '..')
    )
      reject();
    return name;
  };
  const checkExtra = (at: number, size: number) => {
    const until = at + size;
    while (at < until) {
      if (at + 4 > until) reject();
      const kind = u16(at);
      const length = u16(at + 2);
      if (kind === 1 || kind === 0x7075 || at + 4 + length > until) reject();
      at += 4 + length;
    }
  };
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || u32(cursor) !== 0x02014b50) reject();
    const flags = u16(cursor + 8);
    const method = u16(cursor + 10);
    const compressedBytes = u32(cursor + 20);
    const expandedBytes = u32(cursor + 24);
    const nameSize = u16(cursor + 28);
    const extraSize = u16(cursor + 30);
    const commentSize = u16(cursor + 32);
    const local = u32(cursor + 42);
    const next = cursor + 46 + nameSize + extraSize + commentSize;
    if (
      next > end ||
      (flags & ((1 << 0) | (1 << 6) | (1 << 13))) !== 0 ||
      (method !== 0 && method !== 8) ||
      u16(cursor + 34) !== 0 ||
      local + 30 > directoryStart ||
      u32(local) !== 0x04034b50 ||
      u16(local + 6) !== flags ||
      u16(local + 8) !== method
    )
      reject();
    const kind = (u32(cursor + 38) >>> 16) & 0o170000;
    if (kind !== 0 && kind !== 0o100000 && kind !== 0o040000) reject();
    const name = nameAt(cursor + 46, nameSize);
    const localNameSize = u16(local + 26);
    const localExtraSize = u16(local + 28);
    const contentStart = local + 30 + localNameSize + localExtraSize;
    if (
      contentStart + compressedBytes > directoryStart ||
      nameAt(local + 30, localNameSize) !== name ||
      names.has(name.toLowerCase()) ||
      name.toLowerCase().endsWith('vbaproject.bin') ||
      (method === 0 && compressedBytes !== expandedBytes) ||
      ((flags & 8) === 0 &&
        (u32(local + 14) !== u32(cursor + 16) ||
          u32(local + 18) !== compressedBytes ||
          u32(local + 22) !== expandedBytes))
    )
      reject();
    checkExtra(cursor + 46 + nameSize, extraSize);
    checkExtra(local + 30 + localNameSize, localExtraSize);
    expanded += expandedBytes;
    if (
      expanded > DOCX_PREVIEW_LIMITS.expandedBytes ||
      expandedBytes > Math.max(compressedBytes, 1) * DOCX_PREVIEW_LIMITS.compressionRatio ||
      ((name.toLowerCase().endsWith('.xml') || name.toLowerCase().endsWith('.rels')) &&
        expandedBytes > DOCX_PREVIEW_LIMITS.xmlBytes)
    )
      reject();
    names.add(name.toLowerCase());
    ranges.push([local, contentStart + compressedBytes]);
    entries.push({ name, expandedBytes, compressedBytes, crc32: u32(cursor + 16) });
    cursor = next;
  }
  ranges.sort(([left], [right]) => left - right);
  if (
    cursor !== end ||
    ranges[0]?.[0] !== 0 ||
    ranges.some(([start], index) => index > 0 && start < ranges[index - 1]![1]) ||
    !names.has('[content_types].xml') ||
    !names.has('word/document.xml')
  )
    reject();
  return entries;
}

export function inspectPreviewArchive(bytes: Uint8Array): readonly PreviewArchiveEntry[] {
  try {
    return inspect(bytes);
  } catch {
    throw new DocxPreviewError();
  }
}
