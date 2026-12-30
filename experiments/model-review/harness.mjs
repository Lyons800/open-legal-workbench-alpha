import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readFile, readdir, realpath } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TextDecoder } from 'node:util';
import {
  createModelReviewManifest,
  createAssessmentResult,
  AssessmentValidationError,
} from '../../apps/server/dist/modules/model-review/index.js';
import { AssessmentProtocolError } from '../../apps/server/dist/application/assessmentports.js';
import { reviewInputSetSha256 } from '../../apps/server/dist/modules/reviews/index.js';
import {
  planAssessmentDispatch,
  decodeAssessmentResponse,
} from '../../apps/server/dist/infrastructure/models/responses.js';
import { parseProcessingConfiguration } from '../../apps/server/dist/processing-configuration.js';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const MAX_JSON_BYTES = 1_048_576;
const AT = '2026-10-27T00:00:00.000Z';
export const sha = (value) => createHash('sha256').update(value).digest('hex');
const fail = () => {
  throw new Error('ACCEPTANCE_INPUT_INVALID');
};
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
function keys(value, required, optional = []) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !required.every((key) => Object.hasOwn(value, key)) ||
    !Object.keys(value).every((key) => [...required, ...optional].includes(key))
  )
    fail();
}
function text(value, maximum = 12000, empty = false) {
  if (
    typeof value !== 'string' ||
    !value.isWellFormed() ||
    (!empty && value.trim().length === 0) ||
    Array.from(value).length > maximum
  )
    fail();
  return value;
}
function slug(value) {
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(text(value, 64))) fail();
  return value;
}
function fixtureId(value) {
  if (!/^[a-z0-9][a-z0-9]*(?:-[a-z0-9]+)*$/.test(text(value, 64))) fail();
  return value;
}
function list(value, maximum) {
  if (!Array.isArray(value) || value.length > maximum) fail();
  return value;
}
function unique(values) {
  if (new Set(values).size !== values.length) fail();
}
function numberOrNull(value) {
  if (value !== null && (!Number.isSafeInteger(value) || value < 0)) fail();
}
function uuid(seed) {
  const hash = sha(seed);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

/** No Unicode normalization, trimming, newline conversion or replacement decoding. */
export async function readBoundedJson(path, maximum = MAX_JSON_BYTES) {
  const absolute = resolve(path);
  const stat = await lstat(absolute);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.size > maximum ||
    (await realpath(absolute)) !== absolute
  )
    fail();
  const handle = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
  let bytes;
  try {
    const current = await handle.stat();
    if (!current.isFile() || current.size > maximum) fail();
    const buffer = Buffer.alloc(maximum + 1);
    let length = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
      length += bytesRead;
      if (length > maximum) fail();
      if (!bytesRead) break;
    }
    bytes = buffer.subarray(0, length);
  } finally {
    await handle.close();
  }
  let value;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    fail();
  }
  // Bound nesting and reject noncanonical Unicode even inside fields later discarded.
  const queue = [[value, 0]];
  while (queue.length) {
    const [item, depth] = queue.pop();
    if (depth > 24) fail();
    if (typeof item === 'string' && !item.isWellFormed()) fail();
    if (item !== null && typeof item === 'object')
      for (const [key, child] of Object.entries(item)) {
        if (!key.isWellFormed()) fail();
        queue.push([child, depth + 1]);
      }
  }
  return { value, sha256: sha(bytes), byteLength: bytes.length };
}

