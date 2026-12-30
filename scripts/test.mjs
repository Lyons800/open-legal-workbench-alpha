import { readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const mode = process.argv[2];
const sourceOnly = process.argv[3] === '--source-only';
if (!['--unit', '--integration'].includes(mode) || process.argv.length !== (sourceOnly ? 4 : 3))
  throw new Error('Choose --unit or --integration, optionally followed by --source-only');
if (mode === '--integration' && !process.env.LEGAL_TEST_DATABASE_URL)
  throw new Error('Integration tests require the isolated PostgreSQL runner.');
async function collect(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const groups = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return collect(path);
      return entry.name.endsWith('.test.js') &&
        entry.name.endsWith('.integration.test.js') === (mode === '--integration')
        ? [path]
        : [];
    }),
  );
  return groups.flat();
}
const files = (await Promise.all(['packages/contracts/dist', 'apps/server/dist'].map(collect)))
  .flat()
  .sort();
// Opt in explicitly. A missing Git object in the full suite must still fail the run.
if (sourceOnly) {
  const historical =
    mode === '--unit'
      ? ['test-support/historical-recovery-fixture.test.js']
      : ['mixed-document-read', 'pdf-intake-profile', 'pdf-page-evidence', 'release-recovery'].map(
          (name) => 'infrastructure/postgres/' + name + '.integration.test.js',
        );
  for (const relative of historical) {
    const file = join('apps/server/dist', relative);
    const index = files.indexOf(file);
    if (index < 0) throw new Error('Review historical test list: ' + file);
    console.warn('Source-only run excludes a Git history fixture suite: ' + file);
    files.splice(index, 1);
  }
}
if (!files.length) throw new Error('No compiled tests found. Build the server first.');
const child = spawn(process.execPath, ['--test', '--test-concurrency=1', ...files], {
  stdio: 'inherit',
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.once('error', () => {
  process.exitCode = 1;
});
child.once('exit', (code) => {
  process.exitCode = code ?? 1;
});
