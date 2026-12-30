import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parsePdfStoreProofArguments,
  runPdfStoreProofWithProduct,
} from './pdf-ingestion-store-proof.mjs';
const refused = () => {
  throw new Error('Packaged PDF proof arguments refused');
};
export function parsePdfPackageProofArguments(args) {
  if (!Array.isArray(args) || args.length !== 8) refused();
  const options = {};
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index],
      value = args[index + 1];
    if (
      !['--bundle', '--runtime', '--configuration', '--report'].includes(key) ||
      typeof value !== 'string' ||
      Object.hasOwn(options, key)
    )
      refused();
    options[key] = value;
  }
  const directory = options['--bundle'];
  if (!isAbsolute(directory ?? '') || resolve(directory) !== directory) refused();
  const proof = parsePdfStoreProofArguments([
    '--runtime',
    options['--runtime'],
    '--configuration',
    options['--configuration'],
    '--report',
    options['--report'],
  ]);
  if (proof.reportPath === directory || proof.reportPath.startsWith(directory + '/')) refused();
  return Object.freeze({
    ...proof,
    product: Object.freeze({ kind: 'verified-package', directory }),
  });
}
export async function runPdfPackageProof(args) {
  const { product, ...options } = parsePdfPackageProofArguments(args);
  return runPdfStoreProofWithProduct(options, product);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = await runPdfPackageProof(process.argv.slice(2));
    console.log(
      JSON.stringify({
        cases: report.cases.length,
        checks: report.checks.length,
        failures: report.failures,
        configurationSha256: report.configurationSha256,
        productOrigin: report.productOrigin,
        scope: report.scope,
      }),
    );
    if (report.failures.length) process.exitCode = 1;
  } catch {
    console.error(JSON.stringify({ status: 'refused', code: 'PACKAGED_PDF_PROOF_REFUSED' }));
    process.exitCode = 1;
  }
}
