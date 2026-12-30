import type { Pool, PoolClient } from 'pg';

export type ApplicationRoleReader = Pick<PoolClient, 'query'>;
export class ApplicationRoleRefused extends Error {}

const applicationRole = 'legal_workbench_app';
const writePolicy = [
  ...['source_search_projections', 'source_search_passages'].map((table) => ({
    table,
    insert: true,
    delete: true,
    update: [],
  })),
  ...[
    'document_upload_operations',
    'pdf_parser_configurations',
    'pdf_page_maps',
    'matter_retrieval_plans',
    'matter_conversation_plans',
    'matter_conversation_turns',
    'matter_conversation_operations',
    'matter_assistant_dispatches',
    'matter_assistant_uncertainties',
    'matter_assistant_budget_holds',
    'matter_assistant_receipts',
    'matter_assistant_results',
    'matter_assistant_operations',
    'matter_note_conversation_origins',
    'matter_note_sources',
    'matter_note_evidence',
    'matter_note_versions',
    'matter_note_operations',
    'table_assistance_dispatches',
    'table_assistance_uncertainties',
    'table_assistance_budget_holds',
    'table_assistance_receipts',
    'table_assistance_results',
    'table_assistance_operations',
    'table_assistance_saves',
    'table_assistance_saved_spans',
    'table_assistance_batches',
    'table_assistance_batch_items',
    'table_assistance_batch_operations',
  ].map((table) => ({ table, insert: true, delete: false, update: [] })),
  {
    table: 'matter_assistant_runs',
    insert: true,
    delete: false,
    update: ['active', 'phase', 'error_code', 'updated_at'],
  },
  {
    table: 'matter_conversations',
    insert: true,
    delete: false,
    update: ['revision', 'head_turn_id', 'updated_at'],
  },
  { table: 'matter_notes', insert: true, delete: false, update: ['latest_version', 'updated_at'] },
  {
    table: 'table_assistance_runs',
    insert: true,
    delete: false,
    update: ['active', 'phase', 'error_code', 'updated_at'],
  },
  ...[
    'firm_criteria_versions',
    'firm_criteria_publication_events',
    'firm_criteria_operations',
    'criteria_library_adoptions',
  ].map((table) => ({ table, insert: true, delete: false, update: [] })),
  { table: 'firm_criteria_items', insert: true, delete: false, update: ['revision', 'updated_at'] },
  { table: 'criteria_library_publishers', insert: false, delete: false, update: [] },
  { table: 'criteria_library_publisher_audit', insert: false, delete: false, update: [] },
  ...[
    'review_criteria_sets',
    'review_criteria_sources',
    'review_criteria_versions',
    'review_table_rows',
    'review_table_criteria',
    'review_table_cell_events',
    'review_table_operations',
  ].map((table) => ({ table, insert: true, delete: false, update: [] })),
  {
    table: 'review_tables',
    insert: true,
    delete: false,
    update: ['revision', 'updated_at', 'metadata'],
  },
  { table: 'review_table_cells', insert: true, delete: false, update: ['revision', 'metadata'] },
  {
    table: 'work_tasks',
    insert: true,
    delete: false,
    update: ['revision', 'updated_at', 'metadata'],
  },
  { table: 'work_task_events', insert: true, delete: false, update: [] },
  { table: 'work_task_operations', insert: true, delete: false, update: [] },
  { table: 'firms', insert: false, delete: false, update: [] },
  { table: 'principals', insert: false, delete: false, update: [] },
  { table: 'external_identities', insert: false, delete: false, update: [] },
  { table: 'identity_admin_audit', insert: false, delete: false, update: [] },
  { table: 'processing_policy_revisions', insert: false, delete: false, update: [] },
  { table: 'processing_profile_approvals', insert: false, delete: false, update: [] },
  { table: 'matter_processing_grants', insert: false, delete: false, update: [] },
  { table: 'source_processing_grants', insert: false, delete: false, update: [] },
  { table: 'processing_admin_audit', insert: false, delete: false, update: [] },
  {
    table: 'model_review_runs',
    insert: true,
    delete: false,
    update: ['active', 'error_code', 'updated_at', 'validation_fence'],
  },
  { table: 'model_invocations', insert: true, delete: false, update: ['snapshot', 'updated_at'] },
  { table: 'model_invocation_receipts', insert: true, delete: false, update: [] },
  { table: 'model_review_budget_guards', insert: true, delete: false, update: ['currency'] },
  { table: 'model_review_budget_reservations', insert: true, delete: false, update: [] },
  { table: 'assessment_contexts', insert: true, delete: false, update: [] },
  { table: 'assessment_results', insert: true, delete: false, update: [] },
  { table: 'assessment_result_spans', insert: true, delete: false, update: [] },
  { table: 'assessment_publications', insert: true, delete: false, update: [] },
  { table: 'assessment_promotions', insert: true, delete: false, update: [] },
  {
    table: 'candidate_preparations',
    insert: true,
    delete: false,
    update: ['error_code', 'updated_at'],
  },
  { table: 'candidate_produced', insert: true, delete: false, update: [] },
  { table: 'candidate_artifacts', insert: true, delete: false, update: [] },
  { table: 'candidate_comparisons', insert: true, delete: false, update: [] },
  { table: 'candidate_observations', insert: true, delete: false, update: [] },
  { table: 'schema_migrations', insert: false, delete: false, update: [] },
  { table: 'matters', insert: true, delete: false, update: [] },
  { table: 'matter_memberships', insert: true, delete: false, update: [] },
  { table: 'document_access', insert: true, delete: false, update: [] },
  { table: 'document_versions', insert: true, delete: false, update: [] },
  { table: 'extraction_versions', insert: true, delete: false, update: [] },
  { table: 'evidence_spans', insert: true, delete: false, update: [] },
  { table: 'outbox', insert: true, delete: false, update: [] },
  { table: 'extraction_fidelity_reviews', insert: true, delete: false, update: [] },
  { table: 'review_cases', insert: true, delete: false, update: ['revision', 'metadata'] },
  { table: 'review_inputs', insert: true, delete: false, update: [] },
  { table: 'review_findings', insert: true, delete: false, update: [] },
  { table: 'review_decisions', insert: true, delete: false, update: [] },
  ...[
    'edit_proposals',
    'edit_proposal_versions',
    'edit_proposal_decisions',
    'edit_proposal_operations',
  ].map((table) => ({ table, insert: true, delete: false, update: [] })),
  { table: 'oidc_transactions', insert: true, delete: true, update: [] },
  { table: 'authentication_sessions', insert: true, delete: true, update: ['idle_expires_at'] },
  { table: 'execution_runs', insert: true, delete: false, update: ['snapshot', 'revision'] },
  {
    table: 'ingestion_jobs',
    insert: true,
    delete: false,
    update: ['updated_at', 'available_at', 'error_code', 'pdf_error_code'],
  },
] as const;