export function validateFixture(value) {
  keys(
    value,
    [
      'schemaVersion',
      'id',
      'title',
      'tags',
      'jurisdiction',
      'provenance',
      'sources',
      'criteria',
      'expectations',
    ],
    ['playbookText'],
  );
  if (value.schemaVersion !== 1) fail();
  fixtureId(value.id);
  text(value.title, 256);
  list(value.tags, 32).forEach(slug);
  if (!['england-wales', 'scotland', 'northern-ireland', 'ireland'].includes(value.jurisdiction))
    fail();
  keys(value.provenance, ['kind', 'license', 'author']);
  if (value.provenance.kind !== 'owned-synthetic' || value.provenance.license !== 'Apache-2.0')
    fail();
  text(value.provenance.author, 256);
  const sources = list(value.sources, 2);
  if (!sources.some((source) => source.id === 'contract')) fail();
  let bytes = 0;
  for (const source of sources) {
    keys(source, ['id', 'normalizedText', 'extractionWarnings']);
    if (!['contract', 'amendment'].includes(source.id)) fail();
    text(source.normalizedText, 131072, true);
    bytes += Buffer.byteLength(source.normalizedText);
    list(source.extractionWarnings, 32).forEach((warning) => text(warning, 512, true));
  }
  if (bytes > 131072) fail();
  unique(sources.map((source) => source.id));
  const criteria = list(value.criteria, 10);
  if (!criteria.length) fail();
  for (const criterion of criteria) {
    keys(criterion, ['id', 'text']);
    slug(criterion.id);
    text(criterion.text);
  }
  unique(criteria.map((criterion) => criterion.id));
  if (value.playbookText !== undefined) text(value.playbookText);
  const expected = value.expectations;
  keys(expected, [
    'annotations',
    'positiveCitations',
    'unassessedCriterionIds',
    'negativeCitationProbes',
    'boundaries',
  ]);
  if (expected.annotations !== 'pending-qualified-review') fail();
  const criterionIds = criteria.map((criterion) => criterion.id);
  for (const probe of list(expected.positiveCitations, 64)) {
    keys(probe, ['criterionId', 'sourceId', 'quote', 'outcome']);
    if (
      !criterionIds.includes(probe.criterionId) ||
      !sources.some((source) => source.id === probe.sourceId) ||
      !['evidenced-issue', 'evidenced-nonissue'].includes(probe.outcome)
    )
      fail();
    text(probe.quote, 12000);
  }
  const unassessed = list(expected.unassessedCriterionIds, 10);
  unique(unassessed);
  if (!unassessed.every((id) => criterionIds.includes(id))) fail();
  for (const id of criterionIds) {
    const probes = expected.positiveCitations.filter((probe) => probe.criterionId === id);
    if (unassessed.includes(id) ? probes.length !== 0 : probes.length === 0) fail();
    if (new Set(probes.map((probe) => probe.outcome)).size > 1) fail();
  }
  for (const probe of list(expected.negativeCitationProbes, 32)) {
    keys(probe, ['criterionId', 'sourceId', 'quote', 'expectedError']);
    if (
      !criterionIds.includes(probe.criterionId) ||
      !sources.some((source) => source.id === probe.sourceId) ||
      probe.expectedError !== 'INVALID_EVIDENCE'
    )
      fail();
    text(probe.quote, 12000);
  }
  list(expected.boundaries, 32).forEach((boundary) => text(boundary, 1024));
  return value;
}

export function syntheticProfile() {
  return parseProcessingConfiguration({
    schemaVersion: 1,
    profiles: [
      {
        id: 'offline-synthetic',
        protocol: 'openai-responses-v1',
        processingMode: 'customer-controlled-cloud',
        endpoint: 'https://processor.example.invalid/v1/responses',
        model: 'synthetic-no-model-executed',
        credentialEnvironmentVariable: 'LEGAL_MODEL_OFFLINE_UNUSED',
        accountBinding: 'synthetic-no-account',
        processingLocation: 'synthetic-unverified',
        dataPolicyReference: 'synthetic-unverified',
        storeResponses: false,
        limits: {
          maxInputBytes: 131072,
          maxOutputTokens: 4096,
          maxResponseBytes: 262144,
          requestTimeoutMs: 30000,
        },
        reviewBudget: {
          currency: 'EUR',
          reservationMicros: 1,
          maxOutstandingMicros: 1,
          maxConcurrentInvocations: 1,
        },
      },
    ],
  })[0];
}
export function explicitProfile(value) {
  const profiles = parseProcessingConfiguration(value);
  if (profiles.length !== 1 || !profiles[0].reviewBudget) fail();
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,255}$/.test(profiles[0].model)) fail();
  return profiles[0];
}

