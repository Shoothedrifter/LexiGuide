-- Receipts contain no invitation, downloaded file, error message or learner text.
CREATE TABLE IF NOT EXISTS data_requests (
  id TEXT PRIMARY KEY, requester_id TEXT NOT NULL, request_id TEXT NOT NULL,
  learner_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('export', 'erase')),
  status TEXT NOT NULL CHECK(status IN ('pending', 'running', 'done', 'failed')),
  created_ms BIGINT NOT NULL, updated_ms BIGINT NOT NULL,
  UNIQUE(requester_id, request_id)
);
CREATE INDEX IF NOT EXISTS requests_by_learner ON data_requests(learner_id, kind);

-- Deliberately independent of user and receipt lifetimes. IDs are never recycled.
CREATE TABLE IF NOT EXISTS erasure_ledger (
  learner_id TEXT PRIMARY KEY NOT NULL, requested_ms BIGINT NOT NULL,
  backup_expires_ms BIGINT NOT NULL CHECK(backup_expires_ms >= requested_ms)
);
CREATE FUNCTION protect_erasure_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'erasure is permanent' USING ERRCODE = '23514';
END;
$$;
-- The primary key prevents replacement by INSERT. An UPSERT also runs this trigger.
CREATE TRIGGER prevent_erasure_undo BEFORE DELETE OR UPDATE OR TRUNCATE ON erasure_ledger
    FOR EACH STATEMENT EXECUTE FUNCTION protect_erasure_ledger();

-- The digest is registered in the live authority, never trusted from the snapshot.
CREATE TABLE IF NOT EXISTS pilot_backups (
  digest TEXT PRIMARY KEY, created_ms BIGINT NOT NULL,
  expires_ms BIGINT NOT NULL CHECK(expires_ms > created_ms)
);