/** Refuse drift rather than silently removing a customer's grants or ownership. */
export async function assertNoPrivilegeDrift(pool: ApplicationRoleReader): Promise<void> {
  const authority = await pool.query<{ unsafe: boolean }>(
    `SELECT
    EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member WHERE r.rolname = $1)
    OR EXISTS (SELECT 1 FROM pg_database d JOIN pg_roles r ON r.oid = d.datdba WHERE d.datname = current_database() AND r.rolname = $1)
    OR EXISTS (SELECT 1 FROM pg_namespace n JOIN pg_roles r ON r.oid = n.nspowner WHERE n.nspname = 'workbench' AND r.rolname = $1)
    OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_roles r ON r.oid = c.relowner WHERE n.nspname = 'workbench' AND r.rolname = $1)
    OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_roles r ON r.oid = p.proowner WHERE n.nspname = 'workbench' AND r.rolname = $1)
    OR has_schema_privilege($1, 'workbench', 'CREATE')
    OR has_database_privilege($1, current_database(), 'CREATE') AS unsafe`,
    [applicationRole],
  );
  if (authority.rows[0]?.unsafe)
    throw new ApplicationRoleRefused(
      'The application role has unexpected ownership or role membership.',
    );
  const processingAudit = await pool.query<{ unsafe: boolean }>(
    "SELECT has_any_column_privilege($1, 'workbench.processing_admin_audit', 'SELECT') OR has_any_column_privilege($1, 'workbench.identity_admin_audit', 'SELECT') OR has_any_column_privilege($1, 'workbench.criteria_library_publisher_audit', 'SELECT') AS unsafe",
    [applicationRole],
  );
  if (processingAudit.rows[0]?.unsafe)
    throw new ApplicationRoleRefused(
      'The application role has unexpected processing audit privileges.',
    );
  for (const policy of writePolicy) {
    const forbidden = ['TRUNCATE', 'TRIGGER', 'REFERENCES', ...(!policy.delete ? ['DELETE'] : [])];
    const result = await pool.query<{ unsafe: boolean }>(
      `SELECT
      EXISTS (SELECT 1 FROM unnest($3::text[]) privilege WHERE has_table_privilege($1, $2, privilege))
      OR ($5::boolean AND has_any_column_privilege($1, $2, 'INSERT'))
      OR has_any_column_privilege($1, $2, 'REFERENCES')
      OR CASE WHEN current_setting('server_version_num')::integer >= 170000
        THEN has_table_privilege($1, $2, 'MAINTAIN') ELSE false END
      OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = $2::regclass AND a.attnum > 0 AND NOT a.attisdropped
        AND NOT (a.attname = ANY($4::text[])) AND has_column_privilege($1, a.attrelid, a.attnum, 'UPDATE')) AS unsafe`,
      [applicationRole, `workbench.${policy.table}`, forbidden, policy.update, !policy.insert],
    );
    if (result.rows[0]?.unsafe)
      throw new ApplicationRoleRefused(
        'The application role has unexpected workbench mutation privileges.',
      );
  }
}

