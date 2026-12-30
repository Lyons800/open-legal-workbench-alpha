// Original Apache-2.0 experiment harness. Third-party engine is loaded only from isolated runtime.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  initialize,
  openDocxSession,
  getVersion,
  TrackedChangeMode,
} from './runtime/node_modules/docxodus/dist/core.js';
const root = fileURLToPath(new URL('.', import.meta.url));
const manifest = JSON.parse(readFileSync(root + 'fixture-manifest.json', 'utf8'));
const persistentAnchors = !process.argv.includes('--without-persistent-anchors');
const label = persistentAnchors ? 'docxodus' : 'docxodus-without-persistent-anchors';
const out = root + 'results/' + label;
mkdirSync(out, { recursive: true });
const cold = performance.now();
await initialize();
const coldMs = performance.now() - cold;
const records = [];
for (const fixture of manifest.fixtures) {
  for (const mode of ['noop', 'direct', 'tracked', 'accept-new', 'reject-new']) {
    const start = performance.now();
    let session, reopened;
    const record = { fixture: fixture.id, mode, success: false };
    try {
      session = openDocxSession(new Uint8Array(readFileSync(root + 'fixtures/' + fixture.file)), {
        trackedChanges: 'render_inline',
        revisionAuthor: 'Synthetic Spike Editor',
        persistAnchorIds: persistentAnchors && mode !== 'noop',
      });
      const target = session.findByText(fixture.target, {
        ignoreCase: false,
        ignoreWhitespace: false,
      });
      if (!target) throw Error('Target not found');
      const untouched = session.findByText('An untouched provision remains unchanged.', {
        ignoreCase: false,
        ignoreWhitespace: false,
      });
      record.targetAnchorBefore = target.id;
      record.untouchedAnchorBefore = untouched?.id;
      record.inheritedRevisions = session
        .listRevisions()
        .map((r) => ({ id: r.id, author: r.author, type: r.type, text: r.text }));
      if (mode !== 'noop') {
        if (mode === 'direct') session.setTrackedChanges(TrackedChangeMode.Accept);
        const info = session.getAnchorInfo(target.id);
        const mutation = session.replaceTextRange(target.id, '30 days', '60 days', {
          expectedMatchCount: 1,
          preconditions: {
            expectedVersion: session.getVersion(),
            expectedText: info.visibleText,
            expectedContentHash: info.contentHash,
          },
        });
        record.mutation = mutation.map((r) => ({ success: r.success, error: r.error }));
        if (mutation.length !== 1 || !mutation.every((r) => r.success))
          throw Error('Targeted mutation failed');
        const newRevisions = session
          .listRevisions()
          .filter((r) => r.author === 'Synthetic Spike Editor');
        record.newRevisions = newRevisions.map((r) => ({
          id: r.id,
          author: r.author,
          type: r.type,
          text: r.text,
        }));
        if (mode === 'accept-new' || mode === 'reject-new') {
          record.decisions = [];
          for (const r of newRevisions) {
            const result =
              mode === 'accept-new' ? session.acceptRevision(r.id) : session.rejectRevision(r.id);
            record.decisions.push({ id: r.id, success: result.success, error: result.error });
            if (!result.success) throw Error('Scoped revision decision failed');
          }
          if (!newRevisions.length) throw Error('No new tracked revisions to decide');
        }
        const version = session.getVersion();
        const stale = session.replaceTextRange(target.id, '60 days', '90 days', {
          expectedMatchCount: 1,
          preconditions: { expectedVersion: 0 },
        });
        record.staleRejected = stale.every((r) => !r.success) && session.getVersion() === version;
        record.staleErrors = stale.map((r) => r.error?.code);
      }
      const bytes = session.save();
      const filename = fixture.id + '-' + mode + '.docx';
      writeFileSync(out + '/' + filename, bytes);
      record.outputFile = 'results/' + label + '/' + filename;
      record.outputSha256 = createHash('sha256').update(bytes).digest('hex');
      reopened = openDocxSession(bytes, {
        trackedChanges: 'render_inline',
        persistAnchorIds: persistentAnchors && mode !== 'noop',
      });
      const expected =
        mode === 'noop' || mode === 'reject-new' ? fixture.target : fixture.replacement;
      record.expectedTargetFound = Boolean(
        reopened.findByText(expected, { ignoreCase: false, ignoreWhitespace: false }),
      );
      const index = reopened.project().anchorIndex;
      record.targetAnchorStable = Boolean(index[target.id]);
      record.untouchedAnchorStable = Boolean(untouched && index[untouched.id]);
      record.reopenedRevisions = reopened
        .listRevisions()
        .map((r) => ({ id: r.id, author: r.author, type: r.type, text: r.text }));
      record.success = record.expectedTargetFound && (mode === 'noop' || record.staleRejected);
    } catch (error) {
      record.error = error instanceof Error ? error.message : String(error);
    } finally {
      reopened?.close();
      session?.close();
      record.durationMs = Number((performance.now() - start).toFixed(3));
      records.push(record);
    }
  }
}
const result = {
  schemaVersion: 1,
  engine: 'docxodus',
  packageVersion: '14.2.0',
  runtime: await getVersion(),
  node: process.version,
  persistentAnchors,
  wasmInitializationMs: Number(coldMs.toFixed(3)),
  fixtureCount: manifest.fixtures.length,
  operations: records.length,
  records,
};
writeFileSync(root + 'results/' + label + '-run.json', JSON.stringify(result, null, 2) + '\n');
console.log(
  JSON.stringify({
    fixtureCount: manifest.fixtures.length,
    operations: records.length,
    operationSuccess: records.filter((r) => r.success).length,
    errors: records
      .filter((r) => !r.success)
      .map((r) => ({ fixture: r.fixture, mode: r.mode, error: r.error })),
    wasmInitializationMs: result.wasmInitializationMs,
  }),
);
