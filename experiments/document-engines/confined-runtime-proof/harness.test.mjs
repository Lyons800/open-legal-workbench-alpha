// Actual compiled engine observations. There is deliberately no controller-side engine import.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { assertCleanObservation, assertHistoricalUnchanged, prepareHarness } from './controls.mjs';
import { runConfined, ConfinedRuntimeError } from './linux.mjs';
import { decodeProjectResponse, encodeProjectRequest, sha256 } from './protocol.mjs';

let harness;
const records = [];
before(async () => {
  harness = await prepareHarness();
});
after(async () => {
  if (!harness) return;
  await assertHistoricalUnchanged(harness.historical);
  if (process.env.LEGAL_DOCX_CONFINED_REPORT_DIRECTORY && records.length === 4) {
    await writeFile(
      join(process.env.LEGAL_DOCX_CONFINED_REPORT_DIRECTORY, 'projection.json'),
      JSON.stringify({
        records,
        historical: harness.historical,
        engineIdentity: harness.bundle.engineIdentity,
        manifestSha256: harness.bundle.manifestSha256,
        stagedAssetCount: harness.bundle.manifest.entries.length,
      }) + '\n',
    );
  }
});

test(
  'four owned DOCX controls resolve exact repeated body, cell and Unicode source paths inside the confinement',
  { timeout: 120_000 },
  async () => {
    for (const control of harness.controls) {
      const originalHash = sha256(control.bytes);
      const result = await runConfined({
        bundleDirectory: harness.bundle.bundleDirectory,
        manifestSha256: harness.bundle.manifestSha256,
        input: encodeProjectRequest(control, harness.bundle),
        program: 'project',
      });
      assertCleanObservation(result.resourceObservation);
      assert.equal(result.resourceObservation.probeStarted, false);
      assert.equal(result.resourceObservation.manifestSha256, harness.bundle.manifestSha256);
      assert.equal(result.resourceObservation.exitCode, 0);
      assert.equal(result.resourceObservation.signal, null);
      assert.equal(result.resourceObservation.timedOut, false);
      assert.equal(result.resourceObservation.outputLimit, false);
      assert.deepEqual(result.inheritedDescriptorReceipts, []);
      const record = decodeProjectResponse(result.stdout, control, harness.bundle);
      // Every path/hash/version is checked against the independent Python projection by the decoder.
      assert.equal(record.versionBefore, 0);
      assert.equal(record.versionAfter, 0);
      assert.equal(record.candidateProduced, false);
      assert.equal(record.saveAttempted, false);
      assert.equal(sha256(control.bytes), originalHash);
      records.push({ ...record, resourceObservation: result.resourceObservation });
    }
    assert.equal(records.length, 4);
    assert.equal(
      records.reduce((sum, row) => sum + row.resolvedBindings, 0),
      14,
    );
    assert.equal(
      records.reduce((sum, row) => sum + row.sourceOutOfProfile.length, 0),
      1,
    );
    assert.ok(records.every((row) => row.repeatedReadManifestUnchanged));
  },
);

test(
  'mismatched source hash and stale bundle identity refuse in the actual child without a projection',
  { timeout: 60_000 },
  async () => {
    const control = harness.controls[0];
    const original = JSON.parse(
      Buffer.from(encodeProjectRequest(control, harness.bundle)).toString('utf8'),
    );
    for (const key of ['inputSha256', 'runtimeManifestSha256']) {
      const value = { ...original, [key]: '0'.repeat(64) };
      await assert.rejects(
        runConfined({
          bundleDirectory: harness.bundle.bundleDirectory,
          manifestSha256: harness.bundle.manifestSha256,
          input: Buffer.from(JSON.stringify(value) + '\n'),
          program: 'project',
        }),
        (error) => {
          assert.ok(error instanceof ConfinedRuntimeError);
          assert.equal(error.message, 'DOCX_RUNTIME_UNAVAILABLE');
          assertCleanObservation(error.resourceObservation);
          assert.notEqual(error.resourceObservation.exitCode, 0);
          assert.equal(error.resourceObservation.probeStarted, false);
          return true;
        },
      );
    }
  },
);

test('staged bundle files and original synthetic inputs retain exact hashes after all jobs', async () => {
  for (const entry of harness.bundle.manifest.entries) {
    assert.equal(
      sha256(await readFile(join(harness.bundle.bundleDirectory, entry.path))),
      entry.sha256,
    );
  }
  for (const control of harness.controls)
    assert.equal(sha256(control.bytes), control.fixture.sha256);
});