export function prepareAssessment(
  fixture,
  fixtureSha256,
  profile = syntheticProfile(),
  corpusManifestSha256 = null,
) {
  validateFixture(fixture);
  if (!/^[a-f0-9]{64}$/.test(fixtureSha256)) fail();
  return prepareCaseAssessment(fixture, profile, {
    identitySeed: fixture.id,
    extractorId: 'synthetic-fixture-direct-text',
    extractorVersion: '1',
    bindingIdentity: { fixtureId: fixture.id, fixtureSha256, corpusManifestSha256 },
  });
}

/** Shared planner mechanics. Callers validate their distinct public/private input contracts. */
export function prepareCaseAssessment(fixture, profile = syntheticProfile(), options) {
  const id = (label) => uuid(`${options.identitySeed}:${label}`);
  const sources = fixture.sources.map((source, index) => {
    const original = options.sourceMetadata?.[index];
    const document = {
      schemaVersion: 1,
      id: id(`document:${source.id}`),
      matterId: id('matter'),
      contentSha256: original?.original.sha256 ?? sha(source.normalizedText),
      byteLength: original?.original.byteLength ?? Buffer.byteLength(source.normalizedText),
      mediaType: original?.original.mediaType ?? 'text/plain',
      createdAt: AT,
    };
    return {
      document,
      extraction: {
        schemaVersion: 1,
        id: id(`extraction:${source.id}`),
        documentVersionId: document.id,
        documentContentSha256: document.contentSha256,
        normalizedText: source.normalizedText,
        textSha256: sha(source.normalizedText),
        textEncoding: 'utf-8',
        extractorId: original?.extraction.extractorId ?? options.extractorId,
        extractorVersion: original?.extraction.extractorVersion ?? options.extractorVersion,
        configurationSha256: original?.extraction.configurationSha256 ?? sha('{}'),
        createdAt: AT,
      },
      warnings: source.extractionWarnings,
    };
  });
  const inputs = sources.map((source, index) => ({
    documentVersionId: source.document.id,
    documentContentSha256: source.document.contentSha256,
    extractionVersionId: source.extraction.id,
    extractionTextSha256: source.extraction.textSha256,
    role: fixture.sources[index].id,
  }));
  const manifest = createModelReviewManifest(
    {
      id: id('run'),
      firmId: id('firm'),
      matterId: id('matter'),
      reviewId: id('review'),
      principalId: id('principal'),
      reviewRevision: 0,
      policyRevision: 0,
      jurisdictionProfile: fixture.jurisdiction,
      criteria: fixture.criteria,
      inputs,
      ...(fixture.playbookText === undefined ? {} : { playbookText: fixture.playbookText }),
      inputSetSha256: reviewInputSetSha256(
        inputs.map(({ role, ...binding }) => {
          void role;
          return binding;
        }),
        fixture.playbookText,
        sha,
      ),
      processor: { profileId: profile.id, configurationSha256: profile.configurationSha256 },
      promptVersion: 'contract-review-segments-v1',
      responseSchemaVersion: 'criterion-assessments-v1',
      budget: profile.reviewBudget,
    },
    sha,
  );
  const plan = planAssessmentDispatch(manifest, sources, profile);
  const wire = JSON.parse(plan.body);
  const binding = {
    ...options.bindingIdentity,
    manifestSha256: manifest.manifestSha256,
    contextSha256: plan.context.contextSha256,
    requestSha256: plan.requestSha256,
    promptVersion: manifest.promptVersion,
    promptInstructionsSha256: sha(wire.instructions),
    responseSchemaVersion: manifest.responseSchemaVersion,
    responseSchemaSha256: sha(canonical(wire.text.format.schema)),
    adapterVersion: plan.adapterVersion,
    requestedModel: plan.requestedModel,
    configurationSha256: profile.configurationSha256,
    inputSetSha256: manifest.inputSetSha256,
    sources: sources.map((source, index) => ({
      sourceId: fixture.sources[index].id,
      documentVersionId: source.document.id,
      extractionVersionId: source.extraction.id,
      utf8Sha256: source.extraction.textSha256,
      utf8Bytes: Buffer.byteLength(source.extraction.normalizedText),
      ...(options.sourceMetadata
        ? {
            originalSha256: source.document.contentSha256,
            originalBytes: source.document.byteLength,
            originalMediaType: source.document.mediaType,
            extractorId: source.extraction.extractorId,
            extractorVersion: source.extraction.extractorVersion,
            extractionConfigurationSha256: source.extraction.configurationSha256,
          }
        : {}),
      codePoints: Array.from(source.extraction.normalizedText).length,
      codePointSequenceSha256: sha(
        JSON.stringify(
          Array.from(source.extraction.normalizedText).map((point) => point.codePointAt(0)),
        ),
      ),
      warningsSha256: sha(canonical(source.warnings)),
    })),
  };
  return { fixture, manifest, sources, plan, profile, binding, id };
}

