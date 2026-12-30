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
  implementationBinding,
  sha,
  syntheticEnvelope,
  syntheticProfile,
} from '../experiments/model-review/harness.mjs';
import {
  ingestPrivateCase,
  preparePrivateCase,
  recordPrivateObservation,
  validatePrivateCase,
  validatePrivateCaseInventory,
} from '../experiments/model-review/private-cases.mjs';
import {
  extractionImplementation,
  ingestDocxCase,
  verifyDocxCase,
} from '../experiments/model-review/original-extraction-files.mjs';
import {
  sealOriginalExtraction,
  validateOriginalExtraction,
  verifyOriginalExtraction,
} from '../experiments/model-review/original-extractions.mjs';
import { validateDocxCase } from '../experiments/model-review/docx-cases.mjs';
import {
  sealReferencePlan,
  validateSealedPlan,
} from '../experiments/model-review/review-reference.mjs';
import {
  collectReviews,
  createReviewTemplate,
  prepareReview,
  validatePacket,
} from '../experiments/model-review/review-collection.mjs';
import { scoreCollection } from '../experiments/model-review/review-scorecard.mjs';

const PRIVATE = 'PRIVATE_DOCX_SYNTHETIC_MARKER_NOT_CLIENT_DATA';
const QUOTE = 'Cafe\u0301 notice: 14 days.';
const MEDIA = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const AT = '2026-10-27T12:00:00.000Z';
const clone = (value) => JSON.parse(JSON.stringify(value));
const reseal = ({ sha256: previous, ...content }) => {
  void previous;
  return { ...content, sha256: sha(canonical(content)) };
};

// Owned synthetic ZIP packages exercise the real parser; no customer documents are fixtures.
function zip(entries) {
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

function docx(text = `😀 ${QUOTE}`, metadata = 'first', extra = []) {
  return zip([
    [
      '[Content_Types].xml',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ],
    [
      'word/document.xml',
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
    ],
    ['docProps/core.xml', `<metadata>${metadata}</metadata>`],
    ...extra,
  ]);
}

function manifest(sources) {
  return {
    schemaVersion: 1,
    kind: 'private-review-docx-input',
    id: 'docx-synthetic-case',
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
      familyId: 'docx-synthetic-family',
      priorExposure: 'not-exposed-attested',
      exposureNotes: PRIVATE,
    },
    sources,
    criteria: [{ id: 'notice', text: `Inspect the fictional literal notice. ${PRIVATE}` }],
    playbookText: `Retain the fictional amendment and extraction limitations. ${PRIVATE}`,
  };
}

