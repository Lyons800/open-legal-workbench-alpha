import { validateFidelityExport } from '../../apps/server/dist/modules/extraction-fidelity/index.js';
import { canonical, sha } from './harness.mjs';
import { validateDocxCase } from './docx-cases.mjs';
import { validateOriginalExtractionVerification } from './original-extractions.mjs';
import { FIDELITY_STATUSES } from './extraction-fidelity.mjs';
import {
  copy,
  fail,
  hash,
  id,
  keys,
  list,
  oneOf,
  openSeal,
  seal,
  text,
  unique,
} from './review-schema.mjs';

const SEMANTICS = Object.freeze({
  authority: 'offline-operator-attested-not-verified',
  integrity: 'content-digest-not-signature',
  history: 'all-records-in-each-authorized-export-not-a-current-history-read',
  admission: 'explicit-case-and-use-decision-not-automatic-fidelity-approval',
  mechanicalVerification: 'reproduction-recorded-at-creation-not-a-current-rerun',
  reviewerQualifications: 'not-verified',
  legalAcceptance: 'not-assessed',
  processorPermission: 'not-granted',
});

function timestamp(value) {
  text(value, 30);
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString() !== value
  )
    fail();
}

function validateDecision(decision, artifact) {
  keys(decision, [
    'id',
    'recordedBy',
    'recordedAt',
    'authorityReference',
    'outcome',
    'intendedUse',
    'reason',
    'limitationsAcknowledged',
  ]);
  id(decision.id);
  text(decision.recordedBy, 256);
  timestamp(decision.recordedAt);
  text(decision.authorityReference, 2000);
  oneOf(decision.outcome, ['admit', 'defer', 'reject']);
  if (
    decision.intendedUse !== artifact.input.classification.role ||
    decision.limitationsAcknowledged !== true
  )
    fail();
  text(decision.reason, 12000);
}

function validateVerification(value, artifact) {
  openSeal(value, 'private-docx-case-verification', [
    'privateCaseSha256',
    'implementationSha256',
    'verificationReceipts',
    'mechanicalVerification',
    'humanFidelity',
  ]);
  if (
    value.privateCaseSha256 !== artifact.sha256 ||
    value.mechanicalVerification !== 'reproduced' ||
    value.humanFidelity !== 'not-assessed' ||
    value.implementationSha256 !== artifact.originalExtractions[0].implementation.sha256 ||
    canonical(value.verificationReceipts) !== canonical(artifact.verificationReceipts)
  )
    fail();
  for (const [index, extraction] of artifact.originalExtractions.entries()) {
    if (extraction.implementation.sha256 !== value.implementationSha256) fail();
    validateOriginalExtractionVerification(value.verificationReceipts[index], extraction);
  }
}

function substantiveReview(record) {
  return (
    record.review.originalOpened &&
    record.review.extractedTextRead &&
    record.review.comparedExactOriginal &&
    record.review.checks.some((check) => check.status !== 'not-assessed')
  );
}

/** Every explicit role maps to exactly one complete exported history, without selecting opinions. */
function boundExports(artifact, exports, mapping, decision) {
  list(exports, 2);
  list(mapping, 2);
  if (mapping.length !== artifact.input.sources.length || exports.length !== mapping.length) fail();
  const validated = exports.map((value) => validateFidelityExport(value, sha));
  unique(validated.map((value) => value.sha256));
  unique(validated.map((value) => value.binding.documentVersionId));
  unique(validated.map((value) => value.binding.extractionVersionId));
  if (new Set(validated.map((value) => value.document.matterId)).size !== 1) fail();
  for (const entry of mapping) {
    keys(entry, ['sourceId', 'exportSha256']);
    oneOf(entry.sourceId, ['contract', 'amendment']);
  }
  unique(mapping.map((entry) => entry.sourceId));
  unique(mapping.map((entry) => entry.exportSha256));
  const orderedMapping = [],
    orderedExports = [];
  for (const [index, source] of artifact.input.sources.entries()) {
    const mapped = mapping.find((entry) => entry.sourceId === source.id);
    const exported = validated.find((value) => value.sha256 === mapped?.exportSha256);
    if (!mapped || !exported) fail();
    const original = artifact.originalExtractions[index].original;
    const extraction = artifact.originalExtractions[index].extraction;
    const d = exported.document.documentVersion,
      e = exported.document.extractionVersion;
    if (
      d.contentSha256 !== original.sha256 ||
      d.byteLength !== original.byteLength ||
      d.mediaType !== original.mediaType ||
      e.textSha256 !== extraction.textSha256 ||
      e.normalizedText !== extraction.normalizedText ||
      e.extractorId !== extraction.extractorId ||
      e.extractorVersion !== extraction.extractorVersion ||
      e.configurationSha256 !== extraction.configurationSha256 ||
      canonical(exported.document.warnings) !== canonical(extraction.warnings)
    )
      fail();
    if (decision.outcome === 'admit' && !exported.records.some(substantiveReview)) fail();
    orderedMapping.push(copy(mapped));
    orderedExports.push(exported);
  }
  return { mapping: orderedMapping, exports: orderedExports };
}

function content(input) {
  keys(input, ['artifact', 'exports', 'mapping', 'decision', 'verification']);
  const artifact = validateDocxCase(input.artifact);
  validateDecision(input.decision, artifact);
  validateVerification(input.verification, artifact);
  const bound = boundExports(artifact, input.exports, input.mapping, input.decision);
  return {
    privateCase: artifact,
    caseContextSha256: hash(artifact.input),
    ...bound,
    decision: input.decision,
    verification: input.verification,
    semantics: SEMANTICS,
  };
}

/** Caller supplies an actual mechanical rerun. JSON alone cannot prove execution or authority. */
export function createWebFidelityAdmission(input) {
  try {
    return seal('private-web-fidelity-admission', content(input));
  } catch {
    return fail();
  }
}

/** Frozen consistency only: never reads originals, today's runtime, access or later observations. */
export function validateWebFidelityAdmission(value, artifact) {
  try {
    openSeal(value, 'private-web-fidelity-admission', [
      'privateCase',
      'caseContextSha256',
      'exports',
      'mapping',
      'decision',
      'verification',
      'semantics',
    ]);
    const expected = createWebFidelityAdmission({
      artifact: value.privateCase,
      exports: value.exports,
      mapping: value.mapping,
      decision: value.decision,
      verification: value.verification,
    });
    if (canonical(expected) !== canonical(value)) fail();
    if (
      artifact !== undefined &&
      canonical(validateDocxCase(artifact)) !== canonical(value.privateCase)
    )
      fail();
    return value;
  } catch {
    return fail();
  }
}

/** No names, locators, quotations, authority references, family labels or review payloads. */
export function summarizeWebFidelityAdmission(value) {
  validateWebFidelityAdmission(value);
  const statuses = Object.fromEntries(FIDELITY_STATUSES.map((status) => [status, 0]));
  let recordCount = 0;
  for (const exported of value.exports)
    for (const record of exported.records) {
      statuses[record.status]++;
      recordCount++;
    }
  return {
    admissionSha256: value.sha256,
    privateCaseSha256: value.privateCase.sha256,
    caseContextSha256: value.caseContextSha256,
    outcome: value.decision.outcome,
    intendedUse: value.decision.intendedUse,
    sourceCount: value.mapping.length,
    recordCount,
    statuses,
    legalAcceptance: 'not-assessed',
    processorPermission: 'not-granted',
  };
}