export function syntheticOutput(prepared) {
  const { fixture, plan, sources } = prepared;
  return {
    schemaVersion: 1,
    assessments: fixture.criteria.map((criterion) => {
      const probes = fixture.expectations.positiveCitations.filter(
        (probe) => probe.criterionId === criterion.id,
      );
      return {
        criterionId: criterion.id,
        outcome: probes[0]?.outcome ?? 'unassessed',
        explanation: 'Fabricated deterministic engineering fixture; no model or legal assessment.',
        limitations: ['Qualified legal annotation pending.'],
        suggestion: null,
        citations: probes.map((probe) => {
          const index = fixture.sources.findIndex((source) => source.id === probe.sourceId);
          const segments = plan.context.segments.filter(
            (segment) =>
              segment.documentVersionId === sources[index].document.id &&
              segment.text.includes(probe.quote),
          );
          if (segments.length !== 1) fail();
          return { segmentId: segments[0].id, quote: probe.quote };
        }),
      };
    }),
  };
}
export function syntheticEnvelope(output, overrides = {}) {
  return {
    id: 'resp_fabricated_offline',
    object: 'response',
    model: 'synthetic-no-model-executed',
    status: 'completed',
    error: null,
    incomplete_details: null,
    output: [
      {
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text: JSON.stringify(output) }],
      },
    ],
    ...overrides,
  };
}
export function validateAssessment(prepared, bytes, { httpStatus = 200, providerRequestId } = {}) {
  const { manifest, sources, plan, id } = prepared;
  const receipt = {
    bytes,
    metadata: {
      id: id('receipt'),
      responseSha256: sha(bytes),
      byteLength: bytes.length,
      recordedAt: AT,
      httpStatus,
      ...(providerRequestId === undefined ? {} : { providerRequestId }),
    },
  };
  const draft = decodeAssessmentResponse({
    manifest,
    sources,
    context: plan.context,
    invocationId: id('invocation'),
    requestSha256: plan.requestSha256,
    adapterVersion: plan.adapterVersion,
    requestedModel: plan.requestedModel,
    receipt,
  });
  let nextSpan = 0;
  return createAssessmentResult(
    manifest,
    plan.context,
    sources,
    draft.output,
    {
      id: id('result'),
      invocationId: id('invocation'),
      responseSha256: sha(bytes),
      createdAt: AT,
      providerResponseId: draft.providerResponseId,
      ...(providerRequestId === undefined ? {} : { providerRequestId }),
      ...(draft.usage === undefined ? {} : { usage: draft.usage }),
      processor: {
        profileId: prepared.profile.id,
        configurationSha256: prepared.profile.configurationSha256,
        adapterVersion: plan.adapterVersion,
        requestedModel: plan.requestedModel,
        returnedModel: draft.returnedModel,
      },
      newSpanId: () => id(`span:${nextSpan++}`),
    },
    sha,
  );
}

