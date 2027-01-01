-- NULL preserves C04's explicit full-version releases. New restricted releases use
-- 0 for no example or the one-based question number selected by the teacher.
ALTER TABLE assignment_shares ADD COLUMN example_number INTEGER CHECK(example_number >= 0);
ALTER TABLE assignment_shares ADD COLUMN with_words INTEGER NOT NULL DEFAULT 0 CHECK(with_words IN (0,1));
ALTER TABLE assignment_shares ADD COLUMN home_scene TEXT NOT NULL DEFAULT ''
    CHECK(home_scene IN ('','journey','meal','shopping'));
CREATE INDEX family_by_learner ON assignment_shares(learner_id, guardian_id, shared_ms);

-- Keep a withdrawal barrier for as long as the immutable submission exists,
-- including after the last guardian-specific publication has been removed.
CREATE TABLE family_release_revisions (
    assignment_id TEXT NOT NULL, learner_id TEXT NOT NULL, version INTEGER NOT NULL,
    revision INTEGER NOT NULL CHECK(revision > 0),
    PRIMARY KEY (assignment_id, learner_id, version),
    FOREIGN KEY (assignment_id, learner_id, version) REFERENCES assignment_submissions ON DELETE CASCADE
);
INSERT INTO family_release_revisions
    SELECT DISTINCT assignment_id, learner_id, version, 1 FROM assignment_shares;
