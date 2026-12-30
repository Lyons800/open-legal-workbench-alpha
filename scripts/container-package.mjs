import { createHash } from 'node:crypto';
import { chmod, cp, lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTAINER_ASSETS } from '../ops/self-host/container/run.mjs';
import { contained, verifyRelease } from '../ops/self-host/verify-release.mjs';

const repository = resolve(import.meta.dirname, '..');
const hash = (value) => createHash('sha256').update(value).digest('hex');
const refused = () => new Error('Container context staging refused.');

/** Never send the checkout as a Docker context or add files to the native inventory. */
export async function stageContainer({ bundle, output, repositoryRoot = repository }) {
  if (!isAbsolute(bundle) || !isAbsolute(output)) throw refused();
  const parent = await realpath(dirname(output));
  if (resolve(parent, output.split('/').at(-1)) !== output) throw refused();
  const parentStat = await lstat(parent);
  if (!parentStat.isDirectory() || parentStat.uid !== process.geteuid()) throw refused();
  const sourceBundle = await realpath(bundle);
  if (contained(sourceBundle, output) || contained(output, sourceBundle)) throw refused();
  const manifest = await verifyRelease({ directory: sourceBundle });
  if (!/^[a-f0-9]{40}$/u.test(manifest.source?.commit)) throw refused();
  const bundleManifestSha256 = hash(await readFile(resolve(sourceBundle, 'release-manifest.json')));
  const files = [];
  const contents = new Map();
  for (const path of CONTAINER_ASSETS) {
    const source = resolve(repositoryRoot, 'ops/self-host/container', path);
    if (
      !(await lstat(source)).isFile() ||
      !contained(resolve(repositoryRoot, 'ops/self-host/container'), await realpath(source))
    )
      throw refused();
    let bytes = await readFile(source);
    if (path === 'Dockerfile')
      bytes = Buffer.from(
        bytes
          .toString('utf8')
          .replace('@@SOURCE_COMMIT@@', manifest.source.commit)
          .replace('@@BUNDLE_MANIFEST_SHA256@@', bundleManifestSha256),
      );
    contents.set(path, bytes);
    files.push({ path, sha256: hash(bytes) });
  }
  const metadata = {
    schemaVersion: 1,
    profile: 'container-linux-x64-manual-v1',
    source: manifest.source,
    bundleManifestSha256,
    files,
  };
  await mkdir(output, { mode: 0o700 });
  await mkdir(resolve(output, 'context/security'), { recursive: true, mode: 0o755 });
  for (const [path, bytes] of contents) {
    await writeFile(resolve(output, 'context', path), bytes, { flag: 'wx', mode: 0o444 });
    await chmod(resolve(output, 'context', path), 0o444);
  }
  await writeFile(
    resolve(output, 'context/container-metadata.json'),
    `${JSON.stringify(metadata, null, 2)}\n`,
    {
      flag: 'wx',
      mode: 0o444,
    },
  );
  await cp(sourceBundle, resolve(output, 'bundle'), {
    recursive: true,
    dereference: false,
    verbatimSymlinks: true,
    errorOnExist: true,
    force: false,
  });
  await verifyRelease({ directory: resolve(output, 'bundle') });
  if (
    hash(await readFile(resolve(output, 'bundle/release-manifest.json'))) !==
    metadata.bundleManifestSha256
  )
    throw refused();
  return {
    status: 'staged',
    directory: output,
    bundleManifestSha256: metadata.bundleManifestSha256,
    source: metadata.source,
    containerMetadataSha256: hash(
      await readFile(resolve(output, 'context/container-metadata.json')),
    ),
    securityPolicySha256: files.find((item) => item.path === 'security/policy.json').sha256,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (
      args.length !== 5 ||
      args[0] !== 'stage' ||
      args[1] !== '--bundle' ||
      args[3] !== '--output'
    )
      throw refused();
    console.log(JSON.stringify(await stageContainer({ bundle: args[2], output: args[4] })));
  } catch {
    console.error('Container context staging refused.');
    process.exitCode = 1;
  }
}
