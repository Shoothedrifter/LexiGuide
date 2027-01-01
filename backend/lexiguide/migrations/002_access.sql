CREATE TABLE consents(
  id TEXT PRIMARY KEY, learner_id TEXT NOT NULL REFERENCES users(id), issuer_id TEXT NOT NULL REFERENCES users(id),
  authority TEXT NOT NULL CHECK(authority IN ('school','guardian')),
  purpose TEXT NOT NULL CHECK(purpose IN ('reading','evaluation','photos')),
  version TEXT NOT NULL, granted_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL,
  revoked_ms INTEGER, CHECK(expires_ms > granted_ms)
);
CREATE UNIQUE INDEX current_consent ON consents(learner_id,purpose,authority) WHERE revoked_ms IS NULL;
CREATE INDEX consent_issuer ON consents(issuer_id,revoked_ms);