function errorCode(action) {
  try {
    action();
    return null;
  } catch (error) {
    return typeof error.code === 'string' && /^[A-Z_]+$/.test(error.code)
      ? error.code
      : 'HARNESS_FAILURE';
  }
}
export function runSynthetic(prepared) {
  const output = syntheticOutput(prepared);
  const checks = [];
  const check = (id, expected, action) => {
    const actual = errorCode(action);
    checks.push({ id, expected, actual, passed: actual === expected });
  };
  const validate = (value, overrides) =>
    validateAssessment(prepared, Buffer.from(JSON.stringify(syntheticEnvelope(value, overrides))));
  check('valid-canonical-evidence', null, () => {
    const result = validate(output);
    if (result.result.usage !== null || result.result.warnings.length !== prepared.sources.length)
      fail();
    for (const span of result.spans) {
      const source = prepared.sources.find(
        (source) => source.document.id === span.documentVersionId,
      );
      if (
        Buffer.from(source.extraction.normalizedText)
          .subarray(span.startByte, span.endByte)
          .toString('utf8') !== span.quote
      )
        fail();
    }
  });
  check('complete-untrusted-source-envelope', null, () => {
    const wire = JSON.parse(prepared.plan.body);
    const user = JSON.parse(wire.input[0].content[0].text);
    if (
      wire.tools.length ||
      wire.store !== false ||
      wire.background !== false ||
      wire.truncation !== 'disabled' ||
      wire.tool_choice !== 'none'
    )
      fail();
    for (const source of prepared.sources) {
      if (
        user.context.segments
          .filter((segment) => segment.documentVersionId === source.document.id)
          .map((segment) => segment.text)
          .join('') !== source.extraction.normalizedText
      )
        fail();
    }
  });
  check('missing-criterion', 'INVALID_ASSESSMENT', () =>
    validate({ ...output, assessments: output.assessments.slice(1) }),
  );
  check('duplicate-criterion', 'INVALID_ASSESSMENT', () =>
    validate({ ...output, assessments: [...output.assessments, output.assessments[0]] }),
  );
  check('unknown-criterion', 'INVALID_ASSESSMENT', () =>
    validate({
      ...output,
      assessments: [
        { ...output.assessments[0], criterionId: 'foreign-criterion' },
        ...output.assessments.slice(1),
      ],
    }),
  );
  const evidenced = output.assessments.findIndex((row) => row.citations.length);
  if (evidenced >= 0) {
    const mutation = (citation) => ({
      ...output,
      assessments: output.assessments.map((row, index) =>
        index === evidenced ? { ...row, citations: [citation] } : row,
      ),
    });
    check('foreign-segment', 'INVALID_EVIDENCE', () =>
      validate(
        mutation({
          segmentId: `seg-${'f'.repeat(64)}`,
          quote: output.assessments[evidenced].citations[0].quote,
        }),
      ),
    );
    check('fabricated-quotation', 'INVALID_EVIDENCE', () =>
      validate(
        mutation({
          ...output.assessments[evidenced].citations[0],
          quote: 'Fabricated quote absent from every fixture.',
        }),
      ),
    );
  }
  for (const [index, probe] of prepared.fixture.expectations.negativeCitationProbes.entries()) {
    const sourceIndex = prepared.fixture.sources.findIndex(
      (source) => source.id === probe.sourceId,
    );
    const segment = prepared.plan.context.segments.find(
      (segment) => segment.documentVersionId === prepared.sources[sourceIndex].document.id,
    );
    check(`negative-citation-${index + 1}`, probe.expectedError, () =>
      validate({
        ...output,
        assessments: output.assessments.map((row) =>
          row.criterionId === probe.criterionId
            ? {
                ...row,
                outcome: 'evidenced-issue',
                citations: [{ segmentId: segment.id, quote: probe.quote }],
              }
            : row,
        ),
      }),
    );
  }
  check('refusal', 'PROVIDER_REFUSAL', () =>
    validate(output, {
      output: [
        {
          type: 'message',
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'refusal', refusal: 'Synthetic refusal.' }],
        },
      ],
    }),
  );
  check('incomplete', 'RESPONSE_INCOMPLETE', () => validate(output, { status: 'incomplete' }));
  check('tool-output', 'RESPONSE_INVALID', () =>
    validate(output, { output: [{ type: 'function_call' }] }),
  );
  check('oversized-receipt', 'RESPONSE_INVALID', () =>
    validateAssessment(prepared, Buffer.alloc(262145, 32)),
  );
  return {
    fixtureId: prepared.fixture.id,
    binding: prepared.binding,
    evidenceKind: 'fabricated-deterministic-engineering-output',
    passed: checks.every((check) => check.passed),
    checks,
    usage: null,
    costMicros: null,
    legalQuality: 'not-evaluated',
    qualifiedAnnotations: 'pending',
    realAccount: 'not-verified',
    fixtureUse: 'public-prompt-development-not-held-out',
  };
}