/** Read-only inspection; never provisions, grants, resets privileges or changes role. */
export async function assertApplicationRoleSession(reader: ApplicationRoleReader): Promise<void> {
  const role = await reader.query<{ safe: boolean }>(`
    SELECT current_user = 'legal_workbench_app' AND session_user = 'legal_workbench_app'
      AND rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AS safe
    FROM pg_roles WHERE rolname = current_user`);
  if (role.rows[0]?.safe !== true) throw new ApplicationRoleRefused('Unsafe application role.');
}

/** Verify current runtime authority and the complete owned required/forbidden privilege policy. */
export async function assertApplicationRoleReady(reader: ApplicationRoleReader): Promise<void> {
  await assertApplicationRoleSession(reader);
  await assertNoPrivilegeDrift(reader);
  const readable = writePolicy.filter(
    (policy) =>
      ![
        'identity_admin_audit',
        'processing_admin_audit',
        'criteria_library_publisher_audit',
      ].includes(policy.table),
  );
  for (const policy of readable) {
    const required = [
      'SELECT',
      ...(policy.insert ? ['INSERT'] : []),
      ...(policy.delete ? ['DELETE'] : []),
    ];
    const result = await reader.query<{ safe: boolean }>(
      `SELECT
      NOT EXISTS (SELECT 1 FROM unnest($2::text[]) privilege
        WHERE NOT has_table_privilege(current_user, $1, privilege))
      AND NOT EXISTS (SELECT 1 FROM unnest($3::text[]) column_name
        WHERE NOT has_column_privilege(current_user, $1, column_name, 'UPDATE')) AS safe`,
      [`workbench.${policy.table}`, required, policy.update],
    );
    if (result.rows[0]?.safe !== true)
      throw new ApplicationRoleRefused('Required application privileges unavailable.');
  }
  const functions = await reader.query<{ safe: boolean }>(
    `SELECT
    has_schema_privilege(current_user, 'workbench', 'USAGE') AND
    NOT EXISTS (SELECT 1 FROM unnest($1::text[]) signature
      WHERE NOT has_function_privilege(current_user, signature, 'EXECUTE')) AS safe`,
    [
      [
        'workbench.lock_external_identity(text,text)',
        'workbench.lock_processing_policy(uuid)',
        'workbench.lock_active_principal(uuid)',
        'workbench.lock_authorized_matter(uuid,uuid)',
        'workbench.lock_authorized_document(uuid,uuid,uuid)',
        'workbench.lock_criteria_library_publisher(uuid)',
      ],
    ],
  );
  if (functions.rows[0]?.safe !== true)
    throw new ApplicationRoleRefused('Required application helpers unavailable.');
}

