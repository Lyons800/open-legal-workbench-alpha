import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  encodeProjectRequest,
  parseProjectRequest,
  decodeProjectResponse,
  encodeProjectResponse,
  sha256,
  PROFILE_ID,
} from './protocol.mjs';

function fixture() {
  const bytes = Buffer.from('Owned opaque input: Éire e\u0301 🧾');
  const inputSha256 = sha256(bytes);
  const inputVersionId = '22a8dd45-9dc2-45ac-9c6d-100a506ce57b';
  const projectionSha256 = sha256('Owned projection profile');
  const anchor = {
    anchorId: 'owned-second',
    partUri: '/word/document.xml',
    path: ['document', 'body', 'p'].map((localName) => ({
      namespace: 'owned',
      localName,
      index: localName === 'p' ? 2 : 1,
    })),
    text: 'Éire e\u0301 🧾',
    textSha256: sha256('Éire e\u0301 🧾'),
    nodeSha256: sha256('owned-node'),
  };
  const control = {
    bytes,
    fixture: { id: 'owned-control', sha256: inputSha256 },
    projection: {
      schemaVersion: 1,
      inputSha256,
      inputVersionId,
      projectionSha256,
      anchors: [anchor],
    },
  };
  const bundle = { manifestSha256: sha256('Owned trusted runtime manifest') };
  const record = {
    fixture: control.fixture.id,
    inputVersionId,
    inputSha256,
    projectionSha256,
    sourceProjectionVerified: true,
    sameSessionInfoCrosscheck: true,
    repeatedReadManifestUnchanged: true,
    manifestBeforeSha256: sha256('Owned unchanged package manifest'),
    manifestAfterSha256: sha256('Owned unchanged package manifest'),
    versionBefore: 0,
    versionAfter: 0,
    sourceAnchorCount: 1,
    resolvedBindings: 1,
    sourceOutOfProfile: [],
    engineRefusalReasons: [],
    bindings: [
      {
        sourceAnchorId: anchor.anchorId,
        inputVersionId,
        inputSha256,
        projectionSha256,
        nodeSha256: anchor.nodeSha256,
        partUri: anchor.partUri,
        path: anchor.path,
        textSha256: anchor.textSha256,
        sessionVersion: 0,
      },
    ],
    candidateProduced: false,
    saveAttempted: false,
  };
  return { control, bundle, record };
}
const wire = (value) => Buffer.from(JSON.stringify(value) + '\n');

test('read-only framing preserves exact Unicode bytes and validates the complete sanitized observation', () => {
  const { control, bundle, record } = fixture();
  const request = encodeProjectRequest(control, bundle);
  const parsed = parseProjectRequest(request, bundle.manifestSha256);
  assert.equal(parsed.request.profileId, PROFILE_ID);
  assert.deepEqual(Buffer.from(parsed.original), control.bytes);
  const response = encodeProjectResponse(parsed.request, record);
  assert.deepEqual(decodeProjectResponse(response, control, bundle), record);
  assert.equal(response.includes(Buffer.from('sessionHandle')), false);
});

test('unknown operations, changed runtime/source identity and noncanonical originals are refused', () => {
  const { control, bundle } = fixture();
  const original = JSON.parse(encodeProjectRequest(control, bundle));
  for (const change of [
    (value) => {
      value.operation = 'save';
    },
    (value) => {
      value.extra = true;
    },
    (value) => {
      value.runtimeManifestSha256 = 'a'.repeat(64);
    },
    (value) => {
      value.inputByteLength++;
    },
    (value) => {
      value.contentBase64 += '\n';
    },
    (value) => {
      value.fixture.sha256 = 'b'.repeat(64);
    },
    (value) => {
      value.projection.inputSha256 = 'c'.repeat(64);
    },
  ]) {
    const value = globalThis.structuredClone(original);
    change(value);
    assert.throws(
      () => parseProjectRequest(wire(value), bundle.manifestSha256),
      /confined_protocol_invalid/,
    );
  }
  for (const invalid of [
    Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), encodeProjectRequest(control, bundle)]),
    Buffer.from([0xff]),
    Buffer.from('{}\n{}'),
    new Uint8Array(),
    new Uint8Array(12 * 1024 * 1024 + 1),
  ])
    assert.throws(
      () => parseProjectRequest(invalid, bundle.manifestSha256),
      /confined_protocol_invalid/,
    );
  assert.throws(
    () =>
      parseProjectRequest(
        Buffer.from('{"operation":"save","operation":"project"}\n'),
        bundle.manifestSha256,
      ),
    /confined_protocol_invalid/,
  );
});

test('a response cannot change the source path, export private handles, invent saves or claim stale state', () => {
  const { control, bundle, record } = fixture();
  const request = parseProjectRequest(
    encodeProjectRequest(control, bundle),
    bundle.manifestSha256,
  ).request;
  const original = JSON.parse(encodeProjectResponse(request, record));
  for (const change of [
    (value) => {
      value.record.bindings[0].path[2].index = 1;
    },
    (value) => {
      value.record.bindings[0].nodeSha256 = 'd'.repeat(64);
    },
    (value) => {
      value.record.bindings[0].path[0] = null;
    },
    (value) => {
      value.record.bindings[0].sessionHandle = 'private';
    },
    (value) => {
      value.record.bindings.push(value.record.bindings[0]);
    },
    (value) => {
      value.record.versionAfter = 1;
    },
    (value) => {
      value.record.manifestAfterSha256 = 'e'.repeat(64);
    },
    (value) => {
      value.saveAttempted = true;
    },
    (value) => {
      value.candidateProduced = true;
    },
    (value) => {
      value.profileId = 'unconfined';
    },
  ]) {
    const value = globalThis.structuredClone(original);
    change(value);
    assert.throws(
      () => decodeProjectResponse(wire(value), control, bundle),
      /confined_protocol_invalid/,
    );
  }
  assert.throws(() =>
    decodeProjectResponse(Buffer.concat([wire(original), wire(original)]), control, bundle),
  );
  assert.throws(
    () =>
      decodeProjectResponse(
        Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), wire(original)]),
        control,
        bundle,
      ),
    /confined_protocol_invalid/,
  );
});
