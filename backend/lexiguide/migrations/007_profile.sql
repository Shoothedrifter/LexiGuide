-- Personal practice only. Neither table grants access to classroom or measurement records.
CREATE TABLE learner_profiles (
  learner_id TEXT PRIMARY KEY REFERENCES users(id),
  version INTEGER NOT NULL CHECK(version > 0),
  profile TEXT NOT NULL,
  updated_ms INTEGER NOT NULL
);
CREATE TABLE learner_progress (
  learner_id TEXT NOT NULL REFERENCES users(id),
  activity_id TEXT NOT NULL, source TEXT NOT NULL, revision TEXT NOT NULL,
  version INTEGER NOT NULL CHECK(version > 0),
  status TEXT NOT NULL CHECK(status IN ('draft', 'submitted', 'skipped')),
  step INTEGER NOT NULL CHECK(step >= 0),
  responses TEXT NOT NULL,
  updated_ms INTEGER NOT NULL,
  submitted TEXT, submitted_ms INTEGER,
  CHECK ((submitted IS NULL) = (submitted_ms IS NULL)),
  PRIMARY KEY (learner_id, activity_id, source, revision)
);
CREATE INDEX learner_profiles_age ON learner_profiles(updated_ms);
CREATE INDEX learner_progress_age ON learner_progress(updated_ms);
