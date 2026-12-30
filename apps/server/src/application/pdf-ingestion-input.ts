import { createHash } from 'node:crypto';

export const PDF_INGESTION_PROFILE = 'native-pdf-intake-v1';
export interface PdfIngestionInput {
  readonly principalId: string;
  readonly matterId: string;
  readonly filename: string;
  readonly documentId: string;
  readonly extractionId: string;
  readonly pageMapId: string;
  readonly contentSha256: string;
  readonly byteLength: number;
  readonly configurationSha256: string;
}
export interface PdfIngestionInputIdentity {
  readonly input: Readonly<PdfIngestionInput>;
  readonly canonicalJson: string;
  readonly sha256: string;
}
const keys = [
  'principalId',
  'matterId',
  'filename',
  'documentId',
  'extractionId',
  'pageMapId',
  'contentSha256',
  'byteLength',
  'configurationSha256',
] as const;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const digest = /^[a-f0-9]{64}$/u;
function invalid(): never {
  throw new TypeError('Invalid PDF ingestion input identity');
}

/** New queue identity only. Never substitutes for byte validation, authority or runtime proof.
 * Legacy ingestion's schema-1 input digest is unchanged. No IDs or times are generated here. */
export function pdfIngestionInputIdentity(raw: PdfIngestionInput): PdfIngestionInputIdentity {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid();
  const prototype: unknown = Object.getPrototypeOf(raw);
  if (prototype !== Object.prototype && prototype !== null) return invalid();
  if (Reflect.ownKeys(raw).length !== keys.length) return invalid();
  const snapshot: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(raw, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) return invalid();
    snapshot[key] = descriptor.value as unknown;
  }
  for (const key of ['principalId', 'matterId', 'documentId', 'extractionId', 'pageMapId']) {
    if (typeof snapshot[key] !== 'string' || !uuid.test(snapshot[key])) return invalid();
  }
  if (
    typeof snapshot.filename !== 'string' ||
    !snapshot.filename.isWellFormed() ||
    !snapshot.filename.trim() ||
    snapshot.filename.length > 510 ||
    [...snapshot.filename].length > 255 ||
    /[\x00-\x1f\x7f/\\]/u.test(snapshot.filename) ||
    typeof snapshot.contentSha256 !== 'string' ||
    !digest.test(snapshot.contentSha256) ||
    typeof snapshot.configurationSha256 !== 'string' ||
    !digest.test(snapshot.configurationSha256) ||
    !Number.isSafeInteger(snapshot.byteLength) ||
    (snapshot.byteLength as number) < 1 ||
    (snapshot.byteLength as number) > 5242880
  )
    return invalid();
  const input: Readonly<PdfIngestionInput> = Object.freeze({
    principalId: snapshot.principalId as string,
    matterId: snapshot.matterId as string,
    filename: snapshot.filename,
    documentId: snapshot.documentId as string,
    extractionId: snapshot.extractionId as string,
    pageMapId: snapshot.pageMapId as string,
    contentSha256: snapshot.contentSha256,
    byteLength: snapshot.byteLength as number,
    configurationSha256: snapshot.configurationSha256,
  });
  const canonicalJson = JSON.stringify({
    schemaVersion: 2,
    intakeProfile: PDF_INGESTION_PROFILE,
    principalId: input.principalId,
    matterId: input.matterId,
    filename: input.filename,
    mediaType: 'application/pdf',
    documentId: input.documentId,
    extractionId: input.extractionId,
    pageMapId: input.pageMapId,
    contentSha256: input.contentSha256,
    byteLength: input.byteLength,
    configurationSha256: input.configurationSha256,
  });
  return Object.freeze({
    input,
    canonicalJson,
    sha256: createHash('sha256').update(canonicalJson, 'utf8').digest('hex'),
  });
}
