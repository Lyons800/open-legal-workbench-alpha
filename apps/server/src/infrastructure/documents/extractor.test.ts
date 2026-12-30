import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import {
  DOCX_MEDIA_TYPE,
  DocumentExtractionError,
  extractDocument,
  MAX_DOCUMENT_BYTES,
  type ExtractionErrorCode,
} from './extractor.js';

// Owned fixture builder creates real ZIP local headers, directory records and CRCs.
function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zip(entries: readonly (readonly [string, string | Buffer])[]): Buffer {
  const local: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const filename = Buffer.from(name);
    const bytes = Buffer.isBuffer(text) ? text : Buffer.from(text);
    const compressed = deflateRawSync(bytes);
    const checksum = crc32(bytes);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(8, 8);
    header.writeUInt32LE(checksum, 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(bytes.length, 22);
    header.writeUInt16LE(filename.length, 26);
    local.push(header, filename, compressed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(bytes.length, 24);
    central.writeUInt16LE(filename.length, 28);
    central.writeUInt32LE(offset, 42);
    directory.push(central, filename);
    offset += header.length + filename.length + compressed.length;
  }
  const directoryBytes = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directoryBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directoryBytes, end]);
}

function docx(body: string): Buffer {
  return zip([
    [
      '[Content_Types].xml',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '</Types>',
    ],
    [
      'word/document.xml',
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        `<w:body>${body}</w:body></w:document>`,
    ],
  ]);
}

function code(expected: ExtractionErrorCode): (error: unknown) => boolean {
  return (error) => error instanceof DocumentExtractionError && error.code === expected;
}

test('real Python process preserves Unicode and normalizes only line endings', async () => {
  const result = await extractDocument(
    Buffer.from('\ufeffÉire e\u0301 ≠ é\t😀\r\nsecond\rthird'),
    'text/plain',
  );
  assert.equal(result.normalizedText, '\ufeffÉire e\u0301 ≠ é\t😀\nsecond\nthird');
  assert.deepEqual(result.warnings, []);
  assert.equal(result.extractorId, 'open-legal-workbench-stdlib-text');
  assert.equal(result.extractorVersion, '1.0.0');
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.warnings));
});

test('real DOCX extraction preserves structural text and warns about inherited revisions', async () => {
  const bytes = docx(
    '<w:p><w:r><w:t>Éire 😀</w:t><w:tab/><w:t>30</w:t><w:br/><w:t>days</w:t></w:r>' +
      '<w:del><w:r><w:delText> old</w:delText></w:r></w:del>' +
      '<w:ins><w:r><w:t> new</w:t></w:r></w:ins></w:p>' +
      '<w:p><w:r><w:t>Second paragraph</w:t></w:r></w:p>',
  );
  const result = await extractDocument(bytes, DOCX_MEDIA_TYPE);
  assert.equal(result.normalizedText, 'Éire 😀\t30\ndays new\nSecond paragraph');
  assert.ok(result.warnings.includes('TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES'));
  assert.ok(
    result.warnings.includes('TRACKED_CHANGES_PRESENT_INSERTIONS_INCLUDED_DELETIONS_OMITTED'),
  );
});

test('adapter copies the input before asynchronous processing', async () => {
  const input = Buffer.from('Immutable original input.');
  const pending = extractDocument(input, 'text/plain');
  input.fill(0);
  assert.equal((await pending).normalizedText, 'Immutable original input.');
});

test('unsupported types, invalid UTF-8 and malformed archives fail with safe codes', async () => {
  await assert.rejects(
    extractDocument(Buffer.from('x'), 'application/pdf'),
    code('UNSUPPORTED_MEDIA_TYPE'),
  );
  await assert.rejects(extractDocument(Buffer.from([0xff]), 'text/plain'), code('INVALID_UTF8'));
  await assert.rejects(
    extractDocument(Buffer.from('private test marker'), DOCX_MEDIA_TYPE),
    code('INVALID_DOCX'),
  );
  await assert.rejects(
    extractDocument(docx('<w:p/>').subarray(0, -8), DOCX_MEDIA_TYPE),
    code('INVALID_DOCX'),
  );
  await assert.rejects(
    extractDocument(Buffer.from('bad\x00data'), 'text/plain'),
    code('INVALID_TEXT'),
  );
});

test('archive traversal, XML DTDs and compression bombs are refused by the real parser', async () => {
  await assert.rejects(
    extractDocument(zip([['../outside.xml', '<x/>']]), DOCX_MEDIA_TYPE),
    code('UNSAFE_ARCHIVE_PATH'),
  );
  await assert.rejects(
    extractDocument(
      zip([['word/document.xml', '<!DOCTYPE x [<!ENTITY e "expanded">]><x>&e;</x>']]),
      DOCX_MEDIA_TYPE,
    ),
    code('UNSAFE_XML'),
  );
  await assert.rejects(
    extractDocument(zip([['word/bomb.bin', Buffer.alloc(300_000, 97)]]), DOCX_MEDIA_TYPE),
    code('ARCHIVE_LIMIT'),
  );
});

test('input and normalized-text limits are enforced before a result is accepted', async () => {
  await assert.rejects(extractDocument(new Uint8Array(), 'text/plain'), code('EMPTY_INPUT'));
  await assert.rejects(
    extractDocument(new Uint8Array(MAX_DOCUMENT_BYTES + 1), 'text/plain'),
    code('INPUT_TOO_LARGE'),
  );
  await assert.rejects(
    extractDocument(Buffer.alloc(2 * 1024 * 1024 + 1, 97), 'text/plain'),
    code('TEXT_TOO_LARGE'),
  );
});
