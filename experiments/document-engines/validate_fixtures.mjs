import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initialize, verifyDeliverable } from './runtime/node_modules/docxodus/dist/core.js';
const root = fileURLToPath(new URL('.', import.meta.url));
const manifest = JSON.parse(readFileSync(root + 'fixture-manifest.json', 'utf8'));
await initialize();
const records = [];
for (const fixture of manifest.fixtures) {
  const report = await verifyDeliverable(
    new Uint8Array(readFileSync(root + 'fixtures/' + fixture.file)),
  );
  records.push({
    fixture: fixture.id,
    analysisCompleted: report.analysisCompleted,
    checks: report.checks,
    findings: report.findings.filter(
      (x) => x.category === 'openXml' || x.category === 'wordprocessingClosure',
    ),
    allFindingCodes: report.findings.map((x) => x.code),
  });
}
const label = process.argv.includes('--without-persistent-anchors')
  ? 'docxodus-without-persistent-anchors'
  : 'docxodus';
const exportsRun = JSON.parse(readFileSync(root + 'results/' + label + '-run.json', 'utf8'));
const outputs = [];
for (const record of exportsRun.records) {
  if (!record.outputFile) continue;
  const report = await verifyDeliverable(new Uint8Array(readFileSync(root + record.outputFile)));
  const findings = report.findings.filter(
    (x) => x.category === 'openXml' || x.category === 'wordprocessingClosure',
  );
  outputs.push({
    fixture: record.fixture,
    mode: record.mode,
    findingCount: findings.length,
    findingCodes: [...new Set(findings.map((x) => x.code))],
    findings: findings.slice(0, 3),
    findingsTruncated: findings.length > 3,
  });
}
writeFileSync(
  root +
    'results/' +
    (label === 'docxodus' ? 'fixture-validation' : 'without-persistent-anchors-validation') +
    '.json',
  JSON.stringify(
    {
      schemaVersion: 1,
      validator:
        'Docxodus14.2.0 OpenXML SDK Office2019 deliverable validation; candidate-supplied, not independent Word validation',
      records,
      outputs,
    },
    null,
    2,
  ) + '\n',
);
console.log(
  JSON.stringify({
    exportsChecked: outputs.length,
    exportsWithXmlOrClosureFindings: outputs.filter((x) => x.findings.length).length,
    fixtures: records.length,
    withXmlOrClosureFindings: records
      .filter((r) => r.findings.length)
      .map((r) => ({ fixture: r.fixture, findings: r.findings.map((x) => x.message) })),
  }),
);
