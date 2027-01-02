-- Browser-bound, single-use OAuth challenges. No grant, browser secret,
-- authorization code, provider token or plaintext OpenID is persisted.
CREATE TABLE wechat_flows (
    id TEXT PRIMARY KEY,
    state_digest TEXT,
    subject TEXT,
    expires_ms BIGINT NOT NULL,
    CHECK ((state_digest IS NULL) <> (subject IS NULL))
);
CREATE INDEX wechat_flow_expiry ON wechat_flows(expires_ms);

-- Preserve the issuing school's scope even if the roster subsequently changes.
CREATE TABLE wechat_teacher_codes (
    invitation_id TEXT PRIMARY KEY REFERENCES invitations(id) ON DELETE CASCADE,
    school_id TEXT NOT NULL REFERENCES schools(id)
);

CREATE TABLE wechat_teachers (
    subject TEXT PRIMARY KEY,
    app_id TEXT NOT NULL,
    teacher_id TEXT NOT NULL UNIQUE REFERENCES users(id),
    school_id TEXT NOT NULL REFERENCES schools(id),
    linked_ms BIGINT NOT NULL,
    revoked_ms BIGINT
);
