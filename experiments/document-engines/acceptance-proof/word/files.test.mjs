// Private I/O controls use owned DOCX bytes and synthetic metadata. No engine or Word was run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { canonicalSha, sha256 } from '../protocol.mjs';
import { boundedFile, loadPacket, privateRoot, recordObservation, summary } from './files.mjs';
import {
  CHECKS,
  createRecord,
  createSheet,
  makePacket,
  makePair,
  validateRecord,
} from './protocol.mjs';

const CASE_ID = '01-plain-notice';
const PREFIX = 'cases/' + CASE_ID + '/';
const ENVIRONMENT = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' };

function png(red = 40) {
  // Original one-pixel RGBA image, with real PNG chunks and CRCs; no third-party image asset.
  const chunk = (name, bytes) => {
    const payload = Buffer.concat([Buffer.from(name), bytes]);
    let crc = 0xffffffff;
    for (const byte of payload) {
      crc ^= byte;
      for (let bit = 0; bit < 8; ++bit) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    const size = Buffer.alloc(4),
      checksum = Buffer.alloc(4);
    size.writeUInt32BE(bytes.length);
    checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([size, payload, checksum]);
  };
  const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from([0, red, 80, 120, 255]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const writeJson = (path, value) =>
  writeFile(path, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
async function fixture(context) {
  const root = await mkdtemp(join(tmpdir(), 'legal-word-files-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  for (const directory of ['cases/' + CASE_ID, 'sheets', 'evidence', 'working', 'records'])
    await mkdir(join(root, directory), { recursive: true, mode: 0o700 });
  const bytes = await readFile(new URL('../../fixtures/01-plain.docx', import.meta.url));
  const binding = {
    source: {
      originalVersionId: '11111111-1111-5111-8111-111111111111',
      originalSha256: sha256(bytes),
      originalByteLength: bytes.length,
    },
    profile: {
      engine: { sourceCommit: 'owned-synthetic-unit-metadata' },
      configurationSha256: sha256('unit profile'),
    },
    requestSha256: sha256('unit request'),
    operationSha256: sha256('unit operation'),
    operationId: '22222222-2222-5222-8222-222222222222',
    proposalVersionId: '33333333-3333-5333-8333-333333333333',
  };
  const receipt = { kind: 'synthetic-io-test-metadata-no-engine-executed' };
  const audit = { kind: 'synthetic-io-test-metadata-no-acceptance-claim' };
  const report = Buffer.from(
    'Owned I/O test metadata; no DOCX engine or Microsoft Word execution.\n',
  );
  const pair = makePair({
    caseId: CASE_ID,
    fixtureId: '01-plain',
    features: ['plain'],
    storyParts: ['/word/document.xml'],
    binding,
    finalSha256: sha256(bytes),
    finalByteLength: bytes.length,
    rawSha256: sha256(bytes),
    receiptSha256: canonicalSha(receipt),
    auditSha256: canonicalSha(audit),
  });
  const packet = makePacket({
    corpusSha256: sha256('owned unit corpus'),
    reportSha256: sha256(report),
    totalPrepared: 1,
    pairs: [pair],
  });
  await writeJson(join(root, 'packet.json'), packet);
  await writeFile(join(root, 'run-report.json'), report, { mode: 0o600 });
  await writeFile(join(root, PREFIX + 'original.docx'), bytes, { mode: 0o400 });
  await writeFile(join(root, PREFIX + 'candidate.docx'), bytes, { mode: 0o400 });
  await writeJson(join(root, PREFIX + 'preparation-binding.json'), binding);
  await writeJson(join(root, PREFIX + 'preparation-receipt.json'), receipt);
  await writeJson(join(root, PREFIX + 'preparation-audit.json'), audit);
  const sheet = createSheet(packet, pair);
  sheet.reviewer = { name: 'Owned I/O unit fixture', role: 'Synthetic test identity' };
  sheet.observedAt = '2026-10-29T12:00:00Z';
  Object.assign(sheet.environment, {
    wordVersion: 'synthetic-version',
    wordBuild: 'synthetic-build',
    osVersion: 'synthetic-macOS',
    architecture: 'unit',
    locale: 'en-IE',
    fontObservations: 'Synthetic metadata only; Microsoft Word was not executed.',
  });
  sheet.checks = Object.fromEntries(CHECKS.map((name) => [name, 'pass']));
  sheet.reviewFilters = 'all-reviewers-and-comments';
  for (const name of ['original', 'candidate', 'roundtrip']) {
    sheet.coverage[name] = { pageCount: 1, reviewedPages: [1] };
    sheet.coverage.prompts[name] = {
      kind: 'none',
      details: 'Synthetic fixture metadata; no Word execution.',
    };
  }
  for (const row of [...sheet.coverage.stories, ...sheet.coverage.features]) {
    row.status = 'pass';
    row.notes = 'Synthetic complete coverage metadata for the private I/O control only.';
  }
  sheet.disposition = 'observed-no-issue';
  sheet.notes = 'Unit I/O exercise only; no native Word or engine acceptance claim.';
  sheet.roundTripFile = 'working/roundtrip.docx';
  sheet.evidenceFiles = ['evidence/layout.png'];
  await writeFile(join(root, sheet.roundTripFile), bytes, { mode: 0o600 });
  await writeFile(join(root, sheet.evidenceFiles[0]), png(), { mode: 0o600 });
  const sheetFile = 'sheets/' + CASE_ID + '.json';
  await writeJson(join(root, sheetFile), sheet);
  return { root, bytes, pair, packet, sheet, sheetFile, args: { packet: root, sheet: sheetFile } };
}

async function replace(path, bytes) {
  await chmod(path, 0o600);
  await writeFile(path, bytes);
}
const recordFile = (value, id) => join(value.root, 'records', id, 'record.json');
async function tree(root, relative = '') {
  const rows = [];
  for (const entry of (await readdir(join(root, relative), { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name, 'en'),
  )) {
    const path = relative ? relative + '/' + entry.name : entry.name;
    if (entry.isDirectory()) rows.push(...(await tree(root, path)));
    else rows.push({ path, sha256: sha256(await readFile(join(root, path))) });
  }
  return rows;
}

test('packet loading refuses original, candidate, preparation metadata and report substitutions', async (context) => {
  const value = await fixture(context);
  assert.equal((await loadPacket(value.root)).packet.packetSha256, value.packet.packetSha256);
  for (const file of [
    PREFIX + 'original.docx',
    PREFIX + 'candidate.docx',
    PREFIX + 'preparation-binding.json',
    PREFIX + 'preparation-receipt.json',
    PREFIX + 'preparation-audit.json',
    'run-report.json',
  ]) {
    const path = join(value.root, file),
      before = await readFile(path);
    if (file.includes('preparation-')) {
      const changed = JSON.parse(before.toString('utf8'));
      changed.unitTamper = true;
      await replace(path, Buffer.from(JSON.stringify(changed)));
    } else await replace(path, Buffer.concat([before, Buffer.from('tamper')]));
    await assert.rejects(loadPacket(value.root));
    await replace(path, before);
  }
  const changed = globalThis.structuredClone(value.packet);
  changed.pairs[0].proposalVersionId = '44444444-4444-5444-8444-444444444444';
  await writeJson(join(value.root, 'packet.json'), changed);
  await assert.rejects(loadPacket(value.root));
});

test('bounded private file reads reject traversal, symlinks, nonprivate roots and oversized payloads', async (context) => {
  const value = await fixture(context);
  assert.equal(await privateRoot(value.root), value.root);
  for (const path of [
    '../outside',
    '/absolute',
    'working/../packet.json',
    'working//roundtrip.docx',
  ])
    await assert.rejects(boundedFile(value.root, path));
  await symlink(
    join(value.root, PREFIX + 'candidate.docx'),
    join(value.root, 'working/linked.docx'),
  );
  await assert.rejects(boundedFile(value.root, 'working/linked.docx'));
  await symlink(join(value.root, 'cases'), join(value.root, 'linked-cases'));
  await assert.rejects(boundedFile(value.root, 'linked-cases/' + CASE_ID + '/candidate.docx'));
  await assert.rejects(privateRoot(join(value.root, 'linked-cases')));
  await assert.rejects(boundedFile(value.root, 'working/roundtrip.docx', value.bytes.length - 1));
  await chmod(value.root, 0o750);
  await assert.rejects(privateRoot(value.root));
  await chmod(value.root, 0o700);
});

test('a separate owned-byte copy is independently audited and exact replay retains one unverified observation', async (context) => {
  const value = await fixture(context);
  const first = await recordObservation(value.args),
    replay = await recordObservation(value.args);
  assert.equal(first.replay, false);
  assert.equal(replay.replay, true);
  assert.equal(replay.observationSha256, first.observationSha256);
  assert.deepEqual(await readdir(join(value.root, 'records')), [value.sheet.observationId]);
  const record = JSON.parse(await readFile(recordFile(value, value.sheet.observationId), 'utf8'));
  assert.equal(record.roundtripAudit.requiredInventoriesEqual, true);
  assert.equal(record.roundtripAudit.roundtripSha256, sha256(value.bytes));
  assert.equal(record.wordExecutionVerified, false);
  assert.equal(record.identityVerified, false);
  assert.equal(record.artifactApproved, false);
  assert.equal((await summary(value.root)).observationCount, 1);
  assert.deepEqual(await readFile(join(value.root, PREFIX + 'original.docx')), value.bytes);
  assert.deepEqual(await readFile(join(value.root, PREFIX + 'candidate.docx')), value.bytes);
  assert.ok(!(await readdir(value.root)).some((name) => name.startsWith('.word-observation-')));
});

test('one operation cannot overwrite saved observations with changed notes or evidence bytes', async (context) => {
  const value = await fixture(context);
  await recordObservation(value.args);
  const path = recordFile(value, value.sheet.observationId),
    original = await readFile(path);
  value.sheet.notes = 'Changed intent under an existing operation.';
  await writeJson(join(value.root, value.sheetFile), value.sheet);
  await assert.rejects(recordObservation(value.args));
  value.sheet.notes = 'Unit I/O exercise only; no native Word or engine acceptance claim.';
  await writeJson(join(value.root, value.sheetFile), value.sheet);
  await writeFile(join(value.root, value.sheet.evidenceFiles[0]), png(200));
  await assert.rejects(recordObservation(value.args));
  assert.deepEqual(await readFile(path), original);
  assert.deepEqual(await readdir(join(value.root, 'records')), [value.sheet.observationId]);
});

test('retained evidence, roundtrip and observation tampering is refused when history is read', async (context) => {
  const value = await fixture(context);
  await recordObservation(value.args);
  const prefix = join(value.root, 'records', value.sheet.observationId);
  for (const file of ['evidence/0.png', 'roundtrip.docx', 'record.json']) {
    const path = join(prefix, file),
      original = await readFile(path);
    if (file === 'record.json') {
      const changed = JSON.parse(original.toString('utf8'));
      changed.sheet.notes = 'Altered saved observation without its digest.';
      await writeJson(path, changed);
    } else await writeFile(path, Buffer.concat([original, Buffer.from('tamper')]));
    await assert.rejects(summary(value.root));
    await assert.rejects(recordObservation(value.args));
    await writeFile(path, original);
    assert.equal((await summary(value.root)).observationCount, 1);
  }
  const path = recordFile(value, value.sheet.observationId),
    original = await readFile(path);
  for (const change of [
    (record) => {
      record.roundtripAudit.mainTextEqual = false;
    },
    (record) => {
      record.auditImplementationSha256 = sha256('different audit implementation');
    },
  ]) {
    const changed = JSON.parse(original.toString('utf8'));
    change(changed);
    const resigned = createRecord({
      sheet: changed.sheet,
      packet: value.packet,
      evidence: changed.evidence,
      roundtripAudit: changed.roundtripAudit,
      auditImplementationSha256: changed.auditImplementationSha256,
      recordedAt: changed.recordedAt,
    });
    // Correct JSON digests alone cannot replace the actual retained-byte audit or its producing implementation.
    assert.doesNotThrow(() => validateRecord(resigned, value.packet));
    await writeJson(path, resigned);
    await assert.rejects(summary(value.root));
    await assert.rejects(recordObservation(value.args));
  }
  await writeFile(path, original);
  assert.equal((await summary(value.root)).observationCount, 1);
});

test('input evidence and roundtrip aliases or limits cannot append an observation', async (context) => {
  const value = await fixture(context);
  await rm(join(value.root, value.sheet.evidenceFiles[0]));
  await symlink(
    join(value.root, PREFIX + 'candidate.docx'),
    join(value.root, value.sheet.evidenceFiles[0]),
  );
  await assert.rejects(recordObservation(value.args));
  await rm(join(value.root, value.sheet.evidenceFiles[0]));
  await writeFile(join(value.root, value.sheet.evidenceFiles[0]), png());
  await truncate(join(value.root, value.sheet.evidenceFiles[0]), 10_485_761);
  await assert.rejects(recordObservation(value.args));
  await writeFile(join(value.root, value.sheet.evidenceFiles[0]), png());
  await rm(join(value.root, value.sheet.roundTripFile));
  await symlink(
    join(value.root, PREFIX + 'candidate.docx'),
    join(value.root, value.sheet.roundTripFile),
  );
  await assert.rejects(recordObservation(value.args));
  await rm(join(value.root, value.sheet.roundTripFile));
  await writeFile(join(value.root, value.sheet.roundTripFile), value.bytes);
  await rm(join(value.root, 'records'), { recursive: true });
  await symlink(join(value.root, 'working'), join(value.root, 'records'));
  await assert.rejects(recordObservation(value.args));
  assert.deepEqual(await readdir(join(value.root, 'working')), ['roundtrip.docx']);
  await rm(join(value.root, 'records'));
  await mkdir(join(value.root, 'records'), { mode: 0o700 });
  const lock = join(value.root, '.word-record-lock');
  await symlink(join(value.root, 'working'), lock);
  await assert.rejects(recordObservation(value.args));
  await rm(lock);
  await mkdir(lock, { mode: 0o755 });
  await assert.rejects(recordObservation(value.args));
  await rm(lock, { recursive: true });
  assert.deepEqual(await readdir(join(value.root, 'records')), []);
});

test('unsupported hosts and unknown CLI arguments refuse without writes and summary remains read only', async (context) => {
  const value = await fixture(context),
    before = await tree(value.root);
  const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url));
  for (const platform of ['darwin', 'win32']) {
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        "Object.defineProperty(process, 'platform', { value: process.argv[1] }); await import(process.argv[2]);",
        platform,
        new URL('./cli.mjs', import.meta.url).href,
      ],
      { encoding: 'utf8', env: ENVIRONMENT, timeout: 10000 },
    );
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr.trim(), 'WORD_ACCEPTANCE_LINUX_OPERATOR_REQUIRED');
    assert.deepEqual(await tree(value.root), before);
  }
  for (const args of [
    [
      'record',
      '--packet',
      value.root,
      '--sheet',
      value.sheetFile,
      '--export',
      join(value.root, 'would-export'),
    ],
    ['summary', '--packet', value.root, '--packet', value.root],
    ['packet', '--run', value.root, '--out', value.root, '--force', 'true'],
    ['summary', '--packet'],
  ]) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      encoding: 'utf8',
      env: ENVIRONMENT,
      timeout: 10000,
    });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr.trim(), 'WORD_ACCEPTANCE_COMMAND_REFUSED');
    assert.deepEqual(await tree(value.root), before);
  }
  const result = spawnSync(process.execPath, [cli, 'summary', '--packet', value.root], {
    encoding: 'utf8',
    env: ENVIRONMENT,
    timeout: 10000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).observationCount, 0);
  assert.deepEqual(await tree(value.root), before);
});

