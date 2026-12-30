import { pdfReaderMigration } from './migrations/0027-pdf-reader.js';
import { documentUploadOperationMigration } from './migrations/0026-document-upload-operations.js';
import { pdfIntakeProfileMigration } from './migrations/0025-pdf-intake-profile.js';
import { pdfPageEvidenceMigration } from './migrations/0024-pdf-page-evidence.js';
import { matterConversationNoteMigration } from './migrations/0023-matter-conversation-notes.js';
import { matterConversationMigration } from './migrations/0022-matter-conversations.js';
import { matterNoteEvidenceMigration } from './migrations/0020-matter-note-evidence.js';
import { matterRetrievalMigration } from './migrations/0021-matter-retrieval.js';
import { sourceSearchMigration } from './migrations/0019-source-search.js';
import { matterAssistantMigration } from './migrations/0018-matter-assistant.js';
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { workspaceMigration } from './migrations/0001-workspace.js';

import { identityMigration } from './migrations/0002-identity.js';
import { ingestionMigration } from './migrations/0003-ingestions.js';
import { reviewMigration } from './migrations/0004-reviews.js';
import { processingMigration } from './migrations/0005-processing.js';
import { modelReviewMigration } from './migrations/0006-model-review.js';
import { assessmentMigration } from './migrations/0007-assessments.js';
import { extractionFidelityMigration } from './migrations/0008-extraction-fidelity.js';
import { editProposalMigration } from './migrations/0009-edit-proposals.js';
import { candidateMigration } from './migrations/0010-candidates.js';
import { candidateComparisonMigration } from './migrations/0011-candidate-comparisons.js';
import { taskMigration } from './migrations/0012-tasks.js';
import { reviewTableMigration } from './migrations/0013-review-tables.js';
import { firmCriteriaMigration } from './migrations/0014-firm-criteria.js';
import { tableAssistanceMigration } from './migrations/0015-table-assistance.js';
import { tableAssistanceSaveMigration } from './migrations/0016-table-assistance-saves.js';
import { tableAssistanceBatchMigration } from './migrations/0017-table-assistance-batches.js';

const migrations = [
  { version: 1, name: 'workspace', sql: workspaceMigration },
  { version: 2, name: 'identity', sql: identityMigration },
  { version: 3, name: 'ingestions', sql: ingestionMigration },
  { version: 4, name: 'reviews', sql: reviewMigration },
  { version: 5, name: 'processing', sql: processingMigration },
  { version: 6, name: 'model-review', sql: modelReviewMigration },
  { version: 7, name: 'assessments', sql: assessmentMigration },
  { version: 8, name: 'extraction-fidelity', sql: extractionFidelityMigration },
  { version: 9, name: 'edit-proposals', sql: editProposalMigration },
  { version: 10, name: 'candidates', sql: candidateMigration },
  { version: 11, name: 'candidate-comparisons', sql: candidateComparisonMigration },
  { version: 12, name: 'tasks', sql: taskMigration },
  { version: 13, name: 'review-tables', sql: reviewTableMigration },
  { version: 14, name: 'firm-criteria', sql: firmCriteriaMigration },
  { version: 15, name: 'table-assistance', sql: tableAssistanceMigration },
  { version: 16, name: 'table-assistance-saves', sql: tableAssistanceSaveMigration },
  { version: 17, name: 'table-assistance-batches', sql: tableAssistanceBatchMigration },
  { version: 18, name: 'matter-assistant', sql: matterAssistantMigration },
  { version: 19, name: 'source-search', sql: sourceSearchMigration },
  { version: 20, name: 'matter-note-evidence', sql: matterNoteEvidenceMigration },
  { version: 21, name: 'matter-retrieval', sql: matterRetrievalMigration },
  { version: 22, name: 'matter-conversations', sql: matterConversationMigration },
  { version: 23, name: 'matter-conversation-notes', sql: matterConversationNoteMigration },
  { version: 24, name: 'pdf-page-evidence', sql: pdfPageEvidenceMigration },
  { version: 25, name: 'pdf-intake-profile', sql: pdfIntakeProfileMigration },
  { version: 26, name: 'document-upload-operations', sql: documentUploadOperationMigration },
  { version: 27, name: 'pdf-reader', sql: pdfReaderMigration },
] as const;

/** Complete ordered wire-safe identities; migration SQL remains owned and unchanged. */
export const MIGRATION_MANIFEST = Object.freeze(
  migrations.map(({ version, name, sql }) =>
    Object.freeze({ version, name, sha256: createHash('sha256').update(sql).digest('hex') }),
  ),
);

/** Latest owned migration, shared by adapters that verify the installed schema. */
export const CURRENT_SCHEMA_VERSION = migrations[migrations.length - 1]!.version;

/** Explicit operator entry point. Startup never migrates or seeds implicitly. */
export async function migrate(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(472031, 1)');
    await client.query('CREATE SCHEMA IF NOT EXISTS workbench');
    await client.query(`CREATE TABLE IF NOT EXISTS workbench.schema_migrations (
      version integer PRIMARY KEY, name text NOT NULL, sha256 text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
    )`);
    const applied = await client.query<{ version: number; name: string; sha256: string }>(
      'SELECT version, name, sha256 FROM workbench.schema_migrations ORDER BY version',
    );
    for (const [index, row] of applied.rows.entries()) {
      const migration = migrations.find((item) => item.version === row.version);
      if (
        !migration ||
        migration.version !== migrations[index]?.version ||
        migration.name !== row.name ||
        createHash('sha256').update(migration.sql).digest('hex') !== row.sha256
      ) {
        throw new Error('Database migration history does not match this server');
      }
    }
    for (const migration of migrations) {
      if (applied.rows.some((row) => row.version === migration.version)) continue;
      await client.query(migration.sql);
      await client.query(
        'INSERT INTO workbench.schema_migrations(version, name, sha256) VALUES ($1, $2, $3)',
        [
          migration.version,
          migration.name,
          createHash('sha256').update(migration.sql).digest('hex'),
        ],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
