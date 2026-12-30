import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
const hash = (data) => createHash('sha256').update(data).digest('hex');
export async function verifyStage(here, root) {
  const asset = JSON.parse(await readFile(join(here, 'asset-lock.json')));
  const fixtures = JSON.parse(await readFile(join(here, 'fixture-index.json')));
  const fonts = JSON.parse(await readFile(join(here, 'font-source-lock.json')));
  const expected = new Map();
  for (const item of asset.files) expected.set('pdfjs/' + item.path.slice('package/'.length), item);
  for (const item of fixtures.cases) expected.set('fixtures/' + item.id + '.pdf', item);
  for (const item of fixtures.notices) expected.set('fixture-notices/' + item.path, item);
  for (const item of fonts.files) expected.set('sources/liberation/' + item.path, item);
  const manifestBytes = await readFile(join(here, 'fixture-index.json'));
  expected.set('fixtures/manifest.json', {
    bytes: manifestBytes.length,
    sha256: hash(manifestBytes),
  });
  for (const [name, item] of expected) {
    const data = await readFile(join(root, name));
    assert.equal(data.length, item.bytes, name);
    assert.equal(hash(data), item.sha256, name);
  }
  const noticeNames = [...expected.keys()]
    .filter(
      (name) =>
        (name.startsWith('pdfjs/') && name.includes('LICENSE')) ||
        name.startsWith('fixture-notices/'),
    )
    .sort();
  let text =
    'PDF.js candidate proof; component terms are not Apache-only.\n' +
    'Unmodified complete Liberation preferred source/build/license archives are in sources/liberation/.\n' +
    'No rebuild/signature/general legal-clearance claim.\n';
  for (const name of noticeNames)
    text += '\n--- ' + name + ' ---\n\n' + (await readFile(join(root, name), 'utf8'));
  expected.set('THIRD_PARTY_NOTICES.txt', {
    bytes: Buffer.byteLength(text),
    sha256: hash(Buffer.from(text)),
  });
  assert.equal(await readFile(join(root, 'THIRD_PARTY_NOTICES.txt'), 'utf8'), text);
  const actual = [];
  async function scan(base, prefix = '') {
    for (const entry of await readdir(base, { withFileTypes: true })) {
      const name = prefix + entry.name;
      assert.equal(entry.isSymbolicLink(), false, name);
      if (entry.isDirectory()) await scan(join(base, entry.name), name + '/');
      else {
        assert.ok(entry.isFile(), name);
        actual.push(name);
      }
    }
  }
  await scan(root);
  assert.deepEqual(
    actual.filter((name) => name !== 'stage-manifest.json').sort(),
    [...expected.keys()].sort(),
  );
  const manifest = JSON.parse(await readFile(join(root, 'stage-manifest.json')));
  assert.equal(manifest.kind, 'closed-pdf-renderer-proof-only');
  assert.deepEqual(
    manifest.files,
    [...expected.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([path, item]) => ({ path, bytes: item.bytes, sha256: item.sha256 })),
  );
  return {
    assetFiles: asset.files.length,
    fixtureFiles: fixtures.cases.length,
    stagedFiles: expected.size,
    sourceArchives: fonts.files.length,
  };
}
