import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { execFile } from 'node:child_process';
import { containerParserChecks } from './container-parser-probe.mjs';
import {
  applicationContainerPolicy,
  cleanHostArguments,
  imageOperatorFailureSummary,
  OwnedDockerResources,
  readDockerCommandResult,
  runOwnedParserProbe,
  containerHealthcheckState,
  requireRuntimeInvariant,
  ownedApiEndpoint,
  requireRuntimeRunning,
} from './container-clean-host.mjs';

const runId = 'a'.repeat(32),
  image = `sha256:${'b'.repeat(64)}`;
function dockerFixture() {
  const calls = [],
    objects = new Map();
  let serial = 0,
    replaceLabels = false,
    failedCreate = false,
    failedRemoval = false;
  const execute = async (args) => {
    calls.push(args);
    if (args.includes('create')) {
      if (failedCreate) throw new Error('private engine diagnostics');
      const kind = args[0] === 'create' ? 'container' : args[0];
      const name = kind === 'container' ? args[args.indexOf('--name') + 1] : args.at(-1);
      const labels = {};
      for (let i = 0; i < args.length; i++)
        if (args[i] === '--label') {
          const [key, value] = args[i + 1].split('=');
          labels[key] = value;
        }
      const id = kind === 'volume' ? name : (++serial).toString(16).padStart(64, '0');
      objects.set(
        id,
        kind === 'container'
          ? { Id: id, Name: `/${name}`, Config: { Labels: labels }, State: { Running: true } }
          : { Id: id, Name: name, Labels: labels, CreatedAt: '2026-10-31T00:00:00Z' },
      );
      return id;
    }
    if (args[1] === 'inspect') {
      const value = JSON.parse(JSON.stringify(objects.get(args[2])));
      if (replaceLabels) {
        if (value.Config) value.Config.Labels = {};
        else value.Labels = {};
      }
      return JSON.stringify([value]);
    }
    if (args[0] === 'stop') {
      objects.get(args.at(-1)).State.Running = false;
      return args.at(-1);
    }
    if (args[0] === 'rm' || args[1] === 'rm') {
      if (failedRemoval) throw new Error('private removal failure');
      objects.delete(args.at(-1));
      return args.at(-1);
    }
    throw new Error('unexpected Docker command');
  };
  return {
    execute,
    calls,
    objects,
    substituteLabels() {
      replaceLabels = true;
    },
    failCreate() {
      failedCreate = true;
    },
    failRemoval() {
      failedRemoval = true;
    },
  };
}

test('clean-host CLI accepts only immutable image and canonical new report target shape', () => {
  assert.deepEqual(cleanHostArguments(['--image', image, '--report', '/owned/report.json']), {
    image,
    report: '/owned/report.json',
  });
  for (const args of [
    [],
    ['--image', 'latest', '--report', '/owned/report.json'],
    ['--image', `${image}\n`, '--report', '/owned/report.json'],
    ['--image', image, '--report', 'relative'],
    ['--image', image, '--report', '/owned/../report.json'],
    ['--image', image, '--report', '/owned/report.json', '--database', 'postgres://existing'],
  ])
    assert.throws(() => cleanHostArguments(args), /refused/u);
});

test('application runtime policy keeps nonroot read-only no-capability bounded execution with scoped security', () => {
  const policy = applicationContainerPolicy({
    network: 'c'.repeat(64),
    securityDirectory: '/owned/security',
  });
  for (const pair of [
    ['--user', '10001:10001'],
    ['--cap-drop', 'ALL'],
    ['--security-opt', 'no-new-privileges:true'],
    ['--security-opt', 'seccomp=/owned/security/seccomp.json'],
    ['--security-opt', 'apparmor=legal-workbench-container-v1'],
    ['--memory', '512m'],
    ['--pids-limit', '128'],
    ['--ipc', 'private'],
    ['--cgroupns', 'private'],
    ['--memory-swap', '512m'],
  ])
    assert.ok(policy.some((value, index) => value === pair[0] && policy[index + 1] === pair[1]));
  assert.ok(policy.includes('--read-only'));
  assert.ok(policy.includes('--init'));
  assert.equal(
    policy.some((value) => /privileged|unconfined|SYS_ADMIN|host$/.test(value)),
    false,
  );
  assert.ok(policy.includes('/tmp:rw,noexec,nosuid,nodev,size=16777216,mode=1777'));
  for (const network of ['existing-name', `${'c'.repeat(64)}\n`])
    assert.throws(() =>
      applicationContainerPolicy({ network, securityDirectory: '/owned/security' }),
    );
});

