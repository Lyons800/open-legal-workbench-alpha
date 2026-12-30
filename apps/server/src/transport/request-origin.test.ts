import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowsLocalPreviewOrigin } from './request-origin.js';

test('literal loopback previews support dynamic ports and Host-rewriting local forwarders', () => {
  for (const host of ['localhost:50732', '127.0.0.1:50733', '[::1]:50734']) {
    assert.equal(allowsLocalPreviewOrigin(host, undefined, 'same-origin'), true);
    assert.equal(allowsLocalPreviewOrigin(host, `http://${host}`, undefined), true);
    assert.equal(allowsLocalPreviewOrigin('127.0.0.1:4310', `http://${host}`, 'same-origin'), true);
  }
});
test('cross-site, same-site port changes and untrusted authorities never qualify as local previews', () => {
  for (const fetchSite of [undefined, 'same-site', 'cross-site', 'none'])
    assert.equal(
      allowsLocalPreviewOrigin('127.0.0.1:4310', 'http://localhost:50732', fetchSite),
      false,
    );
  for (const host of [
    'evil.example:5178',
    'localhost.evil.example:5178',
    '127.0.0.1.evil.example',
    '127.1:4310',
    '2130706433:4310',
    'user@localhost:5178',
    'localhost:5178/path',
    'localhost:5178?x',
    'localhost:5178#x',
    'localhost:99999',
    'localhost:80',
    'LOCALHOST:5178',
  ])
    assert.equal(allowsLocalPreviewOrigin(host, undefined, 'same-origin'), false, host);
  for (const origin of [
    'null',
    'https://localhost:50732',
    'http://evil.example',
    'http://localhost.evil.example',
    'http://user@localhost:50732',
    'http://localhost:50732/',
    'http://localhost:50732/path',
    'http://localhost:50732?x',
    'http://127.1:50732',
  ])
    assert.equal(allowsLocalPreviewOrigin('localhost:50732', origin, 'same-origin'), false, origin);
  assert.equal(
    allowsLocalPreviewOrigin('localhost:5178', 'http://localhost:5178', 'cross-site'),
    false,
  );
});
