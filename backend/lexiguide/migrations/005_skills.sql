CREATE TABLE skill_progress (
  learner_id TEXT NOT NULL REFERENCES users(id), skill TEXT NOT NULL, policy TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 3 CHECK(level BETWEEN 1 AND 4),
  streak INTEGER NOT NULL DEFAULT 0 CHECK(streak >= 0),
  decision TEXT NOT NULL DEFAULT 'default', updated_ms INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0, expires_ms INTEGER NOT NULL,
  PRIMARY KEY(learner_id, skill, policy)
);
CREATE TABLE skill_locks (
  learner_id TEXT NOT NULL REFERENCES users(id), skill TEXT NOT NULL,
  teacher_id TEXT NOT NULL REFERENCES users(id), level INTEGER CHECK(level BETWEEN 1 AND 4),
  version INTEGER NOT NULL, updated_ms INTEGER NOT NULL,
  PRIMARY KEY(learner_id,skill)
);
CREATE TABLE attempt_support (
  attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE, skill TEXT NOT NULL,
  initial_level INTEGER NOT NULL, initial_streak INTEGER NOT NULL,
  ceiling INTEGER NOT NULL CHECK(ceiling BETWEEN 1 AND 4),
  revision INTEGER NOT NULL, lock_version INTEGER NOT NULL, reset_seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(attempt_id,skill)
);

-- A response may show a preview before any answer, or while a lock changes.
-- These receipts belong to the raw attempt, independently of optional evaluation.
CREATE TABLE support_displays (
  attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  question INTEGER NOT NULL, after_seq INTEGER NOT NULL, kind TEXT NOT NULL,
  target INTEGER, PRIMARY KEY(attempt_id,question,kind)
);
