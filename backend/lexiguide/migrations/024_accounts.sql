-- Registration is a one-time claim of an existing school identity, never a role grant.
CREATE TABLE password_accounts (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    school_id TEXT NOT NULL REFERENCES schools(id),
    role TEXT NOT NULL CHECK (role IN ('student','teacher','guardian')),
    mode TEXT NOT NULL CHECK (mode IN ('rehearsal','school')),
    username TEXT NOT NULL UNIQUE,
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_ms BIGINT NOT NULL
);

-- Codes are independent from WeChat invitations, old login codes and data-rights proofs.
-- No expiry denotes a local rehearsal fixture. A successful claim deletes the row.
CREATE TABLE registration_codes (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    school_id TEXT NOT NULL REFERENCES schools(id),
    role TEXT NOT NULL CHECK (role IN ('student','teacher','guardian')),
    digest TEXT NOT NULL UNIQUE,
    expires_ms BIGINT
);
CREATE INDEX registration_codes_expiry ON registration_codes(expires_ms);
