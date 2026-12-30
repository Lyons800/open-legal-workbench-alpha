import { createHash } from 'node:crypto';

/** Arguments identity for a future v2 upload operation. The operation's firm/actor/matter/UUID
 * namespace is separate. This is not the queue's schema-1 or schema-2 execution input digest. */
export interface DocumentUploadArguments {
  readonly schemaVersion: 2;
  readonly profile: 'mixed-docx-txt-pdf-v1';
  readonly intakeProfile: 'docx-txt-intake-v1' | 'native-pdf-intake-v1';
  readonly filename: string;
  readonly mediaType: string;
  readonly contentSha256: string;
  readonly byteLength: number;
  readonly configurationSha256: string | null;
}
const keys = [
  'schemaVersion',
  'profile',
  'intakeProfile',
  'filename',
  'mediaType',
  'contentSha256',
  'byteLength',
  'configurationSha256',
] as const;
const sha256 = /^[a-f0-9]{64}$/u;
const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
function invalid(): never {
  throw new TypeError('Invalid document upload arguments');
}

export function documentUploadArgumentsIdentity(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid();
  const prototype: unknown = Object.getPrototypeOf(raw);
  if (prototype !== Object.prototype && prototype !== null) return invalid();
  if (Reflect.ownKeys(raw).length !== keys.length) return invalid();
  const v: Record<string, unknown> = {};
  for (const key of keys) {
    const d = Object.getOwnPropertyDescriptor(raw, key);
    if (!d || !Object.hasOwn(d, 'value') || !d.enumerable) return invalid();
    v[key] = d.value as unknown;
  }
  const {
    schemaVersion,
    profile,
    intakeProfile,
    filename,
    mediaType,
    contentSha256,
    byteLength,
    configurationSha256,
  } = v;
  if (
    schemaVersion !== 2 ||
    profile !== 'mixed-docx-txt-pdf-v1' ||
    typeof filename !== 'string' ||
    filename.length > 510 ||
    !filename.isWellFormed() ||
    !filename.trim() ||
    [...filename].length > 255 ||
    /[\x00-\x1f\x7f/\\]/u.test(filename) ||
    typeof contentSha256 !== 'string' ||
    !sha256.test(contentSha256) ||
    typeof byteLength !== 'number' ||
    !Number.isSafeInteger(byteLength) ||
    byteLength < 1 ||
    byteLength > 5_242_880
  )
    return invalid();
  if (intakeProfile === 'native-pdf-intake-v1') {
    if (
      mediaType !== 'application/pdf' ||
      typeof configurationSha256 !== 'string' ||
      !sha256.test(configurationSha256)
    )
      return invalid();
  } else if (intakeProfile === 'docx-txt-intake-v1') {
    if ((mediaType !== docx && mediaType !== 'text/plain') || configurationSha256 !== null)
      return invalid();
  } else return invalid();
  // The explicit primitive checks keep this public snapshot free of caller-owned references.
  if (
    typeof mediaType !== 'string' ||
    (configurationSha256 !== null && typeof configurationSha256 !== 'string')
  )
    return invalid();
  const argumentsSnapshot: Readonly<DocumentUploadArguments> = Object.freeze({
    schemaVersion,
    profile,
    intakeProfile,
    filename,
    mediaType,
    contentSha256,
    byteLength,
    configurationSha256,
  });
  const canonicalJson = JSON.stringify(argumentsSnapshot);
  return Object.freeze({
    arguments: argumentsSnapshot,
    canonicalJson,
    sha256: createHash('sha256').update(canonicalJson, 'utf8').digest('hex'),
  });
}