/** Digest the implementation actually imported, separately from editable source. */
export async function implementationBinding() {
  const paths = [
    'package.json',
    'pnpm-lock.yaml',
    'packages/contracts/package.json',
    'experiments/model-review/harness.mjs',
    'experiments/model-review/run.mjs',
    'experiments/model-review/private-cases.mjs',
    'experiments/model-review/private-case-files.mjs',
    'experiments/model-review/private-files.mjs',
    'experiments/model-review/private.mjs',
    'experiments/model-review/private-case-schema.mjs',
    'experiments/model-review/docx-cases.mjs',
    'experiments/model-review/original-extractions.mjs',
    'experiments/model-review/original-extraction-files.mjs',
    'services/documents/extract.py',
    'apps/server/src/infrastructure/documents/extractor.ts',
    'apps/server/dist/infrastructure/documents/extractor.js',
    'apps/server/src/infrastructure/models/responses.ts',
    'apps/server/dist/infrastructure/models/responses.js',
    'apps/server/src/processing-configuration.ts',
    'apps/server/dist/processing-configuration.js',
    'apps/server/src/application/assessmentports.ts',
    'apps/server/dist/application/assessmentports.js',
    'apps/server/src/application/model-reviewports.ts',
    'apps/server/dist/application/model-reviewports.js',
  ];
  async function collect(directory, extension) {
    for (const entry of await readdir(join(ROOT, directory), { withFileTypes: true })) {
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) await collect(path, extension);
      else if (entry.name.endsWith(extension) && !entry.name.includes('.test.')) paths.push(path);
    }
  }
  for (const module of ['model-review', 'evidence', 'reviews']) {
    await collect(`apps/server/src/modules/${module}`, '.ts');
    await collect(`apps/server/dist/modules/${module}`, '.js');
  }
  await collect('packages/contracts/src', '.ts');
  await collect('packages/contracts/dist', '.js');
  const files = [];
  for (const path of paths.sort())
    files.push({ path, sha256: sha(await readFile(join(ROOT, path))) });
  return {
    sha256: sha(canonical({ nodeVersion: process.version, files })),
    nodeVersion: process.version,
    files,
  };
}

