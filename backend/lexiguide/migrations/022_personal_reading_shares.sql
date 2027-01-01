-- shared_version is the last confirmation, not a grant in itself. Older
-- records have no evidence of the intended audience. Preserve the learner's
-- history and version, but never infer recipients at upgrade.
CREATE TABLE personal_reading_shares (
    attempt_id TEXT NOT NULL REFERENCES attempt_context(attempt_id) ON DELETE CASCADE,
    guardian_id TEXT NOT NULL REFERENCES users(id),
    granted_ms INTEGER NOT NULL,
    PRIMARY KEY(attempt_id, guardian_id)
);

CREATE VIEW active_reading_shares AS
    SELECT h.attempt_id, h.guardian_id, h.granted_ms
    FROM personal_reading_shares h
    JOIN attempt_context c ON c.attempt_id=h.attempt_id
    JOIN guardians g ON g.guardian_id=h.guardian_id AND g.learner_id=c.learner_id
        AND g.granted_ms=h.granted_ms AND g.revoked_ms IS NULL
    JOIN users u ON u.id=g.guardian_id AND u.active=1 AND u.role='guardian'
    JOIN users s ON s.id=g.learner_id AND s.active=1 AND s.role='student' AND s.school_id=u.school_id
    WHERE c.shared_version IS NOT NULL AND c.assignment_id IS NULL;
