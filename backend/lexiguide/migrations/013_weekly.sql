-- Retain the original 'weekly' identifier for week 1. Rebuild both sides
-- of the foreign key inside the existing migration transaction, with FKs enabled.
ALTER TABLE probe_events RENAME TO prior_probe_events;
ALTER TABLE probe_forms RENAME TO prior_probe_forms;
-- Exposure is recorded independently of raw answers, including after a backup rollback.
CREATE TABLE probe_forms (
  id TEXT PRIMARY KEY, learner_id TEXT NOT NULL REFERENCES users(id),
  wave TEXT NOT NULL CHECK(wave IN ('baseline','weekly','weekly-2','weekly-3','weekly-4','weekly-5','endline')),
  pack_version TEXT NOT NULL, cohort TEXT NOT NULL CHECK(cohort IN ('main','listen')),
  assigned_ms INTEGER NOT NULL, opened_ms INTEGER, updated_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL,
  UNIQUE(learner_id,wave), UNIQUE(learner_id,pack_version)
);
CREATE TABLE probe_events (
  stream TEXT NOT NULL REFERENCES probe_forms(id) ON DELETE CASCADE, seq INTEGER NOT NULL,
  request TEXT NOT NULL, item INTEGER NOT NULL, action TEXT NOT NULL, value TEXT NOT NULL,
  at_ms INTEGER NOT NULL, PRIMARY KEY(stream,seq), UNIQUE(stream,request)
);
INSERT INTO probe_forms SELECT * FROM prior_probe_forms;
INSERT INTO probe_events SELECT * FROM prior_probe_events;
DROP TABLE prior_probe_events;
DROP TABLE prior_probe_forms;
