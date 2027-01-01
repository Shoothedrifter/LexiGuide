-- Receipts contain no invitation, downloaded file, error message or learner text.
CREATE TABLE IF NOT EXISTS data_requests (
  id TEXT PRIMARY KEY, requester_id TEXT NOT NULL, request_id TEXT NOT NULL,
  learner_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('export', 'erase')),
  status TEXT NOT NULL CHECK(status IN ('pending', 'running', 'done', 'failed')),
  created_ms INTEGER NOT NULL, updated_ms INTEGER NOT NULL,
  UNIQUE(requester_id, request_id)
);
CREATE INDEX IF NOT EXISTS requests_by_learner ON data_requests(learner_id, kind);

-- Deliberately independent of user and receipt lifetimes. IDs are never recycled.
CREATE TABLE IF NOT EXISTS erasure_ledger (
  learner_id TEXT PRIMARY KEY NOT NULL, requested_ms INTEGER NOT NULL,
  backup_expires_ms INTEGER NOT NULL CHECK(backup_expires_ms >= requested_ms)
);
CREATE TRIGGER IF NOT EXISTS prevent_erasure_undo BEFORE DELETE ON erasure_ledger
BEGIN
  SELECT RAISE(ABORT, 'erasure is permanent');
END;
CREATE TRIGGER IF NOT EXISTS prevent_erasure_change BEFORE UPDATE ON erasure_ledger
BEGIN
  SELECT RAISE(ABORT, 'erasure is permanent');
END;
CREATE TRIGGER IF NOT EXISTS prevent_erasure_replace BEFORE INSERT ON erasure_ledger
WHEN EXISTS (SELECT 1 FROM erasure_ledger WHERE learner_id=NEW.learner_id)
BEGIN
  SELECT RAISE(ABORT, 'erasure is permanent');
END;

-- The digest is registered in the live authority, never trusted from the snapshot.
CREATE TABLE IF NOT EXISTS pilot_backups (
  digest TEXT PRIMARY KEY, created_ms INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL CHECK(expires_ms > created_ms)
);
