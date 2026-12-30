import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parserSeccompFilter, type ParserInvocation } from './parser-sandbox.js';
import {
  PdfRuntimeUnavailableError,
  pdfRuntimeTarget,
  verifyPdfRuntimeAssets,
  type VerifiedPdfRuntime,
} from './pdf-runtime.js';

/** Fixed PDF-only invocation; never extends the legacy parser's MIME or operation whitelist. */
export async function pdfParserInvocation(runtime: VerifiedPdfRuntime): Promise<ParserInvocation> {
  await verifyPdfRuntimeAssets(runtime);
  const configuration = runtime.configuration.configuration;
  const minor = configuration.python.version.split('.').slice(0, 2).join('.');
  const python = '/usr/bin/python' + minor;
  const filter = await readFile(join(runtime.directory, 'owned/seccomp.bpf'));
  if (!filter.equals(parserSeccompFilter())) throw new PdfRuntimeUnavailableError();
  const mounts = [
    '--ro-bind',
    join(runtime.directory, 'python/stdlib'),
    '/usr/lib/python' + minor,
    '--ro-bind',
    join(runtime.directory, 'package'),
    '/pdf-package',
  ];
  for (const file of configuration.closure) {
    if (file.role === 'python-stdlib' || file.role === 'package') continue;
    mounts.push('--ro-bind', join(runtime.directory, file.path), pdfRuntimeTarget(file, runtime));
  }
  mounts.push(
    '--ro-bind',
    join(runtime.directory, 'configuration.json'),
    '/runtime-configuration.json',
  );
  return {
    command: '/usr/bin/prlimit',
    arguments: [
      '--cpu=3:3',
      '--as=268435456:268435456',
      '--core=0:0',
      '--fsize=0:0',
      '--nofile=32:32',
      '--',
      '/usr/bin/bwrap',
      '--unshare-all',
      '--unshare-user',
      '--unshare-cgroup',
      '--die-with-parent',
      '--new-session',
      ...(runtime.isolationProfile === 'linux-bubblewrap-v1'
        ? ['--disable-userns', '--assert-userns-disabled']
        : []),
      '--cap-drop',
      'ALL',
      '--clearenv',
      '--setenv',
      'LANG',
      'C.UTF-8',
      '--setenv',
      'LC_ALL',
      'C.UTF-8',
      '--hostname',
      'pdf-parser',
      ...mounts,
      ...(runtime.isolationProfile === 'linux-bubblewrap-v1'
        ? ['--proc', '/proc', '--remount-ro', '/proc']
        : ['--dir', '/proc']),
      '--dev',
      '/dev',
      '--remount-ro',
      '/',
      '--chdir',
      '/',
      '--seccomp',
      '3',
      ...(runtime.isolationProfile === 'linux-bubblewrap-v1'
        ? [python, '-I', '-S', '-B', '/bootstrap.py']
        : ['/bootstrap', python]),
      runtime.configuration.sha256,
    ],
    filter,
  };
}
