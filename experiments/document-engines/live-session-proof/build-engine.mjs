import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

// This excluded experiment never discovers or installs machine-wide toolchains.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const lock = JSON.parse(await readFile(new URL('./toolchain-lock.json', import.meta.url), 'utf8'));
const flags = new Set(process.argv.slice(2));
for (const flag of flags) {
  if (!['--acquire', '--install-workload', '--build', '--native-tests'].includes(flag)) {
    throw new Error(`Unknown option: ${flag}`);
  }
}
if (process.platform !== 'linux' || process.arch !== 'x64') {
  throw new Error('This experimental toolchain profile supports Linux x64 only.');
}
const source = join(root, '.artifacts/docx-engine-source');
const tools = join(root, '.artifacts/toolchains');
const sdk = join(tools, `dotnet-${lock.sdk.version}`);
const output = join(root, '.artifacts/docx-live-session-proof');
const sdkArchive = join(tools, `dotnet-sdk-${lock.sdk.version}-linux-x64.tar.gz`);
const sourceArchive = join(tools, 'docxodus-ceb5cde9.tar.gz');
const patch = join(root, lock.source.patch);
await mkdir(output, { recursive: true });
await mkdir(join(tools, 'tmp'), { recursive: true });
const nugetConfig = join(tools, 'NuGet.Config');
const npmUserConfig = join(tools, 'npm-user.npmrc');
const npmGlobalConfig = join(tools, 'npm-global.npmrc');
await writeFile(npmUserConfig, '');
await writeFile(npmGlobalConfig, '');
await writeFile(
  nugetConfig,
  '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<configuration><packageSources><clear/><add key="nuget.org" value="https://api.nuget.org/v3/index.json"/></packageSources></configuration>\n',
);
const environment = {
  PATH: `${sdk}:${dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`,
  ...(process.env.HOME ? { HOME: process.env.HOME } : {}),
  LANG: 'C.UTF-8',
  TZ: 'UTC',
  DOTNET_ROOT: sdk,
  DOTNET_CLI_HOME: join(tools, 'dotnet-cli-home'),
  DOTNET_CLI_TELEMETRY_OPTOUT: '1',
  DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1',
  DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE: 'true',
  NUGET_PACKAGES: join(tools, 'nuget-packages'),
  NUGET_HTTP_CACHE_PATH: join(tools, 'nuget-http-cache'),
  NUGET_PLUGINS_CACHE_PATH: join(tools, 'nuget-plugin-cache'),
  npm_config_cache: join(tools, 'npm-cache'),
  npm_config_userconfig: npmUserConfig,
  npm_config_globalconfig: npmGlobalConfig,
  npm_config_registry: 'https://registry.npmjs.org/',
  TMPDIR: join(tools, 'tmp'),
};
const hash = (bytes, algorithm = 'sha256') => createHash(algorithm).update(bytes).digest('hex');
async function verifyFile(path, expected, algorithm = 'sha256') {
  if (typeof expected !== 'string' || hash(await readFile(path), algorithm) !== expected) {
    throw new Error(`Hash mismatch: ${relative(root, path)}`);
  }
}
async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}
async function command(executable, args, { cwd = root, log, input } = {}) {
  const logPath = join(output, log ?? 'build-command.log');
  const stream = createWriteStream(logPath);
  let bounded = '';
  await new Promise((fulfil, reject) => {
    const child = spawn(executable, args, {
      cwd,
      env: environment,
      detached: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const timeout = setTimeout(
      () => {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch (error) {
          if (error.code !== 'ESRCH') reject(error);
        }
      },
      30 * 60 * 1000,
    );
    const interrupted = () => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch (error) {
        if (error.code !== 'ESRCH') reject(error);
      }
    };
    process.once('SIGINT', interrupted);
    process.once('SIGTERM', interrupted);
    child.stdout.on('data', (chunk) => {
      stream.write(chunk);
      bounded = (bounded + chunk).slice(-12000);
    });
    child.stderr.on('data', (chunk) => {
      stream.write(chunk);
      bounded = (bounded + chunk).slice(-12000);
    });
    child.on('error', (error) => {
      clearTimeout(timeout);
      stream.end();
      reject(error);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timeout);
      process.off('SIGINT', interrupted);
      process.off('SIGTERM', interrupted);
      stream.end();
      if (code === 0) fulfil();
      else
        reject(
          new Error(
            `${executable} failed (${code ?? signal}); ${relative(root, logPath)}\n${bounded}`,
          ),
        );
    });
    child.stdin.end(input);
  });
  return bounded;
}
async function download(url, path, expected, algorithm) {
  if (await exists(path)) return verifyFile(path, expected, algorithm);
  const response = await globalThis.fetch(url, {
    redirect: 'error',
    signal: globalThis.AbortSignal.timeout(300000),
  });
  // codeload and Microsoft's pinned archive endpoints return the archive directly.
  if (!response.ok || !response.body) throw new Error(`Download failed: ${response.status}`);
  const temporary = `${path}.partial`;
  await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary, { flags: 'wx' }));
  await verifyFile(temporary, expected, algorithm);
  await rename(temporary, path);
}
async function sourceChecks() {
  await verifyFile(sourceArchive, lock.source.archiveSha256);
  await verifyFile(patch, lock.source.patchSha256);
  for (const [path, expected] of Object.entries(lock.auditedSourceFiles)) {
    await verifyFile(join(source, path), expected);
  }
  for (const [path, expected] of Object.entries(lock.source.patchedFiles)) {
    await verifyFile(join(source, path), expected);
  }
  // Authenticate the whole unchanged archive, not just a few entry points. Generated
  // directories are not compiler inputs; extra source/configuration files are refused.
  await command(
    'python3',
    [
      '-c',
      `
import json,os,pathlib,sys,tarfile
base=pathlib.Path(sys.argv[1]); archive=pathlib.Path(sys.argv[2]); lock=json.loads(pathlib.Path(sys.argv[3]).read_text())
changed=lock['source']['patchedFiles']; known=set()
with tarfile.open(archive,'r:gz') as bundle:
 for member in bundle:
  parts=pathlib.PurePosixPath(member.name).parts[1:]
  if not parts: continue
  if member.issym() or member.islnk(): raise RuntimeError('Source archive contains a link')
  if not member.isfile(): continue
  path='/'.join(parts); known.add(path)
  if path in changed: continue
  actual=base/path
  if actual.is_symlink() or not actual.is_file() or actual.read_bytes()!=bundle.extractfile(member).read():
   raise RuntimeError('Unreviewed source change: '+path)
generated={'npm/node_modules','npm/dist'}
for path in lock['nugetLocks']:
 parent=str(pathlib.PurePosixPath(path).parent)
 generated.update({parent+'/bin',parent+'/obj'})
for current,dirs,files in os.walk(base,followlinks=False):
 parent=pathlib.Path(current)
 for name in list(dirs):
  actual=parent/name; path=actual.relative_to(base).as_posix()
  if actual.is_symlink(): raise RuntimeError('Source directory link: '+path)
  if path in generated: dirs.remove(name)
 for name in files:
  actual=parent/name; path=actual.relative_to(base).as_posix()
  if actual.is_symlink() or not actual.is_file(): raise RuntimeError('Source file link/type: '+path)
  if path not in known and path not in changed and path not in lock['nugetLocks']:
   raise RuntimeError('Unreviewed added source/build file: '+path)
print('Original archive and reviewed patch source inputs verified.')
`,
      source,
      sourceArchive,
      join(root, 'experiments/document-engines/live-session-proof/toolchain-lock.json'),
    ],
    { log: 'source-verification.log' },
  );
}
async function toolChecks(requireWorkload = true) {
  await verifyFile(sdkArchive, lock.sdk.archiveSha512, 'sha512');
  const version = await command(join(sdk, 'dotnet'), ['--version'], {
    cwd: source,
    log: 'sdk-version.log',
  });
  if (version.trim() !== lock.sdk.version) throw new Error('Unexpected selected SDK.');
  if (!requireWorkload) return;
  for (const [path, expected] of Object.entries(lock.workload.manifestFiles)) {
    await verifyFile(join(sdk, path), expected);
  }
  const installed = join(sdk, `metadata/workloads/10.0.300/InstalledWorkloads/${lock.workload.id}`);
  if (!(await exists(installed))) throw new Error('Pinned workload is not installed.');
}
async function inventory(directory) {
  const entries = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, item.name);
    if (item.isDirectory()) entries.push(...(await inventory(path)));
    else if (item.isFile())
      entries.push({ path: relative(root, path), sha256: hash(await readFile(path)) });
    else throw new Error(`Unsupported generated artifact type: ${relative(root, path)}`);
  }
  return entries.sort((a, b) => a.path.localeCompare(b.path, 'en'));
}
if (flags.has('--acquire')) {
  await download(lock.source.url, sourceArchive, lock.source.archiveSha256);
  await download(lock.sdk.url, sdkArchive, lock.sdk.archiveSha512, 'sha512');
  if (!(await exists(source))) {
    await verifyFile(patch, lock.source.patchSha256);
    await mkdir(source);
    await command('tar', ['-xzf', sourceArchive, '--strip-components=1', '-C', source], {
      log: 'source-extract.log',
    });
    await command('patch', ['--batch', '--forward', '-p1', '-i', patch], {
      cwd: source,
      log: 'source-patch.log',
    });
  }
  if (!(await exists(sdk))) {
    await mkdir(sdk);
    await command('tar', ['-xzf', sdkArchive, '-C', sdk], { log: 'sdk-extract.log' });
  }
}
await sourceChecks();
if (flags.has('--install-workload')) {
  await verifyFile(sdkArchive, lock.sdk.archiveSha512, 'sha512');
  await command(
    join(sdk, 'dotnet'),
    [
      'workload',
      'install',
      lock.workload.id,
      '--version',
      lock.workload.setVersion,
      '--source',
      'https://api.nuget.org/v3/index.json',
      '--configfile',
      nugetConfig,
      '--verbosity',
      'minimal',
    ],
    { log: 'workload-install.log' },
  );
}
const acquireOnly = flags.size === 1 && flags.has('--acquire');
await toolChecks(!acquireOnly);
const dotnet = join(sdk, 'dotnet');
if (flags.has('--build') || flags.has('--native-tests')) {
  for (const [path, contents] of Object.entries(lock.nugetLocks)) {
    await writeFile(join(source, path), `${JSON.stringify(contents, null, 2)}\n`);
  }
}
if (flags.has('--native-tests')) {
  await command(
    dotnet,
    [
      'test',
      'Docxodus.Tests/Docxodus.Tests.csproj',
      '-c',
      'Release',
      '--filter',
      'FullyQualifiedName~DocxSessionStructuralParagraphTests|FullyQualifiedName~DocxSessionTests|FullyQualifiedName~DocxSessionPreconditionTests',
      '--logger',
      'trx;LogFileName=structural-paragraphs.trx',
      '--results-directory',
      join(output, 'native-test-results'),
      '-p:RestoreLockedMode=true',
      `-p:RestoreConfigFile=${nugetConfig}`,
    ],
    { cwd: source, log: 'native-tests.log' },
  );
}
if (flags.has('--build')) {
  await rm(join(output, 'build-receipt.json'), { force: true });
  // Never run npm's pretest/prepublish lifecycle: those include unrelated downloads.
  await command('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: join(source, 'npm'),
    log: 'npm-ci.log',
  });
  await command(
    dotnet,
    [
      'restore',
      'wasm/DocxodusWasm/DocxodusWasm.csproj',
      '--locked-mode',
      '--configfile',
      nugetConfig,
    ],
    {
      cwd: source,
      log: 'wasm-restore.log',
    },
  );
  await command('bash', ['scripts/build-wasm.sh', '--no-restore'], {
    cwd: source,
    log: 'wasm-build.log',
  });
  await command(process.execPath, ['node_modules/typescript/bin/tsc'], {
    cwd: join(source, 'npm'),
    log: 'typescript-build.log',
  });
  await command(process.execPath, ['scripts/bundle-editor-deps.mjs'], {
    cwd: join(source, 'npm'),
    log: 'editor-bundle.log',
  });
  await sourceChecks();
  const artifacts = await inventory(join(source, 'npm/dist'));
  const entryPoint = '.artifacts/docx-engine-source/npm/dist/core.js';
  if (
    !artifacts.some((entry) => entry.path === entryPoint) ||
    !artifacts.some((entry) => entry.path.endsWith('/dotnet.native.wasm')) ||
    !artifacts.some((entry) => entry.path.endsWith('/DocxodusWasm.wasm'))
  ) {
    throw new Error('The compiled entry point or WASM payload is missing.');
  }
  await writeFile(
    join(output, 'build-receipt.json'),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        sourceCommit: lock.source.commit,
        sourceArchiveSha256: lock.source.archiveSha256,
        patchSha256: lock.source.patchSha256,
        profile: lock.profile,
        sdkVersion: lock.sdk.version,
        workloadSet: lock.workload.setVersion,
        entryPoint,
        artifacts,
      },
      null,
      2,
    )}\n`,
  );
  console.log(
    `Built ${artifacts.length} hashed artifacts; ${relative(root, join(output, 'build-receipt.json'))}`,
  );
} else {
  console.log(
    acquireOnly
      ? 'Pinned source, patch and selected SDK acquired and verified; workload installation is explicit.'
      : 'Pinned source, patch, SDK archive, selected SDK and installed workload verified.',
  );
}
