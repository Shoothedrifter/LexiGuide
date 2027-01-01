-- Only an explicit report opening starts a clock. Read-only refreshes never restart it.
CREATE TABLE teacher_visits (
  id TEXT PRIMARY KEY, teacher_id TEXT NOT NULL REFERENCES users(id),
  class_id TEXT NOT NULL REFERENCES classrooms(id), entered_ms INTEGER NOT NULL,
  decided_ms INTEGER CHECK (decided_ms >= entered_ms)
);
CREATE INDEX teacher_visits_by_class ON teacher_visits(class_id, decided_ms);

-- A local inbox entry belongs to a single frozen recipient, even across retries or devices.
CREATE TABLE teacher_reminders (
  assignment_id TEXT NOT NULL, learner_id TEXT NOT NULL, reminded_ms INTEGER NOT NULL,
  PRIMARY KEY(assignment_id, learner_id),
  FOREIGN KEY(assignment_id, learner_id) REFERENCES assignment_recipients ON DELETE CASCADE
);
CREATE TABLE teacher_receipts (
  request_id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES teacher_visits(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL, learner_id TEXT REFERENCES users(id),
  assignment_id TEXT REFERENCES assignments(id) ON DELETE CASCADE,
  elapsed_ms INTEGER CHECK(elapsed_ms >= 0)
);