/** Explicit operator setup; application startup never grants privileges. */
export async function prepareApplicationRole(pool: Pool): Promise<void> {
  const role = await pool.query<{
    rolsuper: boolean;
    rolcreatedb: boolean;
    rolcreaterole: boolean;
    rolbypassrls: boolean;
    rolcanlogin: boolean;
    rolreplication: boolean;
  }>(
    "SELECT rolsuper, rolcreatedb, rolcreaterole, rolbypassrls, rolcanlogin, rolreplication FROM pg_roles WHERE rolname = 'legal_workbench_app'",
  );
  if (role.rowCount === 0)
    await pool.query(
      'CREATE ROLE legal_workbench_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS',
    );
  else if (
    role.rows.some(
      (row) =>
        row.rolsuper ||
        row.rolcreatedb ||
        row.rolcreaterole ||
        row.rolbypassrls ||
        !row.rolcanlogin ||
        row.rolreplication,
    )
  )
    throw new Error('The application role has unexpected privileges.');
  await assertNoPrivilegeDrift(pool);
  await pool.query(`
      GRANT USAGE ON SCHEMA workbench TO legal_workbench_app;
      GRANT SELECT,INSERT ON workbench.document_upload_operations TO legal_workbench_app;
      GRANT SELECT,INSERT ON workbench.pdf_parser_configurations,workbench.pdf_page_maps TO legal_workbench_app;
      GRANT SELECT,INSERT ON workbench.matter_retrieval_plans TO legal_workbench_app;
      GRANT SELECT,INSERT ON workbench.matter_conversations,workbench.matter_conversation_plans,workbench.matter_conversation_turns,workbench.matter_conversation_operations TO legal_workbench_app;
      GRANT UPDATE(revision,head_turn_id,updated_at) ON workbench.matter_conversations TO legal_workbench_app;
      GRANT SELECT ON workbench.criteria_library_publishers TO legal_workbench_app;
      GRANT SELECT,INSERT ON workbench.firm_criteria_items,workbench.firm_criteria_versions,workbench.firm_criteria_publication_events,workbench.firm_criteria_operations,workbench.criteria_library_adoptions TO legal_workbench_app;
      GRANT UPDATE(revision,updated_at) ON workbench.firm_criteria_items TO legal_workbench_app;
      GRANT EXECUTE ON FUNCTION workbench.lock_criteria_library_publisher(uuid) TO legal_workbench_app;
      GRANT SELECT,INSERT ON workbench.matter_assistant_runs,workbench.matter_assistant_dispatches,workbench.matter_assistant_uncertainties,workbench.matter_assistant_budget_holds,workbench.matter_assistant_receipts,workbench.matter_assistant_results,workbench.matter_assistant_operations,workbench.matter_notes,workbench.matter_note_sources,workbench.matter_note_versions,workbench.matter_note_operations,workbench.matter_note_evidence,workbench.matter_note_conversation_origins TO legal_workbench_app;
      GRANT UPDATE(active,phase,error_code,updated_at) ON workbench.matter_assistant_runs TO legal_workbench_app;
      GRANT UPDATE(latest_version,updated_at) ON workbench.matter_notes TO legal_workbench_app;
      GRANT SELECT,INSERT ON workbench.table_assistance_runs,workbench.table_assistance_dispatches,workbench.table_assistance_uncertainties,workbench.table_assistance_budget_holds,workbench.table_assistance_receipts,workbench.table_assistance_results,workbench.table_assistance_operations,workbench.table_assistance_saves,workbench.table_assistance_saved_spans,workbench.table_assistance_batches,workbench.table_assistance_batch_items,workbench.table_assistance_batch_operations TO legal_workbench_app;
      GRANT UPDATE(active,phase,error_code,updated_at) ON workbench.table_assistance_runs TO legal_workbench_app;
      GRANT SELECT,INSERT,DELETE ON workbench.source_search_projections,workbench.source_search_passages TO legal_workbench_app;
      GRANT SELECT ON workbench.schema_migrations TO legal_workbench_app;
      GRANT SELECT, INSERT ON workbench.review_criteria_sets,workbench.review_criteria_sources,workbench.review_criteria_versions,
        workbench.review_tables,workbench.review_table_rows,workbench.review_table_criteria,workbench.review_table_cells,workbench.review_table_cell_events,workbench.review_table_operations TO legal_workbench_app;
      GRANT UPDATE(revision,updated_at,metadata) ON workbench.review_tables TO legal_workbench_app;
      GRANT UPDATE(revision,metadata) ON workbench.review_table_cells TO legal_workbench_app;
      GRANT SELECT, INSERT ON workbench.work_tasks, workbench.work_task_events, workbench.work_task_operations TO legal_workbench_app;
      GRANT UPDATE (revision, updated_at, metadata) ON workbench.work_tasks TO legal_workbench_app;
      GRANT SELECT ON workbench.firms, workbench.principals, workbench.matters,
        workbench.matter_memberships, workbench.document_versions, workbench.extraction_versions,
        workbench.document_access, workbench.evidence_spans, workbench.execution_runs, workbench.outbox
        TO legal_workbench_app;
      GRANT INSERT ON workbench.matters, workbench.matter_memberships, workbench.document_versions,
        workbench.extraction_versions, workbench.document_access, workbench.evidence_spans,
        workbench.execution_runs, workbench.outbox TO legal_workbench_app;
      GRANT UPDATE (snapshot, revision) ON workbench.execution_runs TO legal_workbench_app;
      GRANT SELECT ON workbench.external_identities, workbench.authentication_sessions, workbench.oidc_transactions TO legal_workbench_app;
      GRANT INSERT ON workbench.authentication_sessions, workbench.oidc_transactions TO legal_workbench_app;
      GRANT DELETE ON workbench.authentication_sessions, workbench.oidc_transactions TO legal_workbench_app;
      GRANT UPDATE (idle_expires_at) ON workbench.authentication_sessions TO legal_workbench_app;
      GRANT SELECT, INSERT ON workbench.ingestion_jobs TO legal_workbench_app;
      GRANT UPDATE (updated_at, available_at, error_code, pdf_error_code) ON workbench.ingestion_jobs TO legal_workbench_app;
      GRANT SELECT, INSERT ON workbench.extraction_fidelity_reviews TO legal_workbench_app;
      GRANT SELECT, INSERT ON workbench.review_cases, workbench.review_inputs, workbench.review_findings, workbench.review_decisions TO legal_workbench_app;
      GRANT SELECT ON workbench.processing_policy_revisions, workbench.processing_profile_approvals,
        workbench.matter_processing_grants, workbench.source_processing_grants TO legal_workbench_app;
      GRANT SELECT, INSERT ON workbench.model_review_runs, workbench.model_invocations,
        workbench.model_invocation_receipts, workbench.model_review_budget_guards,
        workbench.model_review_budget_reservations TO legal_workbench_app;
      GRANT UPDATE (active, error_code, updated_at) ON workbench.model_review_runs TO legal_workbench_app;
      GRANT UPDATE (validation_fence) ON workbench.model_review_runs TO legal_workbench_app;
      GRANT UPDATE (snapshot, updated_at) ON workbench.model_invocations TO legal_workbench_app;
      GRANT UPDATE (currency) ON workbench.model_review_budget_guards TO legal_workbench_app;
      GRANT SELECT, INSERT ON workbench.assessment_contexts, workbench.assessment_results,
        workbench.assessment_result_spans, workbench.assessment_publications,
        workbench.assessment_promotions TO legal_workbench_app;
      GRANT SELECT, INSERT ON workbench.edit_proposals, workbench.edit_proposal_versions, workbench.edit_proposal_decisions, workbench.edit_proposal_operations TO legal_workbench_app;
      GRANT SELECT, INSERT ON workbench.candidate_preparations, workbench.candidate_produced, workbench.candidate_artifacts, workbench.candidate_comparisons, workbench.candidate_observations TO legal_workbench_app;
      GRANT UPDATE (error_code, updated_at) ON workbench.candidate_preparations TO legal_workbench_app;
      GRANT UPDATE (revision, metadata) ON workbench.review_cases TO legal_workbench_app;
      GRANT EXECUTE ON FUNCTION workbench.lock_external_identity(text, text) TO legal_workbench_app;
      GRANT EXECUTE ON FUNCTION workbench.lock_processing_policy(uuid) TO legal_workbench_app;
      GRANT EXECUTE ON FUNCTION workbench.lock_active_principal(uuid),
        workbench.lock_authorized_matter(uuid, uuid),
        workbench.lock_authorized_document(uuid, uuid, uuid) TO legal_workbench_app;
    `);
}
