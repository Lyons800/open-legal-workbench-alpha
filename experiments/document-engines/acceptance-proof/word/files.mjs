// Private, local-only acceptance packets. No Word automation, uploads or product transports.
import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import { execFileSync } from 'node:child_process';
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  realpath,
  rename,
  rmdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TextDecoder } from 'node:util';
import { bindCase, canonicalSha, sha256, verifyPrepared } from '../protocol.mjs';
import {
  createRecord,
  createSheet,
  invalid,
  keys,
  makePacket,
  makePair,
  relativeFile,
  summarize,
  validatePacket,
  validateRecord,
  validateSheet,
} from './protocol.mjs';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const JSON_LIMIT = 4_194_304;
const MAX_RECORDS = 1000;
const ENVIRONMENT = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' };
const owned = (stat) => typeof process.getuid !== 'function' || stat.uid === process.getuid();
export async function privateRoot(path) {
  const root = resolve(path);
  const stat = await lstat(root);
  if (!stat.isDirectory() || !owned(stat) || stat.mode & 0o077 || (await realpath(root)) !== root)
    invalid();
  return root;
}
export async function boundedFile(root, file, maximum = JSON_LIMIT) {
  relativeFile(file);
  const absolute = resolve(root, file);
  if (!absolute.startsWith(root + sep)) invalid();
  let parent = dirname(absolute);
  while (parent !== root) {
    const stat = await lstat(parent);
    if (!stat.isDirectory() || !owned(stat)) invalid();
    parent = dirname(parent);
  }
  const before = await lstat(absolute);
  if (!before.isFile() || !owned(before) || before.size < 1 || before.size > maximum) invalid();
  const handle = await open(
    absolute,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const current = await handle.stat();
    if (
      !current.isFile() ||
      current.ino !== before.ino ||
      current.dev !== before.dev ||
      current.size > maximum
    )
      invalid();
    const bytes = Buffer.alloc(maximum + 1);
    let offset = 0;
    for (;;) {
      const read = await handle.read(bytes, offset, bytes.length - offset, null);
      offset += read.bytesRead;
      if (offset > maximum) invalid();
      if (!read.bytesRead) break;
    }
    return Buffer.from(bytes.subarray(0, offset));
  } finally {
    await handle.close();
  }
}
function json(bytes) {
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const queue = [[value, 0]];
  while (queue.length) {
    const [item, depth] = queue.pop();
    if (depth > 32) invalid();
    if (typeof item === 'string' && (!item.isWellFormed() || item.includes('\0'))) invalid();
    if (item && typeof item === 'object')
      for (const [key, child] of Object.entries(item)) {
        if (!key.isWellFormed() || key.includes('\0')) invalid();
        queue.push([child, depth + 1]);
      }
  }
  return value;
}
const jsonFile = async (root, file) => json(await boundedFile(root, file));
async function write(root, file, value, mode = 0o600) {
  relativeFile(file);
  const path = join(root, file);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(
    path,
    typeof value === 'string' || value instanceof Uint8Array
      ? value
      : JSON.stringify(value, null, 2) + '\n',
    { flag: 'wx', mode },
  );
}
function audit(script, args) {
  return json(
    execFileSync('/usr/bin/python3', ['-I', '-B', fileURLToPath(script), ...args], {
      encoding: 'buffer',
      env: ENVIRONMENT,
      timeout: 10_000,
      maxBuffer: 524_288,
    }),
  );
}
async function auditIdentity() {
  const implementation = [
    new URL('./roundtrip.py', import.meta.url),
    new URL('../../../../services/documents/extract.py', import.meta.url),
    new URL('../../../../services/document-candidates/structural-proof/opc.py', import.meta.url),
  ];
  return canonicalSha(
    await Promise.all(implementation.map(async (url) => sha256(await readFile(url)))),
  );
}