test('concurrent identical records append once and resolve the competing write as exact replay', async (context) => {
  const value = await fixture(context);
  const results = await Promise.all([recordObservation(value.args), recordObservation(value.args)]);
  assert.deepEqual(results.map((result) => result.replay).sort(), [false, true]);
  assert.equal(results[0].observationSha256, results[1].observationSha256);
  assert.deepEqual(await readdir(join(value.root, 'records')), [value.sheet.observationId]);
  assert.equal((await summary(value.root)).observationCount, 1);
});

test('different concurrent observations cannot exceed the packet limit and exact replay remains available at the limit', async (context) => {
  const value = await fixture(context);
  const first = await recordObservation(value.args);
  // Empty owned directories exercise the append-count boundary only, not valid human history.
  await Promise.all(
    Array.from({ length: 998 }, (_, index) =>
      mkdir(
        join(
          value.root,
          'records',
          `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`,
        ),
        { mode: 0o700 },
      ),
    ),
  );
  assert.equal((await readdir(join(value.root, 'records'))).length, 999);
  const args = [];
  for (const [index, observationId] of [
    '44444444-4444-4444-8444-444444444444',
    '55555555-5555-4555-8555-555555555555',
  ].entries()) {
    const sheet = { ...globalThis.structuredClone(value.sheet), observationId };
    const file = `sheets/cap-${index}.json`;
    await writeJson(join(value.root, file), sheet);
    args.push({ packet: value.root, sheet: file });
  }
  const results = await Promise.allSettled(args.map((input) => recordObservation(input)));
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
  const rejected = results.find((result) => result.status === 'rejected');
  assert.equal(rejected.reason.message, 'WORD_ACCEPTANCE_INPUT_INVALID');
  const winner = results.find((result) => result.status === 'fulfilled');
  assert.equal(winner.value.replay, false);
  assert.equal((await readdir(join(value.root, 'records'))).length, 1000);
  const replay = await recordObservation(value.args);
  assert.equal(replay.replay, true);
  assert.equal(replay.observationSha256, first.observationSha256);
  assert.equal((await readdir(join(value.root, 'records'))).length, 1000);
  assert.ok(!(await readdir(value.root)).includes('.word-record-lock'));
  await mkdir(join(value.root, 'records', 'ffffffff-ffff-4fff-8fff-ffffffffffff'), { mode: 0o700 });
  // The cap error must precede parsing any of these intentionally empty count controls.
  await assert.rejects(summary(value.root), { message: 'WORD_ACCEPTANCE_INPUT_INVALID' });
});
