import { readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const knownLicenses = new Set([
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  'MIT',
  'OFL-1.1',
  '0BSD',
]);
const licenseFile = /^(?:licen[cs]e|ofl|copying)(?:[._-].*)?$/i;
const noticeFile = /^(?:licen[cs]e|ofl|copying|notice|copyright)(?:[._-].*)?$/i;

function acceptedLicense(name, declared) {
  if (knownLicenses.has(declared)) return declared;
  // Explicit redistribution choices for the inspected DOCX renderer's runtime graph.
  if (name === 'jszip' && declared === '(MIT OR GPL-3.0-or-later)') return 'MIT';
  if (name === 'pako' && declared === '(MIT AND Zlib)') return 'MIT AND Zlib';
  return null;
}

async function manifestAt(path, expectedName) {
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  if (manifest.name !== expectedName)
    throw new Error(`Package name does not match ${expectedName}`);
  return { manifest, path: await realpath(path) };
}

async function resolvePackage(consumerPath, name) {
  const require = createRequire(consumerPath);
  try {
    return await manifestAt(require.resolve(`${name}/package.json`), name);
  } catch {
    // Export maps commonly hide package.json. Resolve the entry from its declared consumer.
  }
  try {
    let directory = dirname(require.resolve(name));
    for (;;) {
      try {
        return await manifestAt(join(directory, 'package.json'), name);
      } catch {
        // An entry can sit below another package.json; find the nearest matching name.
      }
      const parent = dirname(directory);
      if (parent === directory) break;
      directory = parent;
    }
  } catch {
    // Import-only workspace exports have no CommonJS entry for require.resolve.
  }
  for (const lookup of require.resolve.paths(name) ?? []) {
    try {
      return await manifestAt(join(lookup, name, 'package.json'), name);
    } catch {
      // This follows Node's consumer-specific search paths, including package-manager symlinks.
    }
  }
  throw new Error(`Cannot resolve installed runtime dependency ${name}`);
}

async function readNotices(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const names = entries
    .filter((entry) => entry.isFile() && noticeFile.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  if (!names.some((name) => licenseFile.test(name))) return null;
  return Promise.all(
    names.map(async (name) => {
      const text = await readFile(join(directory, name), 'utf8');
      if (!text.trim()) throw new Error(`Empty licence material: ${join(directory, name)}`);
      return { name, text };
    }),
  );
}

/** One inspected npm packaging omission; no missing-notice or future-version fallback. */
async function scrollBarNotices(directory, dependency, license) {
  if (
    dependency.name !== 'react-remove-scroll-bar' ||
    dependency.version !== '2.3.8' ||
    license !== 'MIT'
  )
    return null;
  const source = join(import.meta.dirname, 'licenses/react-remove-scroll-bar-2.3.8');
  const provenance = JSON.parse(await readFile(join(source, 'provenance.json'), 'utf8'));
  const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
  if (
    provenance.schemaVersion !== 1 ||
    provenance.name !== dependency.name ||
    provenance.version !== dependency.version ||
    provenance.declaredLicense !== license ||
    !Array.isArray(provenance.publishedFiles) ||
    provenance.publishedFiles.length !== 27
  )
    throw new Error('Invalid reviewed react-remove-scroll-bar licence provenance');
  for (const file of provenance.publishedFiles) {
    if (
      typeof file.path !== 'string' ||
      !file.path ||
      file.path.startsWith('/') ||
      file.path.split(/[\\/]/u).includes('..') ||
      !/^[a-f0-9]{64}$/u.test(file.sha256)
    )
      throw new Error('Installed react-remove-scroll-bar@2.3.8 differs from reviewed publication');
    let actual;
    try {
      actual = await readFile(join(directory, file.path));
    } catch {
      throw new Error('Installed react-remove-scroll-bar@2.3.8 differs from reviewed publication');
    }
    if (sha256(actual) !== file.sha256)
      throw new Error('Installed react-remove-scroll-bar@2.3.8 differs from reviewed publication');
  }
  const notice = await readFile(join(source, 'LICENSE.txt'), 'utf8');
  if (sha256(notice) !== provenance.notice.sha256)
    throw new Error('Changed vendored react-remove-scroll-bar licence notice');
  return [
    { name: 'upstream LICENSE (version-bounded supplemental notice)', text: notice },
    {
      name: 'supplemental notice provenance',
      text: await readFile(join(source, 'PROVENANCE.md'), 'utf8'),
    },
  ];
}

// Keep the package OFL intact. Add the Adobe attribution read from the exact 400.css subsets.
async function sourceSerifNotice(directory, dependency) {
  const inventory = join(import.meta.dirname, 'licenses/source-serif-4-5.3.1/provenance.json');
  const reviewed = JSON.parse(await readFile(inventory, 'utf8'));
  const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
  if (
    reviewed.name !== dependency.name ||
    reviewed.version !== dependency.version ||
    reviewed.license !== dependency.license ||
    !reviewed.copyright ||
    !reviewed.upstream ||
    Object.keys(reviewed.fonts).length !== 12 ||
    sha256(await readFile(join(directory, 'LICENSE'))) !== reviewed.licenseSha256 ||
    sha256(await readFile(join(directory, '400.css'))) !== reviewed.cssSha256
  )
    throw new Error('Review Source Serif 4 attribution for this package and stylesheet');
  for (const [filename, digest] of Object.entries(reviewed.fonts)) {
    if (
      !/^source-serif-4-[a-z-]+-400-normal\.woff2?$/u.test(filename) ||
      sha256(await readFile(join(directory, 'files', filename))) !== digest
    )
      throw new Error('Source Serif 4 file differs from reviewed font');
  }
  return {
    name: 'Source Serif 4, embedded copyright for normal weight 400',
    text: reviewed.copyright + '\n' + reviewed.upstream + '\n',
  };
}

function inside(root, path) {
  const location = relative(root, path);
  return (
    location !== '..' &&
    !location.startsWith(`..${sep}`) &&
    !location.split(sep).includes('node_modules')
  );
}

/** Installed runtime graph, not a bundle-content SBOM or a release compliance audit. */
export async function generateWebNotices(manifestPath, repositoryRoot) {
  const root = await realpath(repositoryRoot);
  const entryPath = await realpath(manifestPath);
  const entry = JSON.parse(await readFile(entryPath, 'utf8'));
  const visited = new Set([entryPath]);
  const packages = [];
  async function dependencies(manifest, consumerPath) {
    const declared = new Map();
    for (const name of Object.keys(manifest.dependencies ?? {})) declared.set(name, true);
    for (const name of Object.keys(manifest.optionalDependencies ?? {})) {
      if (!declared.has(name)) declared.set(name, false);
    }
    for (const name of Object.keys(manifest.peerDependencies ?? {})) {
      const required = manifest.peerDependenciesMeta?.[name]?.optional !== true;
      if (!declared.has(name)) declared.set(name, required);
    }
    for (const [name, required] of [...declared].sort(([left], [right]) =>
      left.localeCompare(right),
    )) {
      let resolved;
      try {
        resolved = await resolvePackage(consumerPath, name);
      } catch (error) {
        if (required) throw error;
        continue;
      }
      if (visited.has(resolved.path)) continue;
      visited.add(resolved.path);
      const dependency = resolved.manifest;
      const license = acceptedLicense(name, dependency.license);
      if (!dependency.version || !license) {
        throw new Error(`Unknown or missing version/licence for ${name}`);
      }
      const directory = dirname(resolved.path);
      let notices = await readNotices(directory);
      if (!notices && name === 'isarray' && dependency.version === '1.0.0' && license === 'MIT') {
        const text = await readFile(join(directory, 'README.md'), 'utf8');
        if (
          !text.includes('Copyright (c) 2013 Julian Gruber') ||
          !text.includes('Permission is hereby granted, free of charge') ||
          !text.includes('THE SOFTWARE IS PROVIDED "AS IS"')
        )
          throw new Error('Missing isarray README licence text');
        notices = [{ name: 'README.md', text }];
      }
      if (!notices) notices = await scrollBarNotices(directory, dependency, license);
      let projectLicense = false;
      if (!notices && inside(root, directory)) {
        // Original workspace packages inherit this repository's actual LICENSE and NOTICE.
        const project = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
        if (project.license !== dependency.license)
          throw new Error(`Workspace licence differs for ${name}`);
        notices = await readNotices(root);
        projectLicense = true;
      }
      if (!notices) throw new Error(`Missing licence text for ${name}@${dependency.version}`);
      if (name === '@fontsource/source-serif-4')
        notices.push(await sourceSerifNotice(directory, dependency));
      if (name === 'pako' && dependency.license === '(MIT AND Zlib)') {
        const text = await readFile(join(directory, 'lib/zlib/README'), 'utf8');
        if (!text.includes("This software is provided 'as-is'"))
          throw new Error('Missing pako zlib licence text');
        notices.push({ name: 'lib/zlib/README', text });
      }
      packages.push({
        name,
        version: dependency.version,
        license,
        declaredLicense: dependency.license,
        notices,
        projectLicense,
      });
      await dependencies(dependency, resolved.path);
    }
  }
  await dependencies(entry, entryPath);
  packages.sort(
    (left, right) =>
      left.name.localeCompare(right.name) || left.version.localeCompare(right.version),
  );
  const lines = [
    'Open Legal Workbench — browser runtime licence notices',
    '',
    'Installed runtime dependencies reachable from apps/web, including workspace dependencies.',
    'Build-only and server dependencies are excluded. Some runtime code may be removed by bundling.',
    '',
    'Packages:',
    ...packages.map((item) => `${item.name}@${item.version} — ${item.license}`),
    '',
  ];
  for (const item of packages) {
    lines.push(
      '='.repeat(78),
      `${item.name}@${item.version}`,
      `Declared licence: ${item.declaredLicense}`,
    );
    if (item.license !== item.declaredLicense) lines.push(`Distribution licence: ${item.license}`);
    if (item.projectLicense)
      lines.push('Original workspace package: repository licence and notices follow.');
    for (const notice of item.notices) {
      // Preserve the installed copyright/licence material without rewriting its contents.
      lines.push('', `--- ${notice.name} ---`, '', notice.text);
    }
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(import.meta.dirname, '..');
  const destination = join(root, 'apps/web/dist/THIRD_PARTY_NOTICES.txt');
  if (!(await stat(dirname(destination))).isDirectory())
    throw new Error('Build the browser app before generating notices');
  const notices = await generateWebNotices(join(root, 'apps/web/package.json'), root);
  const shadcnNotice = await readFile(join(root, 'apps/web/src/ui/SHADCN-LICENSE.txt'), 'utf8');
  await writeFile(
    destination,
    `${notices}\n${'='.repeat(78)}\nAdapted shadcn/ui Popover and DropdownMenu components\nUpstream: c257f688cf4de7ec10cc1be84cad29cd4631182c\n\n${shadcnNotice}`,
    'utf8',
  );
  console.log('Wrote apps/web/dist/THIRD_PARTY_NOTICES.txt');
}