/** Reproduce the retained case binding and validate actual bytes/receipts before creating a packet. */
export async function loadRun(path) {
  const root = await privateRoot(path);
  const index = await jsonFile(root, 'pair-index.json');
  keys(index, [
    'schemaVersion',
    'experiment',
    'reportFile',
    'reportSha256',
    'corpusSha256',
    'pairs',
  ]);
  if (
    index.schemaVersion !== 1 ||
    index.experiment !== 'owned-docx-acceptance-v1' ||
    index.reportFile !== 'report.json'
  )
    invalid();
  const reportBytes = await boundedFile(root, 'report.json');
  if (sha256(reportBytes) !== index.reportSha256) invalid();
  const report = json(reportBytes);
  const corpus = JSON.parse(
    await readFile(new URL('../corpus/manifest.json', import.meta.url), 'utf8'),
  );
  if (
    index.corpusSha256 !== canonicalSha(corpus) ||
    report.corpusSha256 !== index.corpusSha256 ||
    report.harnessStatus !== 'passed' ||
    report.wordAcceptance !== 'not-run' ||
    report.artifactApproved !== false ||
    report.productCandidateCommitted !== false ||
    report.historicalReportsModified !== false ||
    report.records.length !== corpus.cases.length
  )
    invalid();
  if (
    canonicalSha(report.harnessSources) !== report.harnessSourceSha256 ||
    canonicalSha(report.enforcementSources) !== report.enforcementSourceSha256
  )
    invalid();
  for (const row of [...report.harnessSources, ...report.enforcementSources]) {
    if (
      !/^(?:experiments\/document-engines\/acceptance-proof\/|services\/document-candidates\/|services\/documents\/)[a-zA-Z0-9/._-]+$/u.test(
        row.path,
      ) ||
      row.path.split('/').includes('..') ||
      sha256(await readFile(join(ROOT, row.path))) !== row.sha256
    )
      invalid();
  }
  const prepared = report.records.filter((record) => record.status === 'prepared');
  if (
    !Array.isArray(index.pairs) ||
    !prepared.length ||
    prepared.length !== index.pairs.length ||
    report.counts.prepared !== prepared.length ||
    new Set(index.pairs.map((pair) => pair.caseId)).size !== index.pairs.length
  )
    invalid();
  const pairs = [];
  for (const entry of index.pairs) {
    const example = corpus.cases.find((row) => row.id === entry.caseId);
    const fixture = corpus.fixtures.find((row) => row.id === entry.fixtureId);
    const record = prepared.find((row) => row.caseId === entry.caseId);
    if (!example || !fixture || !record) invalid();
    assert.deepEqual(entry.features, fixture.features);
    for (const [key, expected] of Object.entries({
      originalFile: 'corpus/' + fixture.file,
      rawFile: 'cases/' + example.id + '/raw.docx',
      finalFile: 'cases/' + example.id + '/final.docx',
      receiptFile: 'cases/' + example.id + '/receipt.json',
      auditFile: 'cases/' + example.id + '/audit.json',
    })) {
      if (entry[key] !== expected) invalid();
    }
    const original = await boundedFile(root, entry.originalFile, 5_242_880);
    const raw = await boundedFile(root, entry.rawFile, 524_288);
    const final = await boundedFile(root, entry.finalFile, 524_288);
    const extraction = await jsonFile(root, 'corpus/' + fixture.extractionFile);
    const bound = bindCase({
      example,
      fixture,
      originalBytes: original,
      extraction,
      profile: report.profile,
      context: {
        corpusSha256: index.corpusSha256,
        harnessSourceSha256: report.harnessSourceSha256,
        enforcementSourceSha256: report.enforcementSourceSha256,
        engine: report.engine,
      },
    });
    assert.deepEqual(entry.binding, bound.binding);
    assert.deepEqual(record.binding, bound.binding);
    const receipt = await jsonFile(root, entry.receiptFile);
    const verified = verifyPrepared(
      bound.input,
      { rawBytes: raw, finalBytes: final, receipt },
      report.profile,
    );
    for (const key of Object.keys(verified))
      if (entry[key] !== verified[key] || record[key] !== verified[key]) invalid();
    const observed = await jsonFile(root, entry.auditFile);
    if (canonicalSha(observed) !== entry.auditSha256 || record.auditSha256 !== entry.auditSha256)
      invalid();
    const fresh = audit(new URL('../audit.py', import.meta.url), [
      join(root, entry.originalFile),
      join(root, entry.finalFile),
      join(root, 'cases', example.id, 'audit-binding.json'),
    ]);
    assert.deepEqual(fresh, observed);
    if (
      fresh.status !== 'passed' ||
      fresh.finalSha256 !== sha256(final) ||
      fresh.expectedTextSha256 !== bound.binding.source.expectedTextSha256
    )
      invalid();
    const storyInventory = audit(new URL('./roundtrip.py', import.meta.url), [
      join(root, entry.finalFile),
      join(root, entry.finalFile),
    ]);
    if (
      storyInventory.requiredInventoriesEqual !== true ||
      storyInventory.candidateSha256 !== verified.finalSha256
    )
      invalid();
    pairs.push({
      pair: makePair({ ...entry, storyParts: storyInventory.storyParts }),
      original,
      final,
      receipt,
      audit: observed,
      binding: bound.binding,
    });
  }
  return {
    reportBytes,
    corpusSha256: index.corpusSha256,
    reportSha256: index.reportSha256,
    corpusCaseCount: report.records.length,
    broaderDocxAcceptance: report.broaderDocxAcceptance,
    pairs,
  };
}

