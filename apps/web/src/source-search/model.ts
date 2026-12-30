import type {
  DocumentDetail,
  SourceSearchHit,
  SourceSearchInput,
  SourceSearchResponse,
  SourceSpan,
} from '@open-legal-workbench/contracts';
import { characterOffsets } from '../selection.ts';
import type { Passage } from '../selection.ts';
import type { InspectionTarget } from './inspection.ts';

/** Recognition uses all immutable coordinates, including repeated quotation occurrences. */
export async function confirmedEvidence(
  source: DocumentDetail,
  passage: Passage,
  spans: readonly SourceSpan[],
) {
  const quoteSha256 = await digest(passage.quote);
  return spans.find(
    (span) =>
      span.documentVersionId === source.documentVersion.id &&
      span.documentContentSha256 === source.documentVersion.contentSha256 &&
      span.extractionVersionId === source.extractionVersion.id &&
      span.extractionTextSha256 === source.extractionVersion.textSha256 &&
      span.startByte === passage.startByte &&
      span.endByte === passage.endByte &&
      span.quote === passage.quote &&
      span.quoteSha256 === quoteSha256,
  );
}

export function queryProblem(query: string): string | null {
  if (!query.trim()) return 'Enter the words you want to find.';
  if (Array.from(query).length > 200 || new TextEncoder().encode(query).byteLength > 512)
    return 'Use at most 200 characters and 512 UTF-8 bytes.';
  if (!/[\p{L}\p{N}]/u.test(query)) return 'Enter at least one word or number.';
  return null;
}
export const hitKey = (
  hit: Pick<SourceSearchHit, 'documentVersionId' | 'extractionVersionId' | 'startByte' | 'endByte'>,
) => `${hit.documentVersionId}:${hit.extractionVersionId}:${hit.startByte}:${hit.endByte}`;
export async function digest(text: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
    (value) => value.toString(16).padStart(2, '0'),
  ).join('');
}
const invalid = (): never => {
  throw new Error(
    'This exact source version could not be verified. Search again before continuing.',
  );
};
export async function validatePage(
  page: SourceSearchResponse,
  matterId: string,
  input: SourceSearchInput,
) {
  const coverage = page.coverage;
  if (
    page.matterId !== matterId ||
    page.query !== input.query ||
    page.profile !== 'pg-simple-words-v1' ||
    page.scope !== 'current-principal-authorized-ready-sources' ||
    page.limit !== 20 ||
    page.items.length > page.limit ||
    coverage.total !== coverage.ready + coverage.pending + coverage.failed ||
    new Set(page.items.map(hitKey)).size !== page.items.length
  )
    invalid();
  let previous = input.after;
  for (const hit of page.items) {
    if (
      !Number.isSafeInteger(hit.startByte) ||
      !Number.isSafeInteger(hit.endByte) ||
      hit.startByte < 0 ||
      hit.endByte <= hit.startByte ||
      hit.endByte - hit.startByte !== new TextEncoder().encode(hit.quote).byteLength ||
      hit.endByte - hit.startByte > 4096 ||
      (await digest(hit.quote)) !== hit.quoteSha256
    )
      invalid();
    if (
      previous &&
      (hit.documentVersionId < previous.documentVersionId ||
        (hit.documentVersionId === previous.documentVersionId &&
          hit.startByte <= previous.startByte))
    )
      invalid();
    previous = hit;
  }
  const last = page.items.at(-1);
  if (
    page.next &&
    (!last ||
      page.next.documentVersionId !== last.documentVersionId ||
      page.next.startByte !== last.startByte)
  )
    invalid();
}
export async function validateHitSource(
  source: DocumentDetail,
  hit: SourceSearchHit,
  matterId: string,
) {
  if (
    !Number.isSafeInteger(hit.startByte) ||
    !Number.isSafeInteger(hit.endByte) ||
    hit.startByte < 0 ||
    hit.endByte <= hit.startByte ||
    hit.endByte - hit.startByte > 4096
  )
    invalid();
  if (
    source.matterId !== matterId ||
    source.documentVersion.matterId !== matterId ||
    source.id !== hit.documentVersionId ||
    source.documentVersion.id !== hit.documentVersionId ||
    source.extractionVersion.documentVersionId !== hit.documentVersionId ||
    source.documentVersion.contentSha256 !== hit.documentContentSha256 ||
    source.extractionVersion.documentContentSha256 !== hit.documentContentSha256 ||
    source.extractionVersion.id !== hit.extractionVersionId ||
    source.extractionVersion.textSha256 !== hit.extractionTextSha256 ||
    (await digest(source.extractionVersion.normalizedText)) !== hit.extractionTextSha256 ||
    (await digest(hit.quote)) !== hit.quoteSha256
  )
    invalid();
  characterOffsets(source.extractionVersion.normalizedText, hit);
  return { startByte: hit.startByte, endByte: hit.endByte, quote: hit.quote };
}

export function passageFromBytes(
  text: string,
  span: { startByte: number; endByte: number },
): Passage {
  const bytes = new TextEncoder().encode(text);
  if (
    !Number.isSafeInteger(span.startByte) ||
    !Number.isSafeInteger(span.endByte) ||
    span.startByte < 0 ||
    span.endByte > bytes.length ||
    span.endByte <= span.startByte
  )
    invalid();
  let quote: string;
  try {
    quote = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes.slice(span.startByte, span.endByte),
    );
  } catch {
    return invalid();
  }
  const passage = { ...span, quote };
  characterOffsets(text, passage);
  return passage;
}
export async function validateInspectionSource(
  source: DocumentDetail,
  target: InspectionTarget,
  matterId: string,
) {
  const passage = passageFromBytes(source.extractionVersion.normalizedText, target);
  return validateHitSource(
    source,
    { ...target, filename: source.filename, quote: passage.quote },
    matterId,
  );
}
