import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { contextHash, verifyPdfProductContext } from './verify-context.mjs';
import { pdfOuterInventory } from './outer-inventory.mjs';
import { loadPdfRuntime } from '../../../apps/server/dist/infrastructure/documents/pdf-runtime.js';

const root = '/opt/product';
const report = {
  schemaVersion: 1,
  scope: 'Actual fresh-container product runtime consumption; no product upload admission',
  controllerTransport: {
    tmpfsBytes: 33554432,
    fixtureBytes: 23586205,
    scope: 'controller-only transport; inner parser limits unchanged',
  },
};
let temporary;
try {
  if (process.getuid() !== 10001 || process.getgid() !== 10001)
    throw new Error('PDF container ownership refused.');
  const expectedSourceCommit = (await readFile('/opt/container/pdf-source-commit', 'utf8')).trim();
  const context = await verifyPdfProductContext(root, expectedSourceCommit);
  report.sourceCommit = context.sourceCommit;
  report.contextManifestSha256 = (
    await readFile(join(root, 'pdf-runtime-context.sha256'), 'utf8')
  ).trim();
  report.outerRuntime = await pdfOuterInventory();
  const bytes = await readFile('/opt/pdf-runtime/configuration.json');
  const configurationSha256 = contextHash(bytes);
  const runtime = await loadPdfRuntime(
    '/opt/pdf-runtime',
    configurationSha256,
    'linux-container-bubblewrap-v1',
  );
  report.configurationSha256 = configurationSha256;
  report.configuration = runtime.configuration.configuration;
  temporary = await mkdtemp(join(tmpdir(), 'owned-container-pdf-report-'));
  for (const [lane, script] of [
    ['factory', 'pdf-runtime-acceptance.mjs'],
    ['originalView', 'pdf-runtime-original-view.mjs'],
    ['controls', 'pdf-runtime-controls.mjs'],
  ]) {
    const output = join(temporary, lane + '.json');
    let exit = 0;
    try {
      execFileSync(
        process.execPath,
        [
          join(root, 'scripts', script),
          '--runtime',
          '/opt/pdf-runtime',
          '--configuration',
          configurationSha256,
          '--profile',
          'container',
          '--report',
          output,
        ],
        {
          cwd: root,
          timeout: 180000,
          maxBuffer: 8192,
          env: { PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8' },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
    } catch {
      exit = 1;
    }
    const raw = await readFile(output);
    report[lane] = { exit, reportSha256: contextHash(raw), report: JSON.parse(raw) };
    if (exit !== 0) throw new Error('PDF container lane refused.');
  }
  if (
    report.factory.report.results.length !== 28 ||
    report.originalView.report.results.length !== 5 ||
    report.originalView.report.failures.length ||
    report.controls.report.results.length !== 10 ||
    report.factory.report.failures.length ||
    report.controls.report.failures.length
  )
    throw new Error('PDF container acceptance incomplete.');
  report.accepted = true;
} catch {
  report.accepted = false;
  process.exitCode = 1;
} finally {
  if (temporary) await rm(temporary, { recursive: true, force: true });
}
console.log(JSON.stringify(report));