test('cleanup uses captured immutable IDs in container-volume-network order without forced or broad cleanup', async () => {
  const fake = dockerFixture(),
    owned = new OwnedDockerResources(fake.execute, runId);
  const network = await owned.create('network', ['--internal']);
  const volume = await owned.create('volume', []);
  const container = await owned.create('container', ['--network', network.id, image, 'api']);
  await assert.rejects(owned.stop({ ...container }), /refused/u);
  await owned.cleanup();
  assert.equal(fake.objects.size, 0);
  const removals = fake.calls.filter((args) => args[0] === 'rm' || args[1] === 'rm');
  assert.deepEqual(removals, [
    ['rm', container.id],
    ['volume', 'rm', volume.id],
    ['network', 'rm', network.id],
  ]);
  assert.equal(
    fake.calls.some(
      (args) => args.includes('--force') || args.includes('prune') || args.includes('--all'),
    ),
    false,
  );
});

test('label substitution refuses cleanup before any stop or remove', async () => {
  const fake = dockerFixture(),
    owned = new OwnedDockerResources(fake.execute, runId);
  await owned.create('container', [image, 'api']);
  fake.substituteLabels();
  await assert.rejects(owned.cleanup(), /refused/u);
  assert.equal(
    fake.calls.some((args) => args[0] === 'stop' || args[0] === 'rm'),
    false,
  );
  assert.equal(fake.objects.size, 1);
});

test('unsuccessful creation grants no cleanup capability; failed removal remains a failure', async () => {
  const fake = dockerFixture(),
    owned = new OwnedDockerResources(fake.execute, runId);
  fake.failCreate();
  await assert.rejects(owned.create('network', ['--internal']));
  await owned.cleanup();
  assert.equal(
    fake.calls.some((args) => args[1] === 'rm'),
    false,
  );
  const second = dockerFixture(),
    secondOwned = new OwnedDockerResources(second.execute, runId);
  await secondOwned.create('volume', []);
  second.failRemoval();
  await assert.rejects(secondOwned.cleanup());
  assert.equal(second.objects.size, 1);
});

test('immutable container IDs and volume creation identity cannot be substituted beneath retained names and labels', async () => {
  const fake = dockerFixture(),
    owned = new OwnedDockerResources(fake.execute, runId);
  const container = await owned.create('container', [image, 'api']);
  fake.objects.get(container.id).Id = 'f'.repeat(64);
  await assert.rejects(owned.inspect(container), /refused/u);
  const second = dockerFixture(),
    volumeOwned = new OwnedDockerResources(second.execute, runId);
  const volume = await volumeOwned.create('volume', []);
  second.objects.get(volume.id).CreatedAt = '2026-11-01T00:00:00Z';
  await assert.rejects(volumeOwned.cleanup(), /refused/u);
  assert.equal(
    second.calls.some((args) => args[1] === 'rm'),
    false,
  );
});

test('operator diagnostic summaries expose only fixed categories, numeric exits and allowlisted commands', () => {
  const privateValue = 'postgresql://private:SECRET@firm.example/db\nInjected diagnostic: SECRET';
  assert.deepEqual(
    imageOperatorFailureSummary('migrate', '1', {
      stderr: `Migration refused or unavailable; database diagnostics were withheld.\n${privateValue}`,
    }),
    { command: 'migrate', exit: 1, category: 'migration-refused' },
  );
  assert.deepEqual(
    imageOperatorFailureSummary('parserVerify', '1', {
      stderr: JSON.stringify({
        profile: 'linux-container-bubblewrap-v1',
        status: 'unavailable',
        privateValue,
      }),
    }),
    { command: 'parserVerify', exit: 1, category: 'parser-unavailable' },
  );
  assert.deepEqual(
    imageOperatorFailureSummary('preflight', '1', {
      stdout: JSON.stringify({ status: 'role-refused', privateValue }),
    }),
    { command: 'preflight', exit: 1, category: 'preflight-role-refused' },
  );
  for (const streams of [
    { stdout: privateValue, stderr: privateValue },
    { stderr: 'Container runtime refused or unavailable. INJECTED SECRET' },
    { stderr: 'SECRET'.repeat(20000) },
  ]) {
    const summary = imageOperatorFailureSummary('identity-link', '137', streams);
    assert.deepEqual(summary, { command: 'identity-link', exit: 137, category: 'unclassified' });
    assert.equal(JSON.stringify(summary).includes('SECRET'), false);
  }
  for (const command of ['identity-unknown', 'migrate\nSECRET', privateValue])
    assert.throws(() => imageOperatorFailureSummary(command, '1'));
  for (const exit of ['1\nSECRET', '256', '01', '-1', 1])
    assert.throws(() => imageOperatorFailureSummary('migrate', exit));
});

