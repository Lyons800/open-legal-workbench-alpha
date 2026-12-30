import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import {
  DOCX_PREVIEW_LIMITS,
  DocxPreviewError,
  inspectPreviewArchive,
} from './docx-preview-archive.ts';

async function fixture(
  extras: Record<string, string> = {},
  compression: 'STORE' | 'DEFLATE' = 'STORE',
) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types/>', { createFolders: false });
  zip.file('word/document.xml', '<document>Owned synthetic Café text.</document>', {
    createFolders: false,
  });
  for (const [name, content] of Object.entries(extras))
    zip.file(name, content, { createFolders: false });
  return zip.generateAsync({ type: 'uint8array', compression });
}

function directory(bytes: Uint8Array): number {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return data.getUint32(bytes.length - 22 + 16, true);
}

function mutate(bytes: Uint8Array, at: number, value: number, width: 2 | 4 = 4) {
  const copy = new Uint8Array(bytes);
  const data = new DataView(copy.buffer);
  if (width === 2) data.setUint16(at, value, true);
  else data.setUint32(at, value, true);
  return copy;
}

test('preview admits owned stored and deflated DOCX packages with exact entry identities', async () => {
  for (const compression of ['STORE', 'DEFLATE'] as const) {
    const entries = inspectPreviewArchive(await fixture({}, compression));
    assert.deepEqual(
      entries.map((entry) => entry.name),
      ['[Content_Types].xml', 'word/document.xml'],
    );
    assert.ok(entries.every((entry) => entry.expandedBytes > 0 && Number.isInteger(entry.crc32)));
  }
});

test('preview rejects oversized, malformed, truncated and appended archives with a content-free error', async () => {
  const original = await fixture();
  for (const bytes of [
    new Uint8Array(),
    new Uint8Array(DOCX_PREVIEW_LIMITS.inputBytes + 1),
    original.subarray(0, original.length - 1),
    Uint8Array.from([...original, 1]),
    mutate(original, directory(original), 0),
    mutate(original, original.length - 22 + 16, 0xffffffff),
  ]) {
    assert.throws(() => inspectPreviewArchive(bytes), {
      name: 'DocxPreviewError',
      message: 'This DOCX cannot be safely previewed in this browser.',
    });
  }
});

test('preview rejects unsafe, alternative-encoding, macro and ambiguous part paths', async () => {
  for (const name of [
    '../outside.xml',
    '/outside.xml',
    'word/../outside.xml',
    'word\\outside.xml',
    'word/external:part.xml',
    'word/percent%20part.xml',
    'word/é.xml',
    'word/vbaProject.bin',
    'WORD/DOCUMENT.XML',
  ]) {
    const awaitFixture = await fixture({ [name]: '<x/>' });
    assert.throws(() => inspectPreviewArchive(awaitFixture), DocxPreviewError);
  }
});

test('preview checks encryption, compression, entry type, disk and central/local consistency', async () => {
  const original = await fixture();
  const central = directory(original);
  for (const bytes of [
    mutate(original, central + 8, 1, 2),
    mutate(original, central + 10, 12, 2),
    mutate(original, central + 38, 0o120777 << 16),
    mutate(original, central + 34, 1, 2),
    mutate(original, 8, 8, 2),
    mutate(original, 14, 0),
    mutate(original, 26, 0, 2),
    mutate(original, original.length - 22 + 8, 1, 2),
  ])
    assert.throws(() => inspectPreviewArchive(bytes), DocxPreviewError);
});

test('preview bounds declared expansion, compression ratio, XML bytes and entry count before inflation', async () => {
  const original = await fixture({}, 'DEFLATE');
  const central = directory(original);
  for (const bytes of [
    mutate(original, central + 24, DOCX_PREVIEW_LIMITS.expandedBytes + 1),
    mutate(original, central + 24, DOCX_PREVIEW_LIMITS.xmlBytes + 1),
    mutate(original, central + 24, 500_000),
    mutate(mutate(original, original.length - 22 + 10, 257, 2), original.length - 22 + 8, 257, 2),
  ])
    assert.throws(() => inspectPreviewArchive(bytes), DocxPreviewError);
});

test('preview requires original DOCX content-type and main document parts', async () => {
  const zip = new JSZip();
  zip.file('word/document.xml', '<document/>');
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  assert.throws(() => inspectPreviewArchive(bytes), DocxPreviewError);
});
