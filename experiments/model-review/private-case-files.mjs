import { keys, list } from './review-schema.mjs';
import { privateInput } from './private-files.mjs';
import { validatePrivateCase, validatePrivateCaseInventory } from './private-cases.mjs';
import { verifyDocxCase } from './original-extraction-files.mjs';

/** Paths remain local; the inventory identity binds sorted case assignments and artifact digests. */
export async function loadPrivateCaseMap(path, expectedCaseIds, originalsDirectory) {
  const paths = await privateInput(path);
  if (!paths || typeof paths !== 'object' || Array.isArray(paths))
    throw new Error('PRIVATE_CASE_MAP_INVALID');
  const caseIds = Object.keys(paths);
  list(caseIds, 40);
  if (expectedCaseIds !== undefined) keys(paths, expectedCaseIds);
  const entries = [];
  for (const caseId of caseIds) {
    const artifact = validatePrivateCase(await privateInput(paths[caseId]));
    if (artifact.schemaVersion === 2) await verifyDocxCase(artifact, originalsDirectory);
    entries.push({ caseId, artifact });
  }
  const sha256 = validatePrivateCaseInventory(entries);
  return { entries, sha256 };
}
