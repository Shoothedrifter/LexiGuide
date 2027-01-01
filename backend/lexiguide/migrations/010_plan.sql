-- Only the learner's choices. Rebuild reasons from currently permitted facts on every request.
CREATE TABLE daily_plan_choices (
    learner_id TEXT PRIMARY KEY REFERENCES users(id),
    version INTEGER NOT NULL CHECK (version > 0),
    plan_date TEXT NOT NULL,
    grade TEXT CHECK (grade IN ('F1', 'F2', 'F3')),
    topic TEXT,
    ignored TEXT NOT NULL,
    declined INTEGER NOT NULL CHECK (declined IN (0, 1)),
    habit_enabled INTEGER NOT NULL CHECK (habit_enabled IN (0, 1)),
    habit_since INTEGER,
    updated_ms INTEGER NOT NULL,
    CHECK (habit_enabled = 0 OR habit_since IS NOT NULL)
);
CREATE INDEX daily_plan_choices_age ON daily_plan_choices(updated_ms);