test('parser startup summaries preserve only exact owned operation-stage-reason diagnostic triples', () => {
  const safe = { operation: 'extraction', stage: 'namespace', reason: 'permission-denied' };
  const summarize = (diagnostic, fields = {}) =>
    imageOperatorFailureSummary('parserVerify', '1', {
      stderr: JSON.stringify({
        profile: 'linux-container-bubblewrap-v1',
        status: 'unavailable',
        diagnostic,
        ...fields,
      }),
    });
  assert.deepEqual(summarize(safe), {
    command: 'parserVerify',
    exit: 1,
    category: 'parser-unavailable',
    diagnostic: safe,
  });
  assert.deepEqual(
    summarize({ operation: 'binding', stage: 'protocol', reason: 'unknown' }).diagnostic,
    { operation: 'binding', stage: 'protocol', reason: 'unknown' },
  );
  for (const diagnostic of [
    null,
    [],
    'SECRET',
    { ...safe, operation: 'extraction\nSECRET' },
    { ...safe, stage: '/private/SECRET' },
    { ...safe, reason: 'permission-denied SECRET' },
    { ...safe, private: 'SECRET' },
    { operation: 'extraction', reason: 'refused' },
  ]) {
    const summary = summarize(diagnostic);
    assert.deepEqual(summary, { command: 'parserVerify', exit: 1, category: 'parser-unavailable' });
    assert.equal(JSON.stringify(summary).includes('SECRET'), false);
  }
  for (const stage of [
    'root-propagation',
    'tmpfs-mount',
    'proc-mount',
    'devpts-mount',
    'bind-mount',
    'remount',
    'pivot-root',
    'oldroot-detach',
  ])
    assert.equal(summarize({ ...safe, stage }).diagnostic.stage, stage);
  assert.equal(summarize(safe, { private: 'SECRET' }).diagnostic, undefined);
});

test('Docker results wait for final stdout and stderr after process exit, before close', async () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => {};
  let settled = false;
  const result = readDockerCommandResult(child, { captureStreams: true }).then((value) => {
    settled = true;
    return value;
  });
  child.emit('exit', 0);
  await Promise.resolve();
  assert.equal(settled, false);
  child.stdout.emit('data', Buffer.from('final report'));
  child.stderr.emit('data', Buffer.from('final diagnostic'));
  child.emit('close', 0);
  assert.deepEqual(await result, { stdout: 'final report', stderr: 'final diagnostic' });
});

test('binary Docker capture preserves custom archive bytes across chunks without UTF-8 conversion', async () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => assert.fail('A bounded binary archive must not terminate its reader');
  const bytes = Buffer.concat([
    Buffer.from('PGDMP'),
    Buffer.from([0x00, 0xff, 0xc3, 0xa9, 0x80, 0x00, 0xfe, 0xf0, 0x9f, 0x98, 0x80]),
  ]);
  const result = readDockerCommandResult(child, {
    binaryOutput: true,
    requireEmptyStderr: true,
    maxBuffer: bytes.length,
  });
  for (const byte of bytes) child.stdout.emit('data', Buffer.from([byte]));
  child.emit('exit', 0);
  child.emit('close', 0);
  const archive = await result;
  assert.ok(Buffer.isBuffer(archive));
  assert.deepEqual(archive, bytes);
});

test('real execFile buffer streams retain invalid UTF-8 and NUL archive bytes', async () => {
  const bytes = Buffer.from([80, 71, 68, 77, 80, 0, 255, 128, 192, 240, 159, 152, 128]);
  const child = execFile(
    process.execPath,
    ['-e', `process.stdout.write(Buffer.from(${JSON.stringify([...bytes])}))`],
    { encoding: 'buffer', maxBuffer: bytes.length, timeout: 5000 },
  );
  const archive = await readDockerCommandResult(child, {
    binaryOutput: true,
    requireEmptyStderr: true,
    maxBuffer: bytes.length,
  });
  assert.ok(Buffer.isBuffer(archive));
  assert.deepEqual(archive, bytes);
});

test('binary capture refuses a real accidentally decoded execFile stream', async () => {
  const child = execFile(
    process.execPath,
    ['-e', 'process.stdout.write(Buffer.from([80,71,68,77,80,0,255,128,192]))'],
    { timeout: 5000 },
  );
  await assert.rejects(
    readDockerCommandResult(child, { binaryOutput: true, requireEmptyStderr: true }),
    { message: 'Owned container verification refused or failed.' },
  );
});

