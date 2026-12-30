import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, readlink, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

export const containerParserChecks = Object.freeze([
  'nonroot-empty-capabilities-no-new-privileges',
  'enforcing-apparmor-inherited-seccomp',
  'owned-docx-extraction-and-binding',
  'final-python-seven-kernel-namespaces-and-inherited-filter',
  'procless-environment-files-network-descriptors',
  'fork-thread-unshare-setns-denied',
  'clone3-denied-by-inherited-fixed-filter',
  'readonly-filesystem-and-hard-resources',
  'inheritable-file-directory-pipe-socket-capabilities-closed',
  'bounded-output-timeout-and-recovery',
]);

// Evaluate the exact owned classic-BPF policy, including architecture checks and argument loads.
// clone3 is not exposed by this deliberately minimal Python runtime; report that evidence as
// fixed-filter denial, separately from directly executed Python namespace/process probes.
export function evaluateParserFilter(bytes, syscall, arguments_ = []) {
  const input = Buffer.alloc(64);
  input.writeUInt32LE(syscall, 0);
  input.writeUInt32LE(0xc000003e, 4);
  arguments_.forEach((value, index) => input.writeUInt32LE(value, 16 + index * 8));
  let accumulator = 0;
  for (let pc = 0; pc < bytes.length / 8; pc++) {
    const at = pc * 8;
    const code = bytes.readUInt16LE(at);
    const yes = bytes[at + 2];
    const no = bytes[at + 3];
    const value = bytes.readUInt32LE(at + 4);
    if (code === 0x20) accumulator = input.readUInt32LE(value);
    else if (code === 0x15) pc += accumulator === value ? yes : no;
    else if (code === 0x45) pc += (accumulator & value) !== 0 ? yes : no;
    else if (code === 0x06) return value;
    else throw new Error('Unsupported fixed policy instruction.');
  }
  throw new Error('Incomplete fixed policy.');
}

export const containerProbeStages = Object.freeze([
  'outer-security',
  'fixed-filter',
  'owned-runtime',
  'fixture-setup',
  'attestation-launch',
  'attestation-parent',
  'attestation-startup',
  'attestation-ready',
  'attestation-status',
  'attestation-ancestry',
  'attestation-namespaces',
  'attestation-security',
  'attestation-recheck',
  'attestation-completion',
  'hostile-parser',
  'inherited-descriptors',
  'output-limit',
  'timeout-recovery',
  'unknown',
]);
export const containerProbeReasons = Object.freeze([
  'timeout',
  'output-limit',
  'permission-denied',
  'not-found',
  'refused',
  'unknown',
]);
class ContainerProbeFailure extends Error {
  constructor(stage, reason = 'refused') {
    super('Container parser verification refused.');
    this.diagnostic = Object.freeze({
      stage: containerProbeStages.includes(stage) ? stage : 'unknown',
      reason: containerProbeReasons.includes(reason) ? reason : 'unknown',
    });
  }
}
export function containerProbeFailureSummary(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > 4096) return undefined;
  try {
    const value = JSON.parse(text),
      detail = value?.diagnostic;
    if (
      Object.keys(value).sort().join(',') !== 'diagnostic,status' ||
      value.status !== 'unavailable' ||
      !detail ||
      typeof detail !== 'object' ||
      Array.isArray(detail) ||
      Object.keys(detail).sort().join(',') !== 'reason,stage' ||
      !containerProbeStages.includes(detail.stage) ||
      !containerProbeReasons.includes(detail.reason)
    )
      return undefined;
    return Object.freeze({ stage: detail.stage, reason: detail.reason });
  } catch {
    return undefined;
  }
}
const refusalReason = (error) =>
  error?.code === 'EACCES' || error?.code === 'EPERM'
    ? 'permission-denied'
    : error?.code === 'ENOENT'
      ? 'not-found'
      : 'refused';

const namespaceNames = ['user', 'mnt', 'pid', 'net', 'ipc', 'uts', 'cgroup'];
const probeRefused = () => new Error('Owned parser attestation refused.');

export function sandboxStatusPid(line) {
  if (typeof line !== 'string' || Buffer.byteLength(line) > 4096) throw probeRefused();
  let value;
  try {
    value = JSON.parse(line);
  } catch {
    throw probeRefused();
  }
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !Number.isSafeInteger(value['child-pid']) ||
    value['child-pid'] < 1 ||
    value['child-pid'] > 4194304
  )
    throw probeRefused();
  return value['child-pid'];
}

