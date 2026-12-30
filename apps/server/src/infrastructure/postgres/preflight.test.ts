import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MIGRATION_MANIFEST } from './migrate.js';
import { matchesMigrationManifest } from './preflight.js';

test('schema compatibility requires the exact complete ordered migration manifest', () => {
  const copy = () => MIGRATION_MANIFEST.map((row) => ({ ...row }));
  assert.equal(matchesMigrationManifest(copy()), true);
  const invalid: unknown[] = [
    undefined,
    null,
    {},
    [],
    copy().slice(1),
    copy().slice(0, -1),
    [...copy(), { version: 99, name: 'future', sha256: 'a'.repeat(64) }],
    Array(MIGRATION_MANIFEST.length),
    copy().reverse(),
  ];
  for (const key of ['version', 'name', 'sha256']) {
    const changed: Record<string, unknown>[] = copy();
    changed[0]![key] = key === 'version' ? '1' : 'private-invalid-value';
    invalid.push(changed);
  }
  const extra = copy().map((row) => ({ ...row, secret: 'not-a-ledger-column' }));
  invalid.push(extra);
  for (const input of invalid) assert.equal(matchesMigrationManifest(input), false);
});
