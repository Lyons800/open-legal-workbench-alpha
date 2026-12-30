export const PDF_OVERLAY_PATHS = Object.freeze([
  'apps/server/dist/infrastructure/documents/pdf-capability.js',
  'apps/server/dist/infrastructure/documents/pdf-extractor.js',
  'apps/server/dist/infrastructure/documents/pdf-parser-sandbox.js',
  'apps/server/dist/infrastructure/documents/pdf-process.js',
  'apps/server/dist/infrastructure/documents/pdf-runtime.js',
  'scripts/pdf-runtime-acceptance.mjs',
  'scripts/pdf-runtime-original-view.mjs',
  'scripts/pdf-runtime-controls.mjs',
  'scripts/pdf-runtime-controls.py',
  'scripts/pdf-runtime-corpus.py',
  'scripts/pdf-runtime-assembly.mjs',
  'scripts/pdf-runtime-wheel.py',
  'services/documents/pdf/extract_pdf.py',
  'services/documents/pdf/native_bootstrap.py',
  'services/documents/pdf/profile.json',
  'services/documents/pdf/package-lock.json',
  'services/documents/pdf/self-test.json',
  'services/documents/pdf/acceptance-golden.json',
  'services/documents/pdf/notices/Apache-2.0.txt',
  'services/documents/pdf/notices/DejaVu-Bitstream-Vera.txt',
  'services/documents/pdf/notices/ReportLab-BSD.txt',
  'experiments/pdf-parser-adoption/fixtures/owned-pdf-fixtures.tar.gz',
  'experiments/pdf-parser-adoption/fixtures/inventory.json',
  'experiments/pdf-acceptance-fixtures/owned-acceptance-cases-v1.tar.gz',
  'experiments/pdf-acceptance-fixtures/inventory.json',
  'ops/self-host/container/runtime-lock.json',
  'ops/self-host/pdf-runtime/container-bootstrap.c',
  'ops/self-host/pdf-runtime/outer-inventory.mjs',
  'ops/self-host/pdf-runtime/verify-context.mjs',
  'ops/self-host/pdf-runtime/run-container.mjs',
  'ops/self-host/pdf-runtime/Dockerfile',
  'ops/self-host/pdf-runtime/overlay-paths.mjs',
]);

// The fixed logical overlay always covers exactly these32 paths. Current base releases may
// already ship some as inactive libraries/assets; they must remain immutable regular0444 files.
export const PDF_OVERLAY_FILE_MODE = 0o444;
export function pdfOverlayPartition(baseFiles) {
  const refused = () => {
    throw new Error('PDF context refused.');
  };
  if (!Array.isArray(baseFiles) || baseFiles.length > 16384) refused();
  const seen = new Set(),
    inherited = [];
  for (const row of baseFiles) {
    if (!row || typeof row.path !== 'string' || seen.has(row.path)) refused();
    seen.add(row.path);
    if (!PDF_OVERLAY_PATHS.includes(row.path)) continue;
    if (
      Object.keys(row).sort().join(',') !== 'bytes,mode,path,sha256,type' ||
      row.type !== 'file' ||
      !Number.isSafeInteger(row.bytes) ||
      row.bytes < 0 ||
      row.bytes > 64 * 1024 * 1024 ||
      row.mode !== PDF_OVERLAY_FILE_MODE ||
      !/^[a-f0-9]{64}$/.test(row.sha256)
    )
      refused();
    inherited.push(
      Object.freeze({ path: row.path, bytes: row.bytes, sha256: row.sha256, mode: row.mode }),
    );
  }
  const inheritedPaths = new Set(inherited.map((row) => row.path));
  return Object.freeze({
    inherited: Object.freeze(inherited),
    remaining: Object.freeze(PDF_OVERLAY_PATHS.filter((path) => !inheritedPaths.has(path))),
  });
}
