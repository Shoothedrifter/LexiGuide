-- Synthetic school calendars and rehearsal work. Never join the measurement ledger.
CREATE TABLE ee_exams (
    id TEXT PRIMARY KEY, school_id TEXT NOT NULL, owner_id TEXT NOT NULL, class_id TEXT,
    title TEXT NOT NULL, topics TEXT NOT NULL, exam_date TEXT NOT NULL,
    show_before INTEGER NOT NULL CHECK (show_before IN (0,7,14)),
    version INTEGER NOT NULL, withdrawn INTEGER NOT NULL DEFAULT 0, created_ms INTEGER NOT NULL
);
CREATE INDEX ee_owner ON ee_exams(owner_id, created_ms);

CREATE TABLE ee_recipients (
    exam_id TEXT NOT NULL REFERENCES ee_exams(id) ON DELETE CASCADE,
    learner_id TEXT NOT NULL, PRIMARY KEY (learner_id, exam_id)
);

CREATE TABLE ee_attempts (
    id TEXT PRIMARY KEY, learner_id TEXT NOT NULL, exam_id TEXT, exam_version INTEGER,
    mode TEXT NOT NULL CHECK (mode IN ('mock','paper','drill')), paper TEXT NOT NULL,
    revision TEXT NOT NULL, content TEXT NOT NULL, allowed_tools TEXT NOT NULL,
    minutes INTEGER NOT NULL CHECK (minutes IN (0,20,25)), started_ms INTEGER NOT NULL,
    answers TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0, submitted_ms INTEGER
);
CREATE INDEX ee_history ON ee_attempts(learner_id, started_ms);

-- Keep only the command fingerprint and receipt, never a duplicate of a draft.
CREATE TABLE ee_requests (
    actor_id TEXT NOT NULL, request_id TEXT NOT NULL, digest TEXT NOT NULL,
    resource_id TEXT NOT NULL, version INTEGER NOT NULL, created_ms INTEGER NOT NULL,
    PRIMARY KEY (actor_id, request_id)
);
