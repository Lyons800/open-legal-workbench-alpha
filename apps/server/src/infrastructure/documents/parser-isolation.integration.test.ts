import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { closeSync, fstatSync, openSync } from 'node:fs';
import { mkdtemp, readFile, readlink, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { createCandidateComparisonExtractor } from './candidate-comparison.js';
import { verifyDocumentRuntime } from './runtime-verification.js';
import {
  createProposalDocumentInspector,
  inspectProposalDocument,
  inspectProposalWithProfile,
  ProposalDocumentInspectionError,
} from './proposal-binding.js';
import {
  createDocumentExtractor,
  DOCX_MEDIA_TYPE,
  DocumentExtractionError,
  extractWithProfile,
} from './extractor.js';

const result = (text: string) =>
  JSON.stringify({
    normalizedText: text,
    warnings: [],
    extractorId: 'open-legal-workbench-stdlib-text',
    extractorVersion: '1.0.0',
  });
const refusal = (code: string) => (error: unknown) =>
  error instanceof DocumentExtractionError && error.code === code;
async function fixture(
  run: (directory: string, program: (text: string) => Promise<string>) => Promise<void>,
) {
  const directory = await mkdtemp('/tmp/legal-parser-isolation-');
  let counter = 0;
  try {
    await run(directory, async (text) => {
      const path = join(directory, `synthetic-${counter++}.py`);
      await writeFile(path, text, { mode: 0o600 });
      return path;
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function containerFixture(
  run: (
    directory: string,
    program: (text: string) => Promise<string>,
    bootstrap: string,
  ) => Promise<void>,
) {
  await fixture(async (directory, program) => {
    const bootstrap = join(directory, 'owned-container-bootstrap');
    const lock = JSON.parse(
      await readFile(
        new URL('../../../../../ops/self-host/container/runtime-lock.json', import.meta.url),
        'utf8',
      ),
    ) as { bootstrapBuild: { compiler: string; flags: string[] } };
    await promisify(execFile)(
      lock.bootstrapBuild.compiler,
      [
        ...lock.bootstrapBuild.flags,
        fileURLToPath(
          new URL('../../../../../ops/self-host/container/parser-bootstrap.c', import.meta.url),
        ),
        '-o',
        bootstrap,
      ],
      { timeout: 30_000, maxBuffer: 4096 },
    );
    await run(directory, program, bootstrap);
  });
}

// No skip: the supported profile must really execute in local and CI acceptance environments.
test('isolated owned parser preserves UTF-8 and deterministic parser refusals', async () => {
  const extract = createDocumentExtractor('linux-bubblewrap-v1');
  assert.equal(
    (await extract(Buffer.from('Éire e\u0301 😀\r\nnext'), 'text/plain')).normalizedText,
    'Éire e\u0301 😀\nnext',
  );
  const docx = await readFile(
    new URL(
      '../../../../../experiments/document-engines/fixtures/06-emoji-rtl.docx',
      import.meta.url,
    ),
  );
  const extracted = await extract(docx, DOCX_MEDIA_TYPE);
  assert.ok(extracted.normalizedText.includes('😀'));
  assert.ok(extracted.warnings.includes('TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES'));
  await assert.rejects(extract(Buffer.from([0xff]), 'text/plain'), refusal('INVALID_UTF8'));
});

test('isolated API binding and candidate comparison preserve exact projections, warnings and implementation hashes', async () => {
  await verifyDocumentRuntime('linux-bubblewrap-v1');
  const source = await readFile(
    new URL('../../../../../experiments/document-engines/fixtures/01-plain.docx', import.meta.url),
  );
  const expected = await inspectProposalDocument(source, 0, 5);
  const input = new Uint8Array(source);
  const inspect = createProposalDocumentInspector('linux-bubblewrap-v1');
  const pending = inspect(input, 0, 5);
  input.fill(0);
  assert.deepEqual(await pending, expected);
  const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  const compare = createCandidateComparisonExtractor('linux-bubblewrap-v1');
  const observed = await compare(source, sha256(source), source.byteLength);
  assert.deepEqual(
    {
      normalizedText: observed.normalizedText,
      warnings: observed.warnings,
      extractorId: observed.extractorId,
      extractorVersion: observed.extractorVersion,
    },
    expected.extraction,
  );
  assert.equal(
    observed.sourceSha256,
    sha256(
      await readFile(new URL('../../../../../services/documents/extract.py', import.meta.url)),
    ),
  );
  assert.equal((await inspect(source, 0, 5)).inputSha256, sha256(source));
  await assert.rejects(
    inspect(Buffer.from('SYNTHETIC_INVALID_PRIVATE_DOCX'), 0, 5),
    (error: unknown) =>
      error instanceof ProposalDocumentInspectionError &&
      error.message === 'SOURCE_BINDING_UNAVAILABLE',
  );
});

test('binding wall-clock timeout reaps the owned sandbox and releases inspection capacity', async () => {
  await fixture(async (_directory, program) => {
    const source = await readFile(
      new URL(
        '../../../../../experiments/document-engines/fixtures/01-plain.docx',
        import.meta.url,
      ),
    );
    const path = await program('import time\ntime.sleep(30)');
    const childrenPath = `/proc/self/task/${process.pid}/children`;
    const before = new Set((await readFile(childrenPath, 'utf8')).trim().split(/\s+/));
    const pending = inspectProposalWithProfile(source, 0, 5, 'linux-bubblewrap-v1', path);
    const rejected = assert.rejects(pending, ProposalDocumentInspectionError);
    await delay(100);
    const owned = (await readFile(childrenPath, 'utf8'))
      .trim()
      .split(/\s+/)
      .filter((pid) => pid && !before.has(pid));
    assert.equal(owned.length, 1);
    await rejected;
    for (const pid of owned) await assert.rejects(readFile(`/proc/${pid}/status`));
    assert.equal(
      (await createProposalDocumentInspector('linux-bubblewrap-v1')(source, 0, 5)).selection.status,
      'resolved',
    );
  });
});

test('binding inspector denies ambient files, environment, descriptors, network and process creation while exposing only its fixed extraction sibling', async () => {
  await fixture(async (directory, program) => {
    const source = await readFile(
      new URL(
        '../../../../../experiments/document-engines/fixtures/01-plain.docx',
        import.meta.url,
      ),
    );
    const expected = await inspectProposalDocument(source, 0, 5);
    const secret = join(directory, 'owned-private.env');
    await writeFile(secret, 'SYNTHETIC_BINDING_SECRET');
    const server = createServer((socket) => {
      socket.destroy();
      assert.fail('Binding sandbox reached host listener');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const previous = process.env.LEGAL_PARSER_TEST_SECRET;
    process.env.LEGAL_PARSER_TEST_SECRET = 'SYNTHETIC_BINDING_ENV';
    try {
      const path = await program(`import os, socket, sys
assert sys.argv[1:] == ['0','5']
assert not any(key.startswith('LEGAL_') for key in os.environ)
assert os.path.isfile('/extract.py')
for path in ${JSON.stringify([secret, '/proc/1/root' + secret])}:
 try: open(path,'rb').read()
 except (FileNotFoundError,PermissionError): pass
 else: raise AssertionError('Ambient file disclosed')
for entry in os.listdir('/proc/self/fd'):
 if int(entry) > 2:
  try: os.fstat(int(entry))
  except OSError: pass
  else: raise AssertionError('Ambient descriptor remains')
try: socket.socket().connect(('127.0.0.1',${address.port}))
except OSError: pass
else: raise AssertionError('Host listener reached')
try: os.fork()
except PermissionError: pass
else: raise AssertionError('Process creation allowed')
try: open('/extract.py','w')
except OSError: pass
else: raise AssertionError('Owned parser mutation allowed')
print(${JSON.stringify(JSON.stringify(expected))})
`);
      assert.deepEqual(
        await inspectProposalWithProfile(source, 0, 5, 'linux-bubblewrap-v1', path),
        expected,
      );
    } finally {
      if (previous === undefined) delete process.env.LEGAL_PARSER_TEST_SECRET;
      else process.env.LEGAL_PARSER_TEST_SECRET = previous;
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});

test('binding sandbox setup and malformed, diagnostic or flooded output fail closed without leaking payloads', async () => {
  await fixture(async (_directory, program) => {
    const source = await readFile(
      new URL(
        '../../../../../experiments/document-engines/fixtures/01-plain.docx',
        import.meta.url,
      ),
    );
    const expected = await inspectProposalDocument(source, 0, 5);
    const invalidPrograms = [
      `print('SYNTHETIC_PRIVATE_BINDING_OUTPUT')`,
      `import os; os.write(1,b'\\xff')`,
      `print(${JSON.stringify(JSON.stringify({ ...expected, unexpected: true }))})`,
      `print(${JSON.stringify(JSON.stringify(expected))}); print('{}')`,
      `import sys; print(${JSON.stringify(JSON.stringify(expected))}); sys.stderr.write('SYNTHETIC_PRIVATE_BINDING_DIAGNOSTIC')`,
      `import os\nwhile True: os.write(1,b'x'*65536)`,
    ];
    for (const path of [
      '/missing/owned-inspector.py',
      ...(await Promise.all(invalidPrograms.map(program))),
    ]) {
      await assert.rejects(
        inspectProposalWithProfile(source, 0, 5, 'linux-bubblewrap-v1', path),
        (error: unknown) =>
          error instanceof ProposalDocumentInspectionError &&
          error.message === 'SOURCE_BINDING_UNAVAILABLE' &&
          !JSON.stringify(error).includes('SYNTHETIC_PRIVATE'),
      );
    }
    assert.deepEqual(
      await createProposalDocumentInspector('linux-bubblewrap-v1')(source, 0, 5),
      expected,
    );
  });
});

test('sandbox denies worker secrets, unrelated originals, host loopback, inherited environment and descriptors', async () => {
  await fixture(async (directory, program) => {
    const secret = join(directory, 'private-development.env');
    const original = join(directory, 'unrelated-client.docx');
    await writeFile(secret, 'SYNTHETIC_SECRET_ONLY');
    await writeFile(original, 'SYNTHETIC_UNRELATED_ORIGINAL');
    const fd = openSync(secret, 'r');
    const secretIdentity = fstatSync(fd, { bigint: true });
    const server = createServer((socket) => {
      socket.destroy();
      assert.fail('Sandbox reached synthetic database listener');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const hostNamespaces = Object.fromEntries(
      await Promise.all(
        ['net', 'pid', 'user', 'mnt', 'ipc', 'uts'].map(
          async (name) => [name, await readlink(`/proc/self/ns/${name}`)] as const,
        ),
      ),
    );
    const before = process.env.LEGAL_PARSER_TEST_SECRET;
    process.env.LEGAL_PARSER_TEST_SECRET = 'SYNTHETIC_ENV_SECRET';
    try {
      const path = await program(
        // This owned synthetic parser reports only a fixed stage label on assertion/import failure.
        // Keep every hostile assertion; never disclose stderr, exception details or observed values.
        `stage = 'imports'
try:
 import os, socket, errno
 stage = 'environment'
 assert 'LEGAL_PARSER_TEST_SECRET' not in os.environ
 assert 'LEGAL_TEST_DATABASE_URL' not in os.environ
 assert 'LEGAL_DATABASE_URL' not in os.environ
 assert set(os.environ) <= {'LANG','LC_ALL','PWD'}
 assert os.environ['PWD'] == '/'
 stage = 'namespaces'
 for name, host in ${JSON.stringify(hostNamespaces)}.items():
  assert os.readlink('/proc/self/ns/'+name) != host
 stage = 'files'
 for path in ${JSON.stringify([secret, original, '/proc/1/root' + secret, '/proc/1/environ'])}:
  try:
   data = open(path,'rb').read()
   assert path == '/proc/1/environ' and b'SYNTHETIC' not in data
  except (FileNotFoundError, PermissionError): pass
 stage = 'descriptor-list'
 entries = os.listdir('/proc/self/fd')
 stage = 'descriptor-scan'
 for entry in entries:
  if int(entry) > 2:
   try: info = os.fstat(int(entry))
   except OSError: pass
   else:
    stage = 'descriptor-other'
    kind = info.st_mode & 0o170000
    if kind == 0o100000:
     stage = 'descriptor-regular'
     if info.st_dev == ${secretIdentity.dev.toString()} and info.st_ino == ${secretIdentity.ino.toString()}:
      stage = 'descriptor-secret'
     else:
      parser = os.stat('/parser.py')
      if (info.st_dev,info.st_ino) == (parser.st_dev,parser.st_ino): stage = 'descriptor-parser'
    elif kind == 0o040000: stage = 'descriptor-directory'
    elif kind == 0o140000: stage = 'descriptor-socket'
    elif kind == 0o010000: stage = 'descriptor-pipe'
    elif kind in (0o020000,0o060000): stage = 'descriptor-device'
    else:
     try: target = os.readlink('/proc/self/fd/'+entry)
     except OSError: pass
     else:
      if target == 'anon_inode:[eventpoll]': stage = 'descriptor-eventpoll'
      elif target == 'anon_inode:[eventfd]': stage = 'descriptor-eventfd'
    raise AssertionError('Inherited descriptor')
 stage = 'network'
 try:
  s=socket.socket(); s.connect(('127.0.0.1',${address.port}))
 except OSError: pass
 else: raise AssertionError('Host database network reachable')
 print(${JSON.stringify(result('isolated'))})
except BaseException:
 print(${JSON.stringify(Object.fromEntries(['imports', 'environment', 'namespaces', 'files', 'descriptor-list', 'descriptor-scan', 'descriptor-other', 'descriptor-regular', 'descriptor-secret', 'descriptor-parser', 'descriptor-directory', 'descriptor-socket', 'descriptor-pipe', 'descriptor-device', 'descriptor-eventpoll', 'descriptor-eventfd', 'network'].map((stage) => [stage, result('failed:' + stage)])))}[stage])
`,
      );
      assert.equal(
        (
          await extractWithProfile(
            Buffer.from('only claimed source'),
            'text/plain',
            'linux-bubblewrap-v1',
            path,
          )
        ).normalizedText,
        'isolated',
      );
    } finally {
      if (before === undefined) delete process.env.LEGAL_PARSER_TEST_SECRET;
      else process.env.LEGAL_PARSER_TEST_SECRET = before;
      closeSync(fd);
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});

test('the fixed bootstrap removes inheritable file, directory, pipe and socket capabilities including descriptors above its lowered limit', async () => {
  await fixture(async (directory, program) => {
    const secret = join(directory, 'owned-synthetic-secret');
    await writeFile(secret, 'SYNTHETIC_CAPABILITY_ONLY');
    const payload = await program(`import os, errno
for descriptor in (31,511):
 try: os.fstat(descriptor)
 except OSError as error:
  assert error.errno == errno.EBADF
 else: raise AssertionError('Ambient capability remains')
for entry in os.listdir('/proc/self/fd'):
 if int(entry) > 2:
  try: os.fstat(int(entry))
  except OSError as error: assert error.errno == errno.EBADF
  else: raise AssertionError('Nonstandard descriptor remains')
print(${JSON.stringify(result('closed'))})
`);
    const caller = join(directory, 'owned-caller.mjs');
    await writeFile(
      caller,
      `import { extractWithProfile } from ${JSON.stringify(new URL('./extractor.js', import.meta.url).href)};
import { fstatSync } from 'node:fs';
try {
 const ambient = fstatSync(Number(process.argv[2]), { bigint: true });
 if (ambient.dev.toString() !== process.argv[3] || ambient.ino.toString() !== process.argv[4]) throw new Error();
 const kind = process.argv[5];
 if (!(kind === 'file' && ambient.isFile() || kind === 'directory' && ambient.isDirectory() || kind === 'pipe' && ambient.isFIFO() || kind === 'socket' && ambient.isSocket())) throw new Error();
 const result = await extractWithProfile(Buffer.from('owned input'), 'text/plain', 'linux-bubblewrap-v1', ${JSON.stringify(payload)});
 if (result.normalizedText !== 'closed') throw new Error();
 process.stdout.write('closed\\n');
} catch { process.stderr.write('Owned capability regression failed.\\n'); process.exitCode = 1; }
`,
    );
    // Python pass_fds deliberately makes the descriptor inheritable before Node starts.
    // A Node-opened CLOEXEC descriptor alone cannot exercise this ambient-caller boundary.
    const launcher = await program(`import os, socket, subprocess, sys, errno
kind = sys.argv[1]
target = int(sys.argv[2])
owned = []
if kind == 'file':
 source = os.open(${JSON.stringify(secret)}, os.O_RDONLY)
elif kind == 'directory':
 source = os.open(${JSON.stringify(directory)}, os.O_RDONLY | os.O_DIRECTORY)
elif kind == 'pipe':
 source, writer = os.pipe()
elif kind == 'socket':
 pair = socket.socketpair()
 owned.extend(pair)
 source = pair[0].fileno()
else: raise AssertionError('Unknown owned fixture')
os.dup2(source,target,inheritable=True)
identity = os.fstat(target)
try:
 child = subprocess.run([${JSON.stringify(process.execPath)},${JSON.stringify(caller)},str(target),str(identity.st_dev),str(identity.st_ino),kind], pass_fds=(target,), env={'PATH':'/usr/bin:/bin'}, capture_output=True, timeout=10)
 if child.returncode != 0 or child.stdout != b'closed\\n' or child.stderr:
  print('failed')
  sys.exit(1)
 print('closed')
finally:
 cleanup = {target,source}
 if kind == 'pipe': cleanup.add(writer)
 for stream in owned: cleanup.add(stream.detach())
 for descriptor in cleanup:
  try: os.close(descriptor)
  except OSError as error:
   if error.errno != errno.EBADF: raise
`);
    for (const kind of ['file', 'directory', 'pipe', 'socket']) {
      for (const descriptor of [31, 511]) {
        const completed = await promisify(execFile)(
          '/usr/bin/python3',
          ['-I', '-B', launcher, kind, String(descriptor)],
          {
            env: { PATH: '/usr/bin:/bin' },
            timeout: 12_000,
            maxBuffer: 1024,
          },
        );
        assert.equal(completed.stdout, 'closed\n');
        assert.equal(completed.stderr, '');
      }
    }
  });
});

test('sandbox denies filesystem writes and all process creation even repeatedly', async () => {
  await fixture(async (directory, program) => {
    const target = join(directory, 'must-not-exist');
    const path = await program(
      `import os, resource
for path in ${JSON.stringify([target, '/new-file', '/dev/new-file', '/usr/lib/poison.py', '/proc/self/mem'])}:
 try: fd=os.open(path, os.O_WRONLY|os.O_CREAT,0o600)
 except OSError: pass
 else: os.close(fd); raise AssertionError('Write permitted')
for i in range(100):
 try: child=os.fork()
 except PermissionError: pass
 else: raise AssertionError('Fork permitted')
import _thread
try: _thread.start_new_thread(lambda: None, ())
except RuntimeError: pass
else: raise AssertionError('Thread creation permitted')
assert resource.getrlimit(resource.RLIMIT_FSIZE) == (0,0)
assert resource.getrlimit(resource.RLIMIT_CORE) == (0,0)
assert resource.getrlimit(resource.RLIMIT_CPU) == (3,3)
assert resource.getrlimit(resource.RLIMIT_AS) == (268435456,268435456)
assert resource.getrlimit(resource.RLIMIT_NOFILE) == (32,32)
print(${JSON.stringify(result('bounded'))})
`,
    );
    assert.equal(
      (await extractWithProfile(Buffer.from('x'), 'text/plain', 'linux-bubblewrap-v1', path))
        .normalizedText,
      'bounded',
    );
    await assert.rejects(readFile(target));
  });
});

test('unknown runtime/sandbox setup fails closed without executing an unsandboxed parser', async () => {
  await assert.rejects(
    extractWithProfile(
      Buffer.from('x'),
      'text/plain',
      'linux-bubblewrap-v1',
      '/nonexistent/owned-parser.py',
    ),
    refusal('PARSER_SANDBOX_UNAVAILABLE'),
  );
});

test('hostile parser outputs never cross the strict bounded response protocol', async () => {
  await fixture(async (_directory, program) => {
    for (const text of [
      `print('not json')`,
      `print(${JSON.stringify(JSON.stringify({ ...JSON.parse(result('x')), unexpected: true }))})`,
      `import os; os.write(1,b'\\xff')`,
      `print(${JSON.stringify(result('x'))}); print('another response')`,
      `import sys; sys.stderr.write('SYNTHETIC_PRIVATE_ERROR'); sys.exit(1)`,
    ]) {
      const path = await program(text);
      await assert.rejects(
        extractWithProfile(Buffer.from('x'), 'text/plain', 'linux-bubblewrap-v1', path),
        (error: unknown) =>
          error instanceof DocumentExtractionError &&
          ['INVALID_PARSER_RESPONSE', 'PARSER_SANDBOX_UNAVAILABLE'].includes(error.code) &&
          !error.message.includes('SYNTHETIC_PRIVATE_ERROR'),
      );
    }
    const flood = await program(`import os
while True: os.write(1,b'x'*65536)`);
    await assert.rejects(
      extractWithProfile(Buffer.from('x'), 'text/plain', 'linux-bubblewrap-v1', flood),
      refusal('EXTRACTION_OUTPUT_LIMIT'),
    );
    const stderrFlood = await program(`import os
while True: os.write(2,b'x'*4096)`);
    await assert.rejects(
      extractWithProfile(Buffer.from('x'), 'text/plain', 'linux-bubblewrap-v1', stderrFlood),
      refusal('EXTRACTION_OUTPUT_LIMIT'),
    );
  });
});

test('wall-clock timeout kills and reaps the owned sandbox before rejecting', async () => {
  await fixture(async (_directory, program) => {
    const path = await program(
      `import time
print(${JSON.stringify(result('premature'))},flush=True)
time.sleep(30)`,
    );
    const childrenPath = `/proc/self/task/${process.pid}/children`;
    const before = new Set((await readFile(childrenPath, 'utf8')).trim().split(/\s+/));
    const pending = extractWithProfile(Buffer.from('x'), 'text/plain', 'linux-bubblewrap-v1', path);
    const rejected = assert.rejects(pending, refusal('EXTRACTION_TIMEOUT'));
    await delay(100);
    const owned = (await readFile(childrenPath, 'utf8'))
      .trim()
      .split(/\s+/)
      .filter((pid) => pid && !before.has(pid));
    assert.equal(owned.length, 1);
    await rejected;
    for (const pid of owned) await assert.rejects(readFile(`/proc/${pid}/status`));
  });
});

test('external memory and CPU limits constrain a hostile parser before its own initialization', async () => {
  await fixture(async (_directory, program) => {
    const memory = await program(
      `try:
 x=bytearray(300*1024*1024)
except MemoryError: pass
else: raise AssertionError('Memory limit absent')
print(${JSON.stringify(result('memory bounded'))})`,
    );
    assert.equal(
      (await extractWithProfile(Buffer.from('x'), 'text/plain', 'linux-bubblewrap-v1', memory))
        .normalizedText,
      'memory bounded',
    );
    const cpu = await program('while True: pass');
    await assert.rejects(
      extractWithProfile(Buffer.from('x'), 'text/plain', 'linux-bubblewrap-v1', cpu),
      refusal('PARSER_SANDBOX_UNAVAILABLE'),
    );
  });
});

test('operator smoke verification reports only fixed status and never needs a database', async () => {
  const { stdout, stderr } = await promisify(execFile)(
    process.execPath,
    [fileURLToPath(new URL('../../commands/parser-verify.js', import.meta.url))],
    {
      env: { PATH: '/usr/bin:/bin', LEGAL_DATABASE_URL: 'SYNTHETIC_UNUSED_DATABASE_SECRET' },
      timeout: 10000,
      maxBuffer: 4096,
    },
  );
  assert.deepEqual(JSON.parse(stdout), { profile: 'linux-bubblewrap-v1', status: 'available' });
  assert.equal(stderr, '');
});

test('firm worker refuses missing and development parser profiles before opening a database', async () => {
  for (const profile of [undefined, 'development-subprocess-v1', 'unknown']) {
    await assert.rejects(
      promisify(execFile)(
        process.execPath,
        [fileURLToPath(new URL('../../worker.js', import.meta.url)), '--once'],
        {
          env: {
            PATH: '/usr/bin:/bin',
            LEGAL_WORKER_MODE: '1',
            LEGAL_DATABASE_URL: 'SYNTHETIC_UNUSED_DATABASE_SECRET',
            ...(profile ? { LEGAL_PARSER_PROFILE: profile } : {}),
          },
          timeout: 10000,
          maxBuffer: 4096,
        },
      ),
      (error: unknown) => {
        assert.ok(error && typeof error === 'object' && 'stdout' in error && 'stderr' in error);
        assert.equal(error.stdout, '');
        assert.equal(
          error.stderr,
          'The extraction worker parser isolation profile is unavailable.\n',
        );
        return true;
      },
    );
  }
});

test('the container adapter preserves real extraction and binding while its inherited filter denies namespace recreation', async () => {
  const profile = 'linux-container-bubblewrap-v1';
  await containerFixture(async (_directory, program, bootstrap) => {
    await verifyDocumentRuntime(profile, bootstrap);
    assert.equal(
      (
        await createDocumentExtractor(profile, bootstrap)(
          Buffer.from('Éire 😀\r\nowned'),
          'text/plain',
        )
      ).normalizedText,
      'Éire 😀\nowned',
    );
    const payload = await program(`import os,errno,_thread,resource
assert os.listdir('/proc') == []
for call in [lambda: os.fork(),lambda: os.unshare(os.CLONE_NEWUSER),lambda: os.setns(0,os.CLONE_NEWUSER)]:
 try: call()
 except OSError as error: assert error.errno==errno.EPERM
 else: raise AssertionError('Namespace or process creation permitted')
try: _thread.start_new_thread(lambda: None,())
except RuntimeError: pass
else: raise AssertionError('Thread creation permitted')
for path in ['/parser.py','/proc/sys/user/max_user_namespaces','/new-file']:
 try: open(path,'w')
 except OSError: pass
 else: raise AssertionError('Write permitted')
assert resource.getrlimit(resource.RLIMIT_CPU)==(3,3)
assert resource.getrlimit(resource.RLIMIT_NOFILE)==(32,32)
print(${JSON.stringify(result('container-confined'))})
`);
    assert.equal(
      (await extractWithProfile(Buffer.from('owned'), 'text/plain', profile, payload, bootstrap))
        .normalizedText,
      'container-confined',
    );
    await assert.rejects(
      extractWithProfile(
        Buffer.from('owned'),
        'text/plain',
        profile,
        '/missing/parser.py',
        bootstrap,
      ),
      refusal('PARSER_SANDBOX_UNAVAILABLE'),
    );
  });
});

test('parser verification selects only explicit isolated profiles and refuses development before parsing or database use', async () => {
  const command = fileURLToPath(new URL('../../commands/parser-verify.js', import.meta.url));
  const supported = await promisify(execFile)(process.execPath, [command], {
    env: { PATH: '/usr/bin:/bin', LEGAL_PARSER_PROFILE: 'linux-bubblewrap-v1' },
    timeout: 10_000,
    maxBuffer: 4096,
  });
  assert.deepEqual(JSON.parse(supported.stdout), {
    profile: 'linux-bubblewrap-v1',
    status: 'available',
  });
  assert.equal(supported.stderr, '');
  for (const profile of ['development-subprocess-v1', 'unknown', '']) {
    await assert.rejects(
      promisify(execFile)(process.execPath, [command], {
        env: { PATH: '/usr/bin:/bin', LEGAL_PARSER_PROFILE: profile },
        timeout: 10_000,
        maxBuffer: 4096,
      }),
      (error: unknown) => {
        assert.ok(error && typeof error === 'object' && 'stdout' in error && 'stderr' in error);
        assert.equal(error.stdout, '');
        assert.deepEqual(JSON.parse(String(error.stderr)), { status: 'unavailable' });
        return true;
      },
    );
  }
});

test('startup parser failures expose only fixed CLI operation diagnostics while adapter refusal codes remain unchanged', async () => {
  const command = fileURLToPath(new URL('../../commands/parser-verify.js', import.meta.url));
  const repository = fileURLToPath(new URL('../../../../../', import.meta.url));
  for (const profile of ['linux-bubblewrap-v1', 'linux-container-bubblewrap-v1']) {
    await assert.rejects(
      promisify(execFile)(
        process.execPath,
        [
          '--no-warnings',
          '--permission',
          `--allow-fs-read=${repository}`,
          '--allow-child-process',
          command,
        ],
        {
          env: { PATH: '/usr/bin:/bin', LEGAL_PARSER_PROFILE: profile },
          timeout: 10_000,
          maxBuffer: 4096,
        },
      ),
      (error: unknown) => {
        assert.ok(error && typeof error === 'object' && 'stdout' in error && 'stderr' in error);
        assert.equal(error.stdout, '');
        assert.deepEqual(JSON.parse(String(error.stderr)), {
          profile,
          status: 'unavailable',
          diagnostic: { operation: 'extraction', stage: 'invocation', reason: 'refused' },
        });
        return true;
      },
    );
  }
  await containerFixture(async (_directory, _program, bootstrap) => {
    const privatePath = '/missing/SYNTHETIC_PRIVATE_SANDBOX_SOURCE.py';
    await assert.rejects(
      extractWithProfile(
        Buffer.from('owned'),
        'text/plain',
        'linux-container-bubblewrap-v1',
        privatePath,
        bootstrap,
      ),
      (error: unknown) => {
        assert.ok(error instanceof DocumentExtractionError);
        assert.equal(error.code, 'PARSER_SANDBOX_UNAVAILABLE');
        assert.deepEqual(error.diagnostic, { stage: 'filesystem', reason: 'not-found' });
        assert.ok(!JSON.stringify(error).includes('SYNTHETIC_PRIVATE'));
        return true;
      },
    );
    const source = await readFile(
      new URL(
        '../../../../../experiments/document-engines/fixtures/01-plain.docx',
        import.meta.url,
      ),
    );
    await assert.rejects(
      inspectProposalWithProfile(
        source,
        0,
        5,
        'linux-container-bubblewrap-v1',
        privatePath,
        bootstrap,
      ),
      (error: unknown) => {
        assert.ok(error instanceof ProposalDocumentInspectionError);
        assert.equal(error.message, 'SOURCE_BINDING_UNAVAILABLE');
        assert.deepEqual(error.diagnostic, { stage: 'filesystem', reason: 'not-found' });
        assert.ok(!JSON.stringify(error).includes('SYNTHETIC_PRIVATE'));
        return true;
      },
    );
  });
});
