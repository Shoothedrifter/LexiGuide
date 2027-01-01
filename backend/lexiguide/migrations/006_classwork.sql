-- The live group is editable. Publishing copies only eligible learner IDs.
CREATE TABLE class_groups (
  id TEXT PRIMARY KEY, class_id TEXT NOT NULL REFERENCES classrooms(id),
  name TEXT NOT NULL, updated_ms INTEGER NOT NULL
);
CREATE TABLE class_group_members (
  group_id TEXT NOT NULL REFERENCES class_groups(id) ON DELETE CASCADE,
  learner_id TEXT NOT NULL REFERENCES users(id), PRIMARY KEY(group_id, learner_id)
);
CREATE TABLE assignments (
  id TEXT PRIMARY KEY, class_id TEXT NOT NULL REFERENCES classrooms(id),
  teacher_id TEXT NOT NULL REFERENCES users(id), pack_version TEXT NOT NULL,
  title TEXT NOT NULL, material TEXT NOT NULL, rubric TEXT NOT NULL, due TEXT NOT NULL,
  support_limit INTEGER NOT NULL CHECK (support_limit BETWEEN 1 AND 4), published_ms INTEGER NOT NULL
);
CREATE TABLE assignment_recipients (
  assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  learner_id TEXT NOT NULL REFERENCES users(id),
  attempt_id TEXT UNIQUE REFERENCES attempts(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0), PRIMARY KEY(assignment_id, learner_id)
);
CREATE INDEX assignment_by_learner ON assignment_recipients(learner_id, assignment_id);

-- Reading events are append-only. The sequence boundary fixes exactly which answers
-- belong to this revision. Purging the attempt also purges all its raw submissions.
CREATE TABLE assignment_submissions (
  assignment_id TEXT NOT NULL, learner_id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0),
  request_id TEXT NOT NULL, attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  reading_version INTEGER NOT NULL CHECK(reading_version>0), reflection TEXT NOT NULL,
  submitted_ms INTEGER NOT NULL, PRIMARY KEY(assignment_id, learner_id, version),
  FOREIGN KEY(assignment_id, learner_id) REFERENCES assignment_recipients ON DELETE CASCADE,
  UNIQUE(assignment_id, learner_id, request_id)
);
CREATE INDEX submission_by_attempt ON assignment_submissions(attempt_id);
CREATE TABLE assignment_returns (
  assignment_id TEXT NOT NULL, learner_id TEXT NOT NULL, version INTEGER NOT NULL,
  teacher_id TEXT NOT NULL REFERENCES users(id), feedback TEXT NOT NULL, returned_ms INTEGER NOT NULL,
  PRIMARY KEY(assignment_id, learner_id, version),
  FOREIGN KEY(assignment_id, learner_id, version) REFERENCES assignment_submissions ON DELETE CASCADE
);
CREATE TABLE assignment_shares (
  assignment_id TEXT NOT NULL, learner_id TEXT NOT NULL, version INTEGER NOT NULL,
  teacher_id TEXT NOT NULL REFERENCES users(id), guardian_id TEXT NOT NULL REFERENCES users(id),
  with_feedback INTEGER NOT NULL CHECK(with_feedback IN (0,1)), shared_ms INTEGER NOT NULL,
  PRIMARY KEY(assignment_id, learner_id, version, guardian_id),
  FOREIGN KEY(assignment_id, learner_id, version) REFERENCES assignment_submissions ON DELETE CASCADE
);
