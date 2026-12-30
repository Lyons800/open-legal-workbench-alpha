import assert from 'node:assert/strict';
import test from 'node:test';
import { assertPreviewRelationship, hasUnsafePreviewCss } from './docx-preview-renderer.ts';
import { DocxPreviewError } from './docx-preview-archive.ts';

test('preview excludes resource CSS including escaped function names before adopting styles', () => {
  for (const value of [
    'background: url(https://example.invalid/image)',
    'background: URL(data:image/svg+xml;base64,PHN2Zy8+)',
    String.raw`background: u\72l(data:image/svg+xml;base64,PHN2Zy8+)`,
    String.raw`background: \75\72\6c(data:image/png;base64,AAAA)`,
    String.raw`@\69mport "https://example.invalid/style"`,
    '@font-face {font-family: foreign; src: local(Anything)}',
    'width: expression(alert(1))',
  ])
    assert.equal(hasUnsafePreviewCss(value), true);
  assert.equal(hasUnsafePreviewCss('color: #242522; font-family: "Calibri"; margin: 12pt'), false);
});

test('preview XML relationships cannot bypass admission through binary target names or external flags', () => {
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  for (const name of ['officeDocument', 'styles', 'fontTable', 'header', 'footnotes', 'comments']) {
    for (const targetMode of [null, 'External']) {
      assert.throws(
        () => assertPreviewRelationship(`${office}${name}`, 'word/alternate.dat', targetMode),
        DocxPreviewError,
      );
      assert.doesNotThrow(() =>
        assertPreviewRelationship(`${office}${name}`, 'word/part.xml', targetMode),
      );
    }
  }
  for (const type of [
    `${office}image`,
    `${office}font`,
    'http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail',
  ])
    assert.doesNotThrow(() => assertPreviewRelationship(type, 'media/part.bin', null));
  assert.doesNotThrow(() =>
    assertPreviewRelationship(`${office}hyperlink`, 'https://example.invalid/', 'External'),
  );
  assert.throws(() => assertPreviewRelationship('urn:unknown', 'part.dat', null), DocxPreviewError);
  assert.throws(() => assertPreviewRelationship(null, 'part.xml', null), DocxPreviewError);
  assert.throws(() => assertPreviewRelationship(`${office}styles`, null, null), DocxPreviewError);
  assert.throws(
    () => assertPreviewRelationship(`${office}styles`, 'part.XML', null),
    DocxPreviewError,
  );
});
