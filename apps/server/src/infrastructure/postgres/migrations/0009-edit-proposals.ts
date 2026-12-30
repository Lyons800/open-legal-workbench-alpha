/** Additive extraction-bound proposals; no existing review wire or immutable finding changes. */
export const editProposalMigration = `
CREATE TABLE workbench.edit_proposals (
  id uuid PRIMARY KEY, review_id uuid NOT NULL, finding_id uuid NOT NULL, span_id uuid NOT NULL,
  input_set_sha256 text NOT NULL, review_revision bigint NOT NULL CHECK (review_revision BETWEEN 1 AND 9007199254740991),
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata)='object'),
  UNIQUE(id,review_id,input_set_sha256), UNIQUE(review_id,review_revision),
  FOREIGN KEY(review_id,input_set_sha256) REFERENCES workbench.review_cases(id,input_set_sha256),
  FOREIGN KEY(finding_id,review_id) REFERENCES workbench.review_findings(id,review_id),
  FOREIGN KEY(span_id) REFERENCES workbench.evidence_spans(id),
  CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
  CHECK ((metadata->>'reviewId')::uuid IS NOT DISTINCT FROM review_id),
  CHECK ((metadata->>'findingId')::uuid IS NOT DISTINCT FROM finding_id),
  CHECK ((metadata->'target'->>'id')::uuid IS NOT DISTINCT FROM span_id),
  CHECK (metadata->>'inputSetSha256' IS NOT DISTINCT FROM input_set_sha256),
  CHECK ((metadata->>'reviewRevision')::bigint IS NOT DISTINCT FROM review_revision)
);
CREATE TABLE workbench.edit_proposal_versions (
  id uuid PRIMARY KEY, proposal_id uuid NOT NULL, review_id uuid NOT NULL, input_set_sha256 text NOT NULL,
  content_version integer NOT NULL CHECK(content_version BETWEEN 1 AND 500),
  review_revision bigint NOT NULL CHECK(review_revision BETWEEN 1 AND 9007199254740991),
  metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
  UNIQUE(proposal_id,content_version), UNIQUE(proposal_id,review_id,input_set_sha256,content_version), UNIQUE(review_id,review_revision),
  FOREIGN KEY(proposal_id,review_id,input_set_sha256) REFERENCES workbench.edit_proposals(id,review_id,input_set_sha256),
  CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
  CHECK ((metadata->>'proposalId')::uuid IS NOT DISTINCT FROM proposal_id),
  CHECK ((metadata->>'reviewId')::uuid IS NOT DISTINCT FROM review_id),
  CHECK (metadata->>'inputSetSha256' IS NOT DISTINCT FROM input_set_sha256),
  CHECK ((metadata->>'contentVersion')::integer IS NOT DISTINCT FROM content_version),
  CHECK ((metadata->>'reviewRevision')::bigint IS NOT DISTINCT FROM review_revision)
);
CREATE TABLE workbench.edit_proposal_decisions (
  id uuid PRIMARY KEY, proposal_id uuid NOT NULL, review_id uuid NOT NULL, input_set_sha256 text NOT NULL,
  content_version integer NOT NULL, review_revision bigint NOT NULL CHECK(review_revision BETWEEN 1 AND 9007199254740991),
  metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'), UNIQUE(review_id,review_revision),
  FOREIGN KEY(proposal_id,review_id,input_set_sha256,content_version) REFERENCES workbench.edit_proposal_versions(proposal_id,review_id,input_set_sha256,content_version),
  CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
  CHECK ((metadata->>'proposalId')::uuid IS NOT DISTINCT FROM proposal_id),
  CHECK ((metadata->>'reviewId')::uuid IS NOT DISTINCT FROM review_id),
  CHECK (metadata->>'inputSetSha256' IS NOT DISTINCT FROM input_set_sha256),
  CHECK ((metadata->>'proposalContentVersion')::integer IS NOT DISTINCT FROM content_version),
  CHECK ((metadata->>'reviewRevision')::bigint IS NOT DISTINCT FROM review_revision)
);
CREATE TABLE workbench.edit_proposal_operations (
  principal_id uuid NOT NULL REFERENCES workbench.principals(id), operation_id uuid NOT NULL,
  review_id uuid NOT NULL REFERENCES workbench.review_cases(id), request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
  receipt jsonb NOT NULL CHECK(jsonb_typeof(receipt)='object'), PRIMARY KEY(review_id,principal_id,operation_id),
  CHECK ((receipt->>'operationId')::uuid IS NOT DISTINCT FROM operation_id)
);
CREATE INDEX edit_proposals_case ON workbench.edit_proposals(review_id,review_revision);
CREATE INDEX edit_proposal_versions_case ON workbench.edit_proposal_versions(review_id,review_revision);
CREATE INDEX edit_proposal_decisions_case ON workbench.edit_proposal_decisions(review_id,review_revision);
CREATE TRIGGER immutable_edit_proposal BEFORE UPDATE OR DELETE ON workbench.edit_proposals FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_edit_proposal_version BEFORE UPDATE OR DELETE ON workbench.edit_proposal_versions FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_edit_proposal_decision BEFORE UPDATE OR DELETE ON workbench.edit_proposal_decisions FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_edit_proposal_operation BEFORE UPDATE OR DELETE ON workbench.edit_proposal_operations FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE FUNCTION workbench.check_edit_proposal_target() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE evidence jsonb; finding jsonb;
BEGIN
  SELECT metadata INTO evidence FROM workbench.evidence_spans WHERE id=NEW.span_id;
  SELECT metadata INTO finding FROM workbench.review_findings WHERE id=NEW.finding_id AND review_id=NEW.review_id;
  IF evidence IS DISTINCT FROM NEW.metadata->'target'
    OR NOT (finding->'spanIds' @> jsonb_build_array(NEW.span_id::text))
    OR (NEW.metadata->>'findingContentVersion')::integer IS DISTINCT FROM 1
    OR NOT EXISTS (SELECT 1 FROM workbench.review_inputs i WHERE i.review_id=NEW.review_id
      AND i.document_version_id=(evidence->>'documentVersionId')::uuid
      AND i.extraction_version_id=(evidence->>'extractionVersionId')::uuid
      AND i.document_content_sha256=evidence->>'documentContentSha256'
      AND i.extraction_text_sha256=evidence->>'extractionTextSha256') THEN
    RAISE EXCEPTION 'Invalid exact proposal target' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER exact_edit_proposal_target BEFORE INSERT ON workbench.edit_proposals FOR EACH ROW EXECUTE FUNCTION workbench.check_edit_proposal_target();
CREATE FUNCTION workbench.check_edit_proposal_version_set() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; total integer; highest integer;
BEGIN
  IF TG_TABLE_NAME='edit_proposals' THEN target:=NEW.id; ELSE target:=NEW.proposal_id; END IF;
  SELECT count(*),max(content_version) INTO total,highest FROM workbench.edit_proposal_versions WHERE proposal_id=target;
  IF total < 1 OR total <> highest THEN RAISE EXCEPTION 'Incomplete proposal version set' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER complete_edit_proposal AFTER INSERT ON workbench.edit_proposals DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.check_edit_proposal_version_set();
CREATE CONSTRAINT TRIGGER complete_edit_proposal_version AFTER INSERT ON workbench.edit_proposal_versions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.check_edit_proposal_version_set();
`;
