-- One private workspace per independent learner. The existing tenant foreign keys
-- use this internal identifier, which never represents a school enrollment.
CREATE TABLE personal_learners (
    user_id TEXT NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    school_id TEXT NOT NULL UNIQUE REFERENCES schools(id),
    CHECK (school_id = 'personal:' || user_id)
);
