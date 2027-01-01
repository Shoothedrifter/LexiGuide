-- Keep original class scope even when a 30-day raw attempt ages out before its statistics.
CREATE TABLE reading_scopes (
    stream_id TEXT PRIMARY KEY, learner_id TEXT NOT NULL REFERENCES users(id),
    class_id TEXT NOT NULL REFERENCES classrooms(id), assignment_id TEXT NOT NULL
);
INSERT INTO reading_scopes
SELECT DISTINCT f.stream_id, f.learner_id, a.class_id, a.id FROM learning_facts f
JOIN assignments a ON a.id=f.activity_id WHERE f.purpose='practice';
CREATE TRIGGER remember_reading_scope AFTER INSERT ON learning_facts
WHEN NEW.purpose='practice' AND NEW.activity_id!=NEW.pack_version
BEGIN
    INSERT OR IGNORE INTO reading_scopes
    SELECT NEW.stream_id, NEW.learner_id, class_id, id FROM assignments WHERE id=NEW.activity_id;
END;

-- No responses, free text or mood values enter the activity projection.
CREATE TABLE study_activities (
    id TEXT PRIMARY KEY, learner_id TEXT NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL CHECK(kind IN ('writing','cards','practice','srl','starting')),
    revision TEXT NOT NULL, skill TEXT NOT NULL, started_ms INTEGER NOT NULL,
    completed_ms INTEGER, updated_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL,
    CHECK(completed_ms IS NULL OR completed_ms>=started_ms)
);
CREATE INDEX activities_by_learner ON study_activities(learner_id,started_ms);
CREATE TABLE activity_responses (
    activity_id TEXT NOT NULL REFERENCES study_activities(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL, request_id TEXT NOT NULL, action TEXT NOT NULL, response TEXT NOT NULL,
    at_ms INTEGER NOT NULL, PRIMARY KEY(activity_id,seq), UNIQUE(activity_id,request_id)
);
CREATE INDEX response_requests ON activity_responses(request_id);
CREATE TABLE review_receipts (
    activity_id TEXT NOT NULL REFERENCES study_activities(id) ON DELETE CASCADE,
    word TEXT NOT NULL, reviewed_ms INTEGER NOT NULL, due_ms INTEGER NOT NULL,
    PRIMARY KEY(activity_id,word)
);
CREATE TABLE activity_intervals (
    learner_id TEXT NOT NULL REFERENCES users(id), request_id TEXT NOT NULL, activity_id TEXT NOT NULL,
    start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL,
    PRIMARY KEY(learner_id,request_id), CHECK(end_ms>start_ms AND end_ms-start_ms<=60000)
);
CREATE INDEX time_by_learner ON activity_intervals(learner_id,end_ms);

-- A round must not change while a learner is on a different device or crosses midnight.
CREATE TABLE card_round_words (
    activity_id TEXT NOT NULL REFERENCES study_activities(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, word TEXT NOT NULL, PRIMARY KEY(activity_id,position)
);
