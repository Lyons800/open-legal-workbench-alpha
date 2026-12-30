// Original Apache-2.0 capability probe. This is not a document-editing adapter.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  getDocumentStructure,
  getVersion,
  initialize,
  openDocxSession,
} from '../runtime/node_modules/docxodus/dist/core.js';

const pinnedPackage = JSON.parse(
  readFileSync(new URL('../runtime/node_modules/docxodus/package.json', import.meta.url), 'utf8'),
);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const digest = /^[a-f0-9]{64}$/;
let initialization;

function requireCondition(condition, code) {
  if (!condition) throw new Error(code);
}

function validateRequest(bytes, request) {
  requireCondition(
    bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= 5 * 1024 * 1024,
    'invalid_input_bytes',
  );
  requireCondition(request && typeof request === 'object', 'invalid_probe_request');
  requireCondition(
    digest.test(request.inputSha256) && sha256(bytes) === request.inputSha256,
    'input_sha256_mismatch',
  );
  requireCondition(
    Array.isArray(request.anchors) && request.anchors.length <= 1000,
    'invalid_anchor_inventory',
  );
  const identities = new Set();
  for (const anchor of request.anchors) {
    requireCondition(anchor && typeof anchor === 'object', 'invalid_anchor');
    requireCondition(
      typeof anchor.anchorId === 'string' &&
        anchor.anchorId.length > 0 &&
        anchor.anchorId.length <= 100 &&
        !identities.has(anchor.anchorId),
      'invalid_anchor_identity',
    );
    identities.add(anchor.anchorId);
    requireCondition(
      typeof anchor.partUri === 'string' &&
        /^\/word\/[A-Za-z0-9_./-]+\.xml$/.test(anchor.partUri) &&
        !anchor.partUri.split('/').some((segment) => segment === '.' || segment === '..'),
      'invalid_anchor_part',
    );
    requireCondition(
      Array.isArray(anchor.path) && anchor.path.length > 0 && anchor.path.length <= 64,
      'invalid_anchor_path',
    );
    for (const step of anchor.path) {
      requireCondition(
        step &&
          typeof step.namespace === 'string' &&
          step.namespace.length > 0 &&
          step.namespace.length <= 256 &&
          typeof step.localName === 'string' &&
          /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(step.localName) &&
          Number.isSafeInteger(step.index) &&
          step.index >= 1 &&
          step.index <= 100000,
        'invalid_anchor_path',
      );
    }
    requireCondition(
      typeof anchor.text === 'string' &&
        Buffer.byteLength(anchor.text, 'utf8') <= 65536 &&
        digest.test(anchor.textSha256) &&
        sha256(anchor.text) === anchor.textSha256,
      'anchor_text_sha256_mismatch',
    );
    requireCondition(digest.test(anchor.nodeSha256), 'invalid_anchor_node_sha256');
  }
}

/**
 * Report the pinned engine's missing source-path-to-session-handle capability.
 * Supplied anchors are shape/hash checked, NOT independently resolved to source XML here.
 * The independent OPC projection must do that before calling this diagnostic probe.
 * No supplied anchor ever becomes an executable binding, even if its text is unique.
 */
export async function inspectStructuralBridge(bytes, request) {
  validateRequest(bytes, request);
  requireCondition(pinnedPackage.version === '14.2.0', 'unexpected_engine_package_version');
  initialization ??= initialize();
  await initialization;
  const structure = await getDocumentStructure(bytes);
  const elements = Object.values(structure.elementsById);
  const session = openDocxSession(bytes, { persistAnchorIds: false });
  try {
    const versionBefore = session.getVersion();
    const projection = session.project();
    const entries = Object.entries(projection.anchorIndex);
    const infos = entries.map(([id, target]) => ({ id, target, info: session.getAnchorInfo(id) }));
    requireCondition(
      infos.every(({ info }) => info !== null),
      'engine_projection_handle_unresolved',
    );
    const paragraphs = infos.filter(({ target }) => ['p', 'h', 'li'].includes(target.kind));
    const groups = new Map();
    for (const { id, target, info } of paragraphs) {
      const key = JSON.stringify([target.partUri, info.visibleText, info.contentHash]);
      const group = groups.get(key) ?? {
        partUri: target.partUri,
        textSha256: sha256(info.visibleText),
        engineContentHash: info.contentHash,
        handleCount: 0,
        rawXmlSha256: new Set(),
      };
      group.handleCount += 1;
      // Retain exact raw-XML digests; do not strip internal IDs to manufacture a mapping.
      group.rawXmlSha256.add(sha256(session.raw.getXml(id)));
      groups.set(key, group);
    }
    const structuralHandles = elements.filter((element) => typeof element.anchorId === 'string');
    // This report records an observed defect in the pinned artifact. If that surface
    // changes, require a new bridge investigation instead of recycling this no-go result.
    requireCondition(structuralHandles.length === 0, 'engine_capability_assumption_changed');
    const versionAfter = session.getVersion();
    requireCondition(
      versionBefore === 0 && versionAfter === versionBefore,
      'probe_changed_session',
    );
    return {
      schemaVersion: 1,
      engine: {
        name: 'docxodus',
        packageVersion: pinnedPackage.version,
        runtime: await getVersion(),
      },
      inputSha256: request.inputSha256,
      persistAnchorIds: false,
      status: 'blocked',
      code: 'structural_handle_bridge_unavailable',
      sourceBindingsValidated: false,
      candidateProduced: false,
      mutationAttempted: false,
      saveAttempted: false,
      observations: {
        structureElementCount: elements.length,
        structureElementsWithAnchorId: structuralHandles.length,
        structureHandleMembership: structuralHandles.filter((element) =>
          Object.hasOwn(projection.anchorIndex, element.anchorId),
        ).length,
        sessionHandleCount: entries.length,
        sessionParagraphHandles: paragraphs.length,
        projectionTargetFields: [
          ...new Set(entries.flatMap(([, target]) => Object.keys(target))),
        ].sort(),
        anchorInfoFields: [...new Set(infos.flatMap(({ info }) => Object.keys(info)))].sort(),
        repeatedParagraphGroups: [...groups.values()]
          .filter((group) => group.handleCount > 1)
          .map(({ rawXmlSha256, ...group }) => ({
            ...group,
            distinctRawXmlCount: rawXmlSha256.size,
          })),
        versionBefore,
        versionAfter,
      },
      bindings: request.anchors.map(({ anchorId }) => ({
        anchorId,
        status: 'unresolved',
        reason: 'no_verified_source_path_to_live_session_handle',
      })),
    };
  } finally {
    session.close();
  }
}