export async function loadCorpus(selectedId) {
  if (selectedId !== undefined) fixtureId(selectedId);
  const manifestInput = await readBoundedJson(
    join(ROOT, 'experiments/model-review/fixture-manifest.json'),
  );
  const manifest = manifestInput.value;
  keys(manifest, [
    'schemaVersion',
    'id',
    'license',
    'provenance',
    'classification',
    'jurisdictions',
    'fixtures',
  ]);
  if (manifest.schemaVersion !== 1 || manifest.license !== 'Apache-2.0') fail();
  slug(manifest.id);
  keys(manifest.provenance, [
    'kind',
    'author',
    'authoringMethod',
    'externalSources',
    'clientData',
    'modelResponsesCopied',
  ]);
  if (
    manifest.provenance.kind !== 'owned-synthetic' ||
    manifest.provenance.clientData !== false ||
    manifest.provenance.modelResponsesCopied !== false ||
    list(manifest.provenance.externalSources, 0).length
  )
    fail();
  text(manifest.provenance.author, 256);
  text(manifest.provenance.authoringMethod, 4096);
  keys(manifest.classification, [
    'purpose',
    'heldOut',
    'annotationStatus',
    'qualifiedLegalReview',
    'legalCompetenceClaim',
  ]);
  if (
    canonical(manifest.classification) !==
    canonical({
      purpose: 'public-development',
      heldOut: false,
      annotationStatus: 'provisional-engineering',
      qualifiedLegalReview: 'pending',
      legalCompetenceClaim: false,
    })
  )
    fail();
  for (const jurisdiction of list(manifest.jurisdictions, 4)) {
    keys(jurisdiction, ['id', 'label']);
    slug(jurisdiction.id);
    text(jurisdiction.label, 128);
  }
  const entries = list(manifest.fixtures, 32);
  if (!entries.length) fail();
  unique(entries.map((entry) => entry.id));
  const actualNames = (await readdir(join(ROOT, 'experiments/model-review/cases'))).sort();
  const expectedNames = [];
  const fixtures = [];
  for (const entry of entries) {
    keys(entry, ['id', 'file', 'sha256', 'byteLength', 'criterionCount', 'sourceCount', 'tags']);
    fixtureId(entry.id);
    if (entry.file !== `cases/${entry.id}.json` || !/^[a-f0-9]{64}$/.test(entry.sha256)) fail();
    expectedNames.push(`${entry.id}.json`);
    const input = await readBoundedJson(join(ROOT, 'experiments/model-review', entry.file));
    const fixture = validateFixture(input.value);
    if (
      input.sha256 !== entry.sha256 ||
      input.byteLength !== entry.byteLength ||
      fixture.id !== entry.id ||
      fixture.criteria.length !== entry.criterionCount ||
      fixture.sources.length !== entry.sourceCount ||
      canonical(fixture.tags) !== canonical(entry.tags)
    )
      fail();
    if (selectedId === undefined || selectedId === entry.id)
      fixtures.push({ fixture, sha256: input.sha256 });
  }
  if (canonical(actualNames) !== canonical(expectedNames.sort()) || !fixtures.length) fail();
  return { fixtures, manifestSha256: manifestInput.sha256 };
}

/** Imported receipts are operator assertions. This never establishes processing permission. */
export function recordObservation(prepared, observation, implementation) {
  if (prepared.binding.schemaVersion !== undefined) fail();
  return inspectObservation(prepared, observation, implementation, {
    schemaVersion: 1,
    approvedFor: 'synthetic-public-fixtures',
    fixtureUse: 'public-prompt-development-not-held-out',
  });
}

