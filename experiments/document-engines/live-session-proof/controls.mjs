// Original owned controls; retain the independent source projection and all historical evidence.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const root = new URL('../../../', import.meta.url);
export const output = new URL('.artifacts/docx-live-session-proof/', root);
export function prepareControls() {
  const fixtures = new URL('fixtures/', output);
  mkdirSync(fixtures, { recursive: true });
  const legacy = JSON.parse(
    readFileSync(new URL('../fixture-manifest.json', import.meta.url), 'utf8'),
  );
  assert.equal(legacy.fixtures.length, 40);
  for (const fixture of legacy.fixtures) {
    assert.equal(
      sha256(readFileSync(new URL(`../fixtures/${fixture.file}`, import.meta.url))),
      fixture.sha256,
    );
  }
  const generated = JSON.parse(
    execFileSync(
      'python3',
      [
        fileURLToPath(new URL('../structural-proof/fixtures.py', import.meta.url)),
        '--out',
        fileURLToPath(fixtures),
      ],
      { encoding: 'utf8', timeout: 15_000, maxBuffer: 1_048_576 },
    ),
  );
  assert.deepEqual(
    generated,
    JSON.parse(
      readFileSync(new URL('../structural-proof/fixture-manifest.json', import.meta.url), 'utf8'),
    ),
  );
  // fixtures.py independently resolves every retained source locator against its exact OPC bytes.
  return generated.fixtures.map((fixture) => {
    const bytes = new Uint8Array(readFileSync(new URL(fixture.file, fixtures)));
    const projection = JSON.parse(readFileSync(new URL(fixture.projectionFile, fixtures), 'utf8'));
    assert.equal(sha256(bytes), fixture.sha256);
    assert.equal(projection.inputSha256, fixture.sha256);
    return { fixture, bytes, projection };
  });
}
