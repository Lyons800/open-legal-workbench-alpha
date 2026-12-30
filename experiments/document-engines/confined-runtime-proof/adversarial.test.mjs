// Actual hostile child controls; setup failures and missing kernel observations never pass a gate.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { mkdir, readlink, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import {
  assertCleanObservation,
  assertHistoricalUnchanged,
  assertProbeStarted,
  decodeProbe,
  encodeProbe,
  prepareHarness,
} from './controls.mjs';
import { ConfinedRuntimeError, runConfined } from './linux.mjs';

let harness;
const records = [];
before(async () => {
  harness = await prepareHarness();
});
after(async () => {
  if (!harness) return;
  await assertHistoricalUnchanged(harness.historical);
  if (process.env.LEGAL_DOCX_CONFINED_REPORT_DIRECTORY)
    await writeFile(
      join(process.env.LEGAL_DOCX_CONFINED_REPORT_DIRECTORY, 'adversarial.json'),
      JSON.stringify(records) + '\n',
    );
});

async function successful(mode, metadata = {}, inheritedDescriptors = []) {
  const result = await runConfined({
    bundleDirectory: harness.bundle.bundleDirectory,
    manifestSha256: harness.bundle.manifestSha256,
    input: encodeProbe(mode, metadata),
    program: 'probe',
    inheritedDescriptors,
  });
  assertProbeStarted(result.resourceObservation);
  assert.equal(result.resourceObservation.manifestSha256, harness.bundle.manifestSha256);
  assert.equal(result.resourceObservation.exitCode, 0);
  assert.equal(result.resourceObservation.signal, null);
  assert.equal(result.resourceObservation.timedOut, false);
  assert.equal(result.resourceObservation.outputLimit, false);
  const receipt = decodeProbe(result.stdout, mode);
  records.push({
    mode,
    ...receipt,
    resourceObservation: result.resourceObservation,
    inheritedDescriptorReceipts: result.inheritedDescriptorReceipts,
  });
  return result;
}
async function refused(mode, check) {
  let refusal;
  await assert.rejects(
    runConfined({
      bundleDirectory: harness.bundle.bundleDirectory,
      manifestSha256: harness.bundle.manifestSha256,
      input: encodeProbe(mode),
      program: 'probe',
    }),
    (error) => {
      assert.ok(error instanceof ConfinedRuntimeError);
      assert.equal(error.message, 'DOCX_RUNTIME_UNAVAILABLE');
      assertProbeStarted(error.resourceObservation);
      assert.equal(error.resourceObservation.manifestSha256, harness.bundle.manifestSha256);
      check(error.resourceObservation);
      refusal = error.resourceObservation;
      return true;
    },
  );
  records.push({ mode, outcome: 'refused', resourceObservation: refusal });
}

test(
  'real host files, namespaces, credentials and listening socket stay unavailable',
  { timeout: 30_000 },
  async () => {
    assert.ok(!Object.hasOwn(process.env, 'LEGAL_DOCX_CONFINEMENT_TEST_SECRET'));
    const markerDirectory = join(harness.directory, 'unrelated-host-directory');
    await mkdir(markerDirectory);
    const marker = join(markerDirectory, 'synthetic-private-marker');
    await writeFile(marker, 'OWNED_SYNTHETIC_NOT_A_SECRET');
    const listener = createServer((socket) => socket.end());
    listener.listen(0, '127.0.0.1');
    await once(listener, 'listening');
    process.env.LEGAL_DOCX_CONFINEMENT_TEST_SECRET = 'OWNED_SYNTHETIC_NOT_A_SECRET';
    try {
      const hostNamespaceIds = Object.fromEntries(
        await Promise.all(
          ['user', 'mnt', 'pid', 'net', 'ipc', 'uts'].map(async (name) => [
            name,
            await readlink(`/proc/self/ns/${name}`),
          ]),
        ),
      );
      await successful('isolation', {
        syntheticPaths: [marker, markerDirectory],
        hostNamespaceIds,
        hostListenerPort: listener.address().port,
      });
    } finally {
      delete process.env.LEGAL_DOCX_CONFINEMENT_TEST_SECRET;
      await new Promise((resolve, reject) =>
        listener.close((error) => (error ? reject(error) : resolve())),
      );
    }
  },
);

for (const kind of ['file', 'directory', 'pipe', 'socket']) {
  for (const descriptor of [31, 511])
    test(
      `attested inherited ${kind} capability at descriptor ${descriptor} is absent from every child descriptor`,
      { timeout: 30_000 },
      async () => {
        const result = await successful('descriptors', {}, [{ kind, descriptor }]);
        assert.equal(result.inheritedDescriptorReceipts.length, 1);
        assert.equal(result.inheritedDescriptorReceipts[0].kind, kind);
        assert.equal(result.inheritedDescriptorReceipts[0].descriptor, descriptor);
        assert.match(result.inheritedDescriptorReceipts[0].dev, /^\d+$/);
        assert.match(result.inheritedDescriptorReceipts[0].ino, /^\d+$/);
      },
    );
}

test(
  'filesystem writes and creation of a mounted process are denied after actual entry execution',
  { timeout: 60_000 },
  async () => {
    await successful('writes');
    await successful('processes');
  },
);