export function parseOwnedProcessIdentity(pid, value) {
  if (
    !Number.isSafeInteger(pid) ||
    pid < 1 ||
    pid > 4194304 ||
    typeof value !== 'string' ||
    !value.startsWith(`${pid} (`)
  )
    throw probeRefused();
  const fields = value
    .slice(value.lastIndexOf(')') + 2)
    .trim()
    .split(/\s+/);
  if (
    ['Z', 'X'].includes(fields[0]) ||
    !/^[0-9]+$/.test(fields[1] ?? '') ||
    !/^[0-9]+$/.test(fields[19] ?? '')
  )
    throw probeRefused();
  return { pid, parent: Number(fields[1]), started: fields[19] };
}
const kernelProcess = async (pid) =>
  parseOwnedProcessIdentity(pid, await readFile(`/proc/${pid}/stat`, 'utf8'));
const inode = async (path) => {
  const value = await stat(path, { bigint: true });
  return `${value.dev}:${value.ino}`;
};

/** Retain at most the byte budget; once overflowed, discard every later chunk. */
export class BoundedProbeOutput {
  #buffer = Buffer.alloc(0);
  #overflowed = false;
  #limit;
  constructor(limit) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 8192) throw probeRefused();
    this.#limit = limit;
  }
  append(chunk) {
    if (this.#overflowed) return false;
    if (
      !(chunk instanceof Uint8Array) ||
      chunk.byteLength > this.#limit - this.#buffer.byteLength
    ) {
      this.#overflowed = true;
      return false;
    }
    this.#buffer = Buffer.concat([this.#buffer, chunk]);
    return true;
  }
  get text() {
    return this.#buffer.toString('utf8');
  }
  get bytes() {
    return this.#buffer.byteLength;
  }
}

