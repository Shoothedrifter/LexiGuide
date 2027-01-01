-- These two tables have the same positional layout as the demo schema.
CREATE TABLE IF NOT EXISTS attempts (
  id TEXT PRIMARY KEY, report TEXT UNIQUE NOT NULL, pack TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  attempt TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL, request TEXT NOT NULL, question INTEGER NOT NULL,
  action TEXT NOT NULL, value TEXT NOT NULL, outcome TEXT NOT NULL, at TEXT NOT NULL,
  PRIMARY KEY (attempt, seq), UNIQUE (attempt, request)
);
CREATE TABLE IF NOT EXISTS attempt_context (
  attempt_id TEXT PRIMARY KEY REFERENCES attempts(id) ON DELETE CASCADE,
  learner_id TEXT NOT NULL REFERENCES users(id), source TEXT NOT NULL,
  assignment_id TEXT, pack_version TEXT NOT NULL, policy_version TEXT NOT NULL,
  shared_version INTEGER CHECK (shared_version > 0)
);
CREATE INDEX IF NOT EXISTS context_by_learner ON attempt_context(learner_id, pack_version);

-- Neither summaries nor allocations depend on the lifetime of the raw attempt.
-- v1 has no free-text outcome, request ID, sentence choice or bearer token.
CREATE TABLE IF NOT EXISTS learning_facts (
  source TEXT NOT NULL CHECK (source IN ('reading', 'reading-offer')),
  stream_id TEXT NOT NULL, seq INTEGER NOT NULL CHECK (seq > 0),
  learner_id TEXT NOT NULL REFERENCES users(id), activity_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN (
    'more','less','accept','keep','undo','use-help','pick','reason','gloss','clarify',
    'pause-choice','hint','next','skip','start-check','skip-check','translate','frame','listen','hint-offered'
  )),
  question_id TEXT NOT NULL, skill_id TEXT NOT NULL,
  pack_version TEXT NOT NULL, policy_version TEXT NOT NULL,
  purpose TEXT NOT NULL, cohort TEXT NOT NULL,
  support_level INTEGER NOT NULL CHECK (support_level BETWEEN 1 AND 4),
  first_pick INTEGER CHECK (first_pick IN (0,1)),
  -- NULL means not a first pick, or incomplete coverage before the pick.
  unassisted_first INTEGER CHECK (unassisted_first IS NULL OR (unassisted_first IN (0,1) AND first_pick IS 1)),
  transfer TEXT CHECK (transfer IN ('before-pick','after-pick')),
  elapsed_ms INTEGER CHECK (elapsed_ms >= 0), occurred_ms INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL CHECK (expires_ms >= occurred_ms),
  outcome_code TEXT NOT NULL CHECK (outcome_code IN (
    'left-check','word-opened','evidence','reason','listened','translated','frame-shown',
    '1','2','3','4','matched','retry','accepted','review','revise','skipped','next','offered'
  ) OR outcome_code GLOB '[1-4]>[1-4]'),
  CHECK ((source = 'reading-offer') = (kind = 'hint-offered')),
  CHECK ((kind = 'pick') = (first_pick IS NOT NULL)),
  CHECK ((kind = 'use-help') = (transfer IS NOT NULL)),
  PRIMARY KEY (source, stream_id, seq)
);
CREATE INDEX IF NOT EXISTS facts_learner_time ON learning_facts(learner_id, occurred_ms);
CREATE INDEX IF NOT EXISTS facts_stream ON learning_facts(stream_id, seq);
CREATE UNIQUE INDEX IF NOT EXISTS facts_first_pick
  ON learning_facts(source, stream_id, question_id) WHERE first_pick=1;

CREATE TABLE IF NOT EXISTS measurement_allocations (
  learner_id TEXT NOT NULL REFERENCES users(id), wave TEXT NOT NULL,
  item_version TEXT NOT NULL, purpose TEXT NOT NULL, cohort TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('assigned','withdrawn','technical-loss')),
  expires_ms INTEGER NOT NULL, stream_id TEXT,
  PRIMARY KEY (learner_id, wave, item_version), UNIQUE (stream_id, item_version)
);
