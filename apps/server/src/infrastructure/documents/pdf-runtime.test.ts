import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  canonicalPdfParserConfiguration,
  type PdfRuntimeClosureFile,
} from '../../modules/evidence/index.js';
import { syntheticPdfParserConfiguration } from '../../test-support/pdf-parser-configuration.js';
import { parserSeccompFilter } from './parser-sandbox.js';
import {
  verifyPdfRuntimeTree,
  verifyPdfRuntimeAssets,
  verifyPdfRuntimeOwnedInputs,
  PdfRuntimeUnavailableError,
  type VerifiedPdfRuntime,
} from './pdf-runtime.js';

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
async function modes(root: string, writable: boolean): Promise<void> {
  await chmod(root, writable ? 0o700 : 0o555);
  for (const name of await readdir(root)) {
    const path = join(root, name),
      info = await lstat(path);
    if (info.isSymbolicLink()) continue;
    if (info.isDirectory()) await modes(path, writable);
    else await chmod(path, writable ? 0o600 : 0o444);
  }
}
async function physicalFixture() {
  const outer = await mkdtemp(join(tmpdir(), 'owned-pdf-runtime-tree-')),
    directory = join(outer, 'runtime');
  await mkdir(join(directory, 'owned'), { recursive: true });
  await mkdir(join(directory, 'notices'));
  const leaves = [
    { path: 'owned/extract_pdf.py', role: 'worker', bytes: Buffer.from('owned synthetic payload') },
    { path: 'notices/owned.txt', role: 'notice', bytes: Buffer.from('owned synthetic notice') },
  ];
  for (const leaf of leaves) await writeFile(join(directory, leaf.path), leaf.bytes);
  const closure = leaves.map((leaf): PdfRuntimeClosureFile => ({
    path: leaf.path,
    role: leaf.role as 'worker' | 'notice',
    bytes: leaf.bytes.length,
    sha256: hash(leaf.bytes),
    mode: 292,
  }));
  const canonicalJson = '{"scope":"owned physical-inventory test only"}';
  await writeFile(join(directory, 'configuration.json'), canonicalJson);
  // Deliberately not a domain-valid configuration or a minted capability. This fixture only
  // tests exact physical tree consistency; the actual factory additionally requires both owners.
  const runtime: VerifiedPdfRuntime = {
    directory,
    isolationProfile: 'linux-bubblewrap-v1',
    configuration: {
      configuration: { ...syntheticPdfParserConfiguration(), closure },
      canonicalJson,
      sha256: hash(Buffer.from(canonicalJson)),
    },
  };
  await modes(directory, false);
  return {
    outer,
    runtime,
    cleanup: async () => {
      await modes(directory, true);
      await rm(outer, { recursive: true, force: true });
    },
  };
}
test('exact physical inventory succeeds independently but cannot mint a PDF runtime capability', async () => {
  const fixture = await physicalFixture();
  try {
    await verifyPdfRuntimeTree(fixture.runtime);
    await assert.rejects(verifyPdfRuntimeAssets(fixture.runtime), PdfRuntimeUnavailableError);
  } finally {
    await fixture.cleanup();
  }
});
for (const tamper of ['extra', 'site-hook', 'wrong-bytes', 'writable', 'symlink'] as const) {
  test('physical PDF runtime tree refuses ' + tamper, async () => {
    const fixture = await physicalFixture(),
      root = fixture.runtime.directory;
    try {
      await verifyPdfRuntimeTree(fixture.runtime);
      await modes(root, true);
      if (tamper === 'extra')
        await writeFile(join(root, 'owned/extra.py'), 'owned unexpected leaf');
      if (tamper === 'site-hook') {
        await mkdir(join(root, 'python/stdlib'), { recursive: true });
        await writeFile(
          join(root, 'python/stdlib/sitecustomize.py'),
          'owned hook must be unavailable',
        );
      }
      if (tamper === 'wrong-bytes')
        await writeFile(join(root, 'owned/extract_pdf.py'), 'different synthetic payload');
      if (tamper === 'symlink') {
        const outside = join(fixture.outer, 'outside-owned.txt');
        await writeFile(outside, 'owned external control');
        await symlink(outside, join(root, 'owned/link.py'));
      }
      await modes(root, false);
      if (tamper === 'writable') await chmod(join(root, 'owned/extract_pdf.py'), 0o644);
      await assert.rejects(verifyPdfRuntimeTree(fixture.runtime), PdfRuntimeUnavailableError);
    } finally {
      await fixture.cleanup();
    }
  });
}
test('self-consistent foreign worker metadata cannot replace trusted release-owned input hashes', async () => {
  const input = syntheticPdfParserConfiguration();
  const closure = input.closure.map((file) => ({ ...file }));
  for (const [path, url] of [
    [
      'owned/extract_pdf.py',
      new URL('../../../../../services/documents/pdf/extract_pdf.py', import.meta.url),
    ],
    [
      'owned/profile.json',
      new URL('../../../../../services/documents/pdf/profile.json', import.meta.url),
    ],
    [
      'owned/bootstrap.py',
      new URL('../../../../../services/documents/pdf/native_bootstrap.py', import.meta.url),
    ],
  ] as const) {
    const bytes = await readFile(fileURLToPath(url));
    Object.assign(
      closure.find((file) => file.path === path)!,
      { bytes: bytes.length, sha256: hash(bytes) },
    );
  }
  const filter = parserSeccompFilter();
  Object.assign(
    closure.find((file) => file.path === 'owned/seccomp.bpf')!,
    { bytes: filter.length, sha256: hash(filter) },
  );
  const record = canonicalPdfParserConfiguration({ ...input, closure }, hash);
  const runtime: VerifiedPdfRuntime = {
    directory: '/owned-not-executed',
    configuration: record,
    isolationProfile: 'linux-bubblewrap-v1',
  };
  await verifyPdfRuntimeOwnedInputs(runtime, '/unused-owned-seam');
  const changed = closure.map((file) => ({ ...file }));
  Object.assign(
    changed.find((file) => file.path === 'owned/extract_pdf.py')!,
    { bytes: 23, sha256: 'b'.repeat(64) },
  );
  const foreign = canonicalPdfParserConfiguration({ ...input, closure: changed }, hash);
  assert.notEqual(foreign.sha256, record.sha256);
  await assert.rejects(
    verifyPdfRuntimeOwnedInputs({ ...runtime, configuration: foreign }, '/unused-owned-seam'),
    PdfRuntimeUnavailableError,
  );
});

