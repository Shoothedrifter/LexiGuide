-- A publication fixes its audience. Only future submissions use a revised rubric.
CREATE TABLE er_tasks (
    id TEXT PRIMARY KEY, school_id TEXT NOT NULL, class_id TEXT, author_id TEXT NOT NULL,
    task TEXT NOT NULL, rubric_version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE er_works (
    id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES er_tasks(id) ON DELETE CASCADE,
    learner_id TEXT NOT NULL, draft TEXT, draft_rubric INTEGER, seq INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 0, updated_ms INTEGER NOT NULL,
    UNIQUE(task_id, learner_id)
);
CREATE INDEX er_owner ON er_works(learner_id,updated_ms);
CREATE TABLE er_versions (
    work_id TEXT NOT NULL REFERENCES er_works(id) ON DELETE CASCADE,
    version INTEGER NOT NULL, rubric_version INTEGER NOT NULL,
    task TEXT NOT NULL, draft TEXT NOT NULL, submitted_ms INTEGER NOT NULL,
    feedback TEXT, share_revision INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(work_id, version)
);
CREATE TABLE er_shares (
    work_id TEXT NOT NULL, version INTEGER NOT NULL, guardian_id TEXT NOT NULL,
    granted_ms INTEGER NOT NULL, with_feedback INTEGER NOT NULL,
    PRIMARY KEY(work_id, version, guardian_id),
    FOREIGN KEY(work_id, version) REFERENCES er_versions(work_id, version) ON DELETE CASCADE
);
CREATE TABLE er_receipts (
    actor_id TEXT NOT NULL, request_id TEXT NOT NULL, digest TEXT NOT NULL,
    task_id TEXT NOT NULL REFERENCES er_tasks(id) ON DELETE CASCADE,
    work_id TEXT REFERENCES er_works(id) ON DELETE CASCADE,
    result TEXT NOT NULL, created_ms INTEGER NOT NULL, PRIMARY KEY(actor_id, request_id)
);
