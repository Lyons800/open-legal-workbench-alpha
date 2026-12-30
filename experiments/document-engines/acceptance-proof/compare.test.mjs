import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assertMatrix } from './compare.mjs';
import { sha256 } from './protocol.mjs';

const retained = JSON.parse(
  readFileSync(new URL('./results/acceptance-proof.json', import.meta.url), 'utf8'),
);
const copied = () => globalThis.structuredClone(retained);

test('the complete measured matrix reproduces without granting broader DOCX or native Word acceptance', () => {
  assert.deepEqual(assertMatrix(retained, copied()), {
    matrixStatus: 'passed',
    cases: 65,
    broaderDocxAcceptance: 'blocked',
    wordAcceptance: 'not-run',
    artifactApproved: false,
  });
});

test('prepared regressions, refusal stage drift and missing or added cases fail the matrix gate', () => {
  for (const change of [
    (value) => {
      value.records.find((row) => row.status === 'prepared').status = 'failed-closed';
    },
    (value) => {
      value.records.find((row) => row.status === 'refused').reason = 'later_validation_refusal';
    },
    (value) => {
      value.records.find((row) => row.status === 'failed-closed').stage = 'unknown';
    },
    (value) => {
      value.records.pop();
    },
    (value) => {
      value.records.push(globalThis.structuredClone(value.records[0]));
    },
    (value) => {
      value.records[0].binding.source.originalSha256 = sha256('substitute');
    },
    (value) => {
      value.records[0].expectation = 'observe-validated-or-refused';
    },
    (value) => {
      value.counts.prepared += 1;
    },
    (value) => {
      value.engine.sourceCommit = 'f'.repeat(40);
    },
    (value) => {
      value.wordAcceptance = 'passed';
    },
  ]) {
    const actual = copied();
    change(actual);
    assert.throws(() => assertMatrix(retained, actual));
  }
});

test('host and build-instance hashes may vary while exact source and semantic outcomes remain fixed', () => {
  const actual = copied();
  actual.host.kernel = 'another disposable host';
  actual.engine.artifactManifestSha256 = sha256('fresh compiled artifacts');
  for (const name of ['configurationSha256', 'candidateManifestSha256', 'readonlyManifestSha256'])
    actual.profile[name] = sha256(name + ' host');
  for (const row of actual.records) {
    row.binding.operationId = 'another-runtime-operation';
    row.binding.proposalVersionId = 'another-runtime-proposal';
    row.binding.operationSha256 = sha256('actual runtime intent');
    row.binding.requestSha256 = sha256('actual runtime request');
    row.binding.profile = {
      ...row.binding.profile,
      ...actual.profile,
      engine: globalThis.structuredClone(actual.engine),
    };
    if (row.status === 'failed-closed')
      row.resourceObservation.manifestSha256 =
        row.stage === 'mutation'
          ? actual.profile.candidateManifestSha256
          : actual.profile.readonlyManifestSha256;
    if (row.status === 'prepared') {
      row.finalSha256 = sha256('this build final bytes');
      row.receiptSha256 = sha256('this build receipt');
      row.finalValidation.outputSha256 = row.finalSha256;
      row.rebound.inputSha256 = row.finalSha256;
    }
  }
  assert.equal(assertMatrix(retained, actual).matrixStatus, 'passed');
  actual.records[0].binding.source.selection.startByte += 1;
  assert.throws(() => assertMatrix(retained, actual));
});