export async function preparePacket({ run, out, platform = 'macos', caseId }) {
  const loaded = await loadRun(run);
  const selected = caseId ? loaded.pairs.filter((row) => row.pair.caseId === caseId) : loaded.pairs;
  if (!selected.length) invalid();
  const packet = makePacket({
    platform,
    corpusSha256: loaded.corpusSha256,
    reportSha256: loaded.reportSha256,
    totalPrepared: loaded.pairs.length,
    corpusCaseCount: loaded.corpusCaseCount,
    broaderDocxAcceptance: loaded.broaderDocxAcceptance,
    pairs: selected.map((row) => row.pair),
  });
  const target = resolve(out);
  const parent = await privateRoot(dirname(target));
  if (
    await lstat(target).then(
      () => true,
      (error) => {
        if (error.code === 'ENOENT') return false;
        throw error;
      },
    )
  )
    invalid();
  const staging = await mkdtemp(join(parent, '.word-packet-'));
  try {
    await write(staging, 'run-report.json', loaded.reportBytes);
    await write(staging, 'packet.json', packet);
    for (const row of selected) {
      const prefix = 'cases/' + row.pair.caseId + '/';
      await write(staging, prefix + 'original.docx', row.original, 0o400);
      await write(staging, prefix + 'candidate.docx', row.final, 0o400);
      await write(staging, prefix + 'preparation-binding.json', row.binding);
      await write(staging, prefix + 'preparation-receipt.json', row.receipt);
      await write(staging, prefix + 'preparation-audit.json', row.audit);
      await write(staging, 'sheets/' + row.pair.caseId + '.json', createSheet(packet, row.pair));
    }
    for (const folder of ['evidence', 'working', 'records'])
      await mkdir(join(staging, folder), { mode: 0o700 });
    await write(
      staging,
      'INSTRUCTIONS.txt',
      'Owned synthetic Word acceptance packet. No artifact is approved.\n' +
        'Inspect and complete sheets on the selected native Word platform. Return the completed private packet to the Linux operator for import and summary; the CLI is Linux-only.\n' +
        'Open immutable cases/<case>/original.docx and candidate.docx locally in Microsoft Word.\n' +
        'Use Word on ' +
        platform +
        ', Print Layout and All Markup; inspect every page/story, comments, inherited revisions, tables, fields, fonts and layout.\n' +
        'Keep AutoSave off. Do not update fields in the reviewed candidate. Confirm absent features where applicable.\n' +
        'Save a separate local working/<case>-roundtrip.docx, close and reopen that copy. Never replace either immutable input.\n' +
        'Place PNG/JPEG/PDF evidence under evidence/. Complete the matching sheets/<case>.json.\n' +
        'A repair prompt, unexplained XML change, field/font/protection change or incomplete check requires needs-attention.\n' +
        'Run document:word-review record to retain a hash-bound, unverified human attestation.\n' +
        'Windows/web are separate observations; a Mac result does not establish either. Do not upload this packet automatically.\n',
    );
    await rename(staging, target);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
  return {
    packetSha256: packet.packetSha256,
    platform,
    includedCases: selected.length,
    totalPrepared: loaded.pairs.length,
    nativeObservationStatus: 'not-run',
    artifactApproved: false,
  };
}

export async function loadPacket(path) {
  const root = await privateRoot(path);
  const packet = await jsonFile(root, 'packet.json');
  validatePacket(packet);
  if (sha256(await boundedFile(root, 'run-report.json')) !== packet.reportSha256) invalid();
  for (const pair of packet.pairs) {
    const prefix = 'cases/' + pair.caseId + '/';
    const original = await boundedFile(root, prefix + 'original.docx', 5_242_880);
    const final = await boundedFile(root, prefix + 'candidate.docx', 524_288);
    if (
      sha256(original) !== pair.originalSha256 ||
      original.length !== pair.originalByteLength ||
      sha256(final) !== pair.finalSha256 ||
      final.length !== pair.finalByteLength ||
      canonicalSha(await jsonFile(root, prefix + 'preparation-binding.json')) !==
        pair.preparationBindingSha256 ||
      canonicalSha(await jsonFile(root, prefix + 'preparation-receipt.json')) !==
        pair.receiptSha256 ||
      canonicalSha(await jsonFile(root, prefix + 'preparation-audit.json')) !== pair.auditSha256
    )
      invalid();
  }
  return { root, packet };
}
const evidenceType = (bytes) =>
  bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    ? 'png'
    : bytes.subarray(0, 5).toString('ascii') === '%PDF-'
      ? 'pdf'
      : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
        ? 'jpeg'
        : invalid();

export async function recordObservation({ packet: path, sheet: file }) {
  const root = await privateRoot(path);
  const lock = join(root, '.word-record-lock');
  let held = false;
  for (let attempt = 0; attempt < 200 && !held; ++attempt) {
    try {
      await mkdir(lock, { mode: 0o700 });
      held = true;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        await privateRoot(lock);
      } catch (inspection) {
        if (inspection.code === 'ENOENT') continue;
        throw inspection;
      }
      await new Promise((done) => setTimeout(done, 25));
    }
  }
  if (!held) throw new Error('WORD_ACCEPTANCE_PACKET_BUSY');
  try {
    return await appendObservation({ packet: root, sheet: file });
  } finally {
    await rmdir(lock);
  }
}

