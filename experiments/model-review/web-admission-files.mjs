import { resolve } from 'node:path';
import { privateInput } from './private-files.mjs';
import { verifyDocxCase } from './original-extraction-files.mjs';
import { createWebFidelityAdmission } from './web-admission.mjs';
import { list, text, unique } from './review-schema.mjs';

/** The creation path reproduces actual originals; historical reads never rerun today's parser. */
export async function createWebFidelityAdmissionFromFiles({
  casePath,
  exportsPath,
  mappingPath,
  decisionPath,
  originalsDirectory,
}) {
  const artifact = await privateInput(casePath);
  const paths = list(await privateInput(exportsPath), 2);
  paths.forEach((path) => text(path, 4096));
  unique(paths.map((path) => resolve(path)));
  const exports = [];
  for (const path of paths) exports.push(await privateInput(path));
  const mapping = await privateInput(mappingPath);
  const decision = await privateInput(decisionPath);
  const verification = await verifyDocxCase(artifact, originalsDirectory);
  return createWebFidelityAdmission({ artifact, exports, mapping, decision, verification });
}
