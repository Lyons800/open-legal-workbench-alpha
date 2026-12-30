import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { generateWebNotices } from './web-notices.mjs';

async function packageFixture(
  directory,
  manifest,
  license = 'Owned synthetic licence\r\nCopyright fixture author\r\n',
) {
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'package.json'), JSON.stringify(manifest));
  await writeFile(join(directory, 'index.js'), 'export {};');
  if (license !== null) await writeFile(join(directory, 'LICENSE.txt'), license);
}

test('notices follow consumer resolution, hidden metadata, import-only exports and preserved licence texts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'legal-notices-'));
  try {
    const web = join(root, 'apps/web');
    const parent = join(web, 'node_modules/notice-fixture-parent');
    const nested = join(parent, 'node_modules/notice-fixture-child');
    await packageFixture(
      web,
      {
        name: 'test-web',
        dependencies: { 'notice-fixture-parent': '1' },
        devDependencies: { 'must-not-resolve': '1' },
      },
      null,
    );
    await packageFixture(parent, {
      name: 'notice-fixture-parent',
      version: '1.0.0',
      license: 'MIT',
      exports: { '.': './index.js' },
      dependencies: { 'notice-fixture-child': '2' },
    });
    await packageFixture(
      nested,
      {
        name: 'notice-fixture-child',
        version: '2.0.0',
        license: 'OFL-1.1',
        exports: { '.': { import: './index.js' } },
      },
      'Synthetic OFL licence\nCopyright Font Author\n',
    );
    await packageFixture(join(web, 'node_modules/notice-fixture-child'), {
      name: 'notice-fixture-child',
      version: '1.0.0',
      license: 'MIT',
    });
    const result = await generateWebNotices(join(web, 'package.json'), root);
    assert.ok(result.includes('notice-fixture-child@2.0.0'));
    assert.ok(!result.includes('notice-fixture-child@1.0.0'));
    assert.ok(!result.includes('must-not-resolve'));
    assert.ok(result.includes(await readFile(join(parent, 'LICENSE.txt'), 'utf8')));
    assert.ok(result.includes('Copyright Font Author'));
    assert.equal(result, await generateWebNotices(join(web, 'package.json'), root));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('unknown declared licences and missing licence texts fail the build', async () => {
  const root = await mkdtemp(join(tmpdir(), 'legal-notices-'));
  try {
    const web = join(root, 'apps/web');
    const dependency = join(web, 'node_modules/notice-fixture-unknown');
    await packageFixture(
      web,
      { name: 'test-web', dependencies: { 'notice-fixture-unknown': '1' } },
      null,
    );
    await packageFixture(dependency, {
      name: 'notice-fixture-unknown',
      version: '1.0.0',
      license: 'UNKNOWN',
    });
    await assert.rejects(generateWebNotices(join(web, 'package.json'), root), /Unknown or missing/);
    await packageFixture(dependency, {
      name: 'notice-fixture-unknown',
      version: '1.0.0',
      license: 'MIT',
    });
    await rm(join(dependency, 'LICENSE.txt'));
    await assert.rejects(
      generateWebNotices(join(web, 'package.json'), root),
      /Missing licence text/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('DOCX preview notices elect JSZip MIT and preserve pako MIT and upstream Zlib text', async () => {
  const root = await mkdtemp(join(tmpdir(), 'legal-notices-'));
  try {
    const web = join(root, 'apps/web');
    await packageFixture(web, { name: 'test-web', dependencies: { jszip: '3.10.2' } }, null);
    const jszip = join(web, 'node_modules/jszip');
    await packageFixture(jszip, {
      name: 'jszip',
      version: '3.10.2',
      license: '(MIT OR GPL-3.0-or-later)',
      dependencies: { pako: '1.0.11' },
    });
    const pako = join(jszip, 'node_modules/pako');
    await packageFixture(pako, {
      name: 'pako',
      version: '1.0.11',
      license: '(MIT AND Zlib)',
      dependencies: { isarray: '1.0.0' },
    });
    const isarray = join(pako, 'node_modules/isarray');
    await packageFixture(isarray, { name: 'isarray', version: '1.0.0', license: 'MIT' }, null);
    const readme =
      'Synthetic README licence fixture.\nCopyright (c) 2013 Julian Gruber\nPermission is hereby granted, free of charge\nTHE SOFTWARE IS PROVIDED "AS IS"\n';
    await writeFile(join(isarray, 'README.md'), readme);
    await mkdir(join(pako, 'lib/zlib'), { recursive: true });
    const upstream = "Owned synthetic upstream notice. This software is provided 'as-is'.\n";
    await writeFile(join(pako, 'lib/zlib/README'), upstream);
    const notices = await generateWebNotices(join(web, 'package.json'), root);
    assert.ok(notices.includes('jszip@3.10.2 — MIT'));
    assert.ok(notices.includes('Distribution licence: MIT'));
    assert.ok(notices.includes('pako@1.0.11 — MIT AND Zlib'));
    assert.ok(notices.includes(upstream));
    assert.ok(notices.includes(readme));
    await writeFile(join(isarray, 'README.md'), 'No licence material.');
    await assert.rejects(generateWebNotices(join(web, 'package.json'), root), /Missing isarray/);
    await writeFile(join(isarray, 'README.md'), readme);
    await rm(join(pako, 'lib/zlib/README'));
    await assert.rejects(generateWebNotices(join(web, 'package.json'), root));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the installed browser graph uses the packaged MIT notice for the scroll bar', async () => {
  const root = resolve(import.meta.dirname, '..');
  const source = join(root, 'scripts/licenses/react-remove-scroll-bar-2.3.8');
  const notice = await readFile(join(source, 'LICENSE.txt'), 'utf8');
  const provenance = await readFile(join(source, 'PROVENANCE.md'), 'utf8');
  const result = await generateWebNotices(join(root, 'apps/web/package.json'), root);
  // 2.3.9 ships the same licence that 2.3.8 needed as a supplement.
  assert.ok(result.includes('react-remove-scroll-bar@2.3.9 — MIT'));
  assert.ok(result.includes(notice));
  assert.ok(!result.includes(provenance));
  assert.ok(result.includes('Copyright (c) 2025 Anton Korzunov <thekashey@gmail.com>'));
  assert.ok(result.includes('isarray@1.0.0 — MIT'));
  assert.equal(result, await generateWebNotices(join(root, 'apps/web/package.json'), root));
});

test('a package name and MIT declaration cannot bypass a missing notice or the reviewed publication hashes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'legal-notices-'));
  try {
    const web = join(root, 'apps/web');
    const dependency = join(web, 'node_modules/react-remove-scroll-bar');
    await packageFixture(
      web,
      { name: 'test-web', dependencies: { 'react-remove-scroll-bar': '2.3.8' } },
      null,
    );
    await packageFixture(
      dependency,
      { name: 'react-remove-scroll-bar', version: '2.3.8', license: 'MIT' },
      null,
    );
    await writeFile(join(dependency, 'README.md'), 'Different publication bytes.');
    await assert.rejects(
      generateWebNotices(join(web, 'package.json'), root),
      /differs from reviewed publication/,
    );
    for (const version of ['2.3.7', '2.3.9', '3.0.0']) {
      await packageFixture(
        dependency,
        { name: 'react-remove-scroll-bar', version, license: 'MIT' },
        null,
      );
      await assert.rejects(
        generateWebNotices(join(web, 'package.json'), root),
        /Missing licence text/,
      );
    }
    await packageFixture(
      dependency,
      { name: 'react-remove-scroll-bar', version: '2.3.8', license: 'ISC' },
      null,
    );
    await assert.rejects(
      generateWebNotices(join(web, 'package.json'), root),
      /Missing licence text/,
    );
    const installed = 'Owned synthetic installed notice takes precedence.\n';
    await packageFixture(
      dependency,
      { name: 'react-remove-scroll-bar', version: '2.3.8', license: 'MIT' },
      installed,
    );
    const result = await generateWebNotices(join(web, 'package.json'), root);
    assert.ok(result.includes(installed));
    assert.ok(!result.includes('supplemental notice provenance'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('Source Serif supplements the original OFL only for reviewed font bytes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'legal-font-notices-'));
  try {
    const web = join(root, 'apps/web');
    const name = '@fontsource/source-serif-4';
    const installed = resolve(import.meta.dirname, '../apps/web/node_modules', name);
    const directory = join(web, 'node_modules', name);
    const manifest = { name, version: '5.3.1', license: 'OFL-1.1' };
    await packageFixture(
      web,
      { name: 'test-web', dependencies: { [name]: manifest.version } },
      null,
    );
    await packageFixture(directory, manifest, null);
    const license = await readFile(join(installed, 'LICENSE'), 'utf8');
    const css = await readFile(join(installed, '400.css'), 'utf8');
    await writeFile(join(directory, 'LICENSE'), license);
    await writeFile(join(directory, '400.css'), css);
    const assets = [...css.matchAll(/url\(\.\/files\/([a-z0-9.-]+)\)/gu)].map((match) => match[1]);
    assert.equal(assets.length, 12);
    await mkdir(join(directory, 'files'));
    for (const filename of assets)
      await writeFile(
        join(directory, 'files', filename),
        await readFile(join(installed, 'files', filename)),
      );
    const build = () => generateWebNotices(join(web, 'package.json'), root);
    const notices = await build();
    assert.ok(notices.includes(license));
    assert.ok(
      notices.includes(
        '© 2014 - 2021 Adobe Systems Incorporated (http://www.adobe.com/), with Reserved Font Name ‘Source’.',
      ),
    );
    await writeFile(join(directory, 'files', assets[0]), 'different font bytes');
    await assert.rejects(build(), /differs from reviewed font/);
    await writeFile(join(directory, '400.css'), css + '/* changed */');
    await assert.rejects(build(), /Review Source Serif/);
    await writeFile(join(directory, '400.css'), css);
    await packageFixture(directory, { ...manifest, version: '5.3.2' }, null);
    await assert.rejects(build(), /Review Source Serif/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the OpenID declaration patch retains the exact installed MIT notice', async () => {
  const installed = resolve(import.meta.dirname, '../apps/server/node_modules/openid-client');
  const manifest = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'));
  assert.equal(manifest.version, '6.8.8');
  assert.equal(manifest.license, 'MIT');
  assert.deepEqual(
    await readFile(join(import.meta.dirname, 'licenses/openid-client-6.8.8/LICENSE.txt')),
    await readFile(join(installed, 'LICENSE.md')),
  );
});