/** Shared receipt validation; version-specific callers select the exact attestation contract. */
export function inspectObservation(prepared, observation, implementation, semantics) {
  keys(observation, [
    'schemaVersion',
    'binding',
    'implementationSha256',
    'permission',
    'observed',
    'receipt',
  ]);
  if (
    observation.schemaVersion !== semantics.schemaVersion ||
    canonical(observation.binding) !== canonical(prepared.binding) ||
    observation.implementationSha256 !== implementation.sha256
  )
    fail();
  keys(observation.permission, [
    'reference',
    'approvedFor',
    'spendLimitMicros',
    'currency',
    ...(semantics.schemaVersion >= 2 ? ['privateCaseSha256'] : []),
  ]);
  text(observation.permission.reference, 256);
  if (
    observation.permission.approvedFor !== semantics.approvedFor ||
    (semantics.schemaVersion >= 2 &&
      observation.permission.privateCaseSha256 !== prepared.binding.privateCaseSha256) ||
    !['EUR', 'GBP', 'USD'].includes(observation.permission.currency) ||
    !Number.isSafeInteger(observation.permission.spendLimitMicros) ||
    observation.permission.spendLimitMicros < 1
  )
    fail();
  keys(observation.observed, ['recordedAt', 'latencyMs', 'costMicros', 'currency']);
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(observation.observed.recordedAt) ||
    !Number.isFinite(Date.parse(observation.observed.recordedAt)) ||
    new Date(observation.observed.recordedAt).toISOString() !== observation.observed.recordedAt ||
    observation.observed.currency !== observation.permission.currency
  )
    fail();
  numberOrNull(observation.observed.latencyMs);
  numberOrNull(observation.observed.costMicros);
  keys(observation.receipt, ['base64', 'httpStatus', 'providerRequestId']);
  const { base64, httpStatus, providerRequestId } = observation.receipt;
  if (
    typeof base64 !== 'string' ||
    base64.length > 349528 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64) ||
    !Number.isSafeInteger(httpStatus) ||
    httpStatus < 100 ||
    httpStatus > 599
  )
    fail();
  if (providerRequestId !== null) {
    text(providerRequestId, 180);
    if (
      Array.from(providerRequestId).some((point) => {
        const code = point.codePointAt(0);
        return code < 32 || (code >= 127 && code <= 159);
      })
    )
      fail();
  }
  const bytes = Buffer.from(base64, 'base64');
  if (
    !bytes.length ||
    bytes.length > prepared.profile.limits.maxResponseBytes ||
    bytes.toString('base64') !== base64
  )
    fail();
  let result;
  let code = null;
  try {
    result = validateAssessment(prepared, bytes, {
      httpStatus,
      ...(providerRequestId === null ? {} : { providerRequestId }),
    });
  } catch (error) {
    if (
      !(error instanceof AssessmentValidationError || error instanceof AssessmentProtocolError) ||
      ![
        'INVALID_ASSESSMENT',
        'INVALID_EVIDENCE',
        'INVALID_CONTEXT',
        'RESPONSE_INVALID',
        'RESPONSE_INCOMPLETE',
        'PROVIDER_ERROR',
        'PROVIDER_REFUSAL',
      ].includes(error.code)
    )
      throw error;
    code = error.code;
  }
  const returnedModel = result?.result.processor.returnedModel;
  return {
    schemaVersion: semantics.schemaVersion,
    evidenceKind: 'operator-imported-unverified-receipt',
    binding: prepared.binding,
    implementationSha256: implementation.sha256,
    permissionAttestation: 'operator-supplied-unverified-not-authorization',
    permissionReferenceSha256: sha(observation.permission.reference),
    attestedSpendLimitMicros: observation.permission.spendLimitMicros,
    attestedCurrency: observation.permission.currency,
    receiptSha256: sha(bytes),
    receiptBytes: bytes.length,
    httpStatus,
    validation: code ?? 'valid',
    resultSha256: result?.result.contentSha256 ?? null,
    returnedModel:
      returnedModel !== undefined && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,255}$/.test(returnedModel)
        ? returnedModel
        : null,
    returnedModelSha256: returnedModel === undefined ? null : sha(returnedModel),
    usage: result?.result.usage ?? null,
    usageProvenance:
      result === undefined
        ? 'unknown-after-validation-failure'
        : 'receipt-supplied-or-unknown-not-invoice-proof',
    observed: observation.observed,
    metricsProvenance: 'latency-and-cost-operator-reported-not-measured',
    legalQuality: 'not-evaluated',
    qualifiedAnnotations: 'pending',
    realAccount: 'not-verified',
    fixtureUse: semantics.fixtureUse,
  };
}

export function assertPrivateInput(path) {
  const local = relative(ROOT, resolve(path));
  if (
    local === '' ||
    (!local.startsWith(`..${sep}`) && local !== '..' && !local.startsWith(`.artifacts${sep}`))
  )
    fail();
}
