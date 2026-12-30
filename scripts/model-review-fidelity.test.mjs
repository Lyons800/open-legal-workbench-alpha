import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import {
  ROOT,
  canonical,
  sha,
  implementationBinding,
  syntheticProfile,
  syntheticEnvelope,
} from '../experiments/model-review/harness.mjs';
import { ingestDocxCase } from '../experiments/model-review/original-extraction-files.mjs';
import {
  createFidelityPacket,
  validateFidelityPacket,
  createFidelityReviewTemplate,
  collectFidelityReview,
  validateFidelityReview,
  summarizeFidelityReviews,
} from '../experiments/model-review/extraction-fidelity.mjs';
import {
  createFidelityBundle,
  readFidelityBundle,
  collectFidelityBundle,
} from '../experiments/model-review/fidelity-files.mjs';

import {
  preparePrivateCase,
  validatePrivateCaseInventory,
} from '../experiments/model-review/private-cases.mjs';
import { sealReferencePlan } from '../experiments/model-review/review-reference.mjs';
import {
  prepareReview,
  createReviewTemplate,
  collectReviews,
  validatePacket,
} from '../experiments/model-review/review-collection.mjs';
import { scoreCollection } from '../experiments/model-review/review-scorecard.mjs';

const PRIVATE = 'PRIVATE_FIDELITY_SYNTHETIC_NOT_CLIENT_DATA';
const QUOTE = 'Cafe\u0301 notice: 14 days.';
const clone = (value) => JSON.parse(JSON.stringify(value));
const reseal = ({ sha256: previous, ...content }) => {
  void previous;
  return { ...content, sha256: sha(canonical(content)) };
};

