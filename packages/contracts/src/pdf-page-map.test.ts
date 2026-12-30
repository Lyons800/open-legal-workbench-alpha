import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContractValidationError, parseContract, type PdfPageMap } from './index.js';
import * as browser from './browser.js';

const id = '22a8dd45-9dc2-45ac-9c6d-100a506ce57b';
const sha256 = 'a'.repeat(64);
// Structural fixture only: semantic byte/hash consistency is owned by the evidence domain.
const map: PdfPageMap = {
  schemaVersion: 1,
  id,
  documentVersionId: id,
  documentContentSha256: sha256,
  extractionVersionId: id,
  extractionTextSha256: sha256,
  extractorId: 'owned-synthetic',
  extractorVersion: '1',
  configurationSha256: sha256,
  representationProfile: 'pdf-exact-page-text-lf-v1',
  offsetUnit: 'utf8-byte',
  pageCount: 1,
  pages: [
    {
      page: 1,
      startByte: 0,
      endByte: 0,
      textSha256: sha256,
      state: 'no-extractable-text',
      warnings: [],
    },
  ],
  createdAt: '2026-11-05T04:00:00Z',
  sha256,
};

test('named PDF map contract has identical closed server/browser shape without enabling MIME admission', () => {
  for (const parse of [parseContract, browser.parseContract]) {
    assert.deepEqual(parse('pdf-page-map', map), map);
    for (const invalid of [
      { ...map, schemaVersion: 2 },
      { ...map, extra: true },
      { ...map, representationProfile: 'unreviewed' },
      { ...map, offsetUnit: 'utf16-unit' },
      { ...map, pageCount: 0 },
      { ...map, pages: [] },
      { ...map, sha256: sha256.toUpperCase() },
      { ...map, pages: [{ ...map.pages[0], page: 0 }] },
      { ...map, pages: [{ ...map.pages[0], endByte: Number.MAX_SAFE_INTEGER + 1 }] },
      { ...map, pages: [{ ...map.pages[0], extra: true }] },
      { ...map, pages: [{ ...map.pages[0], warnings: ['DUPLICATE', 'DUPLICATE'] }] },
      { ...map, pages: [{ ...map.pages[0], warnings: ['raw content not a code'] }] },
    ])
      assert.throws(() => parse('pdf-page-map', invalid), ContractValidationError);
    assert.throws(
      () =>
        parse('upload-document-input', {
          filename: 'owned.pdf',
          mediaType: 'application/pdf',
          contentBase64: 'WA==',
        }),
      ContractValidationError,
    );
  }
});
