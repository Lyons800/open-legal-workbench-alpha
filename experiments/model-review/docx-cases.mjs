import { MAX_JSON_BYTES, canonical, sha } from './harness.mjs';
import {
  digest,
  fail,
  keys,
  list,
  text,
  unique,
  validatePrivateCaseInput,
} from './private-case-schema.mjs';
import {
  MAX_ORIGINAL_BYTES,
  validateOriginalExtraction,
  validateOriginalExtractionVerification,
} from './original-extractions.mjs';

const IMPORT_SEMANTICS = Object.freeze({
  sourceRepresentation: 'docx-originals-with-bound-extracted-utf8-text',
  normalization: 'stdlib-docx-text-v1',
  originalDocumentVerification: 'exact-original-bytes-and-extraction-reproduced',
  extractionFidelity: 'not-assessed',
  originalRetention: 'separate-content-addressed-private-files',
  authority: 'operator-attested-not-verified',
  heldOut: 'not-established',
});

function validateInputIdentity(value) {
  keys(value, ['sha256', 'byteLength']);
  digest(value.sha256);
  if (
    !Number.isSafeInteger(value.byteLength) ||
    value.byteLength < 1 ||
    value.byteLength > MAX_JSON_BYTES
  )
    fail();
}

function derivedInput(manifest, sources) {
  return {
    ...manifest,
    kind: 'private-review-case-input',
    sources,
  };
}

/** Only this input carries local paths. Paths never enter sealed case or extraction history. */
export function validateDocxManifest(value) {
  keys(
    value,
    [
      'schemaVersion',
      'kind',
      'id',
      'version',
      'title',
      'jurisdiction',
      'provenance',
      'classification',
      'sources',
      'criteria',
    ],
    ['playbookText'],
  );
  if (value.schemaVersion !== 1 || value.kind !== 'private-review-docx-input') fail();
  const sources = list(value.sources, 2);
  for (const source of sources) {
    keys(source, ['id', 'path', 'sha256', 'byteLength']);
    if (!['contract', 'amendment'].includes(source.id)) fail();
    text(source.path, 4096);
    digest(source.sha256);
    if (
      !Number.isSafeInteger(source.byteLength) ||
      source.byteLength < 1 ||
      source.byteLength > MAX_ORIGINAL_BYTES
    )
      fail();
  }
  unique(sources.map((source) => source.id));
  validatePrivateCaseInput(
    derivedInput(
      value,
      sources.map((source) => ({ id: source.id, normalizedText: '', extractionWarnings: [] })),
    ),
  );
  if (Buffer.byteLength(canonical(value), 'utf8') > MAX_JSON_BYTES) fail();
  return value;
}

/** Source-ordered arrays bind every original, extraction and reproduction receipt to one role. */
export function sealDocxCase(manifest, inputIdentity, extractions, verifications) {
  validateDocxManifest(manifest);
  validateInputIdentity(inputIdentity);
  list(extractions, 2);
  list(verifications, 2);
  if (extractions.length !== manifest.sources.length || verifications.length !== extractions.length)
    fail();
  const sources = manifest.sources.map((source, index) => {
    const extraction = validateOriginalExtraction(extractions[index]);
    validateOriginalExtractionVerification(verifications[index], extraction);
    if (
      extraction.original.sha256 !== source.sha256 ||
      extraction.original.byteLength !== source.byteLength
    )
      fail();
    return {
      id: source.id,
      normalizedText: extraction.extraction.normalizedText,
      extractionWarnings: extraction.extraction.warnings,
    };
  });
  const input = derivedInput(manifest, sources);
  validatePrivateCaseInput(input);
  const content = {
    schemaVersion: 2,
    kind: 'private-review-case',
    inputSha256: inputIdentity.sha256,
    inputByteLength: inputIdentity.byteLength,
    input,
    importSemantics: IMPORT_SEMANTICS,
    originalExtractions: extractions,
    verificationReceipts: verifications,
  };
  return validateDocxCase(
    JSON.parse(JSON.stringify({ ...content, sha256: sha(canonical(content)) })),
  );
}

/** Historical validation checks frozen content, without requiring the latest parser or originals. */
export function validateDocxCase(value) {
  keys(value, [
    'schemaVersion',
    'kind',
    'inputSha256',
    'inputByteLength',
    'input',
    'importSemantics',
    'originalExtractions',
    'verificationReceipts',
    'sha256',
  ]);
  if (value.schemaVersion !== 2 || value.kind !== 'private-review-case') fail();
  validateInputIdentity({ sha256: value.inputSha256, byteLength: value.inputByteLength });
  validatePrivateCaseInput(value.input);
  if (canonical(value.importSemantics) !== canonical(IMPORT_SEMANTICS)) fail();
  list(value.originalExtractions, 2);
  list(value.verificationReceipts, 2);
  if (
    value.originalExtractions.length !== value.input.sources.length ||
    value.verificationReceipts.length !== value.input.sources.length
  )
    fail();
  for (const [index, source] of value.input.sources.entries()) {
    const extraction = validateOriginalExtraction(value.originalExtractions[index]);
    validateOriginalExtractionVerification(value.verificationReceipts[index], extraction);
    if (
      source.normalizedText !== extraction.extraction.normalizedText ||
      canonical(source.extractionWarnings) !== canonical(extraction.extraction.warnings)
    )
      fail();
  }
  digest(value.sha256);
  const { sha256, ...content } = value;
  if (
    sha(canonical(content)) !== sha256 ||
    Buffer.byteLength(canonical(value), 'utf8') > MAX_JSON_BYTES
  )
    fail();
  return value;
}
