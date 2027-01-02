-- Canonical login handles for school identities. Independent learners have no roster entry.
CREATE TABLE roster_usernames (
    user_id TEXT NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    username TEXT NOT NULL UNIQUE CHECK (username = lower(username) AND length(username) BETWEEN 3 AND 32)
);
