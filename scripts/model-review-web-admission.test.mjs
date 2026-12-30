import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { FIDELITY_DIMENSIONS } from '@open-legal-workbench/contracts';
import {
  createFidelityExport,
  createFidelityReview,
  fidelityBinding,
} from '../apps/server/dist/modules/extraction-fidelity/index.js';
import {
  ROOT,
  canonical,
  sha,
  implementationBinding,
  syntheticProfile,
  syntheticEnvelope,
} from '../experiments/model-review/harness.mjs';
import {
  ingestDocxCase,
  verifyDocxCase,
} from '../experiments/model-review/original-extraction-files.mjs';
import {
  createWebFidelityAdmission,
  validateWebFidelityAdmission,
  summarizeWebFidelityAdmission,
} from '../experiments/model-review/web-admission.mjs';
import { createWebFidelityAdmissionFromFiles } from '../experiments/model-review/web-admission-files.mjs';
import {
  preparePrivateCase,
  validatePrivateCaseInventory,
} from '../experiments/model-review/private-cases.mjs';
import { sealReferencePlan } from '../experiments/model-review/review-reference.mjs';
import {
  prepareReview,
  validatePacket,
  createReviewTemplate,
  collectReviews,
} from '../experiments/model-review/review-collection.mjs';
import { scoreCollection } from '../experiments/model-review/review-scorecard.mjs';

const PRIVATE = 'PRIVATE_WEB_ADMISSION_SYNTHETIC_NOT_CLIENT_DATA';
const QUOTE = 'Cafe\u0301 notice: 14 days.';
const AT = '2026-10-28T12:00:00.000Z';
const GUID = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const clone = (value) => JSON.parse(JSON.stringify(value));
const reseal = ({ sha256: previous, ...content }) => {
  void previous;
  return { ...content, sha256: sha(canonical(content)) };
};