/** Reject even if a process cannot be killed or never closes its output descriptors. */
export async function withProbeDeadline(operation, milliseconds, onTimeout = () => {}) {
  if (!Number.isSafeInteger(milliseconds) || milliseconds < 1 || milliseconds > 10000)
    throw probeRefused();
  let timer;
  try {
    return await Promise.race([
      operation,
      new Promise((_accept, reject) => {
        timer = setTimeout(() => {
          try {
            onTimeout();
          } catch {
            /* The deadline still rejects. */
          }
          reject(probeRefused());
        }, milliseconds);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Observe the final exec'ed Python while an owned fixture parks on stdin, never from parser argv. */
export async function attestFinalParserNamespaces(invocation, python) {
  const args = [...invocation.arguments];
  const bwrap = args.indexOf('/usr/bin/bwrap');
  if (
    bwrap < 0 ||
    !invocation.filter ||
    args.includes('--json-status-fd') ||
    args.includes('--block-fd')
  )
    throw probeRefused();
  args.splice(bwrap + 1, 0, '--json-status-fd', '4');
  const child = spawn(invocation.command, args, {
    cwd: '/',
    detached: true,
    shell: false,
    env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
    stdio: ['pipe', 'pipe', 'pipe', 'pipe', 'pipe'],
  });
  const output = new BoundedProbeOutput(4096),
    diagnostics = new BoundedProbeOutput(4096),
    status = new BoundedProbeOutput(8192);
  let finished = false,
    timedOut = false,
    aborted = false,
    overflowed = false,
    leaderExited = false,
    birth,
    stage = 'launch';
  const kill = () => {
    if (!finished && !leaderExited && child.pid && birth) {
      try {
        assert.deepEqual(
          parseOwnedProcessIdentity(child.pid, readFileSync(`/proc/${child.pid}/stat`, 'utf8')),
          birth,
        );
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        /* Original group already gone. */
      }
    }
  };
  child.once('exit', () => {
    leaderExited = true;
  });
  try {
    if (child.pid)
      birth = parseOwnedProcessIdentity(child.pid, readFileSync(`/proc/${child.pid}/stat`, 'utf8'));
  } catch {
    /* A failed launch has no live process capability. */
  }
  const exited = new Promise((accept, reject) => {
    child.once('error', () => reject(probeRefused()));
    child.once('close', (code) => {
      finished = true;
      accept(code);
    });
  });
  void exited.catch(() => undefined);
  let rejectOutput;
  const outputFailure = new Promise((_accept, reject) => {
    rejectOutput = () => reject(probeRefused());
  });
  void outputFailure.catch(() => undefined);
  const failOutput = () => {
    aborted = true;
    rejectOutput();
    kill();
  };
  for (const [stream, target] of [
    [child.stdout, output],
    [child.stderr, diagnostics],
    [child.stdio[4], status],
  ]) {
    stream.on('data', (bytes) => {
      if (!target.append(bytes)) {
        overflowed = true;
        failOutput();
      }
    });
    stream.on('error', failOutput);
  }
  child.stdin.on('error', () => {});
  child.stdio[3].on('error', () => {});
  child.stdio[3].end(invocation.filter);
  try {
    const observe = async () => {
      stage = 'parent identity';
      const parentNamespaces = await Promise.all(
        namespaceNames.map((name) => inode(`/proc/self/ns/${name}`)),
      );
      const pythonIdentity = await inode(python);
      const inheritedAppArmor = await readFile('/proc/self/attr/current', 'utf8');
      const parentSecurity = await readFile('/proc/self/status', 'utf8');
      const parentFilters = /^Seccomp_filters:\s+([0-9]+)$/m.exec(parentSecurity);
      assert.ok(parentFilters && Number.isSafeInteger(Number(parentFilters[1])));
      const leader = await kernelProcess(child.pid);
      assert.deepEqual(leader, birth);
      stage = 'ready handshake';
      while (!output.text.startsWith('READY\n') || !status.text.includes('\n')) {
        if (finished || timedOut || aborted) throw probeRefused();
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      stage = 'owned process ancestry';
      const lines = status.text.trim().split('\n');
      const containerPid = sandboxStatusPid(lines[0]);
      const namespaceInit = await kernelProcess(containerPid);
      if (
        namespaceInit.parent !== leader.pid ||
        BigInt(namespaceInit.started) < BigInt(leader.started)
      )
        throw probeRefused();
      const queue = [{ identity: namespaceInit, depth: 0 }],
        seen = new Set(),
        identities = [];
      let parser;
      while (queue.length) {
        const { identity, depth } = queue.shift();
        if (seen.has(identity.pid) || seen.size >= 8 || depth > 3) throw probeRefused();
        seen.add(identity.pid);
        identities.push(identity);
        if ((await inode(`/proc/${identity.pid}/exe`)) === pythonIdentity) {
          const command = (await readFile(`/proc/${identity.pid}/cmdline`))
            .toString()
            .split('\0')
            .filter(Boolean);
          if (
            command.length !== 5 ||
            command[0] !== python ||
            command[1] !== '-I' ||
            command[2] !== '-B' ||
            command[3] !== '/parser.py' ||
            command[4] !== 'text/plain'
          )
            throw probeRefused();
          if (parser) throw probeRefused();
          parser = identity;
        }
        const children = (
          await readFile(`/proc/${identity.pid}/task/${identity.pid}/children`, 'utf8')
        ).trim();
        if (children)
          for (const value of children.split(/\s+/)) {
            if (!/^[1-9][0-9]{0,6}$/.test(value)) throw probeRefused();
            const descendant = await kernelProcess(Number(value));
            if (
              descendant.parent !== identity.pid ||
              BigInt(descendant.started) < BigInt(identity.started)
            )
              throw probeRefused();
            queue.push({ identity: descendant, depth: depth + 1 });
          }
      }
      if (!parser || parser.pid === namespaceInit.pid) throw probeRefused();
      stage = 'final namespaces';
      const finalNamespaces = await Promise.all(
        namespaceNames.map((name) => inode(`/proc/${parser.pid}/ns/${name}`)),
      );
      namespaceNames.forEach((_name, index) =>
        assert.notEqual(finalNamespaces[index], parentNamespaces[index]),
      );
      stage = 'final security';
      const security = await readFile(`/proc/${parser.pid}/status`, 'utf8');
      for (const field of ['CapInh', 'CapPrm', 'CapEff', 'CapBnd', 'CapAmb'])
        assert.match(security, new RegExp(`^${field}:\\s+0+$`, 'm'));
      assert.match(security, /^NoNewPrivs:\s+1$/m);
      assert.match(security, /^Seccomp:\s+2$/m);
      const filters = /^Seccomp_filters:\s+([0-9]+)$/m.exec(security);
      assert.ok(filters && Number(filters[1]) >= Number(parentFilters[1]) + 1);
      // The full container proof checks this parent is the exact enforcing profile above.
      // Compare actual final-process inheritance here, also usable by the owned host fixture.
      assert.equal(await readFile(`/proc/${parser.pid}/attr/current`, 'utf8'), inheritedAppArmor);
      stage = 'identity recheck';
      assert.deepEqual(await kernelProcess(leader.pid), leader);
      for (const identity of identities)
        assert.deepEqual(await kernelProcess(identity.pid), identity);
      assert.equal(await inode(`/proc/${parser.pid}/exe`), pythonIdentity);
      assert.deepEqual(
        await Promise.all(namespaceNames.map((name) => inode(`/proc/${parser.pid}/ns/${name}`))),
        finalNamespaces,
      );
      stage = 'parser completion';
      child.stdin.end('x');
      assert.equal(await exited, 0);
      assert.equal(timedOut, false);
      assert.equal(output.text, 'READY\nCOMPLETED\n');
      assert.equal(diagnostics.text, '');
    };
    await withProbeDeadline(Promise.race([observe(), outputFailure]), 10000, () => {
      timedOut = true;
      aborted = true;
      kill();
    });
  } catch (error) {
    const stages = {
      launch: 'attestation-launch',
      'parent identity': 'attestation-parent',
      'ready handshake': !output.text.startsWith('READY\n')
        ? status.text.includes('\n')
          ? 'attestation-ready'
          : 'attestation-startup'
        : 'attestation-status',
      'owned process ancestry': 'attestation-ancestry',
      'final namespaces': 'attestation-namespaces',
      'final security': 'attestation-security',
      'identity recheck': 'attestation-recheck',
      'parser completion': 'attestation-completion',
    };
    throw new ContainerProbeFailure(
      stages[stage],
      timedOut ? 'timeout' : overflowed ? 'output-limit' : refusalReason(error),
    );
  } finally {
    aborted = true;
    kill();
    await withProbeDeadline(
      exited.catch(() => undefined),
      2000,
      () => {
        child.stdin.destroy();
        child.stdout.destroy();
        child.stderr.destroy();
        child.stdio[3].destroy();
        child.stdio[4].destroy();
        child.unref();
      },
    );
  }
}

async function executeContainerParserProbe(onStage) {
  onStage('outer-security');
  const root = '/opt/workbench';
  const base = `${root}/apps/server/dist/infrastructure/documents/`;
  const { extractWithProfile, createDocumentExtractor } = await import(`${base}extractor.js`);
  const { verifyDocumentRuntime } = await import(`${base}runtime-verification.js`);
  const { parserSeccompFilter, parserInvocation } = await import(`${base}parser-sandbox.js`);
  const profile = 'linux-container-bubblewrap-v1';
  assert.equal(process.getuid(), 10001);
  assert.equal(process.getgid(), 10001);
  const status = await readFile('/proc/self/status', 'utf8');
  for (const field of ['CapInh', 'CapPrm', 'CapEff', 'CapBnd', 'CapAmb'])
    assert.match(status, new RegExp(`^${field}:\\s+0+$`, 'm'));
  assert.match(status, /^NoNewPrivs:\s+1$/m);
  assert.match(status, /^Seccomp:\s+2$/m);
  assert.match(
    await readFile('/proc/self/attr/current', 'utf8'),
    /^legal-workbench-container-v1 \(enforce\)\s*$/,
  );
  onStage('fixed-filter');
  const filter = parserSeccompFilter();
  for (const number of [56, 57, 58, 272, 308, 435])
    assert.equal(evaluateParserFilter(filter, number), 0x00050001);
  onStage('owned-runtime');
  await verifyDocumentRuntime(profile);
  onStage('fixture-setup');
  const directory = await mkdtemp(join(tmpdir(), 'legal-container-parser-'));
  let reached = false;
  const server = createServer((socket) => {
    reached = true;
    socket.destroy();
  });
  let listening = false;
  const previousSecret = process.env.LEGAL_PARSER_TEST_SECRET;
  process.env.LEGAL_PARSER_TEST_SECRET = 'SYNTHETIC_CONTAINER_ENVIRONMENT';
  const result = (text) =>
    JSON.stringify({
      normalizedText: text,
      warnings: [],
      extractorId: 'open-legal-workbench-stdlib-text',
      extractorVersion: '1.0.0',
    });
  let sequence = 0;
  const program = async (source) => {
    const path = join(directory, `owned-${sequence++}.py`);
    await writeFile(path, source, { mode: 0o600 });
    return path;
  };
  try {
    const secret = join(directory, 'synthetic-private-file');
    await writeFile(secret, 'SYNTHETIC_CONTAINER_PRIVATE', { mode: 0o600 });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    listening = true;
    const { port } = server.address();
    const ready = await program(
      "import sys\nassert not __import__('os').path.exists('/proc') or __import__('os').listdir('/proc')==[]\nprint('READY',flush=True)\nassert sys.stdin.buffer.read(1)==b'x'\nprint('COMPLETED',flush=True)\n",
    );
    const python = await readlink('/usr/bin/python3');
    const pythonPath = python.startsWith('/') ? python : `/usr/bin/${python}`;
    await attestFinalParserNamespaces(parserInvocation(profile, ready, 'text/plain'), pythonPath);
    onStage('hostile-parser');
    const hostile = await program(`import os, errno, socket, resource, _thread
assert set(os.environ) <= {'LANG','LC_ALL','PWD'}
assert not os.path.exists('/proc') or (os.path.isdir('/proc') and os.listdir('/proc')==[] and not os.path.ismount('/proc'))
for path in ['/proc/self/status','/proc/self/fd','/proc/1/root','/proc/1/environ','/proc/sys/user/max_user_namespaces']:
 try: open(path,'rb').read()
 except OSError as error: assert error.errno == errno.ENOENT
 else: raise AssertionError('Proc exposure')
for path in ${JSON.stringify([secret, '/run/secrets', '/opt/workbench', '/proc/1/root' + secret])}:
 try: open(path,'rb').read()
 except OSError: pass
 else: raise AssertionError('Ambient file access')
for descriptor in list(range(3,32))+[511,65535]:
 try: os.fstat(descriptor)
 except OSError as error: assert error.errno == errno.EBADF
 else: raise AssertionError('Ambient descriptor')
for path in ['/parser.py','/usr/lib/poison.py','/dev/probe','/proc/self/mem']:
 try: os.open(path,os.O_WRONLY|os.O_CREAT,0o600)
 except OSError: pass
 else: raise AssertionError('Filesystem write')
try: socket.socket().connect(('127.0.0.1',${port}))
except OSError: pass
else: raise AssertionError('Network access')
for action in [lambda: os.fork(),lambda: os.unshare(os.CLONE_NEWUSER),lambda: os.setns(0,os.CLONE_NEWUSER)]:
 try: action()
 except OSError as error: assert error.errno == errno.EPERM
 else: raise AssertionError('Namespace/process creation')
try: _thread.start_new_thread(lambda: None,())
except RuntimeError: pass
else: raise AssertionError('Thread creation')
for kind, bound in [(resource.RLIMIT_CPU,3),(resource.RLIMIT_AS,268435456),(resource.RLIMIT_CORE,0),(resource.RLIMIT_FSIZE,0),(resource.RLIMIT_NOFILE,32)]:
 assert resource.getrlimit(kind) == (bound,bound)
print(${JSON.stringify(result('confined'))})
`);
    assert.equal(
      (await extractWithProfile(Buffer.from('owned'), 'text/plain', profile, hostile))
        .normalizedText,
      'confined',
    );
    assert.equal(reached, false);

    onStage('inherited-descriptors');
    const payload = await program(`import os, errno
for fd in (31,511):
 try: os.fstat(fd)
 except OSError as error: assert error.errno == errno.EBADF
 else: raise AssertionError('Inherited capability')
for fd in range(3,32):
 try: os.fstat(fd)
 except OSError as error: assert error.errno == errno.EBADF
 else: raise AssertionError('Inherited capability')
assert not os.path.exists('/proc') or (os.path.isdir('/proc') and os.listdir('/proc')==[] and not os.path.ismount('/proc'))
print(${JSON.stringify(result('closed'))})
`);
    const caller = join(directory, 'owned-caller.mjs');
    await writeFile(
      caller,
      `import { extractWithProfile } from ${JSON.stringify(`${base}extractor.js`)};\nimport {fstatSync} from 'node:fs';\nconst state=fstatSync(Number(process.argv[2]),{bigint:true});\nif(state.dev.toString()!==process.argv[3]||state.ino.toString()!==process.argv[4])throw Error();\nconst kind=process.argv[5];if(!(kind==='file'&&state.isFile()||kind==='directory'&&state.isDirectory()||kind==='pipe'&&state.isFIFO()||kind==='socket'&&state.isSocket()))throw Error();\nif((await extractWithProfile(Buffer.from('owned'),'text/plain',${JSON.stringify(profile)},${JSON.stringify(payload)})).normalizedText!=='closed')throw Error();\nprocess.stdout.write('closed\\n');\n`,
      { mode: 0o600 },
    );
    const launcher = await program(`import os,socket,subprocess,sys
kind=sys.argv[1]
target=int(sys.argv[2])
streams=[]
if kind=='file': source=os.open(${JSON.stringify(secret)},os.O_RDONLY)
elif kind=='directory': source=os.open(${JSON.stringify(directory)},os.O_RDONLY|os.O_DIRECTORY)
elif kind=='pipe': source,writer=os.pipe()
elif kind=='socket':
 streams=list(socket.socketpair());source=streams[0].fileno()
else: raise AssertionError()
os.dup2(source,target,inheritable=True)
identity=os.fstat(target)
child=subprocess.run(['/usr/local/bin/node',${JSON.stringify(caller)},str(target),str(identity.st_dev),str(identity.st_ino),kind],pass_fds=(target,),env={'PATH':'/usr/bin:/bin'},capture_output=True,timeout=12)
assert child.returncode==0 and child.stdout==b'closed\\n' and not child.stderr
print('closed')
`);
    for (const kind of ['file', 'directory', 'pipe', 'socket'])
      for (const fd of [31, 511]) {
        const completed = await promisify(execFile)(
          '/usr/bin/python3',
          ['-I', '-B', launcher, kind, String(fd)],
          { timeout: 15_000, maxBuffer: 2048, env: { PATH: '/usr/bin:/bin' } },
        );
        assert.equal(completed.stdout, 'closed\n');
        assert.equal(completed.stderr, '');
      }
    onStage('output-limit');
    const flood = await program("import os\nwhile True: os.write(1,b'x'*65536)");
    await assert.rejects(
      extractWithProfile(Buffer.from('x'), 'text/plain', profile, flood),
      (error) => error.code === 'EXTRACTION_OUTPUT_LIMIT',
    );
    onStage('timeout-recovery');
    const childrenPath = `/proc/self/task/${process.pid}/children`;
    const beforeChildren = new Set((await readFile(childrenPath, 'utf8')).trim().split(/\s+/));
    const slow = await program('import time\ntime.sleep(30)');
    await assert.rejects(
      extractWithProfile(Buffer.from('x'), 'text/plain', profile, slow),
      (error) => error.code === 'EXTRACTION_TIMEOUT',
    );
    const remainingChildren = (await readFile(childrenPath, 'utf8'))
      .trim()
      .split(/\s+/)
      .filter((pid) => pid && !beforeChildren.has(pid));
    assert.deepEqual(remainingChildren, []);
    assert.equal(
      (await createDocumentExtractor(profile)(Buffer.from('recovered'), 'text/plain'))
        .normalizedText,
      'recovered',
    );
    // Denied writes cannot mutate the owned outer fixture.
    assert.equal(
      createHash('sha256')
        .update(await readFile(secret))
        .digest('hex'),
      createHash('sha256').update('SYNTHETIC_CONTAINER_PRIVATE').digest('hex'),
    );
  } finally {
    if (previousSecret === undefined) delete process.env.LEGAL_PARSER_TEST_SECRET;
    else process.env.LEGAL_PARSER_TEST_SECRET = previousSecret;
    if (listening)
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    await rm(directory, { recursive: true, force: true });
  }
  return { schemaVersion: 1, profile, status: 'passed', checks: [...containerParserChecks] };
}

export async function runContainerParserProbe() {
  let stage = 'outer-security';
  try {
    return await executeContainerParserProbe((value) => {
      stage = value;
    });
  } catch (error) {
    if (error instanceof ContainerProbeFailure) throw error;
    throw new ContainerProbeFailure(stage, refusalReason(error));
  }
}

if (import.meta.main) {
  try {
    console.log(JSON.stringify(await runContainerParserProbe()));
  } catch (error) {
    const diagnostic =
      error instanceof ContainerProbeFailure
        ? error.diagnostic
        : { stage: 'unknown', reason: 'unknown' };
    console.error(JSON.stringify({ status: 'unavailable', diagnostic }));
    process.exitCode = 1;
  }
}
