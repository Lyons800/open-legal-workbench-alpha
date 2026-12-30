import assert from 'node:assert/strict';
import { test } from 'node:test';
import { policyDiagnostic } from './container-policy-diagnostics.mjs';

test('policy diagnostics discard raw paths, private values and unrelated profiles', () => {
  const sensitive = 'private-token-never-logged';
  const line = `audit apparmor="DENIED" operation="mount" profile="legal-workbench-container-v1" name="/private/${sensitive}" comm="${sensitive}" fstype="proc" flags="rw, nosuid, nodev, noexec"`;
  assert.deepEqual(policyDiagnostic(line), {
    operation: 'mount',
    filesystem: 'proc',
    flags: 'rw, nosuid, nodev, noexec',
  });
  assert.ok(!JSON.stringify(policyDiagnostic(line)).includes(sensitive));
  assert.equal(
    policyDiagnostic(line.replace('legal-workbench-container-v1', 'another-profile')),
    undefined,
  );
  assert.equal(policyDiagnostic(line.replace('DENIED', 'ALLOWED')), undefined);
  assert.deepEqual(
    policyDiagnostic(line.replace('operation="mount"', `operation="${sensitive}"`)),
    { operation: 'other-policy-denial' },
  );
});

test('policy diagnostic values are fixed categories rather than arbitrary token fields', () => {
  const result = policyDiagnostic(
    'apparmor="DENIED" profile="legal-workbench-container-v1" operation="capable" flags="secretvalue" capname="secretvalue" requested_mask="secretvalue"',
  );
  assert.deepEqual(result, {
    operation: 'capable',
    flags: 'other-flags',
    capability: 'other-capability',
    requested_mask: 'other-mask',
  });
  assert.ok(!JSON.stringify(result).includes('secretvalue'));
});
