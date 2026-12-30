/** Canonical, finite JSON for immutable request and receipt identities. No IO or runtime handles. */
export function candidateCanonical(value: unknown, depth = 0): string {
  if (depth > 64) throw new Error('INVALID_CANDIDATE');
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
    return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (
      Object.keys(value).length !== value.length ||
      !Array.from({ length: value.length }, (_, index) => Object.hasOwn(value, index)).every(
        Boolean,
      )
    )
      throw new Error('INVALID_CANDIDATE');
    return `[${value.map((item) => candidateCanonical(item, depth + 1)).join(',')}]`;
  }
  if (
    typeof value !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)
  )
    throw new Error('INVALID_CANDIDATE');
  return `{${Object.keys(value)
    .sort()
    .map(
      (key) => `${JSON.stringify(key)}:${candidateCanonical(Reflect.get(value, key), depth + 1)}`,
    )
    .join(',')}}`;
}
export const CANDIDATE_MAX_BYTES = 512 * 1024;
export const CANDIDATE_MAX_RECEIPT_BYTES = 256 * 1024;
export const CANDIDATE_MAX_ATTEMPTS = 3;
