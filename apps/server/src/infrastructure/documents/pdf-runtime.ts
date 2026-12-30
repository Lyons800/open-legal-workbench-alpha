import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parserSeccompFilter } from './parser-sandbox.js';
import {
  PDF_PARSER_PROFILE_ID,
  parsePdfParserConfigurationBytes,
  type PdfParserConfigurationRecord,
  type PdfRuntimeClosureFile,
} from '../../modules/evidence/index.js';

export type PdfIsolationProfile = 'linux-bubblewrap-v1' | 'linux-container-bubblewrap-v1';
export class PdfRuntimeUnavailableError extends Error {
  readonly code = 'PDF_RUNTIME_UNAVAILABLE';
  constructor() {
    super('PDF_RUNTIME_UNAVAILABLE');
    this.name = 'PdfRuntimeUnavailableError';
  }
}
/** Verified asset identity only. Operational capability also requires the separate fixed self-test. */
export interface VerifiedPdfRuntime {
  readonly directory: string;
  readonly configuration: PdfParserConfigurationRecord;
  readonly isolationProfile: PdfIsolationProfile;
}
const verified = new WeakSet<VerifiedPdfRuntime>();
const trustedBootstrapPaths = new WeakMap<VerifiedPdfRuntime, string>();
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
function unavailable(): never {
  throw new PdfRuntimeUnavailableError();
}
const nativeTargets: Readonly<Record<string, string>> = Object.freeze({
  'native/libc.so.6': '/lib/x86_64-linux-gnu/libc.so.6',
  'native/libm.so.6': '/lib/x86_64-linux-gnu/libm.so.6',
  'native/libz.so.1': '/lib/x86_64-linux-gnu/libz.so.1',
  'native/libexpat.so.1': '/lib/x86_64-linux-gnu/libexpat.so.1',
  'native/ld-linux-x86-64.so.2': '/lib64/ld-linux-x86-64.so.2',
});
export function pdfRuntimeTarget(
  file: Readonly<PdfRuntimeClosureFile>,
  runtime: VerifiedPdfRuntime,
): string {
  const minor = runtime.configuration.configuration.python.version.split('.').slice(0, 2).join('.');
  switch (file.role) {
    case 'python-executable':
      return '/usr/bin/python' + minor;
    case 'python-stdlib':
      return '/usr/lib/python' + minor + '/' + file.path.slice('python/stdlib/'.length);
    case 'package':
      return '/pdf-package/' + file.path.slice('package/'.length);
    case 'native-library':
      return nativeTargets[file.path] ?? unavailable();
    case 'worker':
      return '/pdf-parser.py';
    case 'bootstrap':
      return runtime.isolationProfile === 'linux-bubblewrap-v1' ? '/bootstrap.py' : '/bootstrap';
    case 'profile':
      return '/pdf-profile.json';
    case 'seccomp':
      return '/pdf-seccomp.bpf';
    case 'notice':
      return '/pdf-notices/' + file.path.slice('notices/'.length);
  }
}
async function checkedFile(
  path: string,
  expected: { bytes: number; sha256: string; mode: number },
): Promise<void> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      info.size !== expected.bytes ||
      (info.mode & 0o7777) !== expected.mode
    )
      unavailable();
    if (hash(await handle.readFile()) !== expected.sha256) unavailable();
  } finally {
    await handle.close();
  }
}
const trustedFiles = {
  worker: fileURLToPath(
    new URL('../../../../../services/documents/pdf/extract_pdf.py', import.meta.url),
  ),
  nativeBootstrap: fileURLToPath(
    new URL('../../../../../services/documents/pdf/native_bootstrap.py', import.meta.url),
  ),
  profile: fileURLToPath(
    new URL('../../../../../services/documents/pdf/profile.json', import.meta.url),
  ),
};
function siteHook(path: string): boolean {
  const relative = path.slice('python/stdlib/'.length);
  const cache = relative.startsWith('__pycache__/') ? relative.slice('__pycache__/'.length) : '';
  return ['sitecustomize', 'usercustomize'].some(
    (name) =>
      relative === name + '.py' ||
      relative === name + '.pyc' ||
      relative === name + '.pyo' ||
      (cache.startsWith(name + '.') &&
        (cache.endsWith('.pyc') || cache.endsWith('.pyo')) &&
        /^[A-Za-z0-9_.-]+$/.test(cache)),
  );
}
/** Trusted owned-input correspondence only; this does not mint a runtime capability. */
export async function verifyPdfRuntimeOwnedInputs(
  runtime: VerifiedPdfRuntime,
  bootstrapPath = '/opt/container/bin/pdf-parser-bootstrap',
): Promise<void> {
  const files = runtime.configuration.configuration.closure;
  const expected = new Map(files.map((file) => [file.path, file]));
  for (const [path, source] of [
    ['owned/extract_pdf.py', trustedFiles.worker],
    ['owned/profile.json', trustedFiles.profile],
    [
      runtime.isolationProfile === 'linux-bubblewrap-v1' ? 'owned/bootstrap.py' : 'owned/bootstrap',
      runtime.isolationProfile === 'linux-bubblewrap-v1'
        ? trustedFiles.nativeBootstrap
        : bootstrapPath,
    ],
  ]) {
    const handle = await open(source!, constants.O_RDONLY | constants.O_NOFOLLOW);
    let bytes: Buffer;
    try {
      bytes = await handle.readFile();
    } finally {
      await handle.close();
    }
    const file = expected.get(path!);
    if (!file || file.bytes !== bytes.length || file.sha256 !== hash(bytes)) unavailable();
  }
  const filter = parserSeccompFilter(),
    file = expected.get('owned/seccomp.bpf');
  if (!file || file.bytes !== filter.length || file.sha256 !== hash(filter)) unavailable();
  if (
    files.some(
      (file) =>
        file.role === 'python-stdlib' &&
        (siteHook(file.path) ||
          /^python\/stdlib\/config-3\.(?:12|13)-x86_64-linux-gnu(?:\/|$)/.test(file.path) ||
          file.path.split('/').includes('__pycache__') ||
          file.path.endsWith('.pyc') ||
          file.path.endsWith('.pyo')),
    )
  )
    unavailable();
}
/** Physical inventory consistency only; callers cannot use this to forge the private capability. */
export async function verifyPdfRuntimeTree(runtime: VerifiedPdfRuntime): Promise<void> {
  const root = runtime.directory;
  if ((await realpath(root)) !== root) unavailable();
  const rootInfo = await lstat(root);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink() || (rootInfo.mode & 0o7777) !== 0o555)
    unavailable();
  const record = runtime.configuration;
  const body = Buffer.from(record.canonicalJson, 'utf8');
  const expected = new Map(record.configuration.closure.map((file) => [file.path, file]));
  const entries: Map<string, { bytes: number; sha256: string; mode: number }> = new Map(expected);
  entries.set('configuration.json', { bytes: body.length, sha256: record.sha256, mode: 0o444 });
  const directories = new Set<string>();
  for (const name of entries.keys()) {
    const parts = name.split('/');
    for (let index = 1; index < parts.length; index++) {
      directories.add(parts.slice(0, index).join('/'));
      if (directories.size > 16384) unavailable();
    }
  }
  const seen = new Set<string>();
  async function visit(directory: string, prefix: string): Promise<void> {
    for (const name of (await readdir(directory)).sort()) {
      const relative = prefix ? prefix + '/' + name : name;
      const path = join(directory, name);
      const info = await lstat(path);
      if (info.isSymbolicLink()) unavailable();
      if (info.isDirectory()) {
        if (!directories.has(relative) || (info.mode & 0o7777) !== 0o555) unavailable();
        await visit(path, relative);
      } else {
        const file = entries.get(relative);
        if (!file || !info.isFile() || seen.has(relative)) unavailable();
        await checkedFile(path, file);
        seen.add(relative);
      }
    }
  }
  await visit(root, '');
  if (seen.size !== entries.size) unavailable();
}
export async function loadPdfRuntime(
  directory: string,
  configurationSha256: string,
  isolationProfile: PdfIsolationProfile,
  trustedContainerBootstrapPath = '/opt/container/bin/pdf-parser-bootstrap',
): Promise<VerifiedPdfRuntime> {
  try {
    if (
      process.platform !== 'linux' ||
      process.arch !== 'x64' ||
      typeof directory !== 'string' ||
      !isAbsolute(directory) ||
      resolve(directory) !== directory ||
      !['linux-bubblewrap-v1', 'linux-container-bubblewrap-v1'].includes(isolationProfile)
    )
      unavailable();
    const path = join(directory, 'configuration.json');
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 2 * 1024 * 1024) unavailable();
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    let bytes: Buffer;
    try {
      bytes = await handle.readFile();
    } finally {
      await handle.close();
    }
    const configuration = parsePdfParserConfigurationBytes(bytes, configurationSha256, hash);
    if (configuration.configuration.profileId !== PDF_PARSER_PROFILE_ID) unavailable();
    if (configuration.configuration.isolationProfile !== isolationProfile) unavailable();
    const runtime = Object.freeze({ directory, configuration, isolationProfile });
    await verifyPdfRuntimeOwnedInputs(runtime, trustedContainerBootstrapPath);
    await verifyPdfRuntimeTree(runtime);
    verified.add(runtime);
    trustedBootstrapPaths.set(runtime, trustedContainerBootstrapPath);
    return runtime;
  } catch {
    return unavailable();
  }
}
/** Immutable operator assembly and trusted parent filesystem are assumptions, not chmod hardening.
 * Exact membership/bytes/modes are rechecked before launch; the child checks every mounted member.
 * A host administrator/full parent-process compromise is outside this isolated-parser boundary. */
export async function verifyPdfRuntimeAssets(runtime: VerifiedPdfRuntime): Promise<void> {
  if (!verified.has(runtime)) unavailable();
  try {
    await verifyPdfRuntimeOwnedInputs(runtime, trustedBootstrapPaths.get(runtime));
    await verifyPdfRuntimeTree(runtime);
  } catch {
    unavailable();
  }
}