test('binary Docker capture refuses stderr, failure, conflicting output mode and saturating output', async () => {
  for (const scenario of ['stderr', 'exit', 'mode', 'overflow']) {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    let kills = 0;
    child.kill = () => {
      kills++;
    };
    const result = readDockerCommandResult(child, {
      binaryOutput: true,
      requireEmptyStderr: true,
      maxBuffer: 8,
      captureStreams: scenario === 'mode',
    });
    child.stdout.emit('data', Buffer.from('PGDMP'));
    if (scenario === 'stderr') child.stderr.emit('data', Buffer.from('SECRET'));
    if (scenario === 'overflow') {
      child.stdout.emit('data', Buffer.alloc(4));
      for (let index = 0; index < 1000; index++) child.stdout.emit('data', Buffer.from('SECRET'));
    }
    child.emit('close', scenario === 'exit' ? 1 : 0);
    await assert.rejects(result, {
      message: 'Owned container verification refused or failed.',
    });
    assert.equal(kills, scenario === 'overflow' ? 1 : 0);
  }
});

test('owned probe outcome comes from stopped container state and complete strict Docker logs, not successful attach CLI', async () => {
  for (const scenario of [
    'failed-child',
    'still-running',
    'invalid-report',
    'missing-logs',
    'valid',
  ]) {
    const fake = dockerFixture();
    const execute = async (args, options) => {
      if (args[0] === 'start') {
        fake.objects.get(args.at(-1)).State = {
          Running: scenario === 'still-running',
          ExitCode: scenario === 'failed-child' ? 1 : 0,
        };
        return '';
      }
      if (args[0] === 'logs') {
        if (scenario === 'missing-logs') throw new Error('Private log transport SECRET');
        if (scenario === 'failed-child')
          return {
            stdout: '',
            stderr:
              '{"status":"unavailable","diagnostic":{"stage":"attestation-ready","reason":"timeout"}}',
          };
        return {
          stdout:
            scenario === 'invalid-report'
              ? 'SECRET'
              : JSON.stringify({
                  schemaVersion: 1,
                  profile: 'linux-container-bubblewrap-v1',
                  status: 'passed',
                  checks: [...containerParserChecks],
                }),
          stderr: '',
        };
      }
      return fake.execute(args, options);
    };
    const resources = new OwnedDockerResources(execute, runId),
      record = await resources.create('container', [image]);
    const operation = runOwnedParserProbe({
      resources,
      record,
      bytes: Buffer.from('owned script'),
      execute,
    });
    if (scenario === 'valid') assert.equal((await operation).status, 'passed');
    else
      await assert.rejects(operation, (error) => {
        assert.equal(error.message.includes('SECRET'), false);
        assert.ok(error.message.startsWith('Owned image parser probe failed ('));
        if (scenario === 'failed-child')
          assert.equal(
            error.message,
            'Owned image parser probe failed (stopped-state; attestation-ready/timeout).',
          );
        if (scenario === 'still-running') assert.ok(error.message.includes('stopped-state;'));
        if (['invalid-report', 'missing-logs'].includes(scenario))
          assert.ok(error.message.includes('report-validation;'));
        return true;
      });
  }
});

test('runtime metadata diagnostics expose only fixed health states and invariant names', () => {
  for (const [Test, expected] of [
    [undefined, 'absent'],
    [null, 'absent'],
    [['NONE'], 'none'],
    [['CMD', '/usr/local/bin/node', '/opt/container/healthcheck.mjs'], 'api'],
    [['CMD', 'PRIVATE SECRET'], 'other'],
  ])
    assert.equal(containerHealthcheckState({ Config: { Healthcheck: { Test } } }), expected);
  assert.equal(containerHealthcheckState({}), 'absent');
  assert.doesNotThrow(() => requireRuntimeInvariant('api', 'user', () => assert.equal(1, 1)));
  assert.throws(
    () => requireRuntimeInvariant('api', 'user', () => assert.equal('PRIVATE SECRET', '10001')),
    (error) => {
      assert.equal(error.message, 'Owned container runtime policy refused (api; user).');
      return true;
    },
  );
  assert.throws(
    () =>
      requireRuntimeInvariant('ingestion', 'mount-kind', () => {
        throw new Error('PRIVATE SOURCE PATH');
      }),
    (error) => {
      assert.equal(
        error.message,
        'Owned container runtime policy refused (ingestion; mount-kind).',
      );
      return true;
    },
  );
  assert.throws(() => requireRuntimeInvariant('PRIVATE', 'user', () => {}));
  assert.throws(() => requireRuntimeInvariant('api', 'PRIVATE', () => {}));
});

