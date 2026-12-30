import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  copyPdfStdlib,
  omittedPdfSiteHook,
  omittedPdfBytecode,
  omittedPdfBuildConfiguration,
  pdfRuntimeAssemblyDiagnostic,
  assemblePdfRuntime,
} from './pdf-runtime-assembly.mjs';

test('stdlib capture omits external ambient hooks without reading them and flattens contained file aliases', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'owned-pdf-stdlib-'));
  try {
    const source = join(directory, 'stdlib'),
      outside = join(directory, 'outside-owned-hook.txt');
    await mkdir(join(source, 'encodings'), { recursive: true });
    await mkdir(join(source, '__pycache__'));
    await writeFile(join(source, '__pycache__/inside.cpython-313.pyc'), 'owned ignored bytecode');
    await writeFile(join(source, 'legacy.pyc'), 'owned ignored legacy bytecode');
    await writeFile(join(source, 'encodings/__init__.py'), 'owned encoding module');
    await writeFile(join(source, 'inside.py'), 'owned contained alias bytes');
    await writeFile(outside, 'owned synthetic hook must never be read');
    await symlink('inside.py', join(source, 'alias.py'));
    await symlink(outside, join(source, 'sitecustomize.py'));
    await symlink(outside, join(source, '__pycache__/usercustomize.cpython-313.pyc'));
    const reads = [],
      copied = new Map();
    const observation = await copyPdfStdlib(
      source,
      async (path, bytes) => copied.set(path, Buffer.from(bytes)),
      {
        readBytes: async (path) => {
          reads.push(path);
          assert.notEqual(path, outside);
          return readFile(path);
        },
      },
    );
    assert.equal(copied.get('python/stdlib/alias.py').toString(), 'owned contained alias bytes');
    assert.deepEqual(copied.get('python/stdlib/alias.py'), copied.get('python/stdlib/inside.py'));
    assert.deepEqual(observation.aliases, ['alias.py']);
    assert.deepEqual(observation.omitted, ['__pycache__', 'legacy.pyc', 'sitecustomize.py']);
    assert.equal(reads.includes(outside), false);
    assert.equal(copied.size, 3);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
test('unexpected stdlib file escapes and directory aliases refuse before reading an external target', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'owned-pdf-stdlib-escape-'));
  try {
    const source = join(directory, 'stdlib'),
      outside = join(directory, 'outside-owned.txt');
    await mkdir(source);
    await writeFile(outside, 'owned external control');
    await symlink(outside, join(source, 'escape.py'));
    let outsideRead = false;
    await assert.rejects(
      copyPdfStdlib(source, async () => {}, {
        readBytes: async (path) => {
          if (path === outside) outsideRead = true;
          return readFile(path);
        },
      }),
      /PDF runtime assembly refused/,
    );
    assert.equal(outsideRead, false);
    await rm(join(source, 'escape.py'));
    await mkdir(join(source, 'inside'));
    await symlink('inside', join(source, 'directory-alias'));
    await assert.rejects(
      copyPdfStdlib(source, async () => {}),
      /PDF runtime assembly refused/,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
test('only top-level auto-site hooks and their actual cache forms are omitted', () => {
  for (const path of [
    'sitecustomize.py',
    'usercustomize.py',
    'sitecustomize.pyc',
    'usercustomize.pyo',
    '__pycache__/sitecustomize.cpython-313.pyc',
    '__pycache__/usercustomize.cpython-312.opt-1.pyc',
  ])
    assert.equal(omittedPdfSiteHook(path), true, path);
  for (const path of [
    'site.py',
    'test/sitecustomize.py',
    'encodings/__init__.py',
    '__pycache__/site.cpython-313.pyc',
  ])
    assert.equal(omittedPdfSiteHook(path), false, path);
});

test('all generated stdlib bytecode and cache directories are excluded at every depth', () => {
  for (const path of [
    '__pycache__',
    'encodings/__pycache__',
    'encodings/__pycache__/x.cpython-313.pyc',
    'legacy.pyc',
    'nested/old.pyo',
  ])
    assert.equal(omittedPdfBytecode(path), true, path);
  for (const path of ['encodings/__init__.py', 'copy.py', '_sysconfigdata__x86_64-linux-gnu.py'])
    assert.equal(omittedPdfBytecode(path), false, path);
});

test('a renamed contained alias cannot read excluded bytecode or ambient hook bytes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'owned-pdf-alias-exclusion-'));
  try {
    for (const relative of [
      '__pycache__/owned.pyc',
      'legacy.pyo',
      'sitecustomize.py',
      'config-3.12-x86_64-linux-gnu/Makefile',
    ]) {
      const source = join(directory, relative.replaceAll('/', '-') + '-stdlib');
      await mkdir(join(source, '__pycache__'), { recursive: true });
      const target = join(source, relative);
      await mkdir(join(target, '..'), { recursive: true });
      await writeFile(target, 'owned excluded bytes must never be read');
      await symlink(relative, join(source, 'alias.py'));
      let targetRead = false;
      await assert.rejects(
        copyPdfStdlib(source, async () => {}, {
          readBytes: async (path) => {
            if (path === target) targetRead = true;
            return readFile(path);
          },
        }),
        /PDF runtime assembly refused/,
      );
      assert.equal(targetRead, false, relative);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('assembly diagnostics identify a refused owned logical member without reading or printing content', async () => {
  const root = await mkdtemp(join(tmpdir(), 'owned-stdlib-diagnostic-'));
  try {
    await writeFile(join(root, 'owned filename.py'), 'owned payload must never enter diagnostics');
    let reads = 0,
      caught;
    try {
      await copyPdfStdlib(root, async () => {}, {
        readBytes: async () => {
          reads++;
          throw new Error('must not read');
        },
      });
    } catch (error) {
      caught = error;
    }
    const diagnostic = pdfRuntimeAssemblyDiagnostic(caught);
    assert.deepEqual(diagnostic, {
      status: 'refused',
      stage: 'stdlib',
      reason: 'STDLIB_LOGICAL_NAME_UNSUPPORTED',
      asset: 'python/stdlib/owned%20filename.py',
    });
    assert.equal(reads, 0);
    assert.equal(JSON.stringify(diagnostic).includes(root), false);
    assert.equal(JSON.stringify(diagnostic).includes('payload'), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test('preflight refusal and unknown errors expose only fixed safe diagnostic fields', async () => {
  let error;
  try {
    await assemblePdfRuntime({ isolationProfile: 'unsupported-owned-profile' });
  } catch (caught) {
    error = caught;
  }
  assert.deepEqual(pdfRuntimeAssemblyDiagnostic(error), {
    status: 'refused',
    stage: 'preflight',
    reason: 'ASSEMBLY_POLICY_REFUSED',
  });
  let calls = 0;
  const raw = new Error('owned sensitive path /private/never-disclose');
  Object.defineProperty(raw, 'code', {
    get() {
      calls++;
      return 'ENOENT';
    },
  });
  assert.deepEqual(pdfRuntimeAssemblyDiagnostic(raw), {
    status: 'refused',
    stage: 'preflight',
    reason: 'ASSEMBLY_UNAVAILABLE',
  });
  assert.equal(calls, 0);
});

test('a failing owned build child cannot leak stderr before fixed diagnostic JSON', () => {
  const marker = 'OWNED_SENSITIVE_MARKER /private/owned-source-path';
  const childCode = 'process.stderr.write(' + JSON.stringify(marker) + ');process.exit(7);';
  const baseline = [
    "import {execFileSync} from 'node:child_process';",
    'try { execFileSync(process.execPath, ["-e", ' +
      JSON.stringify(childCode) +
      '], {encoding:"utf8"}); } catch {}',
  ].join('\n');
  const before = spawnSync(process.execPath, ['--input-type=module', '-e', baseline], {
    encoding: 'utf8',
  });
  assert.equal(before.status, 0);
  assert.equal(
    before.stderr.includes(marker),
    true,
    'causal control: Node forwards omitted-stdio stderr',
  );
  const source = [
    'import {pdfAssemblyTool,pdfRuntimeAssemblyDiagnostic} from ' +
      JSON.stringify(new URL('./pdf-runtime-assembly.mjs', import.meta.url).href) +
      ';',
    'try { pdfAssemblyTool(process.execPath, ["-e", ' +
      JSON.stringify(childCode) +
      '], {encoding:"utf8"}); }',
    'catch(error) {console.error(JSON.stringify(pdfRuntimeAssemblyDiagnostic(error)));}',
  ].join('\n');
  const after = spawnSync(process.execPath, ['--input-type=module', '-e', source], {
    encoding: 'utf8',
  });
  assert.equal(after.status, 0);
  assert.equal(after.stdout, '');
  assert.deepEqual(JSON.parse(after.stderr), {
    status: 'refused',
    stage: 'preflight',
    reason: 'ASSEMBLY_UNAVAILABLE',
  });
  assert.equal(after.stderr.includes(marker), false);
  assert.equal(after.stderr.includes('/private/owned-source-path'), false);
});

test('only supported top-level build-config trees are omitted before resolving their external links', async () => {
  for (const path of [
    'config-3.12-x86_64-linux-gnu',
    'config-3.12-x86_64-linux-gnu/libpython3.12.so',
    'config-3.13-x86_64-linux-gnu/Makefile',
  ])
    assert.equal(omittedPdfBuildConfiguration(path), true, path);
  for (const path of [
    'config.py',
    '_sysconfigdata__x86_64-linux-gnu.py',
    'test/config-3.12-x86_64-linux-gnu/keep.py',
    'config-3.14-x86_64-linux-gnu/Makefile',
    'config-3.12-x86_64-linux-gnu-extra/keep.py',
  ])
    assert.equal(omittedPdfBuildConfiguration(path), false, path);
  const directory = await mkdtemp(join(tmpdir(), 'owned-pdf-build-config-'));
  try {
    const source = join(directory, 'stdlib');
    await mkdir(source);
    await writeFile(join(source, 'sysconfig.py'), 'owned runtime module');
    for (const minor of ['3.12', '3.13']) {
      const build = join(source, 'config-' + minor + '-x86_64-linux-gnu');
      await mkdir(build);
      // A dangling external target proves this subtree is never traversed or resolved.
      await symlink(
        join(directory, 'absent-external-' + minor + '.so'),
        join(build, 'libpython' + minor + '.so'),
      );
      await writeFile(join(build, 'Makefile'), 'owned build metadata must never be read');
    }
    const reads = [],
      copied = [];
    const observed = await copyPdfStdlib(source, async (path) => copied.push(path), {
      readBytes: async (path) => {
        reads.push(path);
        return readFile(path);
      },
    });
    assert.deepEqual(copied, ['python/stdlib/sysconfig.py']);
    assert.deepEqual(reads, [join(source, 'sysconfig.py')]);
    assert.deepEqual(observed.omitted, [
      'config-3.12-x86_64-linux-gnu',
      'config-3.13-x86_64-linux-gnu',
    ]);
    // An unrecognized external alias must still refuse; omission never widens alias admission.
    await symlink(join(directory, 'absent-other.so'), join(source, 'ordinary.so'));
    await assert.rejects(copyPdfStdlib(source, async () => {}));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