async function appendObservation({ packet: path, sheet: file }) {
  const { root, packet } = await loadPacket(path);
  const recordsDirectory = await privateRoot(join(root, 'records'));
  const sheet = await jsonFile(root, file);
  const pair = validateSheet(sheet, packet);
  const entries = await readdir(recordsDirectory, { withFileTypes: true });
  if (
    entries.some((entry) => !entry.isDirectory() || !/^[a-f0-9-]{36}$/u.test(entry.name)) ||
    entries.length > MAX_RECORDS ||
    (entries.length === MAX_RECORDS && !entries.some((entry) => entry.name === sheet.observationId))
  )
    invalid();
  const evidenceBytes = [];
  for (const evidence of sheet.evidenceFiles)
    evidenceBytes.push(await boundedFile(root, evidence, 10_485_760));
  if (evidenceBytes.reduce((sum, bytes) => sum + bytes.length, 0) > 52_428_800) invalid();
  const evidence = evidenceBytes.map((bytes, index) => ({
    file: sheet.evidenceFiles[index],
    sha256: sha256(bytes),
    byteLength: bytes.length,
    type: evidenceType(bytes),
  }));
  const auditImplementationSha256 = await auditIdentity();
  const staging = await mkdtemp(join(root, '.word-observation-'));
  let roundtripAudit = null;
  try {
    if (sheet.roundTripFile !== null) {
      const bytes = await boundedFile(root, sheet.roundTripFile, 5_242_880);
      await write(staging, 'roundtrip.docx', bytes);
      await write(
        staging,
        'candidate.docx',
        await boundedFile(root, 'cases/' + pair.caseId + '/candidate.docx', 524_288),
      );
      roundtripAudit = audit(new URL('./roundtrip.py', import.meta.url), [
        join(staging, 'candidate.docx'),
        join(staging, 'roundtrip.docx'),
      ]);
      if (roundtripAudit.roundtripSha256 !== sha256(bytes)) invalid();
    }
    const record = createRecord({
      sheet,
      packet,
      evidence,
      roundtripAudit,
      auditImplementationSha256,
      recordedAt: new Date().toISOString(),
    });
    for (let index = 0; index < evidence.length; ++index)
      await write(staging, 'evidence/' + index + '.' + evidence[index].type, evidenceBytes[index]);
    await write(staging, 'record.json', record);
    await loadPacket(root); // Original and candidate authority is checked again before the append.
    if ((await auditIdentity()) !== auditImplementationSha256) invalid();
    await privateRoot(recordsDirectory);
    const destination = join(recordsDirectory, sheet.observationId);
    const replay = async () => {
      const existing = await retainedRecord(root, packet, sheet.observationId);
      if (existing.submissionSha256 !== record.submissionSha256) invalid();
      return {
        observationId: sheet.observationId,
        observationSha256: existing.observationSha256,
        replay: true,
        artifactApproved: false,
      };
    };
    const exists = await lstat(destination).then(
      () => true,
      (error) => {
        if (error.code === 'ENOENT') return false;
        throw error;
      },
    );
    if (exists) return await replay();
    try {
      await rename(staging, destination);
    } catch (error) {
      if (!['EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
      return await replay();
    }
    return {
      observationId: sheet.observationId,
      observationSha256: record.observationSha256,
      replay: false,
      artifactApproved: false,
    };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function retainedRecord(root, packet, observationId) {
  const prefix = 'records/' + observationId + '/';
  const record = await jsonFile(root, prefix + 'record.json');
  validateRecord(record, packet);
  if (record.sheet.observationId !== observationId) invalid();
  for (let index = 0; index < record.evidence.length; ++index) {
    const item = record.evidence[index];
    const bytes = await boundedFile(
      root,
      prefix + 'evidence/' + index + '.' + item.type,
      10_485_760,
    );
    if (sha256(bytes) !== item.sha256 || bytes.length !== item.byteLength) invalid();
  }
  if (record.roundtripAudit) {
    const bytes = await boundedFile(root, prefix + 'roundtrip.docx', 5_242_880);
    const candidate = await boundedFile(root, prefix + 'candidate.docx', 524_288);
    const pair = packet.pairs.find((item) => item.pairSha256 === record.sheet.pairSha256);
    if (
      sha256(bytes) !== record.roundtripAudit.roundtripSha256 ||
      bytes.length !== record.roundtripAudit.roundtripByteLength ||
      sha256(candidate) !== pair.finalSha256 ||
      candidate.length !== pair.finalByteLength ||
      (await auditIdentity()) !== record.auditImplementationSha256
    )
      invalid();
    const reproduced = audit(new URL('./roundtrip.py', import.meta.url), [
      join(root, prefix, 'candidate.docx'),
      join(root, prefix, 'roundtrip.docx'),
    ]);
    if (
      canonicalSha(reproduced) !== canonicalSha(record.roundtripAudit) ||
      (await auditIdentity()) !== record.auditImplementationSha256
    )
      invalid();
  }
  return record;
}

export async function summary(path) {
  const { root, packet } = await loadPacket(path);
  await privateRoot(join(root, 'records'));
  const records = [];
  const entries = await readdir(join(root, 'records'), { withFileTypes: true });
  if (entries.length > MAX_RECORDS) invalid();
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    if (!entry.isDirectory() || !/^[a-f0-9-]{36}$/u.test(entry.name)) invalid();
    records.push(await retainedRecord(root, packet, entry.name));
  }
  return summarize(packet, records);
}
