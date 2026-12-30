/** Disposable projections only. Originals, extractions and saved evidence remain authoritative. */
export const sourceSearchMigration = `
CREATE TABLE workbench.source_search_projections (
 document_version_id uuid PRIMARY KEY REFERENCES workbench.document_versions(id),
 extraction_version_id uuid NOT NULL,
 profile text COLLATE "C" NOT NULL CHECK(profile='pg-simple-words-v1'),
 document_sha256 text NOT NULL CHECK(document_sha256 ~ '^[a-f0-9]{64}$'),
 extraction_sha256 text NOT NULL CHECK(extraction_sha256 ~ '^[a-f0-9]{64}$'),
 state text NOT NULL CHECK(state IN ('ready','failed')),
 error_code text CHECK(error_code IN ('SOURCE_TOO_LARGE','TOKEN_TOO_LARGE','INVALID_TEXT','INVALID_IDENTITY')),
 passage_count integer NOT NULL CHECK(passage_count BETWEEN 0 AND 20000),
 indexed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((state='ready' AND error_code IS NULL) OR (state='failed' AND error_code IS NOT NULL AND passage_count=0)),
 UNIQUE(document_version_id,extraction_version_id),
 FOREIGN KEY(extraction_version_id,document_version_id) REFERENCES workbench.extraction_versions(id,document_version_id)
);
CREATE TABLE workbench.source_search_passages (
 document_version_id uuid NOT NULL,
 extraction_version_id uuid NOT NULL,
 start_byte integer NOT NULL CHECK(start_byte>=0),
 end_byte integer NOT NULL CHECK(end_byte>start_byte AND end_byte-start_byte<=4096),
 quote text NOT NULL CHECK(octet_length(quote)=end_byte-start_byte),
 quote_sha256 text NOT NULL CHECK(quote_sha256=encode(sha256(convert_to(quote,'UTF8')),'hex')),
 terms tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig,translate(quote,chr(65279),' '))) STORED,
 PRIMARY KEY(document_version_id,start_byte),
 FOREIGN KEY(document_version_id,extraction_version_id) REFERENCES workbench.source_search_projections(document_version_id,extraction_version_id) ON DELETE CASCADE
);
CREATE INDEX source_search_passage_terms ON workbench.source_search_passages USING gin(terms);
`;