test('API routing accepts only the current owned internal bridge endpoint and rejects foreign or duplicate routes', () => {
  const id = 'a'.repeat(64),
    worker = 'b'.repeat(64),
    net = 'c'.repeat(64),
    endpoint = 'd'.repeat(64);
  const expected = {
    id: net,
    name: 'owned-network',
    subnet: '172.20.0.0/16',
    gateway: '172.20.0.1',
  };
  const fixture = () => ({
    expected,
    ownedContainerIds: [id, worker],
    container: {
      Id: id,
      HostConfig: { NetworkMode: net, PortBindings: {} },
      NetworkSettings: {
        Ports: { '4310/tcp': null },
        Networks: {
          'owned-network': {
            NetworkID: net,
            EndpointID: endpoint,
            IPAddress: '172.20.0.3',
            IPPrefixLen: 16,
            GlobalIPv6Address: '',
          },
        },
      },
    },
    network: {
      Id: net,
      Name: 'owned-network',
      Driver: 'bridge',
      Scope: 'local',
      Internal: true,
      IPAM: { Config: [{ Subnet: expected.subnet, Gateway: expected.gateway }] },
      Containers: {
        [id]: { EndpointID: endpoint, IPv4Address: '172.20.0.3/16', IPv6Address: '' },
        [worker]: { EndpointID: 'e'.repeat(64), IPv4Address: '172.20.0.4/16', IPv6Address: '' },
      },
    },
  });
  assert.deepEqual(ownedApiEndpoint(fixture()), { hostname: '172.20.0.3', port: 4310 });
  const broad = fixture();
  broad.expected = { ...expected, subnet: '10.0.0.0/7', gateway: '10.0.0.1' };
  broad.network.IPAM.Config = [{ Subnet: broad.expected.subnet, Gateway: broad.expected.gateway }];
  broad.container.NetworkSettings.Networks['owned-network'].IPAddress = '10.0.0.3';
  broad.container.NetworkSettings.Networks['owned-network'].IPPrefixLen = 7;
  broad.network.Containers[id].IPv4Address = '10.0.0.3/7';
  broad.network.Containers[worker].IPv4Address = '10.0.0.4/7';
  assert.throws(() => ownedApiEndpoint(broad), /refused/);
  const mutations = [
    (value) => {
      value.container.NetworkSettings.Networks['owned-network'].NetworkID = 'f'.repeat(64);
    },
    (value) => {
      value.container.NetworkSettings.Networks.extra = {};
    },
    (value) => {
      value.container.NetworkSettings.Networks['owned-network'].IPAddress = '8.8.8.8';
    },
    (value) => {
      value.network.Containers[worker].IPv4Address = '172.20.0.3/16';
    },
    (value) => {
      value.network.Containers['f'.repeat(64)] = { IPv4Address: '172.20.0.5/16' };
    },
    (value) => {
      value.container.HostConfig.NetworkMode = 'host';
    },
    (value) => {
      value.container.HostConfig.PortBindings = {
        '4310/tcp': [{ HostIp: '0.0.0.0', HostPort: '4310' }],
      };
    },
    (value) => {
      value.container.NetworkSettings.Networks['owned-network'].IPAddress = expected.gateway;
    },
    (value) => {
      value.network.Containers[id].EndpointID = 'f'.repeat(64);
    },
    (value) => {
      value.network.IPAM.Config[0].Subnet = '172.21.0.0/16';
    },
    (value) => {
      value.network.Internal = false;
    },
  ];
  for (const mutate of mutations) {
    const value = fixture();
    mutate(value);
    assert.throws(() => ownedApiEndpoint(value), /refused/);
  }
});

test('startup process failures expose only fixed service and bounded exit, never daemon state errors', () => {
  assert.doesNotThrow(() => requireRuntimeRunning('api', { Running: true }));
  assert.throws(
    () =>
      requireRuntimeRunning('ingestion', { Running: false, ExitCode: 1, Error: 'PRIVATE SECRET' }),
    (error) => error.message === 'Owned container runtime stopped (ingestion; exit 1).',
  );
  assert.throws(
    () => requireRuntimeRunning('api', { Running: false, ExitCode: 'PRIVATE SECRET' }),
    (error) => error.message === 'Owned container runtime stopped (api; exit unknown).',
  );
});