test('self-consistent bytecode, ambient hooks and build config cannot become runtime inputs', async () => {
  const input = syntheticPdfParserConfiguration(),
    closure = input.closure.map((file) => ({ ...file }));
  for (const [path, url] of [
    [
      'owned/extract_pdf.py',
      new URL('../../../../../services/documents/pdf/extract_pdf.py', import.meta.url),
    ],
    [
      'owned/profile.json',
      new URL('../../../../../services/documents/pdf/profile.json', import.meta.url),
    ],
    [
      'owned/bootstrap.py',
      new URL('../../../../../services/documents/pdf/native_bootstrap.py', import.meta.url),
    ],
  ] as const) {
    const bytes = await readFile(fileURLToPath(url));
    Object.assign(
      closure.find((file) => file.path === path)!,
      { bytes: bytes.length, sha256: hash(bytes) },
    );
  }
  const filter = parserSeccompFilter();
  Object.assign(
    closure.find((file) => file.path === 'owned/seccomp.bpf')!,
    { bytes: filter.length, sha256: hash(filter) },
  );
  for (const path of [
    'python/stdlib/copy.pyc',
    'python/stdlib/encodings/__pycache__/__init__.cpython-313.pyc',
    'python/stdlib/sitecustomize.py',
    'python/stdlib/usercustomize.py',
    'python/stdlib/config-3.12-x86_64-linux-gnu/libpython3.12.so',
    'python/stdlib/config-3.13-x86_64-linux-gnu/Makefile',
  ]) {
    const configuration = canonicalPdfParserConfiguration(
      {
        ...input,
        closure: [
          ...closure,
          { path, role: 'python-stdlib', bytes: 1, sha256: 'a'.repeat(64), mode: 292 },
        ],
      },
      hash,
    );
    await assert.rejects(
      verifyPdfRuntimeOwnedInputs({
        directory: '/owned-not-executed',
        isolationProfile: 'linux-bubblewrap-v1',
        configuration,
      }),
      PdfRuntimeUnavailableError,
    );
  }
});
