/** Rebuildable search material. None of these ranges is a saved evidence identity. */
export const SOURCE_SEARCH_PROFILE = 'pg-simple-words-v1' as const;
export const SOURCE_SEARCH_MAX_BYTES = 5_242_880;
export const SOURCE_SEARCH_PASSAGE_BYTES = 4096;
export const SOURCE_SEARCH_OVERLAP_BYTES = 512;
export const SOURCE_SEARCH_LIMIT = 20;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export class SourceSearchValidationError extends Error {}
export class SourceSearchProjectionError extends Error {}
export interface SearchPassage {
  readonly startByte: number;
  readonly endByte: number;
  readonly quote: string;
}

export function validateSourceSearchQuery(query: string): string {
  if (
    !query.isWellFormed() ||
    query.includes('\0') ||
    !query.trim() ||
    [...query].length > 200 ||
    encoder.encode(query).length > 512
  )
    throw new SourceSearchValidationError(
      'Enter a query of up to 200 characters and 512 UTF-8 bytes.',
    );
  return query;
}

/** Whitespace cuts retain all original bytes, including BOMs and combining characters.
 * An oversized whitespace-free run is unsupported, rather than silently losing PG lexemes.
 */
export function planSourceSearchPassages(text: string): readonly SearchPassage[] {
  if (!text.isWellFormed() || text.includes('\0'))
    throw new SourceSearchProjectionError('INVALID_TEXT');
  const bytes = encoder.encode(text);
  if (bytes.length > SOURCE_SEARCH_MAX_BYTES)
    throw new SourceSearchProjectionError('SOURCE_TOO_LARGE');
  const boundaries = [0];
  let offset = 0;
  let tokenBytes = 0;
  for (const point of text) {
    const code = point.codePointAt(0)!;
    const width = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    offset += width;
    // Conservative parser boundaries: ASCII whitespace plus the explicitly mapped BOM.
    if (/[\t\n\v\f\r \uFEFF]/u.test(point)) {
      boundaries.push(offset);
      tokenBytes = 0;
    } else if ((tokenBytes += width) > 1024) {
      throw new SourceSearchProjectionError('TOKEN_TOO_LARGE');
    }
  }
  if (boundaries.at(-1) !== bytes.length) boundaries.push(bytes.length);
  const passages: SearchPassage[] = [];
  let start = 0;
  let boundaryIndex = 0;
  while (start < bytes.length) {
    while (boundaries[boundaryIndex]! <= start) boundaryIndex++;
    let endIndex = boundaryIndex;
    while (
      endIndex + 1 < boundaries.length &&
      boundaries[endIndex + 1]! - start <= SOURCE_SEARCH_PASSAGE_BYTES
    )
      endIndex++;
    const end = boundaries[endIndex]!;
    if (end <= start || end - start > SOURCE_SEARCH_PASSAGE_BYTES)
      throw new SourceSearchProjectionError('TOKEN_TOO_LARGE');
    passages.push({
      startByte: start,
      endByte: end,
      quote: decoder.decode(bytes.subarray(start, end)),
    });
    if (end === bytes.length) break;
    let next = endIndex;
    while (next > boundaryIndex && end - boundaries[next - 1]! <= SOURCE_SEARCH_OVERLAP_BYTES)
      next--;
    start = boundaries[next]!;
  }
  return passages;
}

export function resolveSourceSearchPassage(
  text: string,
  passage: SearchPassage,
  expectedTextSha256: string,
  sha256: (bytes: Uint8Array) => string,
): SearchPassage & { readonly quoteSha256: string } {
  const bytes = encoder.encode(text);
  if (
    !text.isWellFormed() ||
    sha256(bytes) !== expectedTextSha256 ||
    !Number.isSafeInteger(passage.startByte) ||
    !Number.isSafeInteger(passage.endByte) ||
    passage.startByte < 0 ||
    passage.endByte <= passage.startByte ||
    passage.endByte > bytes.length ||
    passage.endByte - passage.startByte > SOURCE_SEARCH_PASSAGE_BYTES
  )
    throw new SourceSearchProjectionError('STALE_PROJECTION');
  let quote: string;
  try {
    quote = decoder.decode(bytes.subarray(passage.startByte, passage.endByte));
  } catch {
    throw new SourceSearchProjectionError('STALE_PROJECTION');
  }
  if (quote !== passage.quote) throw new SourceSearchProjectionError('STALE_PROJECTION');
  return { ...passage, quoteSha256: sha256(encoder.encode(quote)) };
}
