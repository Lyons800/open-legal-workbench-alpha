import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import { LocalQuestion, readableSources } from '../../application/local-question.js';
import { LocalThreads } from '../../application/local-threads.js';
import { ApplicationError } from '../../application/workbench.js';
import { createModelReviewFixture } from '../../test-support/model-review.js';
import { commitAuthoredPdfFixture, pdfTestHash as hash } from '../../test-support/pdf-ingestion.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { assertApplicationRoleReady, prepareApplicationRole } from './application-role.js';
import { LocalThreadRepository, prepareLocalJournal } from './local-thread-repository.js';
import { migrate } from './migrate.js';
import { MixedDocumentReadRepository } from './mixed-document-read-repository.js';

test('private mixed history survives reopening, preserves exact page citations, rejects forks and hides the entire thread on uncited revocation', async () => {
  const url = process.env.LEGAL_TEST_DATABASE_URL;
  assert.ok(url, 'Use the isolated PostgreSQL controller');
  const admin = new pg.Pool({ connectionString: url });
  const databaseName = 'legal_journal_' + randomUUID().replaceAll('-', '');
  let created = false;
  let owner: pg.Pool | undefined;
  let app: pg.Pool | undefined;
  try {
    await assertIsolatedTestAdmin(admin);
    await admin.query('CREATE DATABASE ' + databaseName);
    created = true;
    const address = new URL(url);
    address.pathname = '/' + databaseName;
    const sql = new pg.Pool({ connectionString: address.toString() });
    owner = sql;
    await migrate(sql);
    await prepareApplicationRole(sql);
    await prepareLocalJournal(sql);
    await prepareLocalJournal(sql);
    address.username = 'legal_workbench_app';
    const application = new pg.Pool({ connectionString: address.toString(), max: 2 });
    app = application;
    await assertApplicationRoleReady(application);

    const { principal: actor, matter, sources } = await createModelReviewFixture(sql, application);
    const extra = sources[1];
    const pdf = await commitAuthoredPdfFixture(application, actor.id, matter.id);
    // Give the peer every source grant so only journal ownership can hide the conversation.
    const peer = randomUUID();
    await sql.query('INSERT INTO workbench.principals(id,firm_id,display_name) VALUES($1,$2,$3)', [
      peer,
      actor.firmId,
      'Owned peer',
    ]);
    await sql.query(
      'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
      [matter.id, peer, actor.firmId],
    );
    await sql.query(
      `INSERT INTO workbench.document_access(document_version_id,matter_id,firm_id,principal_id)
       SELECT document_version_id,matter_id,firm_id,$1 FROM workbench.document_access
       WHERE matter_id=$2 AND principal_id=$3 AND active`,
      [peer, matter.id, actor.id],
    );
    const reader = new MixedDocumentReadRepository(application);
    const scope = await reader.questionScope(actor.id, matter.id);
    assert.deepEqual(await reader.questionScope(peer, matter.id), scope);
    const documents = readableSources(scope.documents).map(
      (row) => row.original.documentVersion.id,
    );
    assert.equal(documents.length, 3);
    const threadId = randomUUID();
    const first = {
      schemaVersion: 2 as const,
      profile: 'mixed-docx-txt-pdf-v1' as const,
      processor: 'local-qwen-synthetic-v1' as const,
      question: 'Same clause?',
      threadId,
      turnId: threadId,
      parentId: null,
      documents,
    };
    const live = () => Promise.resolve(true);
    const signal = new AbortController().signal;
    let calls = 0;
    function open() {
      const store = new MixedDocumentReadRepository(application);
      return new LocalThreads(
        new LocalThreadRepository(store),
        new LocalQuestion(store, (question, passages) => {
          calls++;
          assert.ok(question.includes('Same clause?'));
          return Promise.resolve([
            { source: passages.findIndex((x) => x.includes('Same clause')) + 1 },
          ]);
        }),
      );
    }
    const saved = await open().ask(actor.id, matter.id, first, live, signal);
    const citation = saved.current?.turns[0]?.claims[0]?.citation;
    assert.ok(citation && citation.location.kind === 'pdf-page' && citation.location.page === 3);
    assert.equal(citation.documentVersionId, pdf.staging.documentVersionId);
    assert.equal(citation.startByte, pdf.result.pages[2]!.startByte);
    assert.equal(citation.quote, 'Same clause');
    assert.equal(citation.quoteSha256, hash(citation.quote));
    assert.deepEqual(await open().read(actor.id, matter.id, live), saved);
    assert.deepEqual(await open().ask(actor.id, matter.id, first, live, signal), saved);
    assert.equal(calls, 1);
    const privateRead = await open().read(peer, matter.id, live, threadId);
    assert.deepEqual(privateRead.threads, []);
    assert.equal(privateRead.current, null);
    await assert.rejects(
      open().read(actor.id, matter.id, () => Promise.resolve(false), threadId),
      /conversation/,
    );
    await assert.rejects(
      open().ask(actor.id, matter.id, { ...first, question: 'changed' }, live, signal),
      /conversation/,
    );
    const next = {
      ...first,
      parentId: threadId,
      turnId: randomUUID(),
      question: 'And that?',
    };
    const raced = await Promise.allSettled(
      [next, { ...next, turnId: randomUUID() }].map((q) =>
        open().ask(actor.id, matter.id, q, live, signal),
      ),
    );
    assert.equal(raced.filter((r) => r.status === 'fulfilled').length, 1);
    const rejected = raced.find((r) => r.status === 'rejected');
    assert.ok(
      rejected?.reason instanceof ApplicationError && rejected.reason.code === 'SOURCE_CHANGED',
    );
    const updated = await open().read(actor.id, matter.id, live, threadId);
    assert.equal(updated.current?.turns.length, 2);
    assert.deepEqual(updated.current?.turns[1]?.claims[0]?.citation, citation);
    await sql.query(
      'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
      [extra.documentVersionId, actor.id],
    );
    try {
      const hidden = await open().read(actor.id, matter.id, live, threadId);
      assert.deepEqual(hidden.threads, []);
      assert.equal(hidden.current, null);
      await assert.rejects(
        open().ask(
          actor.id,
          matter.id,
          {
            ...next,
            parentId: updated.current.turns[1].id,
            turnId: randomUUID(),
            documents: documents.filter((id) => id !== extra.documentVersionId),
          },
          live,
          signal,
        ),
        /conversation/,
      );
    } finally {
      await sql.query(
        'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
        [extra.documentVersionId, actor.id],
      );
    }
    assert.deepEqual(await open().read(actor.id, matter.id, live, threadId), updated);
  } finally {
    await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
  }
});