// A minimal owned package exercises actual DOCX parsing without a binary corpus fixture.
function docx(metadata = 'first') {
  const entries = [
    [
      '[Content_Types].xml',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ],
    [
      'word/document.xml',
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>😀 ${QUOTE}</w:t></w:r><w:ins><w:r><w:t> inserted</w:t></w:r></w:ins><w:del><w:r><w:delText>deleted</w:delText></w:r></w:del></w:p></w:body></w:document>`,
    ],
    ['word/header1.xml', `<header>${PRIVATE}</header>`],
    ['docProps/core.xml', `<metadata>${metadata}</metadata>`],
  ];
  const local = [],
    directory = [];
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
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(bytes.length, 24);
    central.writeUInt16LE(filename.length, 28);
    central.writeUInt32LE(offset, 42);
    directory.push(central, filename);
    offset += header.length + filename.length + compressed.length;
  }
  const directoryBytes = Buffer.concat(directory),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directoryBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directoryBytes, end]);
}

const assignment = (id = 'reviewer-a') => ({
  reviewer: { id, name: PRIVATE, experience: PRIVATE },
  scope: {
    id: 'incorporated-changes-body-only',
    revisionState: 'insertions-included-deletions-omitted',
    revisionNotes: PRIVATE,
    contentScope: PRIVATE,
  },
});

async function fixture(run) {
  const directory = await mkdtemp(join(tmpdir(), 'legal-fidelity-'));
  const originals = join(directory, 'originals');
  await mkdir(originals, { mode: 0o700 });
  const store = async (name, value) => {
    const path = join(directory, name);
    await writeFile(
      path,
      typeof value === 'object' && !(value instanceof Uint8Array) ? JSON.stringify(value) : value,
      { mode: 0o600 },
    );
    return path;
  };
  const ingest = async (bytes = docx()) => {
    const path = await store('input.docx', bytes);
    const input = {
      schemaVersion: 1,
      kind: 'private-review-docx-input',
      id: 'fidelity-synthetic',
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
        familyId: 'fidelity-family',
        priorExposure: 'not-exposed-attested',
        exposureNotes: PRIVATE,
      },
      sources: [{ id: 'contract', path, sha256: sha(bytes), byteLength: bytes.length }],
      criteria: [{ id: 'notice', text: `Inspect the fictional notice. ${PRIVATE}` }],
      playbookText: PRIVATE,
    };
    const raw = JSON.stringify(input);
    return ingestDocxCase(
      input,
      { sha256: sha(raw), byteLength: Buffer.byteLength(raw) },
      originals,
    );
  };
  try {
    return await run({ directory, originals, store, ingest });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function assertPrivate(value, ...extras) {
  const exported = JSON.stringify(value);
  for (const marker of [PRIVATE, QUOTE, '"reviewer-a"', ...extras])
    assert.equal(exported.includes(marker), false, `private marker omitted: ${marker}`);
}

function run(...args) {
  return spawnSync(process.execPath, ['experiments/model-review/fidelity.mjs', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
}

test('fidelity packets freeze the private DOCX case, extracted Unicode, warnings and declared comparison scope', async () =>
  fixture(async ({ ingest }) => {
    const artifact = await ingest();
    const packet = createFidelityPacket(artifact, assignment());
    assert.equal(validateFidelityPacket(packet), packet);
    const frozen = JSON.stringify(packet);
    for (const expected of [
      artifact.sha256,
      artifact.originalExtractions[0].original.sha256,
      QUOTE,
      'TRACKED_CHANGES_PRESENT_INSERTIONS_INCLUDED_DELETIONS_OMITTED',
      'HEADERS_AND_FOOTERS_OMITTED',
      'insertions-included-deletions-omitted',
    ])
      assert.ok(frozen.includes(expected), expected);
    assert.notEqual(createFidelityPacket(artifact, assignment('reviewer-b')).sha256, packet.sha256);
    const changedScope = assignment();
    changedScope.scope.revisionState = 'unknown';
    assert.notEqual(createFidelityPacket(artifact, changedScope).sha256, packet.sha256);
    for (const mutate of [
      (value) => {
        value.input.sources[0].normalizedText += ' silently changed';
      },
      (value) => {
        value.input.sources[0].extractionWarnings = [];
      },
      (value) => {
        value.originalExtractions[0].original.sha256 = 'b'.repeat(64);
      },
    ]) {
      const changed = clone(artifact);
      mutate(changed);
      assert.throws(() => createFidelityPacket(reseal(changed), assignment()));
    }
  }));

test('review bundles contain exact original and UTF-8 text as separate private immutable materials', async () =>
  fixture(async ({ ingest, originals, directory }) => {
    const artifact = await ingest(),
      bundle = join(directory, 'review-bundle');
    await createFidelityBundle(artifact, assignment(), originals, bundle);
    const packet = await readFidelityBundle(bundle);
    assert.equal(validateFidelityPacket(packet), packet);
    assert.deepEqual(await readFile(join(bundle, 'contract.docx')), docx());
    assert.equal(
      await readFile(join(bundle, 'contract.txt'), 'utf8'),
      artifact.input.sources[0].normalizedText,
    );
    assert.deepEqual(
      JSON.parse(await readFile(join(bundle, 'contract.warnings.json'), 'utf8')),
      artifact.input.sources[0].extractionWarnings,
    );
    assert.equal((await stat(bundle)).mode & 0o777, 0o700);
    for (const name of [
      'packet.json',
      'review.json',
      'README.txt',
      'contract.docx',
      'contract.txt',
      'contract.warnings.json',
    ])
      assert.equal((await stat(join(bundle, name))).mode & 0o777, 0o600, name);
    await assert.rejects(createFidelityBundle(artifact, assignment(), originals, bundle));
    assert.deepEqual(await readFile(join(bundle, 'contract.docx')), docx());
  }));

test('bundle reads reject changed original bytes, Unicode text, warning inventories, file links and permissive modes', async () =>
  fixture(async ({ ingest, originals, directory, store }) => {
    const artifact = await ingest();
    for (const name of ['contract.docx', 'contract.txt', 'contract.warnings.json']) {
      const bundle = join(directory, name.replaceAll('.', '-') + '-changed');
      await createFidelityBundle(artifact, assignment(), originals, bundle);
      await writeFile(
        join(bundle, name),
        name.endsWith('.docx') ? docx('changed-metadata') : `${PRIVATE} changed`,
      );
      await assert.rejects(readFidelityBundle(bundle), `tampered ${name}`);
    }
    const linked = join(directory, 'linked-bundle');
    await createFidelityBundle(artifact, assignment(), originals, linked);
    const external = await store('external.txt', artifact.input.sources[0].normalizedText);
    await rm(join(linked, 'contract.txt'));
    await symlink(external, join(linked, 'contract.txt'));
    await assert.rejects(readFidelityBundle(linked));
    const exposed = join(directory, 'exposed-bundle');
    await createFidelityBundle(artifact, assignment(), originals, exposed);
    await chmod(join(exposed, 'contract.docx'), 0o644);
    await assert.rejects(readFidelityBundle(exposed));
    await chmod(join(exposed, 'contract.docx'), 0o600);
    await chmod(exposed, 0o755);
    await assert.rejects(readFidelityBundle(exposed));
    const missing = join(directory, 'missing-original');
    await rm(join(originals, `${artifact.originalExtractions[0].original.sha256}.docx`));
    await assert.rejects(createFidelityBundle(artifact, assignment(), originals, missing));
    await assert.rejects(stat(missing));
  }));

function completedSheet(packet, coverage = 'whole-source') {
  const sheet = createFidelityReviewTemplate(packet);
  for (const { review } of sheet.sources) {
    Object.assign(review, {
      completion: 'complete',
      coverage,
      application: { name: 'Synthetic manual review application', version: '1.0' },
      revisionView: 'no-markup',
      revisionNotes: PRIVATE,
      originalOpened: true,
      extractedTextRead: true,
      warningsReviewed: true,
      comparedExactOriginal: true,
      notes: PRIVATE,
    });
    for (const check of review.checks)
      Object.assign(check, { status: 'matches-for-scope', reason: PRIVATE });
  }
  return sheet;
}

function discrepancy(sheet) {
  const review = sheet.sources[0].review;
  review.checks.find((item) => item.dimension === 'body-and-unicode').status = 'discrepancy';
  review.findings.push({
    id: 'notice-discrepancy',
    dimension: 'body-and-unicode',
    severity: 'material',
    originalLocator: `Fictional paragraph description. ${PRIVATE}`,
    description: PRIVATE,
    extractionEvidence: {
      startByte: Buffer.byteLength('😀 '),
      endByte: Buffer.byteLength(`😀 ${QUOTE}`),
      quote: QUOTE,
    },
  });
  return sheet;
}

test('unstarted, partial, sampled, excluded and discrepancy reviews retain distinct scoped statuses', async () =>
  fixture(async ({ ingest }) => {
    const artifact = await ingest(),
      packet = createFidelityPacket(artifact, assignment());
    const blank = createFidelityReviewTemplate(packet);
    assert.equal(collectFidelityReview(packet, blank).summary.status, 'not-reviewed');
    const partial = clone(blank);
    partial.sources[0].review.completion = 'partial';
    partial.sources[0].review.originalOpened = true;
    assert.equal(collectFidelityReview(packet, partial).summary.status, 'partial');
    const full = completedSheet(packet);
    assert.equal(
      collectFidelityReview(packet, full).summary.status,
      'scope-reviewed-no-discrepancy',
    );
    assert.equal(
      collectFidelityReview(packet, completedSheet(packet, 'sample')).summary.status,
      'sample-reviewed-no-discrepancy',
    );
    const excluded = completedSheet(packet);
    excluded.sources[0].review.checks.find(
      (item) => item.dimension === 'headers-and-footers',
    ).status = 'outside-scope';
    assert.equal(
      collectFidelityReview(packet, excluded).summary.status,
      'scope-reviewed-with-exclusions',
    );
    const rejected = collectFidelityReview(packet, discrepancy(completedSheet(packet)));
    assert.equal(rejected.summary.status, 'discrepancies-recorded');
    assert.equal(rejected.summary.sources[0].findings.material, 1);
    assert.deepEqual(rejected.sheet.sources[0].review.findings[0].extractionEvidence, {
      startByte: Buffer.byteLength('😀 '),
      endByte: Buffer.byteLength(`😀 ${QUOTE}`),
      quote: QUOTE,
    });
    assert.deepEqual(blank, createFidelityReviewTemplate(packet));
  }));

test('completion cannot hide unknown revision state, unreviewed warnings, unsupported NA or unanchored findings', async () =>
  fixture(async ({ ingest }) => {
    const artifact = await ingest(),
      packet = createFidelityPacket(artifact, assignment());
    const sheet = completedSheet(packet);
    for (const mutate of [
      (value) => {
        value.sources[0].review.originalOpened = false;
      },
      (value) => {
        value.sources[0].review.warningsReviewed = false;
      },
      (value) => {
        value.sources[0].review.comparedExactOriginal = false;
      },
      (value) => {
        value.sources[0].review.revisionView = 'unknown';
      },
      (value) => {
        value.sources[0].review.revisionView = 'original';
      },
      (value) => {
        value.sources[0].review.coverage = 'unknown';
      },
      (value) => {
        value.sources[0].review.checks[0].status = 'not-assessed';
      },
      (value) => {
        value.sources[0].review.checks.find(
          (item) => item.dimension === 'headers-and-footers',
        ).status = 'not-applicable';
      },
      (value) => {
        value.sources[0].review.checks[0].status = 'outside-scope';
      },
      (value) => {
        value.sources[0].review.checks[0].status = 'discrepancy';
      },
      (value) => {
        value.sources[0].review.checks.reverse();
      },
      (value) => {
        value.sources = [];
      },
    ]) {
      const changed = clone(sheet);
      mutate(changed);
      assert.throws(() => collectFidelityReview(packet, changed));
    }
    const unknown = assignment();
    unknown.scope.revisionState = 'unknown';
    const unknownPacket = createFidelityPacket(artifact, unknown);
    assert.throws(() => collectFidelityReview(unknownPacket, completedSheet(unknownPacket)));
    const found = discrepancy(completedSheet(packet));
    for (const mutate of [
      (value) => {
        value.sources[0].review.findings[0].extractionEvidence.startByte++;
      },
      (value) => {
        value.sources[0].review.findings[0].extractionEvidence.quote = 'wrong';
      },
      (value) => {
        value.sources[0].review.findings[0].extractionEvidence.endByte = 1000000;
      },
      (value) => {
        value.sources[0].review.findings[0].dimension = 'comments';
      },
    ]) {
      const changed = clone(found);
      mutate(changed);
      assert.throws(() => collectFidelityReview(packet, changed));
    }
    const omitted = discrepancy(completedSheet(packet));
    omitted.sources[0].review.findings[0].extractionEvidence = null;
    assert.doesNotThrow(() => collectFidelityReview(packet, omitted));
  }));

test('originals, extractor identities, case revisions and review assignments cannot be silently rebound', async () =>
  fixture(async ({ ingest }) => {
    const a = await ingest(),
      packet = createFidelityPacket(a, assignment());
    const sheet = completedSheet(packet),
      record = collectFidelityReview(packet, sheet);
    const b = await ingest(docx('metadata-only-revision'));
    assert.equal(a.input.sources[0].normalizedText, b.input.sources[0].normalizedText);
    assert.notEqual(a.sha256, b.sha256);
    assert.throws(() => validateFidelityReview(record, b));
    assert.throws(() => collectFidelityReview(createFidelityPacket(b, assignment()), sheet));
    assert.throws(() =>
      collectFidelityReview(createFidelityPacket(a, assignment('reviewer-b')), sheet),
    );
    const nextScope = assignment();
    nextScope.scope.contentScope += ' different scope';
    assert.throws(() => collectFidelityReview(createFidelityPacket(a, nextScope), sheet));
    for (const mutate of [
      (value) => {
        value.packet.sources[0].originalSha256 = 'b'.repeat(64);
        value.packet = reseal(value.packet);
      },
      (value) => {
        value.packet.sources[0].textSha256 = 'b'.repeat(64);
        value.packet = reseal(value.packet);
      },
      (value) => {
        value.packet.sources[0].warningsSha256 = 'b'.repeat(64);
        value.packet = reseal(value.packet);
      },
      (value) => {
        value.sheet.sources[0].review.notes += ' changed';
      },
      (value) => {
        value.summary.status = 'scope-reviewed-no-discrepancy';
        value.summary.sources[0].coverage = 'sample';
      },
    ]) {
      const changed = clone(record);
      mutate(changed);
      assert.throws(() => validateFidelityReview(reseal(changed)));
    }
    assert.equal(validateFidelityReview(record, a), record);
  }));

test('separate reviewer originals remain descriptive and historical summaries disclose only hashes, counts and enums', async () =>
  fixture(async ({ ingest, originals, directory }) => {
    const artifact = await ingest();
    const firstPacket = createFidelityPacket(artifact, assignment());
    const secondAssignment = assignment('reviewer-b');
    secondAssignment.scope.id = 'second-declared-scope';
    const secondPacket = createFidelityPacket(artifact, secondAssignment);
    const first = collectFidelityReview(firstPacket, completedSheet(firstPacket));
    const second = collectFidelityReview(secondPacket, discrepancy(completedSheet(secondPacket)));
    const firstBefore = clone(first),
      secondBefore = clone(second);
    await rm(originals, { recursive: true });
    assert.equal(validateFidelityReview(first, artifact), first);
    const summary = summarizeFidelityReviews([first, second], artifact);
    assert.equal(summary.records, 2);
    assert.equal(summary.scopes, 2);
    assert.equal(summary.statuses['scope-reviewed-no-discrepancy'], 1);
    assert.equal(summary.statuses['discrepancies-recorded'], 1);
    assert.equal(summary.legalAcceptance, 'not-assessed');
    assert.equal(summary.reviewerQualifications, 'not-verified');
    assertPrivate(summary, directory, 'second-declared-scope');
    assert.deepEqual(first, firstBefore);
    assert.deepEqual(second, secondBefore);
    assert.throws(() => summarizeFidelityReviews([first, first], artifact));
    assert.equal(summarizeFidelityReviews([], artifact).humanExtractionFidelity, 'not-assessed');
  }));

test('fidelity CLI exports, collects and summarizes private bundles without text disclosure or output replacement', async () =>
  fixture(async ({ ingest, originals, directory, store }) => {
    const artifact = await ingest();
    const casePath = await store('case.json', artifact),
      assignmentPath = await store('assignment.json', assignment());
    const bundle = join(directory, 'cli-bundle');
    const invoke = (...args) => {
      const result = run(...args);
      assert.equal(result.status, 0, result.stderr);
      for (const value of [result.stdout, result.stderr]) {
        for (const marker of [PRIVATE, QUOTE, directory])
          assert.equal(value.includes(marker), false);
      }
      return result;
    };
    invoke(
      'packet',
      '--case',
      casePath,
      '--assignment',
      assignmentPath,
      '--originals',
      originals,
      '--out',
      bundle,
    );
    assert.equal(
      run(
        'packet',
        '--case',
        casePath,
        '--assignment',
        assignmentPath,
        '--originals',
        originals,
        '--out',
        bundle,
      ).status,
      1,
    );
    const packet = await readFidelityBundle(bundle);
    // Editing the provided template is the documented operation, never a material rewrite.
    const filledPath = join(bundle, 'review.json');
    await writeFile(filledPath, JSON.stringify(completedSheet(packet)));
    const recordPath = join(directory, 'collected.json');
    invoke('collect', '--bundle', bundle, '--review', filledPath, '--out', recordPath);
    const record = JSON.parse(await readFile(recordPath, 'utf8'));
    assert.equal(validateFidelityReview(record, artifact), record);
    assert.equal(record.summary.status, 'scope-reviewed-no-discrepancy');
    assert.equal(
      run('collect', '--bundle', bundle, '--review', filledPath, '--out', recordPath).status,
      1,
    );
    const reviewsPath = await store('reviews.json', { files: [recordPath] }),
      summaryPath = join(directory, 'summary.json');
    await rm(originals, { recursive: true });
    invoke('summary', '--reviews', reviewsPath, '--case', casePath, '--out', summaryPath);
    const summary = JSON.parse(await readFile(summaryPath, 'utf8'));
    assert.equal(summary.summary.records, 1);
    assertPrivate(summary, directory);
    assert.equal((await stat(recordPath)).mode & 0o777, 0o600);
    assert.equal((await stat(summaryPath)).mode & 0o777, 0o600);
    const malformed = await store('malformed.json', `{"private":"${PRIVATE}",`);
    const failed = run(
      'summary',
      '--reviews',
      malformed,
      '--case',
      casePath,
      '--out',
      join(directory, 'bad.json'),
    );
    assert.equal(failed.status, 1);
    for (const value of [failed.stdout, failed.stderr])
      assert.equal(value.includes(PRIVATE), false);
    const linkedRecord = join(directory, 'linked-record.json');
    await symlink(recordPath, linkedRecord);
    const badManifest = await store('linked-manifest.json', { files: [linkedRecord] });
    assert.equal(
      run(
        'summary',
        '--reviews',
        badManifest,
        '--case',
        casePath,
        '--out',
        join(directory, 'linked-summary.json'),
      ).status,
      1,
    );
    await writeFile(join(bundle, 'contract.docx'), docx('post-review-original-change'));
    await assert.rejects(collectFidelityBundle(bundle, completedSheet(packet)));
    assert.equal(
      run(
        'collect',
        '--bundle',
        bundle,
        '--review',
        filledPath,
        '--out',
        join(directory, 'stale.json'),
      ).status,
      1,
    );
    assert.equal(
      run(
        'collect',
        '--bundle',
        bundle,
        '--review',
        filledPath,
        '--out',
        join(directory, 'duplicate-flag.json'),
        '--out',
        join(directory, 'other.json'),
      ).status,
      1,
    );
  }));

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
    observed: {
      recordedAt: '2026-10-27T12:00:00.000Z',
      latencyMs: null,
      costMicros: null,
      currency: 'EUR',
    },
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
    evaluationId: 'fidelity-evaluation',
    objective: PRIVATE,
    rubric: {
      version: 'fidelity-v1',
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

test('optional fidelity records survive model-review packets and sheets without promoting legal acceptance or changing old packets', async () =>
  fixture(async ({ ingest, directory }) => {
    const artifact = await ingest(),
      fidelityPacket = createFidelityPacket(artifact, assignment());
    const record = collectFidelityReview(
      fidelityPacket,
      discrepancy(completedSheet(fidelityPacket)),
    );
    const { plan, observations, prepareds, implementation } = await modelReview(artifact);
    const oldPacket = prepareReview(plan, observations, prepareds, implementation);
    assert.equal(oldPacket.schemaVersion, 1);
    const oldScore = scoreCollection(collectReviews(oldPacket));
    assert.equal(oldScore.privateCaseDeclarations.humanExtractionFidelity, 'not-assessed');
    const packet = prepareReview(plan, observations, prepareds, implementation, [
      { caseId: 'docx-case', reviews: [record] },
    ]);
    assert.equal(packet.schemaVersion, 2);
    assert.equal(validatePacket(packet), packet);
    const sheet = createReviewTemplate(packet, 'reviewer-a');
    assert.deepEqual(sheet.cases[0].material.humanExtractionFidelity.reviews, [record]);
    assert.equal(
      sheet.cases[0].material.humanExtractionFidelity.summary.statuses['discrepancies-recorded'],
      1,
    );
    const score = scoreCollection(collectReviews(packet));
    assert.equal(score.legalQuality, 'not-assessed');
    assert.equal(score.qualifiedAcceptance, 'not-assessed');
    assert.equal(score.privateCaseDeclarations.heldOut, 'not-established');
    assertPrivate(score, directory);
    assert.equal(score.population.finalRated, 0);
    assert.equal(score.extractionFidelity.admissionDecision, 'not-made');
    assert.equal(score.extractionFidelity.cases[0].summary.statuses['discrepancies-recorded'], 1);
    assert.deepEqual(score.population, oldScore.population);
    assert.deepEqual(score.metrics, oldScore.metrics);
    assert.equal(Object.hasOwn(oldPacket, 'extractionFidelity'), false);
    const duplicate = clone(packet);
    duplicate.extractionFidelity.push(clone(duplicate.extractionFidelity[0]));
    assert.throws(() => validatePacket(reseal(duplicate)));
    const foreign = clone(packet);
    foreign.extractionFidelity[0].caseId = 'foreign-case';
    assert.throws(() => validatePacket(reseal(foreign)));
    const missing = clone(packet);
    missing.extractionFidelity[0].reviews = [];
    assert.throws(() => validatePacket(reseal(missing)));
    const otherCase = await ingest(docx('different-original'));
    const otherPacket = createFidelityPacket(otherCase, assignment('reviewer-b'));
    const otherRecord = collectFidelityReview(otherPacket, completedSheet(otherPacket));
    assert.throws(() =>
      prepareReview(plan, observations, prepareds, implementation, [
        { caseId: 'docx-case', reviews: [otherRecord] },
      ]),
    );
  }));
