import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  canonicalPdfParserConfiguration,
  PDF_PARSER_PACKAGE_FILES,
  PDF_PARSER_POLICY,
  PDF_PARSER_PROFILE_ID,
  PDF_PARSER_EXTRACTOR_ID,
  PDF_PARSER_VERSION,
  PDF_REPRESENTATION_PROFILE,
  PDF_PARSER_WHEEL_SHA256,
  PDF_PARSER_READER_SHA256,
} from '../apps/server/dist/modules/evidence/index.js';
import { parserSeccompFilter } from '../apps/server/dist/infrastructure/documents/parser-sandbox.js';
import { loadPdfRuntime } from '../apps/server/dist/infrastructure/documents/pdf-runtime.js';

export function pdfAssemblyTool(command, args, options = {}) {
  // Node otherwise forwards captured stderr before throwing; diagnostics must own disclosure.
  return execFileSync(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
}
const repo = resolve(import.meta.dirname, '..');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
class AssemblyRefusal extends Error {
  constructor(stage, reason, asset) {
    super('PDF runtime assembly refused.');
    this.stage = stage;
    this.reason = reason;
    this.asset = asset;
  }
}
const refused = () => new AssemblyRefusal('preflight', 'ASSEMBLY_POLICY_REFUSED');
const sourceRefusal = (reason, logical) =>
  new AssemblyRefusal('stdlib', reason, 'python/stdlib/' + logical);
export function pdfRuntimeAssemblyDiagnostic(error) {
  if (error instanceof AssemblyRefusal) {
    return Object.freeze({
      status: 'refused',
      stage: error.stage,
      reason: error.reason,
      ...(typeof error.asset === 'string'
        ? {
            asset: error.asset
              .split('/')
              .map((part) => encodeURIComponent(part))
              .join('/'),
          }
        : {}),
    });
  }
  return Object.freeze({ status: 'refused', stage: 'preflight', reason: 'ASSEMBLY_UNAVAILABLE' });
}
const contained = (root, path) => {
  const r = relative(root, path);
  return r !== '..' && !r.startsWith('../') && !isAbsolute(r);
};
function safe(path) {
  return (
    typeof path === 'string' &&
    path.length <= 512 &&
    /^[A-Za-z0-9_./+-]+$/.test(path) &&
    path.split('/').every((part) => part && part !== '.' && part !== '..')
  );
}
export function omittedPdfSiteHook(path) {
  const cache = path.startsWith('__pycache__/') ? path.slice('__pycache__/'.length) : '';
  return ['sitecustomize', 'usercustomize'].some(
    (name) =>
      path === name + '.py' ||
      path === name + '.pyc' ||
      path === name + '.pyo' ||
      (cache.startsWith(name + '.') &&
        (cache.endsWith('.pyc') || cache.endsWith('.pyo')) &&
        /^[A-Za-z0-9_.-]+$/.test(cache)),
  );
}
export function omittedPdfBuildConfiguration(path) {
  return /^config-3\.(?:12|13)-x86_64-linux-gnu(?:\/|$)/.test(path);
}
export function omittedPdfBytecode(path) {
  return path.split('/').includes('__pycache__') || path.endsWith('.pyc') || path.endsWith('.pyo');
}
/** Copy matching runtime stdlib leaves except ambient hooks, bytecode and exact build-config trees.
 * File aliases may be flattened only inside this root. No directory link/escape is read. */
export async function copyPdfStdlib(source, consume, { readBytes = readFile } = {}) {
  source = resolve(source);
  if ((await realpath(source)) !== source) throw refused();
  const stats = { files: 0, bytes: 0, aliases: [], omitted: [] };
  async function walk(directory, prefix) {
    for (const name of (await readdir(directory)).sort()) {
      const path = join(directory, name),
        logical = prefix ? prefix + '/' + name : name;
      if (!safe(logical)) throw sourceRefusal('STDLIB_LOGICAL_NAME_UNSUPPORTED', logical);
      if (
        omittedPdfSiteHook(logical) ||
        omittedPdfBytecode(logical) ||
        omittedPdfBuildConfiguration(logical)
      ) {
        stats.omitted.push(logical);
        continue;
      }
      const info = await lstat(path);
      if (info.isDirectory()) {
        await walk(path, logical);
        continue;
      }
      let input = path;
      if (info.isSymbolicLink()) {
        input = await realpath(path);
        if (!contained(source, input)) throw sourceRefusal('STDLIB_ALIAS_ESCAPE_REFUSED', logical);
        if (!(await lstat(input)).isFile())
          throw sourceRefusal('STDLIB_DIRECTORY_ALIAS_REFUSED', logical);
        const resolvedRelative = relative(source, input);
        if (
          omittedPdfBytecode(resolvedRelative) ||
          omittedPdfSiteHook(resolvedRelative) ||
          omittedPdfBuildConfiguration(resolvedRelative)
        )
          throw sourceRefusal('STDLIB_ALIAS_TARGET_EXCLUDED', logical);
        stats.aliases.push(logical);
      } else if (!info.isFile()) throw sourceRefusal('STDLIB_MEMBER_KIND_UNSUPPORTED', logical);
      const size = (await lstat(input)).size;
      if (size > 64 * 1024 * 1024) throw sourceRefusal('STDLIB_FILE_LIMIT', logical);
      if (++stats.files > 8192) throw sourceRefusal('STDLIB_COUNT_LIMIT', logical);
      if ((stats.bytes += size) > 512 * 1024 * 1024)
        throw sourceRefusal('STDLIB_TOTAL_LIMIT', logical);
      const bytes = await readBytes(input);
      if (bytes.length !== size) throw sourceRefusal('STDLIB_CHANGED_DURING_COPY', logical);
      await consume('python/stdlib/' + logical, bytes);
    }
  }
  await walk(source, '');
  return stats;
}
async function freshOutput(output) {
  if (typeof output !== 'string' || !isAbsolute(output) || resolve(output) !== output)
    throw refused();
  const parent = dirname(output);
  if ((await realpath(parent)) !== parent || (await lstat(parent)).uid !== process.getuid())
    throw refused();
  try {
    await lstat(output);
    throw refused();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await mkdir(output, { mode: 0o700 });
}
async function trustedOwned(path) {
  const file = join(repo, path);
  if ((await realpath(file)) !== file || !(await lstat(file)).isFile()) throw refused();
  return readFile(file);
}
async function compileBootstrap(parent) {
  const lock = JSON.parse(
    await readFile(join(repo, 'ops/self-host/container/runtime-lock.json'), 'utf8'),
  );
  const configuration = lock.bootstrapBuild;
  if (!configuration?.packages) throw refused();
  for (const [name, version] of Object.entries(configuration.packages)) {
    const actual = pdfAssemblyTool(
      '/usr/bin/dpkg-query',
      ['--show', '--showformat=' + String.fromCharCode(36) + '{Version}', name],
      { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' } },
    ).trim();
    if (actual !== version) throw refused();
  }
  const temporary = await mkdtemp(join(parent, '.pdf-bootstrap-build-'));
  try {
    const source = join(repo, 'ops/self-host/pdf-runtime/container-bootstrap.c');
    const binary = join(temporary, 'bootstrap');
    const flags = [
      '-std=c11',
      '-O2',
      '-Wall',
      '-Wextra',
      '-Werror',
      '-D_FORTIFY_SOURCE=3',
      '-fstack-protector-strong',
      '-fPIE',
      '-pie',
      '-ffile-prefix-map=' + repo + '=/usr/src/open-legal-workbench',
      '-Wl,-z,relro,-z,now,-z,noexecstack',
    ];
    pdfAssemblyTool('/usr/bin/gcc', [...flags, source, '-o', binary], {
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', SOURCE_DATE_EPOCH: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const dynamic = pdfAssemblyTool('/usr/bin/readelf', ['-d', binary], { encoding: 'utf8' });
    const needed = [...dynamic.matchAll(/\(NEEDED\).*Shared library: \[([^\]]+)\]/g)].map(
      (match) => match[1],
    );
    const program = pdfAssemblyTool('/usr/bin/readelf', ['-l', binary], { encoding: 'utf8' });
    if (
      JSON.stringify(needed) !== JSON.stringify(['libc.so.6']) ||
      !program.includes('Requesting program interpreter: /lib64/ld-linux-x86-64.so.2')
    )
      throw refused();
    return {
      bytes: await readFile(binary),
      sourceSha256: hash(await trustedOwned('ops/self-host/pdf-runtime/container-bootstrap.c')),
    };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
export async function assemblePdfRuntime(options) {
  let stage = 'preflight';
  try {
    return await assemblePdfRuntimeBody(options, (value) => {
      stage = value;
    });
  } catch (error) {
    if (error instanceof AssemblyRefusal && error.stage === 'stdlib') throw error;
    const descriptor =
      error && typeof error === 'object'
        ? Object.getOwnPropertyDescriptor(error, 'code')
        : undefined;
    const code = descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
    const known = new Set([
      'INVALID_PDF_CONFIGURATION',
      'PDF_CONFIGURATION_LIMIT_EXCEEDED',
      'PDF_CONFIGURATION_CLOSURE_MISMATCH',
      'PDF_CONFIGURATION_NONCANONICAL',
      'PDF_CONFIGURATION_HASH_MISMATCH',
    ]);
    const reason =
      typeof code === 'string' && known.has(code)
        ? code
        : ['ENOENT', 'EACCES', 'ENOTDIR', 'EISDIR', 'ELOOP'].includes(code)
          ? 'ASSEMBLY_SOURCE_UNAVAILABLE'
          : error instanceof AssemblyRefusal
            ? error.reason
            : 'ASSEMBLY_UNAVAILABLE';
    throw new AssemblyRefusal(stage, reason);
  }
}
async function assemblePdfRuntimeBody(
  { output, wheel, isolationProfile, trustedBootstrapOutput },
  markStage,
) {
  if (
    process.platform !== 'linux' ||
    process.arch !== 'x64' ||
    !['linux-bubblewrap-v1', 'linux-container-bubblewrap-v1'].includes(isolationProfile)
  )
    throw refused();
  if (
    isolationProfile === 'linux-container-bubblewrap-v1' &&
    (typeof trustedBootstrapOutput !== 'string' ||
      !isAbsolute(trustedBootstrapOutput) ||
      contained(output, trustedBootstrapOutput))
  )
    throw refused();
  markStage('python-identity');
  const python = await realpath('/usr/bin/python3');
  const minor = /^\/usr\/bin\/python(3\.(?:12|13))$/.exec(python)?.[1];
  if (!minor) throw refused();
  const info = JSON.parse(
    pdfAssemblyTool(
      python,
      [
        '-I',
        '-S',
        '-B',
        '-c',
        'import json,sys,sysconfig;print(json.dumps({"implementation":sys.implementation.name,"version":sys.version.split()[0],"abi":sysconfig.get_config_var("SOABI"),"stdlib":sysconfig.get_path("stdlib")}))',
      ],
      { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } },
    ),
  );
  if (
    info.implementation !== 'cpython' ||
    info.stdlib !== '/usr/lib/python' + minor ||
    !info.version.startsWith(minor + '.')
  )
    throw refused();
  markStage('wheel-identity');
  const wheelInfo = await lstat(wheel);
  if (!wheelInfo.isFile() || wheelInfo.isSymbolicLink() || wheelInfo.size !== 441183)
    throw refused();
  const wheelBytes = await readFile(wheel);
  if (hash(wheelBytes) !== PDF_PARSER_WHEEL_SHA256) throw refused();
  markStage('wheel-records');
  const inspected = JSON.parse(
    pdfAssemblyTool(python, ['-I', '-S', '-B', join(repo, 'scripts/pdf-runtime-wheel.py'), wheel], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
    }),
  );
  if (inspected.files.length !== PDF_PARSER_PACKAGE_FILES.length) throw refused();
  for (const expected of PDF_PARSER_PACKAGE_FILES) {
    const item = inspected.files.find((file) => file.path === expected.path);
    if (!item || item.bytes !== expected.bytes || item.sha256 !== expected.sha256) throw refused();
  }
  markStage('fresh-output');
  await freshOutput(output);
  const closure = [];
  const written = new Set();
  async function put(path, role, bytes, mode = 0o444) {
    if (!safe(path) || written.has(path) || bytes.length > 64 * 1024 * 1024) throw refused();
    written.add(path);
    const destination = join(output, path);
    await mkdir(dirname(destination), { recursive: true, mode: 0o755 });
    await writeFile(destination, bytes, { flag: 'wx', mode });
    await chmod(destination, mode);
    closure.push({ path, role, bytes: bytes.length, sha256: hash(bytes), mode });
  }
  markStage('python-executable');
  await put('python/bin/python' + minor, 'python-executable', await readFile(python), 0o555);
  markStage('stdlib');
  const stdlib = await copyPdfStdlib(info.stdlib, (path, bytes) =>
    put(path, 'python-stdlib', bytes),
  );
  markStage('native-libraries');
  for (const name of ['libc.so.6', 'libm.so.6', 'libz.so.1', 'libexpat.so.1']) {
    await put('native/' + name, 'native-library', await readFile('/lib/x86_64-linux-gnu/' + name));
  }
  await put(
    'native/ld-linux-x86-64.so.2',
    'native-library',
    await readFile('/lib64/ld-linux-x86-64.so.2'),
    0o555,
  );
  markStage('package-files');
  for (const item of inspected.files) {
    const bytes = Buffer.from(item.base64, 'base64');
    if (bytes.length !== item.bytes || hash(bytes) !== item.sha256) throw refused();
    await put(item.path, 'package', bytes);
  }
  markStage('owned-inputs');
  await put(
    'owned/extract_pdf.py',
    'worker',
    await trustedOwned('services/documents/pdf/extract_pdf.py'),
  );
  const profile = await trustedOwned('services/documents/pdf/profile.json');
  const declared = JSON.parse(profile);
  if (
    declared.profileId !== PDF_PARSER_PROFILE_ID ||
    JSON.stringify(declared.policy) !== JSON.stringify(PDF_PARSER_POLICY) ||
    declared.stdlibCopyPolicy !==
      'cpython-runtime-without-site-hooks-bytecode-or-build-config-contained-file-aliases-v2'
  )
    throw refused();
  await put('owned/profile.json', 'profile', profile);
  await put('owned/seccomp.bpf', 'seccomp', parserSeccompFilter());
  let containerBuild;
  if (isolationProfile === 'linux-bubblewrap-v1') {
    if (trustedBootstrapOutput !== undefined) throw refused();
    await put(
      'owned/bootstrap.py',
      'bootstrap',
      await trustedOwned('services/documents/pdf/native_bootstrap.py'),
    );
  } else {
    containerBuild = await compileBootstrap(dirname(output));
    await put('owned/bootstrap', 'bootstrap', containerBuild.bytes, 0o555);
    const parent = dirname(trustedBootstrapOutput);
    if ((await realpath(parent)) !== parent || (await lstat(parent)).uid !== process.getuid())
      throw refused();
    await writeFile(trustedBootstrapOutput, containerBuild.bytes, { flag: 'wx', mode: 0o555 });
    await chmod(trustedBootstrapOutput, 0o555);
  }
  markStage('notices');
  await put(
    'notices/PYPDF_COMPLETE_EMBEDDED_NOTICES.txt',
    'notice',
    Buffer.from(inspected.noticesBase64, 'base64'),
  );
  for (const [name, source] of [
    ['python-copyright', '/usr/share/doc/python' + minor + '/copyright'],
    ['python-minimal-copyright', '/usr/share/doc/python' + minor + '-minimal/copyright'],
    ['python-stdlib-copyright', '/usr/share/doc/libpython' + minor + '-stdlib/copyright'],
    ['python-library-minimal-copyright', '/usr/share/doc/libpython' + minor + '-minimal/copyright'],
    ['libc-copyright', '/usr/share/doc/libc6/copyright'],
    ['zlib-copyright', '/usr/share/doc/zlib1g/copyright'],
    ['expat-copyright', '/usr/share/doc/libexpat1/copyright'],
  ])
    await put('notices/' + name + '.txt', 'notice', await readFile(source));
  await put('notices/OPEN_LEGAL_WORKBENCH_LICENSE.txt', 'notice', await trustedOwned('LICENSE'));
  await put('notices/OPEN_LEGAL_WORKBENCH_NOTICE.txt', 'notice', await trustedOwned('NOTICE'));
  markStage('configuration-record');
  const record = canonicalPdfParserConfiguration(
    {
      schemaVersion: 1,
      kind: 'pdf-parser-runtime-configuration',
      profileId: PDF_PARSER_PROFILE_ID,
      extractorId: PDF_PARSER_EXTRACTOR_ID,
      extractorVersion: PDF_PARSER_VERSION,
      representationProfile: PDF_REPRESENTATION_PROFILE,
      platform: 'linux-x64',
      python: { implementation: info.implementation, version: info.version, abi: info.abi },
      isolationProfile,
      package: {
        name: 'pypdf',
        version: PDF_PARSER_VERSION,
        wheelSha256: PDF_PARSER_WHEEL_SHA256,
        readerSha256: PDF_PARSER_READER_SHA256,
      },
      policy: PDF_PARSER_POLICY,
      closure,
    },
    hash,
  );
  markStage('freeze-output');
  await writeFile(join(output, 'configuration.json'), record.canonicalJson, {
    flag: 'wx',
    mode: 0o444,
  });
  await chmod(join(output, 'configuration.json'), 0o444);
  async function freeze(path) {
    for (const name of await readdir(path)) {
      const file = join(path, name);
      if ((await lstat(file)).isDirectory()) await freeze(file);
    }
    await chmod(path, 0o555);
  }
  await freeze(output);
  markStage('verify-output');
  await loadPdfRuntime(output, record.sha256, isolationProfile, trustedBootstrapOutput);
  return {
    configuration: record,
    stdlib,
    containerBuildSourceSha256: containerBuild?.sourceSha256,
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2),
      options = {};
    for (let i = 0; i < args.length; i += 2) {
      if (
        !['--output', '--wheel', '--profile', '--trusted-bootstrap-output'].includes(args[i]) ||
        !args[i + 1] ||
        Object.hasOwn(options, args[i])
      )
        throw refused();
      options[args[i]] = args[i + 1];
    }
    const profile = options['--profile'];
    if (!['native', 'container'].includes(profile)) throw refused();
    const result = await assemblePdfRuntime({
      output: options['--output'],
      wheel: options['--wheel'],
      isolationProfile:
        profile === 'native' ? 'linux-bubblewrap-v1' : 'linux-container-bubblewrap-v1',
      trustedBootstrapOutput: options['--trusted-bootstrap-output'],
    });
    console.log(
      JSON.stringify({
        status: 'verified-asset-closure-not-operational-capability',
        configurationSha256: result.configuration.sha256,
        files: result.configuration.configuration.closure.length,
        stdlib: result.stdlib,
        containerBuildSourceSha256: result.containerBuildSourceSha256,
      }),
    );
  } catch (error) {
    console.error(JSON.stringify(pdfRuntimeAssemblyDiagnostic(error)));
    process.exitCode = 1;
  }
}
