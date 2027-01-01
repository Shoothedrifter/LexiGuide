-- Exposure is recorded independently of raw answers, including after a backup rollback.
CREATE TABLE probe_forms (
  id TEXT PRIMARY KEY, learner_id TEXT NOT NULL REFERENCES users(id),
  wave TEXT NOT NULL CHECK(wave IN ('baseline','weekly','endline')),
  pack_version TEXT NOT NULL, cohort TEXT NOT NULL CHECK(cohort IN ('main','listen')),
  assigned_ms INTEGER NOT NULL, opened_ms INTEGER, updated_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL,
  UNIQUE(learner_id,wave), UNIQUE(learner_id,pack_version)
);
CREATE TABLE probe_events (
  stream TEXT NOT NULL REFERENCES probe_forms(id) ON DELETE CASCADE, seq INTEGER NOT NULL,
  request TEXT NOT NULL, item INTEGER NOT NULL, action TEXT NOT NULL, value TEXT NOT NULL,
  at_ms INTEGER NOT NULL, PRIMARY KEY(stream,seq), UNIQUE(stream,request)
);
CREATE TABLE reason_reviews (
  attempt TEXT NOT NULL, seq INTEGER NOT NULL, teacher_id TEXT NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL CHECK(decision IN ('accepted','needs_step','unsure')),
  explanation TEXT NOT NULL, at_ms INTEGER NOT NULL, PRIMARY KEY(attempt,seq),
  FOREIGN KEY(attempt,seq) REFERENCES events(attempt,seq) ON DELETE CASCADE
);
-- Outside the score window retain only a deduplication marker, until the learner is erased.
CREATE TABLE probe_exposure (
  learner_id TEXT NOT NULL REFERENCES users(id), pack_version TEXT NOT NULL,
  PRIMARY KEY(learner_id,pack_version)
);
