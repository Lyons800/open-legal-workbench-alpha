import { MAX_JSON_BYTES, canonical, sha } from './harness.mjs';
import { digest, fail, keys, list, text, unique } from './private-case-schema.mjs';

export const DOCX_MEDIA_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const MAX_ORIGINAL_BYTES = 8 * 1024 * 1024;
const MAX_EXTRACTION_BYTES = 2 * 1024 * 1024;
const EXTRACTOR_ID = 'open-legal-workbench-stdlib-text';
const EXTRACTOR_VERSION = '1.0.0';

export const DOCX_EXTRACTION_CONFIGURATION_SHA256 = sha(
  canonical({ mediaType: DOCX_MEDIA_TYPE, policy: 'stdlib-docx-text-v1' }),
);

const EXTRACTION_SEMANTICS = Object.freeze({
  originalIdentity: 'exact-content-digest-not-authenticated',
  mechanical: 'extracted-not-yet-reproduction-verified',
  fidelity: 'not-assessed',
  representation: 'text-only-no-layout-or-page-coordinates',
  isolation: 'bounded-subprocess-not-os-security-sandbox',
});

function positiveBytes(value, maximum) {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) fail();
}

function validateOriginal(value) {
  keys(value, ['sha256', 'byteLength', 'mediaType']);
  digest(value.sha256);
  positiveBytes(value.byteLength, MAX_ORIGINAL_BYTES);
  if (value.mediaType !== DOCX_MEDIA_TYPE) fail();
}

function validateWarnings(value) {
  list(value, 32).forEach((warning) => {
    if (typeof warning !== 'string' || !/^[A-Z_]{1,128}$/.test(warning)) fail();
  });
  unique(value);
  // The current extractor's stable output is sorted, and this order is part of reproduction.
  if (canonical(value) !== canonical([...value].sort())) fail();
}

/** A source fingerprint identifies supplied tooling content, not a trusted executable signature. */
export function validateExtractionImplementation(value) {
  keys(value, ['nodeVersion', 'pythonVersion', 'expatVersion', 'platform', 'files', 'sha256']);
  if (typeof value.nodeVersion !== 'string' || !/^v\d+\.\d+\.\d+$/.test(value.nodeVersion)) fail();
  for (const field of ['pythonVersion', 'expatVersion']) {
    text(value[field], 100);
    if (!/^[a-zA-Z0-9._+ -]+$/.test(value[field])) fail();
  }
  if (value.platform !== 'linux') fail();
  const files = list(value.files, 32);
  if (!files.length) fail();
  for (const file of files) {
    keys(file, ['path', 'sha256']);
    text(file.path, 256);
    if (
      !/^[a-zA-Z0-9_./-]+$/.test(file.path) ||
      file.path.startsWith('/') ||
      file.path.split('/').some((part) => !part || part === '.' || part === '..')
    )
      fail();
    digest(file.sha256);
  }
  unique(files.map((file) => file.path));
  if (
    canonical(files.map((file) => file.path)) !== canonical(files.map((file) => file.path).sort())
  )
    fail();
  digest(value.sha256);
  const { sha256, ...content } = value;
  if (sha(canonical(content)) !== sha256) fail();
  return value;
}

function validateExtractionResult(value) {
  keys(value, ['normalizedText', 'warnings', 'extractorId', 'extractorVersion']);
  text(value.normalizedText, MAX_EXTRACTION_BYTES, true);
  if (Buffer.byteLength(value.normalizedText, 'utf8') > MAX_EXTRACTION_BYTES) fail();
  validateWarnings(value.warnings);
  if (value.extractorId !== EXTRACTOR_ID || value.extractorVersion !== EXTRACTOR_VERSION) fail();
}

function sealed(content) {
  const artifact = JSON.parse(JSON.stringify({ ...content, sha256: sha(canonical(content)) }));
  if (Buffer.byteLength(canonical(artifact), 'utf8') > MAX_JSON_BYTES) fail();
  return artifact;
}

function validSeal(value) {
  digest(value.sha256);
  const { sha256, ...content } = value;
  if (
    sha(canonical(content)) !== sha256 ||
    Buffer.byteLength(canonical(value), 'utf8') > MAX_JSON_BYTES
  )
    fail();
}

