import type { Pool, PoolClient } from 'pg';
import { parseContract } from '@open-legal-workbench/contracts';
import {
  sourceBindings,
  type LocalInput,
  type LocalTurn,
} from '../../application/local-question.js';
import { staleThread, type LocalJournal } from '../../application/local-threads.js';
import type { MixedDocumentReadRepository } from './mixed-document-read-repository.js';

// Provisioned exclusively by explicit developer setup. Never create tables in HTTP startup,
// or add synthetic inference history to the manual profile or its production recovery format.
export async function prepareLocalJournal(owner: Pool) {
  await owner.query(`
    CREATE SCHEMA IF NOT EXISTS legal_preview;
    CREATE TABLE IF NOT EXISTS legal_preview.mixed_turns_v1 (
      creator uuid NOT NULL, matter uuid NOT NULL, thread uuid NOT NULL,
      ordinal smallint NOT NULL CHECK (ordinal BETWEEN 1 AND 8),
      id uuid NOT NULL, bindings text[] NOT NULL CHECK (cardinality(bindings) BETWEEN 1 AND 64),
      recorded timestamptz NOT NULL DEFAULT clock_timestamp(), payload jsonb NOT NULL,
      PRIMARY KEY (creator,matter,thread,ordinal), UNIQUE(creator,matter,id)
    );
    REVOKE ALL ON SCHEMA legal_preview FROM PUBLIC;
    GRANT USAGE ON SCHEMA legal_preview TO legal_workbench_app;
    GRANT SELECT, INSERT ON legal_preview.mixed_turns_v1 TO legal_workbench_app;
  `);
}

async function load(
  c: PoolClient,
  actor: string,
  matter: string,
  bindings: string[],
  thread?: string,
) {
  // Apply the full source union before selecting even a title. No access to a prefix
  // when a later turn used a newly restricted or superseded extraction.
  const list = await c.query<{ id: string; title: string; updatedAt: Date }>(
    `
    WITH visible AS (
      SELECT thread,max(recorded) AS latest FROM legal_preview.mixed_turns_v1
      WHERE creator=$1 AND matter=$2 GROUP BY thread
      HAVING bool_and(bindings <@ $3::text[])
      ORDER BY (thread=$4::uuid) DESC, latest DESC,thread LIMIT 100
    )
    SELECT v.thread AS id, t.payload->>'question' AS title,v.latest AS "updatedAt"
    FROM visible v JOIN legal_preview.mixed_turns_v1 t ON t.thread=v.thread
    AND t.creator=$1 AND t.matter=$2 AND t.ordinal=1
    ORDER BY v.latest DESC,v.thread`,
    [actor, matter, bindings, thread ?? null],
  );
  const threads = list.rows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() }));
  const id = thread ?? threads[0]?.id;
  let current = null;
  if (id && threads.some((t) => t.id === id)) {
    const result = await c.query<{ payload: LocalTurn; allowed: boolean }>(
      `
      SELECT payload,bindings <@ $4::text[] AS allowed FROM legal_preview.mixed_turns_v1
      WHERE creator=$1 AND matter=$2 AND thread=$3 ORDER BY ordinal`,
      [actor, matter, id, bindings],
    );
    if (result.rows.some((t) => !t.allowed)) staleThread();
    current = { id, turns: result.rows.map((r) => r.payload) };
  }
  return parseContract('local-history-v2', {
    schemaVersion: 2,
    profile: 'mixed-docx-txt-pdf-v1',
    matterId: matter,
    threads,
    current,
  });
}

export class LocalThreadRepository implements LocalJournal {
  constructor(private readonly reader: MixedDocumentReadRepository) {}
  history(actor: string, matter: string, thread?: string, expected?: string[]) {
    return this.reader.withQuestionScope(actor, matter, async (c, page) => {
      if (page.nextCursor) staleThread();
      const bindings = sourceBindings(page.documents);
      if (expected && JSON.stringify(bindings) !== JSON.stringify(expected)) staleThread();
      return load(c, actor, matter, bindings, thread);
    });
  }
  append(actor: string, matter: string, input: LocalInput, turn: LocalTurn, bindings: string[]) {
    return this.reader.withQuestionScope(actor, matter, async (c, page) => {
      if (
        page.nextCursor ||
        JSON.stringify(sourceBindings(page.documents)) !== JSON.stringify(bindings)
      )
        staleThread();
      const { current } = await load(c, actor, matter, bindings, input.threadId);
      const turns = current?.turns ?? [];
      if ((turns.at(-1)?.id ?? null) !== input.parentId || turns.length >= 8) staleThread();
      const inserted = await c.query(
        `
        INSERT INTO legal_preview.mixed_turns_v1(creator,matter,thread,ordinal,id,bindings,payload)
        VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
        [actor, matter, input.threadId, turns.length + 1, turn.id, bindings, JSON.stringify(turn)],
      );
      if (inserted.rowCount !== 1) staleThread();
      const result = await load(c, actor, matter, bindings, input.threadId);
      if (result.current?.turns.at(-1)?.id !== turn.id) staleThread();
      return result;
    });
  }
}
