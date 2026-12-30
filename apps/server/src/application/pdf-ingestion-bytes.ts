/** Application-owned original snapshot. Native typed-array copying never consults caller properties. */
const byteLengthDescriptor = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype) as object,
  'byteLength',
)!;
export const MAX_PDF_ORIGINAL_BYTES = 5 * 1024 * 1024;
export function snapshotPdfOriginalBytes(raw: unknown): Uint8Array {
  if (!(raw instanceof Uint8Array)) throw new TypeError('Invalid PDF original bytes');
  let length: unknown;
  try {
    length = byteLengthDescriptor.get!.call(raw);
  } catch {
    throw new TypeError('Invalid PDF original bytes');
  }
  if (
    typeof length !== 'number' ||
    !Number.isSafeInteger(length) ||
    length < 1 ||
    length > MAX_PDF_ORIGINAL_BYTES
  )
    throw new TypeError('Invalid PDF original bytes');
  return new Uint8Array(raw);
}
