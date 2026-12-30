import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { verifyBuiltArtifacts } from '../../../services/document-candidates/live-session-proof/runtime.mjs';
export { verifyBuiltArtifacts };
const root = fileURLToPath(new URL('../../../', import.meta.url));

export async function loadBuiltEngine() {
  const lock = JSON.parse(
    await readFile(new URL('./toolchain-lock.json', import.meta.url), 'utf8'),
  );
  const receipt = JSON.parse(
    await readFile(join(root, '.artifacts/docx-live-session-proof/build-receipt.json'), 'utf8'),
  );
  const identity = await verifyBuiltArtifacts({
    repositoryRoot: root,
    lock,
    receipt,
    patchBytes: await readFile(new URL('./structural-api.patch', import.meta.url)),
  });
  const engine = await import(pathToFileURL(join(root, receipt.entryPoint)).href);
  await engine.initialize();
  return { engine, identity };
}
