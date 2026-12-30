import {
  MAX_JSON_BYTES,
  canonical,
  inspectObservation,
  prepareCaseAssessment,
  sha,
} from './harness.mjs';

import {
  validatePrivateCaseInput,
  fail,
  keys,
  digest,
  list,
  unique,
  identifier,
} from './private-case-schema.mjs';
export { validatePrivateCaseInput } from './private-case-schema.mjs';
import { validateDocxCase } from './docx-cases.mjs';

const IMPORT_SEMANTICS = Object.freeze({
  sourceRepresentation: 'operator-supplied-normalized-utf8-text',
  normalization: 'none',
  originalDocumentVerification: 'not-performed',
  authority: 'operator-attested-not-verified',
  heldOut: 'not-established',
});

/** The raw-byte digest and canonical seal identify content, not authority or trusted chronology. */
export function ingestPrivateCase(value, input) {
  validatePrivateCaseInput(value);
  keys(input, ['sha256', 'byteLength']);
  digest(input.sha256);
  if (
    !Number.isSafeInteger(input.byteLength) ||
    input.byteLength < 1 ||
    input.byteLength > MAX_JSON_BYTES
  )
    fail();
  const content = {
    schemaVersion: 1,
    kind: 'private-review-case',
    inputSha256: input.sha256,
    inputByteLength: input.byteLength,
    input: value,
    importSemantics: IMPORT_SEMANTICS,
  };
  const artifact = JSON.parse(JSON.stringify({ ...content, sha256: sha(canonical(content)) }));
  validatePrivateCase(artifact);
  return artifact;
}

export function validatePrivateCase(value) {
  if (value?.schemaVersion === 2) return validateDocxCase(value);
  keys(value, [
    'schemaVersion',
    'kind',
    'inputSha256',
    'inputByteLength',
    'input',
    'importSemantics',
    'sha256',
  ]);
  if (value.schemaVersion !== 1 || value.kind !== 'private-review-case') fail();
  digest(value.inputSha256);
  digest(value.sha256);
  if (
    !Number.isSafeInteger(value.inputByteLength) ||
    value.inputByteLength < 1 ||
    value.inputByteLength > MAX_JSON_BYTES ||
    canonical(value.importSemantics) !== canonical(IMPORT_SEMANTICS)
  )
    fail();
  validatePrivateCaseInput(value.input);
  const { sha256, ...content } = value;
  if (
    sha(canonical(content)) !== sha256 ||
    Buffer.byteLength(canonical(value), 'utf8') > MAX_JSON_BYTES
  )
    fail();
  return value;
}

/** Detect declared family and exact text reuse locally; this cannot prove a fresh holdout. */
export function validatePrivateCaseInventory(entries) {
  if (!list(entries, 40).length) fail();
  const familyRoles = new Map();
  const sourceRoles = new Map();
  for (const entry of entries) {
    keys(entry, ['caseId', 'artifact']);
    identifier(entry.caseId);
    const { input } = validatePrivateCase(entry.artifact);
    const { role, familyId } = input.classification;
    const familyRole = familyRoles.get(familyId);
    if (familyRole !== undefined && familyRole !== role) fail();
    familyRoles.set(familyId, role);
    for (const source of input.sources) {
      if (!source.normalizedText.length) continue;
      const textSha256 = sha(source.normalizedText);
      const sourceRole = sourceRoles.get(textSha256);
      if (sourceRole !== undefined && sourceRole !== role) fail();
      sourceRoles.set(textSha256, role);
    }
  }
  unique(entries.map((entry) => entry.caseId));
  unique(entries.map((entry) => entry.artifact.sha256));
  unique(
    entries.map((entry) => canonical([entry.artifact.input.id, entry.artifact.input.version])),
  );
  const identities = entries
    .map((entry) => ({ caseId: entry.caseId, privateCaseSha256: entry.artifact.sha256 }))
    .sort((left, right) => (left.caseId < right.caseId ? -1 : left.caseId > right.caseId ? 1 : 0));
  return sha(canonical(identities));
}

export function preparePrivateCase(artifact, profile, corpusManifestSha256 = null) {
  validatePrivateCase(artifact);
  if (corpusManifestSha256 !== null) digest(corpusManifestSha256);
  const prepared = prepareCaseAssessment(artifact.input, profile, {
    identitySeed: `private-case:${artifact.sha256}:${corpusManifestSha256 ?? 'unmapped'}`,
    extractorId: 'operator-supplied-normalized-text',
    extractorVersion: '1',
    ...(artifact.schemaVersion === 2 ? { sourceMetadata: artifact.originalExtractions } : {}),
    bindingIdentity: {
      schemaVersion: artifact.schemaVersion === 2 ? 3 : 2,
      caseKind:
        artifact.schemaVersion === 2 ? 'private-docx-extraction' : 'private-normalized-text',
      privateCaseSha256: artifact.sha256,
      inputSha256: artifact.inputSha256,
      inputByteLength: artifact.inputByteLength,
      corpusManifestSha256,
    },
  });
  return { ...prepared, privateCase: artifact };
}

export function recordPrivateObservation(prepared, observation, implementation) {
  validatePrivateCase(prepared.privateCase);
  if (
    prepared.binding?.schemaVersion !== (prepared.privateCase.schemaVersion === 2 ? 3 : 2) ||
    prepared.binding.caseKind !==
      (prepared.privateCase.schemaVersion === 2
        ? 'private-docx-extraction'
        : 'private-normalized-text') ||
    prepared.binding.privateCaseSha256 !== prepared.privateCase.sha256 ||
    prepared.binding.inputSha256 !== prepared.privateCase.inputSha256 ||
    prepared.binding.inputByteLength !== prepared.privateCase.inputByteLength ||
    canonical(prepared.fixture) !== canonical(prepared.privateCase.input) ||
    observation?.permission?.privateCaseSha256 !== prepared.privateCase.sha256
  )
    fail();
  return inspectObservation(prepared, observation, implementation, {
    schemaVersion: prepared.privateCase.schemaVersion === 2 ? 3 : 2,
    approvedFor: 'private-offline-receipt-import',
    fixtureUse: 'private-cases-self-attested-not-certified-held-out',
  });
}
