// Offline human attestations over owned acceptance fixtures; never artifact approval authority.
import { randomUUID } from 'node:crypto';
import { canonicalSha } from '../protocol.mjs';

export const PLATFORMS = ['macos', 'windows', 'web'];
export const CHECKS = [
  'normalOpen',
  'mainStory',
  'otherStories',
  'commentsAndRevisions',
  'numberingAndTables',
  'fieldsAndBookmarks',
  'fontsAndGlyphs',
  'layoutAndPagination',
  'roundTrip',
  'originalsUnchanged',
];
const PAIR_KEYS = [
  'caseId',
  'fixtureId',
  'features',
  'requiredStories',
  'preparationBindingSha256',
  'originalVersionId',
  'originalSha256',
  'originalByteLength',
  'finalSha256',
  'finalByteLength',
  'rawSha256',
  'receiptSha256',
  'auditSha256',
  'engineSha256',
  'profileConfigurationSha256',
  'requestSha256',
  'operationSha256',
  'operationId',
  'proposalVersionId',
  'pairSha256',
];
const ENVIRONMENT_KEYS = [
  'wordVersion',
  'wordBuild',
  'osVersion',
  'architecture',
  'locale',
  'documentView',
  'markupView',
  'fieldPolicy',
  'autoSave',
  'fontObservations',
];
export const invalid = () => {
  throw new Error('WORD_ACCEPTANCE_INPUT_INVALID');
};
export function keys(value, expected) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== expected.length ||
    expected.some((key) => !Object.hasOwn(value, key))
  )
    invalid();
}
export function text(value, maximum = 256, empty = false) {
  if (
    typeof value !== 'string' ||
    !value.isWellFormed() ||
    value.includes('\0') ||
    [...value].length > maximum ||
    (!empty && !value.trim())
  )
    invalid();
}
export function hash(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)) invalid();
}
export function id(value) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]{0,179}$/u.test(value)) invalid();
}
function uuid(value) {
  if (
    typeof value !== 'string' ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(value)
  )
    invalid();
}
function length(value, maximum) {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) invalid();
}
function timestamp(value) {
  text(value, 24);
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().replace('.000Z', 'Z') !== value.replace('.000Z', 'Z')
  )
    invalid();
}
function digest(value, field) {
  const { [field]: observed, ...payload } = value;
  hash(observed);
  if (canonicalSha(payload) !== observed) invalid();
}
export function relativeFile(value) {
  if (
    typeof value !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,255}$/u.test(value) ||
    value.split('/').some((part) => !part || part === '.' || part === '..')
  )
    invalid();
}
function storyPart(value) {
  if (typeof value !== 'string' || !value.startsWith('/word/') || !value.endsWith('.xml'))
    invalid();
  relativeFile(value.slice(1));
}
function requiresFieldUpdate(pair) {
  return pair.features.some((feature) => /field|combined/u.test(feature));
}
function validatePair(pair) {
  keys(pair, PAIR_KEYS);
  id(pair.caseId);
  id(pair.fixtureId);
  if (
    !Array.isArray(pair.features) ||
    pair.features.length > 64 ||
    new Set(pair.features).size !== pair.features.length
  )
    invalid();
  pair.features.forEach(id);
  if (
    !Array.isArray(pair.requiredStories) ||
    !pair.requiredStories.length ||
    pair.requiredStories.length > 512 ||
    !pair.requiredStories.includes('/word/document.xml') ||
    pair.requiredStories.some((part, index) => index > 0 && part <= pair.requiredStories[index - 1])
  )
    invalid();
  pair.requiredStories.forEach(storyPart);
  for (const field of PAIR_KEYS.filter((key) => key.endsWith('Sha256'))) hash(pair[field]);
  for (const field of ['originalVersionId', 'operationId', 'proposalVersionId']) uuid(pair[field]);
  length(pair.originalByteLength, 5_242_880);
  length(pair.finalByteLength, 524_288);
  digest(pair, 'pairSha256');
}
export function makePair(value) {
  const binding = value.binding;
  const pair = {
    caseId: value.caseId,
    fixtureId: value.fixtureId,
    features: [...value.features],
    requiredStories: value.storyParts,
    preparationBindingSha256: canonicalSha(binding),
    originalVersionId: binding.source.originalVersionId,
    originalSha256: binding.source.originalSha256,
    originalByteLength: binding.source.originalByteLength,
    finalSha256: value.finalSha256,
    finalByteLength: value.finalByteLength,
    rawSha256: value.rawSha256,
    receiptSha256: value.receiptSha256,
    auditSha256: value.auditSha256,
    engineSha256: canonicalSha(binding.profile.engine),
    profileConfigurationSha256: binding.profile.configurationSha256,
    requestSha256: binding.requestSha256,
    operationSha256: binding.operationSha256,
    operationId: binding.operationId,
    proposalVersionId: binding.proposalVersionId,
  };
  const sealed = { ...pair, pairSha256: canonicalSha(pair) };
  validatePair(sealed);
  return sealed;
}
export function makePacket({
  platform = 'macos',
  corpusSha256,
  reportSha256,
  totalPrepared,
  corpusCaseCount = totalPrepared,
  broaderDocxAcceptance = 'blocked',
  pairs,
}) {
  const packet = {
    schemaVersion: 1,
    kind: 'owned-word-acceptance-packet-v1',
    platform,
    corpusSha256,
    reportSha256,
    totalPrepared,
    corpusCaseCount,
    broaderDocxAcceptance,
    pairs,
  };
  const sealed = { ...packet, packetSha256: canonicalSha(packet) };
  validatePacket(sealed);
  return sealed;
}
export function validatePacket(packet) {
  keys(packet, [
    'schemaVersion',
    'kind',
    'platform',
    'corpusSha256',
    'reportSha256',
    'totalPrepared',
    'corpusCaseCount',
    'broaderDocxAcceptance',
    'pairs',
    'packetSha256',
  ]);
  if (
    packet.schemaVersion !== 1 ||
    packet.kind !== 'owned-word-acceptance-packet-v1' ||
    !['macos', 'windows'].includes(packet.platform)
  )
    invalid();
  hash(packet.corpusSha256);
  hash(packet.reportSha256);
  length(packet.totalPrepared, 100);
  length(packet.corpusCaseCount, 200);
  if (
    packet.corpusCaseCount < packet.totalPrepared ||
    !['blocked', 'measured-within-owned-profile'].includes(packet.broaderDocxAcceptance)
  )
    invalid();
  if (
    !Array.isArray(packet.pairs) ||
    !packet.pairs.length ||
    packet.pairs.length > packet.totalPrepared ||
    new Set(packet.pairs.map((pair) => pair.caseId)).size !== packet.pairs.length
  )
    invalid();
  packet.pairs.forEach(validatePair);
  digest(packet, 'packetSha256');
}
export function createSheet(packet, pair) {
  validatePacket(packet);
  if (!packet.pairs.some((item) => item.pairSha256 === pair.pairSha256)) invalid();
  return {
    schemaVersion: 1,
    kind: 'word-acceptance-observation-input-v1',
    observationId: randomUUID(),
    packetSha256: packet.packetSha256,
    pairSha256: pair.pairSha256,
    caseId: pair.caseId,
    platform: packet.platform,
    reviewer: { name: '', role: '' },
    observedAt: '',
    environment: {
      wordVersion: '',
      wordBuild: '',
      osVersion: '',
      architecture: '',
      locale: '',
      documentView: 'print-layout',
      markupView: 'all-markup',
      fieldPolicy: 'not-updated',
      autoSave: 'off-local-copy',
      fontObservations: '',
    },
    checks: Object.fromEntries(CHECKS.map((check) => [check, 'not-run'])),
    reviewFilters: 'not-run',
    coverage: {
      original: { pageCount: 0, reviewedPages: [] },
      candidate: { pageCount: 0, reviewedPages: [] },
      roundtrip: { pageCount: 0, reviewedPages: [] },
      stories: pair.requiredStories.map((part) => ({ part, status: 'not-run', notes: '' })),
      features: pair.features.map((feature) => ({ feature, status: 'not-run', notes: '' })),
      prompts: Object.fromEntries(
        ['original', 'candidate', 'roundtrip'].map((file) => [
          file,
          { kind: 'not-run', details: '' },
        ]),
      ),
      fieldUpdateCopy: requiresFieldUpdate(pair) ? 'not-run' : 'not-applicable',
    },
    disposition: 'not-run',
    notes: '',
    roundTripFile: null,
    evidenceFiles: [],
  };
}
export function validateSheet(sheet, packet) {
  validatePacket(packet);
  keys(sheet, [
    'schemaVersion',
    'kind',
    'observationId',
    'packetSha256',
    'pairSha256',
    'caseId',
    'platform',
    'reviewer',
    'observedAt',
    'environment',
    'checks',
    'reviewFilters',
    'coverage',
    'disposition',
    'notes',
    'roundTripFile',
    'evidenceFiles',
  ]);
  if (
    sheet.schemaVersion !== 1 ||
    sheet.kind !== 'word-acceptance-observation-input-v1' ||
    sheet.packetSha256 !== packet.packetSha256 ||
    sheet.platform !== packet.platform
  )
    invalid();
  uuid(sheet.observationId);
  const pair = packet.pairs.find(
    (value) => value.caseId === sheet.caseId && value.pairSha256 === sheet.pairSha256,
  );
  if (!pair) invalid();
  keys(sheet.reviewer, ['name', 'role']);
  text(sheet.reviewer.name, 200);
  text(sheet.reviewer.role, 200);
  timestamp(sheet.observedAt);
  keys(sheet.environment, ENVIRONMENT_KEYS);
  for (const field of ENVIRONMENT_KEYS)
    text(sheet.environment[field], field === 'fontObservations' ? 2000 : 200);
  if (
    sheet.environment.documentView !== 'print-layout' ||
    sheet.environment.markupView !== 'all-markup' ||
    !['not-updated', 'updated-separate-copy'].includes(sheet.environment.fieldPolicy) ||
    sheet.environment.autoSave !== 'off-local-copy'
  )
    invalid();
  keys(sheet.checks, CHECKS);
  if (
    Object.values(sheet.checks).some(
      (value) => !['not-run', 'pass', 'needs-attention'].includes(value),
    )
  )
    invalid();
  if (!['observed-no-issue', 'needs-attention'].includes(sheet.disposition)) invalid();
  text(sheet.notes, 4000);
  const positive = sheet.disposition === 'observed-no-issue';
  if (!['not-run', 'limited', 'all-reviewers-and-comments'].includes(sheet.reviewFilters))
    invalid();
  keys(sheet.coverage, [
    'original',
    'candidate',
    'roundtrip',
    'stories',
    'features',
    'prompts',
    'fieldUpdateCopy',
  ]);
  for (const file of ['original', 'candidate', 'roundtrip']) {
    const pages = sheet.coverage[file];
    keys(pages, ['pageCount', 'reviewedPages']);
    if (
      !Number.isSafeInteger(pages.pageCount) ||
      pages.pageCount < 0 ||
      pages.pageCount > 10_000 ||
      !Array.isArray(pages.reviewedPages) ||
      pages.reviewedPages.length > pages.pageCount ||
      pages.reviewedPages.some(
        (page, index) =>
          !Number.isSafeInteger(page) ||
          page < 1 ||
          page > pages.pageCount ||
          (index > 0 && page <= pages.reviewedPages[index - 1]),
      ) ||
      (positive && (!pages.pageCount || pages.reviewedPages.length !== pages.pageCount))
    )
      invalid();
  }
  for (const [field, identity, expected] of [
    ['stories', 'part', pair.requiredStories],
    ['features', 'feature', pair.features],
  ]) {
    const rows = sheet.coverage[field];
    if (!Array.isArray(rows) || rows.length !== expected.length) invalid();
    rows.forEach((row, index) => {
      keys(row, [identity, 'status', 'notes']);
      if (
        row[identity] !== expected[index] ||
        !['not-run', 'pass', 'needs-attention'].includes(row.status) ||
        (positive && row.status !== 'pass')
      )
        invalid();
      text(row.notes, 2000, row.status === 'not-run');
    });
  }
  keys(sheet.coverage.prompts, ['original', 'candidate', 'roundtrip']);
  for (const prompt of Object.values(sheet.coverage.prompts)) {
    keys(prompt, ['kind', 'details']);
    if (
      !['not-run', 'none', 'repair', 'provenance-policy', 'other'].includes(prompt.kind) ||
      (positive && !['none', 'provenance-policy'].includes(prompt.kind))
    )
      invalid();
    text(prompt.details, 2000, ['not-run', 'none'].includes(prompt.kind));
  }
  if (
    !['not-applicable', 'not-run'].includes(sheet.coverage.fieldUpdateCopy) ||
    (requiresFieldUpdate(pair) && sheet.coverage.fieldUpdateCopy !== 'not-run') ||
    (positive &&
      (sheet.reviewFilters !== 'all-reviewers-and-comments' ||
        requiresFieldUpdate(pair) ||
        sheet.coverage.fieldUpdateCopy !== 'not-applicable'))
  )
    invalid();
  if (sheet.roundTripFile !== null) {
    relativeFile(sheet.roundTripFile);
    if (!sheet.roundTripFile.startsWith('working/')) invalid();
  }
  if (
    !Array.isArray(sheet.evidenceFiles) ||
    sheet.evidenceFiles.length > 16 ||
    new Set(sheet.evidenceFiles).size !== sheet.evidenceFiles.length
  )
    invalid();
  for (const file of sheet.evidenceFiles) {
    relativeFile(file);
    if (!file.startsWith('evidence/')) invalid();
  }
  if (
    sheet.disposition === 'observed-no-issue' &&
    (Object.values(sheet.checks).some((value) => value !== 'pass') ||
      !sheet.roundTripFile ||
      !sheet.evidenceFiles.length ||
      sheet.environment.fieldPolicy !== 'not-updated')
  )
    invalid();
  return pair;
}
export function createRecord({
  sheet,
  packet,
  evidence,
  roundtripAudit,
  auditImplementationSha256,
  recordedAt,
}) {
  const pair = validateSheet(sheet, packet);
  timestamp(recordedAt);
  hash(auditImplementationSha256);
  if (!Array.isArray(evidence) || evidence.length !== sheet.evidenceFiles.length) invalid();
  for (let i = 0; i < evidence.length; ++i) {
    keys(evidence[i], ['file', 'sha256', 'byteLength', 'type']);
    if (
      evidence[i].file !== sheet.evidenceFiles[i] ||
      !['png', 'jpeg', 'pdf'].includes(evidence[i].type)
    )
      invalid();
    hash(evidence[i].sha256);
    length(evidence[i].byteLength, 10_485_760);
  }
  if (roundtripAudit !== null) {
    keys(roundtripAudit, [
      'schemaVersion',
      'status',
      'candidateSha256',
      'candidateByteLength',
      'roundtripSha256',
      'roundtripByteLength',
      'safePackageValid',
      'partChanges',
      'storyParts',
      'storyTextEqual',
      'mainTextEqual',
      'reviewInventoryEqual',
      'binaryPartsEqual',
      'relationshipChanges',
      'requiredInventoriesEqual',
      'wordAcceptance',
      'openXmlSchemaValidated',
    ]);
    keys(roundtripAudit.partChanges, ['added', 'removed', 'changed']);
    for (const field of ['added', 'removed', 'changed']) {
      if (
        !Array.isArray(roundtripAudit.partChanges[field]) ||
        roundtripAudit.partChanges[field].length > 512
      )
        invalid();
    }
    if (
      roundtripAudit.status !== 'audited' ||
      roundtripAudit.safePackageValid !== true ||
      roundtripAudit.wordAcceptance !== false ||
      roundtripAudit.openXmlSchemaValidated !== false ||
      roundtripAudit.candidateSha256 !== pair.finalSha256 ||
      roundtripAudit.candidateByteLength !== pair.finalByteLength ||
      canonicalSha(roundtripAudit.storyParts) !== canonicalSha(pair.requiredStories)
    )
      invalid();
    hash(roundtripAudit.roundtripSha256);
    length(roundtripAudit.roundtripByteLength, 5_242_880);
  }
  if ((sheet.roundTripFile === null) !== (roundtripAudit === null)) invalid();
  if (
    sheet.disposition === 'observed-no-issue' &&
    (roundtripAudit?.requiredInventoriesEqual !== true ||
      Object.values(roundtripAudit.partChanges).some((parts) => parts.length > 0))
  )
    invalid();
  const submissionSha256 = canonicalSha({
    sheet,
    evidence,
    roundtripAudit,
    auditImplementationSha256,
  });
  const payload = {
    schemaVersion: 1,
    kind: 'word-acceptance-observation-v1',
    sheet,
    evidence,
    roundtripAudit,
    auditImplementationSha256,
    submissionSha256,
    recordedAt,
    identityVerified: false,
    wordExecutionVerified: false,
    artifactApproved: false,
  };
  return { ...payload, observationSha256: canonicalSha(payload) };
}
export function validateRecord(record, packet) {
  keys(record, [
    'schemaVersion',
    'kind',
    'sheet',
    'evidence',
    'roundtripAudit',
    'auditImplementationSha256',
    'submissionSha256',
    'recordedAt',
    'identityVerified',
    'wordExecutionVerified',
    'artifactApproved',
    'observationSha256',
  ]);
  const expected = createRecord({
    sheet: record.sheet,
    packet,
    evidence: record.evidence,
    roundtripAudit: record.roundtripAudit,
    auditImplementationSha256: record.auditImplementationSha256,
    recordedAt: record.recordedAt,
  });
  if (canonicalSha(expected) !== canonicalSha(record)) invalid();
}
export function summarize(packet, records) {
  validatePacket(packet);
  if (!Array.isArray(records) || records.length > 1000) invalid();
  records.forEach((record) => validateRecord(record, packet));
  if (new Set(records.map((record) => record.sheet.observationId)).size !== records.length)
    invalid();
  const cases = packet.pairs.map((pair) => {
    const observations = records.filter((record) => record.sheet.pairSha256 === pair.pairSha256);
    return {
      caseId: pair.caseId,
      pairSha256: pair.pairSha256,
      status: !observations.length
        ? 'not-run'
        : observations.some((record) => record.sheet.disposition === 'needs-attention')
          ? 'needs-attention'
          : 'observed-no-issue',
      observations: observations.map((record) => record.observationSha256),
    };
  });
  const complete =
    packet.pairs.length === packet.totalPrepared &&
    cases.every((row) => row.status === 'observed-no-issue');
  return {
    schemaVersion: 1,
    kind: 'word-acceptance-summary-v1',
    packetSha256: packet.packetSha256,
    corpusSha256: packet.corpusSha256,
    platform: packet.platform,
    totalPrepared: packet.totalPrepared,
    corpusCaseCount: packet.corpusCaseCount,
    broaderDocxAcceptance: packet.broaderDocxAcceptance,
    includedCases: cases.length,
    observationCount: records.length,
    nativeObservationStatus: complete ? 'human-observations-complete' : 'incomplete',
    platforms: Object.fromEntries(
      PLATFORMS.map((platform) => [
        platform,
        platform === packet.platform
          ? { status: complete ? 'human-observations-complete' : 'incomplete', cases }
          : { status: 'not-run', cases: [] },
      ]),
    ),
    identityVerified: false,
    wordExecutionVerified: false,
    artifactApproved: false,
  };
}
