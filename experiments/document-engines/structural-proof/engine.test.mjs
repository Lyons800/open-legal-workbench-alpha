import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { inspectStructuralBridge } from './engine.mjs';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const namespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const original = new URL('../fixtures/01-plain.docx', import.meta.url);
const temp = mkdtempSync(join(tmpdir(), 'legal-structural-engine-test-'));
const repeatedPath = join(temp, 'repeated.docx');
let bytes;

before(() => {
  // This disposable control is derived only from an owned synthetic fixture. Its two
  // added sibling paragraphs have byte-identical XML; no existing fixture is rewritten.
  execFileSync('python3', [
    '-c',
    `
from zipfile import ZipFile, ZIP_DEFLATED
import sys
with ZipFile(sys.argv[1]) as source, ZipFile(sys.argv[2], 'w', ZIP_DEFLATED) as output:
    for entry in source.infolist():
        content = source.read(entry.filename)
        if entry.filename == 'word/document.xml':
            paragraph = '<w:p><w:r><w:t>Repeated identical paragraph.</w:t></w:r></w:p>'
            text = content.decode('utf-8')
            # Insert before section properties to retain valid body ordering.
            marker = '<w:sectPr'
            assert marker in text
            text = text.replace(marker, paragraph + paragraph + marker, 1)
            content = text.encode('utf-8')
        output.writestr(entry, content)
`,
    original.pathname,
    repeatedPath,
  ]);
  bytes = new Uint8Array(readFileSync(repeatedPath));
});

after(() => rmSync(temp, { recursive: true, force: true }));

function request(overrides = {}) {
  return {
    inputSha256: sha256(bytes),
    anchors: [
      {
        anchorId: '1a72e2ac-17f3-453b-a3d9-38414e390607',
        partUri: '/word/document.xml',
        path: [
          { namespace, localName: 'document', index: 1 },
          { namespace, localName: 'body', index: 1 },
          { namespace, localName: 'p', index: 4 },
        ],
        text: 'Repeated identical paragraph.',
        textSha256: sha256('Repeated identical paragraph.'),
        // Diagnostic caller data is not claimed to be independent OPC validation.
        nodeSha256: 'a'.repeat(64),
      },
    ],
    ...overrides,
  };
}

test('real pinned engine exposes distinct same-part identical-text handles but no structural bridge', async () => {
  const inputCopy = Buffer.from(bytes);
  const report = await inspectStructuralBridge(bytes, request());
  assert.equal(report.engine.packageVersion, '14.2.0');
  assert.ok(report.observations.structureElementCount > 0);
  assert.ok(report.observations.sessionParagraphHandles >= 5);
  assert.equal(report.observations.structureElementsWithAnchorId, 0);
  assert.equal(report.observations.structureHandleMembership, 0);
  const duplicate = report.observations.repeatedParagraphGroups.find(
    (group) => group.textSha256 === sha256('Repeated identical paragraph.'),
  );
  assert.ok(duplicate);
  assert.equal(duplicate.partUri, '/word/document.xml');
  assert.equal(duplicate.handleCount, 2);
  // Injected private IDs distinguish raw XML, without revealing the source path.
  assert.equal(duplicate.distinctRawXmlCount, 2);
  assert.equal(report.status, 'blocked');
  assert.equal(report.code, 'structural_handle_bridge_unavailable');
  assert.equal(report.sourceBindingsValidated, false);
  assert.equal(report.candidateProduced, false);
  assert.equal(report.mutationAttempted, false);
  assert.equal(report.saveAttempted, false);
  assert.equal(report.observations.versionBefore, 0);
  assert.equal(report.observations.versionAfter, 0);
  assert.deepEqual(bytes, new Uint8Array(inputCopy));
  assert.deepEqual(report.bindings, [
    {
      anchorId: request().anchors[0].anchorId,
      status: 'unresolved',
      reason: 'no_verified_source_path_to_live_session_handle',
    },
  ]);
});

test('unique target text does not bypass the missing structural identity gate', async () => {
  const plain = new Uint8Array(readFileSync(original));
  const report = await inspectStructuralBridge(plain, { inputSha256: sha256(plain), anchors: [] });
  assert.equal(report.status, 'blocked');
  assert.equal(report.candidateProduced, false);
  assert.equal(report.observations.structureElementsWithAnchorId, 0);
});

test('wrong base bytes/hash fail before opening an engine session', async () => {
  await assert.rejects(
    inspectStructuralBridge(bytes, request({ inputSha256: 'f'.repeat(64) })),
    /input_sha256_mismatch/,
  );
});

test('duplicate platform anchor IDs fail rather than collapsing records', async () => {
  const input = request();
  input.anchors.push({ ...input.anchors[0] });
  await assert.rejects(inspectStructuralBridge(bytes, input), /invalid_anchor_identity/);
});

test('text/hash mismatch and malformed paths fail before engine inspection', async () => {
  const wrongText = request();
  wrongText.anchors[0].text = 'Changed caller text';
  await assert.rejects(inspectStructuralBridge(bytes, wrongText), /anchor_text_sha256_mismatch/);
  const wrongPath = request();
  wrongPath.anchors[0].path[2].index = 0;
  await assert.rejects(inspectStructuralBridge(bytes, wrongPath), /invalid_anchor_path/);
  const wrongPart = request();
  wrongPart.anchors[0].partUri = '/word/../document.xml';
  await assert.rejects(inspectStructuralBridge(bytes, wrongPart), /invalid_anchor_part/);
});

test('a forged but well-shaped locator remains unresolved and is never treated as validated', async () => {
  const input = request();
  input.anchors[0].path[2].index = 999;
  const report = await inspectStructuralBridge(bytes, input);
  assert.equal(report.sourceBindingsValidated, false);
  assert.ok(report.bindings.every((binding) => binding.status === 'unresolved'));
  assert.equal(report.candidateProduced, false);
});