async function fixture(run) {
  const directory = await mkdtemp(join(tmpdir(), 'legal-docx-cases-'));
  const originals = join(directory, 'originals');
  await mkdir(originals, { mode: 0o700 });
  const store = async (name, bytes) => {
    const path = join(directory, name);
    await writeFile(path, bytes, { mode: 0o600 });
    return path;
  };
  const input = async (bytes = docx(), amendment = null) => {
    const path = await store('contract.docx', bytes);
    const sources = [{ id: 'contract', path, sha256: sha(bytes), byteLength: bytes.length }];
    if (amendment)
      sources.push({
        id: 'amendment',
        path: await store('amendment.docx', amendment),
        sha256: sha(amendment),
        byteLength: amendment.length,
      });
    const value = manifest(sources),
      raw = `${JSON.stringify(value)}\n`;
    return {
      value,
      identity: { sha256: sha(raw), byteLength: Buffer.byteLength(raw) },
      bytes,
      path,
    };
  };
  try {
    return await run({ directory, originals, store, input });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function observation(prepared, implementation) {
  const segment = prepared.plan.context.segments.find((item) => item.text.includes(QUOTE));
  assert.ok(segment);
  return {
    schemaVersion: 3,
    binding: clone(prepared.binding),
    implementationSha256: implementation.sha256,
    permission: {
      reference: PRIVATE,
      approvedFor: 'private-offline-receipt-import',
      privateCaseSha256: prepared.binding.privateCaseSha256,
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
                explanation: `Fabricated assessment. ${PRIVATE}`,
                limitations: ['Synthetic test only.'],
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
}

function reference(artifact) {
  const text = artifact.input.sources[0].normalizedText;
  const startByte = Buffer.byteLength(text.slice(0, text.indexOf(QUOTE)));
  return {
    schemaVersion: 2,
    evaluationId: 'docx-evaluation',
    objective: PRIVATE,
    rubric: {
      version: 'docx-v1',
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
                startByte,
                endByte: startByte + Buffer.byteLength(QUOTE),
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
        id: 'docx-completed',
        caseId: 'docx-case',
        comparatorId: 'fabricated-model',
        reviewerIds: ['reviewer-a', 'reviewer-b'],
        adjudicatorId: 'adjudicator-c',
      },
    ],
  };
}

test('real DOCX ingestion retains exact original identity, complete extraction warnings and private provenance', async () =>
  fixture(async ({ input, originals, directory }) => {
    const state = await input(
      docx(undefined, 'first', [['word/header1.xml', '<header>Private omitted header</header>']]),
      docx('Fictional amendment: 14 days.'),
    );
    const artifact = await ingestDocxCase(state.value, state.identity, originals);
    assert.equal(validatePrivateCase(artifact), artifact);
    assert.equal(validateDocxCase(artifact), artifact);
    assert.equal(artifact.schemaVersion, 2);
    assert.equal(artifact.inputSha256, state.identity.sha256);
    assert.equal(artifact.inputByteLength, state.identity.byteLength);
    assert.equal(artifact.input.sources[0].normalizedText, `😀 ${QUOTE}`);
    assert.ok(artifact.input.sources[0].extractionWarnings.includes('HEADERS_AND_FOOTERS_OMITTED'));
    assert.ok(
      artifact.input.sources[0].extractionWarnings.includes(
        'TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES',
      ),
    );
    assert.equal(artifact.input.playbookText, state.value.playbookText);
    assert.deepEqual(artifact.input.provenance, state.value.provenance);
    assert.equal(JSON.stringify(artifact).includes(directory), false);
    assert.deepEqual(await readFile(join(originals, `${sha(state.bytes)}.docx`)), state.bytes);
    assert.equal((await stat(join(originals, `${sha(state.bytes)}.docx`))).mode & 0o777, 0o600);
    await verifyDocxCase(artifact, originals);
  }));

test('metadata-only original changes rebind requests even when extracted UTF-8 text is identical', async () =>
  fixture(async ({ input, originals }) => {
    const first = await input(docx(undefined, 'first'));
    const a = await ingestDocxCase(first.value, first.identity, originals);
    const second = await input(docx(undefined, 'other'));
    const b = await ingestDocxCase(second.value, second.identity, originals);
    assert.equal(a.input.sources[0].normalizedText, b.input.sources[0].normalizedText);
    assert.notEqual(a.sha256, b.sha256);
    const pa = preparePrivateCase(a),
      pb = preparePrivateCase(b);
    assert.equal(pa.binding.schemaVersion, 3);
    assert.equal(pa.binding.caseKind, 'private-docx-extraction');
    assert.notEqual(pa.binding.requestSha256, pb.binding.requestSha256);
    assert.notEqual(pa.manifest.manifestSha256, pb.manifest.manifestSha256);
    const implementation = await implementationBinding();
    assert.throws(() =>
      recordPrivateObservation(pb, observation(pa, implementation), implementation),
    );
    assert.equal(JSON.stringify(pa.manifest).includes(sha(first.bytes)), true);
    assert.equal(JSON.stringify(pa.plan.context).includes(sha(first.bytes)), true);
  }));

test('fresh verification rejects changed original bytes, text, warnings and extraction implementation', async () =>
  fixture(async ({ input, originals }) => {
    const state = await input(),
      artifact = await ingestDocxCase(state.value, state.identity, originals);
    const implementation = await extractionImplementation();
    const extracted = artifact.originalExtractions[0];
    const { normalizedText, warnings, extractorId, extractorVersion } = extracted.extraction;
    const extraction = { normalizedText, warnings, extractorId, extractorVersion };
    assert.equal(validateOriginalExtraction(extracted), extracted);
    const original = { sha256: sha(state.bytes), byteLength: state.bytes.length, mediaType: MEDIA };
    const seal = sealOriginalExtraction(original, extraction, implementation);
    assert.doesNotThrow(() =>
      verifyOriginalExtraction(seal, state.bytes, extraction, implementation),
    );
    assert.throws(() =>
      verifyOriginalExtraction(seal, docx(undefined, 'other'), extraction, implementation),
    );
    for (const mutate of [
      (value) => {
        value.normalizedText += ' changed';
      },
      (value) => {
        value.warnings = ['DIFFERENT_WARNING'];
      },
      (value) => {
        value.extractorVersion = 'different';
      },
    ]) {
      const changed = clone(extraction);
      mutate(changed);
      assert.throws(() => verifyOriginalExtraction(seal, state.bytes, changed, implementation));
    }
    const changedImplementation = clone(implementation);
    changedImplementation.files[0].sha256 = 'b'.repeat(64);
    changedImplementation.sha256 = sha(
      canonical(
        Object.fromEntries(
          Object.entries(changedImplementation).filter(([key]) => key !== 'sha256'),
        ),
      ),
    );
    assert.throws(() =>
      verifyOriginalExtraction(seal, state.bytes, extraction, changedImplementation),
    );
    await writeFile(join(originals, `${sha(state.bytes)}.docx`), docx(undefined, 'store-tamper'));
    await assert.rejects(verifyDocxCase(artifact, originals));
  }));

test('DOCX case seals reject changed derived text, provenance, extraction links and receipt bindings', async () =>
  fixture(async ({ input, originals }) => {
    const state = await input(),
      artifact = await ingestDocxCase(state.value, state.identity, originals);
    for (const mutate of [
      (value) => {
        value.input.sources[0].normalizedText += ' tampered';
      },
      (value) => {
        value.input.sources[0].extractionWarnings = [];
      },
      (value) => {
        value.originalExtractions[0].original.sha256 = 'b'.repeat(64);
      },
      (value) => {
        value.verificationReceipts = [];
      },
    ]) {
      const changed = clone(artifact);
      mutate(changed);
      assert.throws(() => validateDocxCase(reseal(changed)));
    }
    const changed = clone(artifact);
    changed.input.provenance.authorityReference += ' tampered';
    assert.throws(() => validateDocxCase(changed));
    const changedPlan = clone(reference(artifact));
    changedPlan.references[0].privateCaseSha256 = 'c'.repeat(64);
    const implementation = await implementationBinding();
    assert.throws(() =>
      sealReferencePlan(changedPlan, { 'docx-case': preparePrivateCase(artifact) }, implementation),
    );
  }));

test('real parser refuses malformed and unsafe DOCX packages and oversized evaluation text', async () =>
  fixture(async ({ input, originals }) => {
    for (const bytes of [
      Buffer.from(PRIVATE),
      docx().subarray(0, -8),
      docx(undefined, 'bad', [['../outside.xml', '<private/>']]),
      zip([['word/document.xml', '<!DOCTYPE x [<!ENTITY x "private">]><x>&x;</x>']]),
      docx(undefined, 'bad', [['word/bomb.bin', Buffer.alloc(300000, 97)]]),
      docx('x'.repeat(131073)),
    ]) {
      const state = await input(bytes);
      await assert.rejects(ingestDocxCase(state.value, state.identity, originals));
    }
  }));

test('DOCX originals use bounded private non-symlink IO and immutable content-addressed storage', async () =>
  fixture(async ({ input, originals, directory, store }) => {
    const state = await input();
    const wrongDigest = clone(state.value);
    wrongDigest.sources[0].sha256 = 'b'.repeat(64);
    await assert.rejects(ingestDocxCase(wrongDigest, state.identity, originals));
    const wrongLength = clone(state.value);
    wrongLength.sources[0].byteLength++;
    await assert.rejects(ingestDocxCase(wrongLength, state.identity, originals));
    await chmod(state.path, 0o644);
    await assert.rejects(ingestDocxCase(state.value, state.identity, originals));
    await chmod(state.path, 0o600);
    const link = join(directory, 'linked.docx');
    await symlink(state.path, link);
    const linked = clone(state.value);
    linked.sources[0].path = link;
    await assert.rejects(ingestDocxCase(linked, state.identity, originals));
    await chmod(originals, 0o755);
    await assert.rejects(ingestDocxCase(state.value, state.identity, originals));
    await chmod(originals, 0o700);
    const storePath = join(originals, `${sha(state.bytes)}.docx`);
    await writeFile(storePath, Buffer.from('Existing wrong content'), { mode: 0o600 });
    await assert.rejects(ingestDocxCase(state.value, state.identity, originals));
    assert.equal((await readFile(storePath)).toString(), 'Existing wrong content');
    await rm(storePath);
    const hugePath = await store('huge.docx', Buffer.alloc(8 * 1024 * 1024 + 1, 1));
    const huge = clone(state.value);
    huge.sources[0] = {
      id: 'contract',
      path: hugePath,
      sha256: sha(await readFile(hugePath)),
      byteLength: 8 * 1024 * 1024 + 1,
    };
    await assert.rejects(ingestDocxCase(huge, state.identity, originals));
  }));

test('DOCX and normalized-text inventories preserve compatibility and cannot bypass cross-role text overlap', async () =>
  fixture(async ({ input, originals }) => {
    const state = await input(),
      artifact = await ingestDocxCase(state.value, state.identity, originals);
    const normalized = clone(artifact.input);
    normalized.id = 'normalized-development';
    normalized.classification = {
      ...normalized.classification,
      familyId: 'different-family',
      role: 'development',
      priorExposure: 'known-exposure',
    };
    const raw = JSON.stringify(normalized),
      legacy = ingestPrivateCase(normalized, {
        sha256: sha(raw),
        byteLength: Buffer.byteLength(raw),
      });
    assert.equal(preparePrivateCase(legacy).binding.schemaVersion, 2);
    assert.throws(() =>
      validatePrivateCaseInventory([
        { caseId: 'docx-case', artifact },
        { caseId: 'legacy-case', artifact: legacy },
      ]),
    );
    normalized.sources[0].normalizedText += ' Different independent text.';
    const changedRaw = JSON.stringify(normalized),
      independent = ingestPrivateCase(normalized, {
        sha256: sha(changedRaw),
        byteLength: Buffer.byteLength(changedRaw),
      });
    assert.match(
      validatePrivateCaseInventory([
        { caseId: 'docx-case', artifact },
        { caseId: 'legacy-case', artifact: independent },
      ]),
      /^[a-f0-9]{64}$/,
    );
  }));

test('original DOCX bindings survive receipt inspection, sealed reviews, Unicode evidence and aggregate-only scorecards', async () =>
  fixture(async ({ input, originals }) => {
    const state = await input(),
      artifact = await ingestDocxCase(state.value, state.identity, originals);
    const corpus = validatePrivateCaseInventory([{ caseId: 'docx-case', artifact }]);
    const prepared = preparePrivateCase(artifact, undefined, corpus),
      implementation = await implementationBinding();
    const observed = observation(prepared, implementation);
    assert.equal(recordPrivateObservation(prepared, observed, implementation).validation, 'valid');
    const references = reference(artifact),
      prepareds = { 'docx-case': prepared };
    const plan = sealReferencePlan(references, prepareds, implementation);
    assert.equal(validateSealedPlan(plan), plan);
    const packet = prepareReview(
      plan,
      [{ scheduleId: 'docx-completed', observation: observed, propositions: [] }],
      prepareds,
      implementation,
    );
    const span = packet.cases[0].validated.spans[0];
    assert.equal(span.documentContentSha256, sha(state.bytes));
    assert.equal(span.extractionTextSha256, sha(artifact.input.sources[0].normalizedText));
    assert.equal(span.quote, QUOTE);
    assert.equal(span.startByte, Buffer.byteLength('😀 '));
    for (const [field, value] of [
      ['documentContentSha256', 'b'.repeat(64)],
      ['extractionTextSha256', 'b'.repeat(64)],
      ['offsetUnit', 'utf16-code-unit'],
      ['quoteSha256', 'b'.repeat(64)],
    ]) {
      const changed = clone(packet);
      changed.cases[0].validated.spans[0][field] = value;
      changed.cases[0].outputSha256 = sha(canonical(changed.cases[0].validated));
      assert.throws(() => validatePacket(reseal(changed)), `resealed ${field} must remain bound`);
    }
    const sheets = ['reviewer-a', 'reviewer-b'].map((reviewerId) => {
      const sheet = createReviewTemplate(packet, reviewerId);
      for (const item of sheet.cases) {
        Object.assign(item.review, {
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
        for (const unit of item.review.issues)
          Object.assign(unit, {
            label: 'covered',
            reason: PRIVATE,
            evidence: references.references[0].issues[0].evidence,
          });
        for (const unit of item.review.conclusions)
          Object.assign(unit, {
            label: 'supported',
            reason: PRIVATE,
            evidence: references.references[0].issues[0].evidence,
          });
      }
      return sheet;
    });
    const score = scoreCollection(collectReviews(packet, sheets));
    assert.equal(score.population.finalRated, 1);
    assert.equal(score.legalQuality, 'not-assessed');
    assert.equal(score.qualifiedAcceptance, 'not-assessed');
    for (const secret of [PRIVATE, QUOTE])
      assert.equal(JSON.stringify(score).includes(secret), false);
    assert.equal(JSON.stringify(packet).includes(sha(state.bytes)), true);
  }));

test('DOCX CLI ingest, fresh verify, prepare, record and review collection stay offline and refuse missing originals', async () =>
  fixture(async ({ input, originals, directory, store }) => {
    const state = await input();
    const save = async (name, value) => store(name, JSON.stringify(value));
    const load = async (path) => JSON.parse(await readFile(path, 'utf8'));
    const run = (script, ...args) =>
      spawnSync(process.execPath, [`experiments/model-review/${script}.mjs`, ...args], {
        cwd: ROOT,
        encoding: 'utf8',
      });
    const invoke = (script, ...args) => {
      const result = run(script, ...args);
      assert.equal(result.status, 0, result.stderr);
      for (const secret of [PRIVATE, QUOTE, directory]) {
        assert.equal(result.stdout.includes(secret), false);
        assert.equal(result.stderr.includes(secret), false);
      }
      return result;
    };
    const inputPath = await save('input.json', state.value),
      casePath = join(directory, 'case.json');
    invoke(
      'private',
      'ingest-docx',
      '--input',
      inputPath,
      '--originals',
      originals,
      '--out',
      casePath,
    );
    const artifact = await load(casePath);
    assert.equal(
      run(
        'private',
        'ingest-docx',
        '--input',
        inputPath,
        '--originals',
        originals,
        '--out',
        casePath,
      ).status,
      1,
    );
    const verification = join(directory, 'verification.json');
    invoke(
      'private',
      'verify-docx',
      '--case',
      casePath,
      '--originals',
      originals,
      '--out',
      verification,
    );
    const casesPath = await save('cases.json', { 'docx-case': casePath });
    const { configurationSha256, ...profile } = syntheticProfile();
    void configurationSha256;
    const profilePath = await save('profile.json', { schemaVersion: 1, profiles: [profile] });
    const profilesPath = await save('profiles.json', { 'docx-case': profilePath });
    const preparationPath = join(directory, 'prepared.json');
    assert.equal(run('private', 'prepare', '--case', casePath, '--out', preparationPath).status, 1);
    invoke(
      'private',
      'prepare',
      '--case',
      casePath,
      '--cases',
      casesPath,
      '--profile',
      profilePath,
      '--originals',
      originals,
      '--out',
      preparationPath,
    );
    const preparation = await load(preparationPath);
    const prepared = preparePrivateCase(
      artifact,
      syntheticProfile(),
      validatePrivateCaseInventory([{ caseId: 'docx-case', artifact }]),
    );
    assert.deepEqual(preparation.cases[0].binding, prepared.binding);
    const observationPath = await save(
      'observation.json',
      observation(prepared, preparation.implementation),
    );
    invoke(
      'private',
      'record',
      '--case',
      casePath,
      '--cases',
      casesPath,
      '--profile',
      profilePath,
      '--originals',
      originals,
      '--observation',
      observationPath,
      '--out',
      join(directory, 'record.json'),
    );
    const referencePath = await save('reference.json', reference(artifact)),
      planPath = join(directory, 'plan.json');
    assert.equal(
      run(
        'review',
        'seal',
        '--plan',
        referencePath,
        '--cases',
        casesPath,
        '--profiles',
        profilesPath,
        '--out',
        planPath,
      ).status,
      1,
    );
    invoke(
      'review',
      'seal',
      '--plan',
      referencePath,
      '--cases',
      casesPath,
      '--profiles',
      profilesPath,
      '--originals',
      originals,
      '--out',
      planPath,
    );
    const observations = await save('observations.json', {
      entries: [
        { scheduleId: 'docx-completed', observationFile: observationPath, propositions: [] },
      ],
    });
    const packetPath = join(directory, 'packet.json');
    invoke(
      'review',
      'packet',
      '--plan',
      planPath,
      '--cases',
      casesPath,
      '--profiles',
      profilesPath,
      '--originals',
      originals,
      '--observations',
      observations,
      '--out',
      packetPath,
    );
    const sheetPath = join(directory, 'sheet.json');
    invoke(
      'review',
      'sheet',
      '--packet',
      packetPath,
      '--reviewer',
      'reviewer-a',
      '--out',
      sheetPath,
    );
    const collectionPath = join(directory, 'collection.json');
    invoke(
      'review',
      'collect',
      '--packet',
      packetPath,
      '--ratings',
      await save('ratings.json', { files: [sheetPath] }),
      '--out',
      collectionPath,
    );
    const scorePath = join(directory, 'score.json');
    invoke('review', 'score', '--collection', collectionPath, '--out', scorePath);
    assert.equal((await load(scorePath)).scorecard.population.finalRated, 0);
    assert.equal(JSON.stringify(await load(scorePath)).includes(PRIVATE), false);
    await writeFile(join(originals, `${sha(state.bytes)}.docx`), Buffer.from(PRIVATE));
    const failure = run(
      'private',
      'prepare',
      '--case',
      casePath,
      '--originals',
      originals,
      '--out',
      join(directory, 'rejected.json'),
    );
    assert.equal(failure.status, 1);
    for (const secret of [PRIVATE, QUOTE, directory])
      assert.equal(failure.stderr.includes(secret), false);
  }));