// Owned synthetic package; metadata changes can preserve extracted text while changing the original.
function docx(metadata = 'first', body = `😀 ${QUOTE}`) {
  const entries = [
    [
      '[Content_Types].xml',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ],
    [
      'word/document.xml',
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${body}</w:t></w:r></w:p></w:body></w:document>`,
    ],
    ['docProps/core.xml', `<metadata>${metadata}</metadata>`],
  ];
  const local = [],
    central = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const filename = Buffer.from(name),
      bytes = Buffer.from(content),
      compressed = deflateRawSync(bytes);
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(bytes.length, 22);
    header.writeUInt16LE(filename.length, 26);
    local.push(header, filename, compressed);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(8, 10);
    directory.writeUInt32LE(crc, 16);
    directory.writeUInt32LE(compressed.length, 20);
    directory.writeUInt32LE(bytes.length, 24);
    directory.writeUInt16LE(filename.length, 28);
    directory.writeUInt32LE(offset, 42);
    central.push(directory, filename);
    offset += header.length + filename.length + compressed.length;
  }
  const directory = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

function webDocument(extraction, index = 1) {
  const id = GUID(index),
    e = extraction.extraction,
    original = extraction.original;
  return {
    id,
    matterId: GUID(90),
    filename: `${PRIVATE}.docx`,
    mediaType: original.mediaType,
    byteLength: original.byteLength,
    createdAt: AT,
    status: 'ready',
    warnings: e.warnings,
    documentVersion: {
      schemaVersion: 1,
      id,
      matterId: GUID(90),
      contentSha256: original.sha256,
      mediaType: original.mediaType,
      byteLength: original.byteLength,
      createdAt: AT,
    },
    extractionVersion: {
      schemaVersion: 1,
      id: GUID(index + 10),
      documentVersionId: id,
      documentContentSha256: original.sha256,
      normalizedText: e.normalizedText,
      textSha256: e.textSha256,
      textEncoding: 'utf-8',
      extractorId: e.extractorId,
      extractorVersion: e.extractorVersion,
      configurationSha256: e.configurationSha256,
      createdAt: AT,
    },
  };
}

function review(document, index = 1, change = () => {}) {
  const input = {
    requestId: GUID(index + 20),
    binding: fidelityBinding(document, sha),
    scope: {
      revisionState: 'insertions-included-deletions-omitted',
      revisionNotes: '',
      contentScope: PRIVATE,
    },
    review: {
      completion: 'complete',
      coverage: 'whole-source',
      application: { name: PRIVATE, version: '1' },
      revisionView: 'no-markup',
      revisionNotes: '',
      originalOpened: true,
      extractedTextRead: true,
      warningsReviewed: true,
      comparedExactOriginal: true,
      checks: FIDELITY_DIMENSIONS.map((dimension) => ({
        dimension,
        status: 'matches-for-scope',
        reason: PRIVATE,
      })),
      findings: [],
      notes: PRIVATE,
    },
    display: { limitationsAcknowledged: true },
  };
  change(input);
  return createFidelityReview(
    document,
    input,
    { id: GUID(index + 30), principalId: GUID(index + 40), createdAt: AT },
    sha,
  );
}

function exported(document, records = [review(document)]) {
  return createFidelityExport(
    { document, binding: fidelityBinding(document, sha), records },
    { principalId: GUID(80), exportedAt: AT },
    sha,
  );
}

async function fixture(run, { amendment = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'legal-web-admission-'));
  const originals = join(directory, 'originals');
  await mkdir(originals, { mode: 0o700 });
  const store = async (name, value) => {
    const path = join(directory, name);
    await writeFile(
      path,
      value instanceof Uint8Array || typeof value === 'string' ? value : JSON.stringify(value),
      { mode: 0o600 },
    );
    return path;
  };
  const sources = [];
  for (const id of amendment ? ['contract', 'amendment'] : ['contract']) {
    const bytes = docx(
      id,
      id === 'contract' ? `😀 ${QUOTE}` : 'Fictional amendment keeps 14 days.',
    );
    sources.push({
      id,
      path: await store(`${id}.docx`, bytes),
      sha256: sha(bytes),
      byteLength: bytes.length,
    });
  }
  const input = {
    schemaVersion: 1,
    kind: 'private-review-docx-input',
    id: 'web-admission-case',
    version: 'v1',
    title: PRIVATE,
    jurisdiction: 'ireland',
    provenance: {
      kind: 'owned-synthetic',
      authorityReference: PRIVATE,
      preparedBy: PRIVATE,
      offlineUseAttested: true,
    },
    classification: {
      role: 'release-evaluation',
      familyId: 'web-admission-family',
      priorExposure: 'not-exposed-attested',
      exposureNotes: PRIVATE,
    },
    sources,
    criteria: [{ id: 'notice', text: PRIVATE }],
    playbookText: PRIVATE,
  };
  try {
    const raw = JSON.stringify(input);
    const artifact = await ingestDocxCase(
      input,
      { sha256: sha(raw), byteLength: Buffer.byteLength(raw) },
      originals,
    );
    const exports = artifact.originalExtractions.map((extraction, index) =>
      exported(webDocument(extraction, index + 1)),
    );
    const verification = await verifyDocxCase(artifact, originals);
    const mapping = artifact.input.sources.map((source, index) => ({
      sourceId: source.id,
      exportSha256: exports[index].sha256,
    }));
    const decision = {
      id: 'admission-v1',
      recordedBy: PRIVATE,
      recordedAt: AT,
      authorityReference: PRIVATE,
      outcome: 'admit',
      intendedUse: artifact.input.classification.role,
      reason: PRIVATE,
      limitationsAcknowledged: true,
    };
    return await run({
      directory,
      originals,
      store,
      artifact,
      exports,
      verification,
      mapping,
      decision,
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function assertPrivate(value, ...extra) {
  const text = JSON.stringify(value);
  for (const marker of [PRIVATE, QUOTE, ...extra]) assert.equal(text.includes(marker), false);
}

const cli = (...args) =>
  spawnSync(process.execPath, ['experiments/model-review/admission.mjs', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
const reviewCli = (...args) =>
  spawnSync(process.execPath, ['experiments/model-review/review.mjs', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });

const admissionInput = ({ artifact, exports, mapping, decision, verification }) => ({
  artifact,
  exports,
  mapping,
  decision,
  verification,
});

async function fileInput(value) {
  const { store, artifact, exports, mapping, decision, originals } = value;
  return {
    casePath: await store('case.json', artifact),
    exportsPath: await store(
      'exports.json',
      await Promise.all(exports.map((item, index) => store(`export-${index}.json`, item))),
    ),
    mappingPath: await store('mapping.json', mapping),
    decisionPath: await store('decision.json', decision),
    originalsDirectory: originals,
  };
}

function cliArgs(paths, output) {
  return [
    'create',
    '--case',
    paths.casePath,
    '--exports',
    paths.exportsPath,
    '--mapping',
    paths.mappingPath,
    '--decision',
    paths.decisionPath,
    '--originals',
    paths.originalsDirectory,
    '--out',
    output,
  ];
}

async function modelReview(artifact) {
  const corpus = validatePrivateCaseInventory([{ caseId: 'docx-case', artifact }]);
  const prepared = preparePrivateCase(artifact, syntheticProfile(), corpus),
    implementation = await implementationBinding();
  const segment = prepared.plan.context.segments.find((item) => item.text.includes(QUOTE));
  assert.ok(segment);
  const observation = {
    schemaVersion: 3,
    binding: clone(prepared.binding),
    implementationSha256: implementation.sha256,
    permission: {
      reference: PRIVATE,
      approvedFor: 'private-offline-receipt-import',
      privateCaseSha256: artifact.sha256,
      spendLimitMicros: 100,
      currency: 'EUR',
    },
    observed: { recordedAt: AT, latencyMs: null, costMicros: null, currency: 'EUR' },
    receipt: {
      base64: Buffer.from(
        JSON.stringify(
          syntheticEnvelope({
            schemaVersion: 1,
            assessments: [
              {
                criterionId: 'notice',
                outcome: 'evidenced-issue',
                explanation: PRIVATE,
                limitations: [PRIVATE],
                suggestion: null,
                citations: [{ segmentId: segment.id, quote: QUOTE }],
              },
            ],
          }),
        ),
      ).toString('base64'),
      httpStatus: 200,
      providerRequestId: null,
    },
  };
  const reference = {
    schemaVersion: 2,
    evaluationId: 'web-admission-evaluation',
    objective: PRIVATE,
    rubric: {
      version: 'web-admission-v1',
      issueCoverage: PRIVATE,
      unsupportedConclusions: PRIVATE,
      propositionSupport: PRIVATE,
      correctionTime: PRIVATE,
      completionDefinition: PRIVATE,
    },
    reviewers: ['reviewer-a', 'reviewer-b', 'adjudicator-c'].map((id) => ({
      id,
      name: PRIVATE,
      qualifications: PRIVATE,
      qualifiedForContractReview: true,
      jurisdictions: ['ireland'],
      conflicts: { declared: false, details: PRIVATE },
    })),
    references: [
      {
        caseId: 'docx-case',
        privateCaseSha256: artifact.sha256,
        version: 'v1',
        author: PRIVATE,
        reviewAttestations: ['reviewer-a', 'reviewer-b'].map((reviewerId) => ({
          reviewerId,
          approved: true,
          notes: PRIVATE,
        })),
        issues: [
          {
            id: 'notice-issue',
            criterionId: 'notice',
            applicability: 'applicable',
            materiality: 'material',
            description: PRIVATE,
            evidence: [
              {
                sourceId: 'contract',
                startByte: Buffer.byteLength('😀 '),
                endByte: Buffer.byteLength(`😀 ${QUOTE}`),
                quote: QUOTE,
              },
            ],
            exceptions: [],
            acceptableInterpretations: [],
          },
        ],
      },
    ],
    schedule: [
      {
        id: 'completed',
        caseId: 'docx-case',
        comparatorId: 'fabricated-model',
        reviewerIds: ['reviewer-a', 'reviewer-b'],
        adjudicatorId: 'adjudicator-c',
      },
    ],
  };
  const prepareds = { 'docx-case': prepared };
  return {
    plan: sealReferencePlan(reference, prepareds, implementation),
    observations: [{ scheduleId: 'completed', observation, propositions: [] }],
    prepareds,
    implementation,
  };
}

test('web admission does not reinterpret earlier E2 packet versions or admit their cases implicitly', async () =>
  fixture(async ({ artifact }) => {
    const { plan, observations, prepareds, implementation } = await modelReview(artifact);
    const old = prepareReview(plan, observations, prepareds, implementation);
    const sidecar = prepareReview(plan, observations, prepareds, implementation, []);
    assert.equal(old.schemaVersion, 1);
    assert.equal(sidecar.schemaVersion, 2);
    assert.deepEqual(sidecar.extractionFidelity, []);
    for (const packet of [old, sidecar]) {
      assert.equal(validatePacket(packet), packet);
      assert.equal(Object.hasOwn(packet, 'webAdmissions'), false);
      assert.equal(Object.hasOwn(packet, 'webAdmission'), false);
      assert.equal(collectReviews(packet).packet.sha256, packet.sha256);
      const score = scoreCollection(collectReviews(packet));
      assert.equal(score.privateCaseDeclarations.humanExtractionFidelity, 'not-assessed');
    }
  }));

test('an explicit admission binds both source roles, exact web versions, complete histories and the sealed private case', async () =>
  fixture(
    async (value) => {
      const input = admissionInput(value),
        admission = createWebFidelityAdmission(input);
      assert.equal(validateWebFidelityAdmission(admission, value.artifact), admission);
      assert.deepEqual(admission.privateCase, value.artifact);
      assert.deepEqual(admission.exports, value.exports);
      assert.deepEqual(admission.mapping, value.mapping);
      assert.deepEqual(admission.verification, value.verification);
      assert.equal(admission.caseContextSha256, sha(canonical(value.artifact.input)));
      assert.equal(admission.semantics.processorPermission, 'not-granted');
      assert.equal(admission.semantics.legalAcceptance, 'not-assessed');
      assert.deepEqual(
        createWebFidelityAdmission({
          ...input,
          exports: [...input.exports].reverse(),
          mapping: [...input.mapping].reverse(),
        }),
        admission,
      );
      input.decision.reason = 'A later operator edit cannot mutate the sealed decision.';
      assert.equal(admission.decision.reason, PRIVATE);
      const summary = summarizeWebFidelityAdmission(admission);
      assert.equal(summary.sourceCount, 2);
      assert.equal(summary.recordCount, 2);
      assert.equal(summary.statuses['scope-reviewed-no-discrepancy'], 2);
      assert.equal(summary.outcome, 'admit');
      assertPrivate(
        summary,
        value.exports[0].document.filename,
        value.exports[0].records[0].createdBy,
      );
    },
    { amendment: true },
  ));

test('matching extracted text cannot substitute another DOCX, parser, extraction or warning set', async () =>
  fixture(async (value) => {
    const original = value.exports[0].document;
    for (const mutate of [
      (document) => {
        const digest = sha(docx('different-metadata'));
        document.documentVersion.contentSha256 = digest;
        document.extractionVersion.documentContentSha256 = digest;
      },
      (document) => {
        document.byteLength++;
        document.documentVersion.byteLength++;
      },
      (document) => {
        document.extractionVersion.normalizedText += ' changed';
        document.extractionVersion.textSha256 = sha(document.extractionVersion.normalizedText);
      },
      (document) => {
        document.extractionVersion.normalizedText =
          document.extractionVersion.normalizedText.normalize('NFC');
        document.extractionVersion.textSha256 = sha(document.extractionVersion.normalizedText);
      },
      (document) => {
        document.extractionVersion.extractorId = 'another-extractor';
      },
      (document) => {
        document.extractionVersion.extractorVersion = 'another-version';
      },
      (document) => {
        document.extractionVersion.configurationSha256 = 'b'.repeat(64);
      },
      (document) => {
        document.warnings = ['COMMENTS_OMITTED'];
      },
    ]) {
      const document = clone(original);
      mutate(document);
      const changed = exported(document);
      assert.throws(() =>
        createWebFidelityAdmission({
          ...admissionInput(value),
          exports: [changed],
          mapping: [{ sourceId: 'contract', exportSha256: changed.sha256 }],
        }),
      );
    }
    const altered = clone(value.exports[0]);
    altered.binding.extractionVersionId = GUID(999);
    assert.throws(() =>
      createWebFidelityAdmission({ ...admissionInput(value), exports: [reseal(altered)] }),
    );
  }));

test('source-role mapping is complete, unique and confined to a single web matter', async () =>
  fixture(
    async (value) => {
      const input = admissionInput(value);
      for (const mapping of [
        input.mapping.slice(0, 1),
        [...input.mapping, { sourceId: 'contract', exportSha256: input.exports[0].sha256 }],
        input.mapping.map((item) => ({ ...item, sourceId: 'contract' })),
        input.mapping.map((item) => ({ ...item, exportSha256: input.exports[0].sha256 })),
        input.mapping.map((item) => ({
          ...item,
          sourceId: item.sourceId === 'contract' ? 'amendment' : 'contract',
        })),
        [{ sourceId: 'contract', exportSha256: 'c'.repeat(64) }, input.mapping[1]],
        [{ ...input.mapping[0], selectedRecordIds: [] }, input.mapping[1]],
      ])
        assert.throws(() => createWebFidelityAdmission({ ...input, mapping }));
      for (const document of [
        (() => {
          const d = clone(input.exports[1].document);
          d.matterId = GUID(91);
          d.documentVersion.matterId = d.matterId;
          return d;
        })(),
        (() => {
          const d = clone(input.exports[1].document);
          d.id = input.exports[0].document.id;
          d.documentVersion.id = d.id;
          d.extractionVersion.documentVersionId = d.id;
          return d;
        })(),
        (() => {
          const d = clone(input.exports[1].document);
          d.extractionVersion.id = input.exports[0].binding.extractionVersionId;
          return d;
        })(),
      ]) {
        const changed = exported(document);
        assert.throws(() =>
          createWebFidelityAdmission({
            ...input,
            exports: [input.exports[0], changed],
            mapping: [input.mapping[0], { sourceId: 'amendment', exportSha256: changed.sha256 }],
          }),
        );
      }
    },
    { amendment: true },
  ));

test('admission retains partial, sampled, excluded and discrepant observations without selecting an authoritative opinion', async () =>
  fixture(async (value) => {
    const document = value.exports[0].document;
    const records = [
      review(document, 1, ({ review }) => {
        review.completion = 'partial';
        review.coverage = 'unknown';
        review.checks.slice(1).forEach((check) => {
          check.status = 'not-assessed';
          check.reason = '';
        });
      }),
      review(document, 2, ({ review }) => {
        review.coverage = 'sample';
      }),
      review(document, 3, ({ review }) => {
        review.checks[1].status = 'outside-scope';
      }),
      review(document, 4, ({ review }) => {
        review.checks[0].status = 'discrepancy';
        review.findings = [
          {
            id: GUID(70),
            dimension: 'body-and-unicode',
            severity: 'material',
            originalLocator: PRIVATE,
            description: PRIVATE,
            extractionEvidence: {
              startByte: Buffer.byteLength('😀 '),
              endByte: Buffer.byteLength(`😀 ${QUOTE}`),
              quote: QUOTE,
            },
          },
        ];
      }),
      review(document, 5),
    ];
    const full = exported(document, records);
    const admission = createWebFidelityAdmission({
      ...admissionInput(value),
      exports: [full],
      mapping: [{ sourceId: 'contract', exportSha256: full.sha256 }],
    });
    assert.deepEqual(admission.exports[0].records, records);
    const summary = summarizeWebFidelityAdmission(admission);
    assert.equal(summary.recordCount, 5);
    for (const status of [
      'partial',
      'sample-reviewed-no-discrepancy',
      'scope-reviewed-with-exclusions',
      'discrepancies-recorded',
      'scope-reviewed-no-discrepancy',
    ])
      assert.equal(summary.statuses[status], 1);
    assertPrivate(summary);
    const changed = clone(admission);
    changed.exports[0].records[3].review.findings[0].extractionEvidence.startByte++;
    changed.exports[0] = reseal(changed.exports[0]);
    changed.mapping[0].exportSha256 = changed.exports[0].sha256;
    assert.throws(() => validateWebFidelityAdmission(reseal(changed)));
  }));

test('a positive decision requires an actual scoped comparison, while defer and reject remain explicit separate records', async () =>
  fixture(async (value) => {
    const document = value.exports[0].document;
    const untouched = review(document, 1, ({ review }) => {
      review.completion = 'not-started';
      review.coverage = 'unknown';
      for (const name of [
        'originalOpened',
        'extractedTextRead',
        'warningsReviewed',
        'comparedExactOriginal',
      ])
        review[name] = false;
      review.checks.forEach((check) => {
        check.status = 'not-assessed';
        check.reason = '';
      });
    });
    const noComparison = review(document, 1, ({ review }) => {
      review.completion = 'partial';
      review.comparedExactOriginal = false;
    });
    for (const records of [[], [untouched], [noComparison]]) {
      const source = exported(document, records);
      const input = {
        ...admissionInput(value),
        exports: [source],
        mapping: [{ sourceId: 'contract', exportSha256: source.sha256 }],
      };
      assert.throws(() => createWebFidelityAdmission(input));
      for (const outcome of ['defer', 'reject']) {
        const admission = createWebFidelityAdmission({
          ...input,
          decision: { ...input.decision, outcome },
        });
        assert.equal(validateWebFidelityAdmission(admission).decision.outcome, outcome);
      }
    }
    for (const mutate of [
      (decision) => {
        decision.outcome = 'approved';
      },
      (decision) => {
        decision.intendedUse = 'development';
      },
      (decision) => {
        decision.limitationsAcknowledged = false;
      },
      (decision) => {
        decision.reason = ' ';
      },
      (decision) => {
        decision.authorityReference = '';
      },
      (decision) => {
        decision.recordedAt = '2026-02-30T12:00:00.000Z';
      },
      (decision) => {
        decision.selectedRecordIds = [];
      },
    ]) {
      const decision = clone(value.decision);
      mutate(decision);
      assert.throws(() => createWebFidelityAdmission({ ...admissionInput(value), decision }));
    }
  }));

test('historical validation rejects stale case context and changed verification but does not claim a current rerun', async () =>
  fixture(async (value) => {
    const admission = createWebFidelityAdmission(admissionInput(value));
    for (const mutate of [
      (artifact) => {
        artifact.input.criteria[0].text += ' changed';
      },
      (artifact) => {
        artifact.input.playbookText += ' changed';
      },
      (artifact) => {
        artifact.input.provenance.authorityReference += ' changed';
      },
      (artifact) => {
        artifact.input.classification.familyId = 'another-family';
      },
      (artifact) => {
        artifact.input.classification.role = 'development';
      },
      (artifact) => {
        artifact.input.version = 'v2';
      },
    ]) {
      const artifact = clone(value.artifact);
      mutate(artifact);
      assert.throws(() => validateWebFidelityAdmission(admission, reseal(artifact)));
      const changed = clone(admission);
      changed.privateCase = reseal(artifact);
      assert.throws(() => validateWebFidelityAdmission(reseal(changed)));
    }
    for (const mutate of [
      (verification) => {
        verification.privateCaseSha256 = 'c'.repeat(64);
      },
      (verification) => {
        verification.implementationSha256 = 'c'.repeat(64);
      },
      (verification) => {
        verification.verificationReceipts = [];
      },
      (verification) => {
        verification.humanFidelity = 'verified';
      },
    ]) {
      const verification = clone(value.verification);
      mutate(verification);
      assert.throws(() =>
        createWebFidelityAdmission({
          ...admissionInput(value),
          verification: reseal(verification),
        }),
      );
    }
    await rm(value.originals, { recursive: true });
    assert.equal(validateWebFidelityAdmission(admission), admission);
    assert.equal(
      admission.semantics.mechanicalVerification,
      'reproduction-recorded-at-creation-not-a-current-rerun',
    );
  }));

test('the private file and CLI path reproduces actual original bytes and emits only bounded private artifacts', async () =>
  fixture(async (value) => {
    const paths = await fileInput(value);
    const actual = await createWebFidelityAdmissionFromFiles(paths);
    assert.deepEqual(actual, createWebFidelityAdmission(admissionInput(value)));
    const output = join(value.directory, 'admission.json');
    const created = cli(...cliArgs(paths, output));
    assert.equal(created.status, 0, created.stderr);
    assertPrivate(created.stdout, value.directory);
    assert.equal((await stat(output)).mode & 0o077, 0);
    assert.deepEqual(JSON.parse(await readFile(output, 'utf8')), actual);
    const summaryPath = join(value.directory, 'summary.json');
    const summary = cli('summary', '--admission', output, '--out', summaryPath);
    assert.equal(summary.status, 0, summary.stderr);
    assertPrivate(summary.stdout, value.directory);
    assertPrivate(JSON.parse(await readFile(summaryPath, 'utf8')), value.directory);
    assert.equal((await stat(summaryPath)).mode & 0o077, 0);
    const duplicate = cli(...cliArgs(paths, output));
    assert.equal(duplicate.status, 1);
    assertPrivate(duplicate.stderr, value.directory);
    assert.equal((await stat(output)).mode & 0o077, 0);
    const originalPath = join(
      value.originals,
      `${value.artifact.originalExtractions[0].original.sha256}.docx`,
    );
    await writeFile(originalPath, docx('changed-retained-original'), { mode: 0o600 });
    await assert.rejects(createWebFidelityAdmissionFromFiles(paths));
    const changed = cli(...cliArgs(paths, join(value.directory, 'changed.json')));
    assert.equal(changed.status, 1);
    assertPrivate(changed.stderr, value.directory);
    assert.equal(validateWebFidelityAdmission(actual), actual);
    await rm(originalPath);
    await assert.rejects(createWebFidelityAdmissionFromFiles(paths));
  }));

test('private admission files reject links, broadly accessible directories, malformed flags and writable-output replacement', async () =>
  fixture(async (value) => {
    const paths = await fileInput(value);
    const link = join(value.directory, 'case-link.json');
    await symlink(paths.casePath, link);
    await assert.rejects(createWebFidelityAdmissionFromFiles({ ...paths, casePath: link }));
    await chmod(value.directory, 0o755);
    await assert.rejects(createWebFidelityAdmissionFromFiles(paths));
    await chmod(value.directory, 0o700);
    for (const args of [
      ['create'],
      [
        ...cliArgs(paths, join(value.directory, 'duplicate.json')),
        '--out',
        join(value.directory, 'second.json'),
      ],
      [...cliArgs(paths, join(value.directory, 'unknown.json')), '--send', 'provider'],
    ]) {
      const result = cli(...args);
      assert.equal(result.status, 1);
      assertPrivate(result.stderr, value.directory);
    }
    const target = await value.store('target.json', 'preserve-me');
    const outputLink = join(value.directory, 'output-link.json');
    await symlink(target, outputLink);
    assert.equal(cli(...cliArgs(paths, outputLink)).status, 1);
    assert.equal(await readFile(target, 'utf8'), 'preserve-me');
  }));

test('admitted exact cases flow through E2 preparation, frozen reviewer material, collection and privacy-safe scorecards', async () =>
  fixture(async (value) => {
    const admission = createWebFidelityAdmission(admissionInput(value));
    const { plan, observations, prepareds, implementation } = await modelReview(value.artifact);
    const legacy = prepareReview(plan, observations, prepareds, implementation);
    const packet = prepareReview(plan, observations, prepareds, implementation, undefined, [
      { caseId: 'docx-case', admission },
    ]);
    assert.equal(packet.schemaVersion, 3);
    assert.equal(validatePacket(packet), packet);
    assert.deepEqual(packet.webAdmissions, [{ caseId: 'docx-case', admission }]);
    const sheet = createReviewTemplate(packet, 'reviewer-a');
    assert.deepEqual(sheet.cases[0].material.webFidelityAdmission.admission, admission);
    assert.deepEqual(
      sheet.cases[0].material.webFidelityAdmission.summary,
      summarizeWebFidelityAdmission(admission),
    );
    const collection = collectReviews(packet);
    assert.equal(collection.packet.webAdmissions[0].admission.sha256, admission.sha256);
    const scored = scoreCollection(collection),
      oldScore = scoreCollection(collectReviews(legacy));
    assert.ok(JSON.stringify(scored).includes(admission.sha256));
    assertPrivate(scored, value.directory);
    assert.deepEqual(scored.comparators, oldScore.comparators);
    for (const entries of [
      [],
      [{ caseId: 'another-case', admission }],
      [
        { caseId: 'docx-case', admission },
        { caseId: 'docx-case', admission },
      ],
    ])
      assert.throws(() =>
        prepareReview(plan, observations, prepareds, implementation, undefined, entries),
      );
    for (const outcome of ['defer', 'reject']) {
      const nonadmitted = createWebFidelityAdmission({
        ...admissionInput(value),
        decision: { ...value.decision, outcome },
      });
      assert.throws(() =>
        prepareReview(plan, observations, prepareds, implementation, undefined, [
          { caseId: 'docx-case', admission: nonadmitted },
        ]),
      );
    }
    const tampered = clone(packet);
    tampered.webAdmissions[0].admission.decision.intendedUse = 'development';
    tampered.webAdmissions[0].admission = reseal(tampered.webAdmissions[0].admission);
    assert.throws(() => validatePacket(reseal(tampered)));
    await rm(value.originals, { recursive: true });
    assert.equal(validatePacket(packet), packet);
    assert.equal(collectReviews(packet).packet.sha256, packet.sha256);
  }));

test('the E2 CLI consumes explicit admissions through packet, reviewer sheet, collection and score export', async () =>
  fixture(async (value) => {
    const paths = await fileInput(value);
    const admissionPath = join(value.directory, 'admission.json');
    assert.equal(cli(...cliArgs(paths, admissionPath)).status, 0);
    const { plan, observations } = await modelReview(value.artifact);
    const planPath = await value.store('sealed-plan.json', plan);
    const caseMap = await value.store('cases.json', { 'docx-case': paths.casePath });
    const receipt = await value.store('observation.json', observations[0].observation);
    const observationMap = await value.store('observations.json', {
      entries: [{ scheduleId: 'completed', observationFile: receipt, propositions: [] }],
    });
    const admissions = await value.store('admissions.json', { 'docx-case': admissionPath });
    const packetPath = join(value.directory, 'packet.json');
    const packetResult = reviewCli(
      'packet',
      '--plan',
      planPath,
      '--observations',
      observationMap,
      '--cases',
      caseMap,
      '--originals',
      value.originals,
      '--admissions',
      admissions,
      '--out',
      packetPath,
    );
    assert.equal(packetResult.status, 0, packetResult.stderr);
    assertPrivate(packetResult.stdout, value.directory);
    const packet = JSON.parse(await readFile(packetPath, 'utf8'));
    assert.equal(packet.schemaVersion, 3);
    assert.equal(
      packet.webAdmissions[0].admission.sha256,
      JSON.parse(await readFile(admissionPath, 'utf8')).sha256,
    );
    const sheets = [];
    for (const reviewer of ['reviewer-a', 'reviewer-b']) {
      const path = join(value.directory, `${reviewer}.json`);
      const result = reviewCli(
        'sheet',
        '--packet',
        packetPath,
        '--reviewer',
        reviewer,
        '--out',
        path,
      );
      assert.equal(result.status, 0, result.stderr);
      const sheet = JSON.parse(await readFile(path, 'utf8'));
      assert.deepEqual(
        sheet.cases[0].material.webFidelityAdmission.admission,
        packet.webAdmissions[0].admission,
      );
      for (const row of sheet.cases) {
        Object.assign(row.review, {
          status: 'rated',
          independenceAttested: true,
          priorInvolvement: false,
          wholeOutputReviewed: true,
          referenceAccepted: true,
          propositionInventoryComplete: true,
          falsePositiveIssues: 0,
          incorrectConfidentNonissues: 0,
          notes: PRIVATE,
        });
        for (const issue of row.review.issues)
          Object.assign(issue, {
            label: 'covered',
            reason: PRIVATE,
            evidence: row.material.reference.issues[0].evidence,
          });
        for (const conclusion of row.review.conclusions)
          Object.assign(conclusion, {
            label: 'supported',
            reason: PRIVATE,
            evidence: row.material.reference.issues[0].evidence,
          });
      }
      const filled = await value.store(`${reviewer}-filled.json`, sheet);
      sheets.push(filled);
    }
    const ratings = await value.store('ratings.json', { files: sheets });
    const collectionPath = join(value.directory, 'collection.json');
    const collected = reviewCli(
      'collect',
      '--packet',
      packetPath,
      '--ratings',
      ratings,
      '--out',
      collectionPath,
    );
    assert.equal(collected.status, 0, collected.stderr);
    assertPrivate(collected.stdout, value.directory);
    const collection = JSON.parse(await readFile(collectionPath, 'utf8'));
    assert.equal(collection.ratings.length, 2);
    const scorePath = join(value.directory, 'scorecard.json');
    const scored = reviewCli('score', '--collection', collectionPath, '--out', scorePath);
    assert.equal(scored.status, 0, scored.stderr);
    assertPrivate(scored.stdout, value.directory);
    const scorecard = JSON.parse(await readFile(scorePath, 'utf8'));
    assertPrivate(scorecard, value.directory);
    for (const path of [
      'apps/server/src/modules/extraction-fidelity/index.ts',
      'apps/server/src/modules/extraction-fidelity/domain.ts',
      'apps/server/dist/modules/extraction-fidelity/index.js',
      'apps/server/dist/modules/extraction-fidelity/domain.js',
    ])
      assert.equal(
        scorecard.tooling.files.find((file) => file.path === path)?.sha256,
        sha(await readFile(join(ROOT, path))),
      );
    assert.equal(scorecard.scorecard.webFidelityAdmissions.cases[0].summary.outcome, 'admit');
    assert.equal(scorecard.scorecard.webFidelityAdmissions.cases[0].summary.recordCount, 1);
    assert.equal((await stat(scorePath)).mode & 0o077, 0);
    const rejectionPath = await value.store(
      'rejected.json',
      createWebFidelityAdmission({
        ...admissionInput(value),
        decision: { ...value.decision, outcome: 'reject' },
      }),
    );
    const rejectedMap = await value.store('rejected-map.json', { 'docx-case': rejectionPath });
    const rejected = reviewCli(
      'packet',
      '--plan',
      planPath,
      '--observations',
      observationMap,
      '--cases',
      caseMap,
      '--originals',
      value.originals,
      '--admissions',
      rejectedMap,
      '--out',
      join(value.directory, 'rejected-packet.json'),
    );
    assert.equal(rejected.status, 1);
    assertPrivate(rejected.stderr, value.directory);
  }));

test('an oversized combined admission rejects rather than truncating individually valid source histories', async () =>
  fixture(
    async (value) => {
      const exports = value.exports.map((item) =>
        exported(
          item.document,
          Array.from({ length: 45 }, (_, index) =>
            review(item.document, index + 1, ({ review }) => {
              review.notes = 'x'.repeat(12000);
            }),
          ),
        ),
      );
      for (const item of exports) assert.ok(Buffer.byteLength(canonical(item)) < 1_048_576);
      assert.ok(
        exports.reduce((sum, item) => sum + Buffer.byteLength(canonical(item)), 0) > 1_048_576,
      );
      const mapping = value.mapping.map((item, index) => ({
        ...item,
        exportSha256: exports[index].sha256,
      }));
      assert.throws(() =>
        createWebFidelityAdmission({ ...admissionInput(value), exports, mapping }),
      );
      assert.deepEqual(
        exports.map((item) => item.records.length),
        [45, 45],
      );
    },
    { amendment: true },
  ));