/** Preserve exact extracted Unicode. Originals remain separate private byte-addressed files. */
export function sealOriginalExtraction(original, extraction, implementation) {
  validateOriginal(original);
  validateExtractionResult(extraction);
  validateExtractionImplementation(implementation);
  const artifact = sealed({
    schemaVersion: 1,
    kind: 'private-original-extraction',
    original,
    extraction: {
      ...extraction,
      textSha256: sha(extraction.normalizedText),
      utf8Bytes: Buffer.byteLength(extraction.normalizedText, 'utf8'),
      configurationSha256: DOCX_EXTRACTION_CONFIGURATION_SHA256,
    },
    implementation,
    semantics: EXTRACTION_SEMANTICS,
  });
  return validateOriginalExtraction(artifact);
}

/** Validate frozen internal history without reading files or requiring today's implementation. */
export function validateOriginalExtraction(value) {
  keys(value, [
    'schemaVersion',
    'kind',
    'original',
    'extraction',
    'implementation',
    'semantics',
    'sha256',
  ]);
  if (value.schemaVersion !== 1 || value.kind !== 'private-original-extraction') fail();
  validateOriginal(value.original);
  keys(value.extraction, [
    'normalizedText',
    'warnings',
    'extractorId',
    'extractorVersion',
    'textSha256',
    'utf8Bytes',
    'configurationSha256',
  ]);
  const { textSha256, utf8Bytes, configurationSha256, ...result } = value.extraction;
  validateExtractionResult(result);
  if (
    textSha256 !== sha(result.normalizedText) ||
    utf8Bytes !== Buffer.byteLength(result.normalizedText, 'utf8') ||
    configurationSha256 !== DOCX_EXTRACTION_CONFIGURATION_SHA256 ||
    canonical(value.semantics) !== canonical(EXTRACTION_SEMANTICS)
  )
    fail();
  validateExtractionImplementation(value.implementation);
  validSeal(value);
  return value;
}

/** Caller executes the bounded adapter; this pure comparison does not authenticate that execution. */
export function verifyOriginalExtraction(artifact, originalBytes, freshExtraction, implementation) {
  validateOriginalExtraction(artifact);
  validateExtractionResult(freshExtraction);
  validateExtractionImplementation(implementation);
  if (
    !(originalBytes instanceof Uint8Array) ||
    originalBytes.byteLength !== artifact.original.byteLength ||
    sha(originalBytes) !== artifact.original.sha256 ||
    implementation.sha256 !== artifact.implementation.sha256 ||
    freshExtraction.normalizedText !== artifact.extraction.normalizedText ||
    canonical(freshExtraction.warnings) !== canonical(artifact.extraction.warnings) ||
    freshExtraction.extractorId !== artifact.extraction.extractorId ||
    freshExtraction.extractorVersion !== artifact.extraction.extractorVersion
  )
    fail();
  return validateOriginalExtractionVerification(
    sealed({
      schemaVersion: 1,
      kind: 'private-extraction-verification',
      originalExtractionSha256: artifact.sha256,
      originalSha256: artifact.original.sha256,
      originalByteLength: artifact.original.byteLength,
      extractionTextSha256: artifact.extraction.textSha256,
      extractionWarningsSha256: sha(canonical(artifact.extraction.warnings)),
      implementationSha256: implementation.sha256,
      mechanical: 'exact-original-and-extraction-reproduced',
      fidelity: 'not-assessed',
      authentication: 'not-authenticated',
    }),
    artifact,
  );
}

export function validateOriginalExtractionVerification(value, extractionArtifact) {
  validateOriginalExtraction(extractionArtifact);
  keys(value, [
    'schemaVersion',
    'kind',
    'originalExtractionSha256',
    'originalSha256',
    'originalByteLength',
    'extractionTextSha256',
    'extractionWarningsSha256',
    'implementationSha256',
    'mechanical',
    'fidelity',
    'authentication',
    'sha256',
  ]);
  if (
    value.schemaVersion !== 1 ||
    value.kind !== 'private-extraction-verification' ||
    value.originalExtractionSha256 !== extractionArtifact.sha256 ||
    value.originalSha256 !== extractionArtifact.original.sha256 ||
    value.originalByteLength !== extractionArtifact.original.byteLength ||
    value.extractionTextSha256 !== extractionArtifact.extraction.textSha256 ||
    value.extractionWarningsSha256 !== sha(canonical(extractionArtifact.extraction.warnings)) ||
    value.implementationSha256 !== extractionArtifact.implementation.sha256 ||
    value.mechanical !== 'exact-original-and-extraction-reproduced' ||
    value.fidelity !== 'not-assessed' ||
    value.authentication !== 'not-authenticated'
  )
    fail();
  validSeal(value);
  return value;
}
