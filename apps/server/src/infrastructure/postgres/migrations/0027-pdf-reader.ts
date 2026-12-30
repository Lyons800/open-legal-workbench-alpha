/** Retain historical extraction identities without rewriting stored configurations or maps. */
export const pdfReaderMigration = `
DO $$
DECLARE
  profile_check name;
  version_check name;
BEGIN
  -- Migration 24 used anonymous CHECK constraints. Resolve exactly one of each by its expression.
  SELECT conname INTO STRICT profile_check FROM pg_catalog.pg_constraint
  WHERE conrelid = 'workbench.pdf_parser_configurations'::regclass AND contype = 'c'
    AND pg_catalog.pg_get_expr(conbin, conrelid) LIKE '%profileId%pypdf-6.21.4-strict-plain-structure-v2%';
  SELECT conname INTO STRICT version_check FROM pg_catalog.pg_constraint
  WHERE conrelid = 'workbench.pdf_parser_configurations'::regclass AND contype = 'c'
    AND pg_catalog.pg_get_expr(conbin, conrelid) LIKE '%extractorVersion%6.21.4%';
  EXECUTE format('ALTER TABLE workbench.pdf_parser_configurations DROP CONSTRAINT %I, DROP CONSTRAINT %I',
                 profile_check, version_check);
END $$;

ALTER TABLE workbench.pdf_parser_configurations ADD CONSTRAINT pdf_reader_profile_version CHECK (
  (metadata->>'profileId' IS NOT DISTINCT FROM 'pypdf-6.21.4-strict-plain-structure-v2'
   AND metadata->>'extractorVersion' IS NOT DISTINCT FROM '6.21.4')
  OR (metadata->>'profileId' IS NOT DISTINCT FROM 'pypdf-7.4.2-strict-plain-structure-v2'
      AND metadata->>'extractorVersion' IS NOT DISTINCT FROM '7.4.2')
);
`;