test(
  'thread creation reaches the job kernel task limit and all descendants are reaped',
  { timeout: 30_000 },
  async () => {
    let result;
    try {
      result = await runConfined({
        bundleDirectory: harness.bundle.bundleDirectory,
        manifestSha256: harness.bundle.manifestSha256,
        input: encodeProbe('threads'),
        program: 'probe',
      });
    } catch (error) {
      assert.ok(error instanceof ConfinedRuntimeError);
      assertProbeStarted(error.resourceObservation);
      assert.ok(
        error.resourceObservation.pidsEvents.max > 0,
        'No kernel task-limit refusal observed',
      );
      assert.equal(error.resourceObservation.timedOut, false);
      assert.equal(error.resourceObservation.outputLimit, false);
      assert.equal(error.resourceObservation.memoryEvents.oom_kill, 0);
      assert.ok(
        error.resourceObservation.signal === 6 || error.resourceObservation.exitCode === 134,
        'Expected native pool initialization abort after kernel task refusal',
      );
      records.push({
        mode: 'threads',
        outcome: 'refused-at-kernel-task-limit',
        resourceObservation: error.resourceObservation,
      });
      return;
    }
    assertProbeStarted(result.resourceObservation);
    assert.ok(
      result.resourceObservation.pidsEvents.max > 0,
      'No kernel task-limit refusal observed',
    );
    const receipt = decodeProbe(result.stdout, 'threads');
    assert.equal(receipt.checks.requestedNativePoolSize, 128);
    records.push({ ...receipt, resourceObservation: result.resourceObservation });
  },
);

test(
  'stdout and stderr floods fail at the bounded output limit with cleanup',
  { timeout: 60_000 },
  async () => {
    for (const mode of ['stdout-flood', 'stderr-flood'])
      await refused(mode, (observation) => assert.equal(observation.outputLimit, true));
  },
);

test(
  'a valid early response cannot bypass the wall-clock deadline or cleanup',
  { timeout: 30_000 },
  async () => {
    await refused('early-success-hang', (observation) => assert.equal(observation.timedOut, true));
  },
);

test(
  'CPU exhaustion terminates after the actual static entry starts and reaps the scope',
  { timeout: 30_000 },
  async () => {
    await refused('cpu', (observation) => {
      assert.ok(
        [9, 24].includes(observation.signal) || [137, 152].includes(observation.exitCode),
        'Expected direct CPU-limit signal or pinned Bubblewrap monitor forwarding',
      );
      assert.ok(
        observation.cpuUsageUsec >= 14_900_000 && observation.cpuUsageUsec < 20_000_000,
        'Kernel CPU accounting does not establish the 15-second CPU limit',
      );
      assert.equal(observation.timedOut, false, 'Wall timeout does not establish the CPU budget');
      assert.equal(observation.outputLimit, false);
      assert.equal(observation.memoryEvents.oom_kill, 0);
      assert.equal(observation.pidsEvents.max, 0);
    });
  },
);

test(
  'touched memory exhaustion produces a kernel OOM kill within the job limit and cleanup',
  { timeout: 30_000 },
  async () => {
    await refused('memory', (observation) => {
      assert.ok(observation.memoryEvents.oom_kill > 0, 'No kernel OOM kill observed');
      assert.equal(observation.signal, 9);
      assert.equal(observation.timedOut, false);
    });
  },
);

test(
  'malformed, repeated and invalid UTF-8 output are refused after successful bounded child execution',
  { timeout: 90_000 },
  async () => {
    for (const mode of ['malformed', 'extra-output', 'invalid-utf8']) {
      const result = await runConfined({
        bundleDirectory: harness.bundle.bundleDirectory,
        manifestSha256: harness.bundle.manifestSha256,
        input: encodeProbe(mode),
        program: 'probe',
      });
      assertCleanObservation(result.resourceObservation);
      assertProbeStarted(result.resourceObservation);
      assert.equal(result.resourceObservation.exitCode, 0);
      assert.throws(() => decodeProbe(result.stdout, mode));
      records.push({
        mode,
        outcome: 'strict-decoder-refused',
        resourceObservation: result.resourceObservation,
      });
    }
  },
);

test(
  'explicit abort after actual probe entry waits for cgroup empty, child reap and stopped scope',
  { timeout: 15_000 },
  async () => {
    const controller = new globalThis.AbortController();
    let entered = false;
    await assert.rejects(
      runConfined({
        bundleDirectory: harness.bundle.bundleDirectory,
        manifestSha256: harness.bundle.manifestSha256,
        input: encodeProbe('early-success-hang'),
        program: 'probe',
        signal: controller.signal,
        onProbeStarted: () => {
          entered = true;
          controller.abort();
        },
      }),
      (error) => {
        assert.ok(error instanceof ConfinedRuntimeError);
        assert.equal(entered, true);
        assertProbeStarted(error.resourceObservation);
        assert.equal(error.resourceObservation.timedOut, false);
        assert.equal(error.resourceObservation.outputLimit, false);
        records.push({
          mode: 'explicit-abort-after-entry',
          status: 'refused',
          resourceObservation: error.resourceObservation,
        });
        return true;
      },
    );
  },
);
