import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { canonical, sha, MAX_JSON_BYTES } from './harness.mjs';
import {
  privateBytes,
  privateInput,
  privateParent,
  newPrivateOutput,
  writePrivateArtifact,
} from './private-files.mjs';
import { verifyDocxCase } from './original-extraction-files.mjs';
import {
  createFidelityPacket,
  validateFidelityPacket,
  createFidelityReviewTemplate,
  collectFidelityReview,
} from './extraction-fidelity.mjs';

const README = `Private extraction fidelity review\n\nOpen each .docx in your locally approved document application and the corresponding .txt in a UTF-8 text viewer. Inspect the exact original, intended revision view and all relevant document stories. Read each .warnings.json; warning absence does not prove completeness.\n\nEdit review.json or a separate private copy. Record application/version, displayed revision view, scope, coverage, checks and findings. A descriptive original locator is not an engine-verified Word anchor. Do not save changes over the supplied originals; changes invalidate the packet. Do not update fields or accept revisions in these retained files. If your viewer changes displayed content without saving, record that behavior.\n\nCollect using assessment:fidelity collect --bundle DIR --review PRIVATE_REVIEW_JSON --out NEW_PRIVATE_JSON. Partial, sampled, excluded-scope and discrepancy records are preserved. This is an unauthenticated human attestation, not legal acceptance or verified fidelity. Do not put this folder or its contents in Git or send it to an unapproved service.\n`;
const invalid = () => {
  throw new Error('FIDELITY_BUNDLE_INVALID');
};

async function directory(path) {
  if (typeof path !== 'string') invalid();
  const root = resolve(path);
  await privateParent(join(root, 'packet.json'));
  return root;
}

/** Create a portable private packet; no renderer, network transport or document edits. */
export async function createFidelityBundle(
  privateCase,
  assignment,
  originalsDirectory,
  outputDirectory,
) {
  const packet = createFidelityPacket(privateCase, assignment);
  await newPrivateOutput(outputDirectory);
  await verifyDocxCase(privateCase, originalsDirectory);
  const materials = [];
  for (const [index, source] of packet.sources.entries()) {
    const original = await privateBytes(
      join(resolve(originalsDirectory), `${source.originalSha256}.docx`),
      8 * 1024 * 1024,
    );
    if (sha(original) !== source.originalSha256 || original.length !== source.originalByteLength)
      invalid();
    const input = packet.privateCase.input.sources[index];
    materials.push(
      [source.originalFile, original],
      [source.textFile, Buffer.from(input.normalizedText)],
      [source.warningsFile, Buffer.from(canonical(input.extractionWarnings))],
    );
  }
  const root = resolve(outputDirectory);
  await mkdir(root, { mode: 0o700 });
  for (const [name, bytes] of materials)
    await writeFile(join(root, name), bytes, { flag: 'wx', mode: 0o600 });
  await writeFile(join(root, 'README.txt'), README, { flag: 'wx', mode: 0o600 });
  await writePrivateArtifact(join(root, 'review.json'), createFidelityReviewTemplate(packet));
  // The manifest is the last file: a partial export is not a complete packet.
  await writePrivateArtifact(join(root, 'packet.json'), packet);
  await readFidelityBundle(root);
  return packet;
}

/** Re-read pinned bytes before accepting an attestation; no current parser is needed here. */
export async function readFidelityBundle(path) {
  const root = await directory(path);
  const packet = validateFidelityPacket(await privateInput(join(root, 'packet.json')));
  for (const source of packet.sources) {
    const original = await privateBytes(join(root, source.originalFile), 8 * 1024 * 1024);
    const text = await privateBytes(join(root, source.textFile), 131072);
    const warnings = await privateBytes(join(root, source.warningsFile), MAX_JSON_BYTES);
    if (
      original.length !== source.originalByteLength ||
      sha(original) !== source.originalSha256 ||
      text.length !== source.textByteLength ||
      sha(text) !== source.textSha256 ||
      sha(warnings) !== source.warningsSha256
    )
      invalid();
  }
  // Advisory instructions may evolve; the original/text/warning pins govern material identity.
  await privateBytes(join(root, 'README.txt'), 16384);
  return packet;
}

export async function collectFidelityBundle(path, sheet) {
  return collectFidelityReview(await readFidelityBundle(path), sheet);
}
