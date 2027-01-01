CREATE TABLE schools(id TEXT PRIMARY KEY);
CREATE TABLE users(
  id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES schools(id),
  role TEXT NOT NULL CHECK(role IN ('student','teacher','guardian')),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
CREATE TABLE classrooms(id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES schools(id));
CREATE TABLE memberships(
  class_id TEXT NOT NULL REFERENCES classrooms(id), user_id TEXT NOT NULL REFERENCES users(id),
  granted_ms INTEGER NOT NULL, revoked_ms INTEGER, PRIMARY KEY(class_id,user_id)
);
CREATE INDEX memberships_user ON memberships(user_id, revoked_ms);
CREATE TABLE guardians(
  guardian_id TEXT NOT NULL REFERENCES users(id), learner_id TEXT NOT NULL REFERENCES users(id),
  granted_ms INTEGER NOT NULL, revoked_ms INTEGER, PRIMARY KEY(guardian_id,learner_id)
);
CREATE TABLE invitations(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_ms INTEGER NOT NULL, used_ms INTEGER
);
CREATE TABLE sessions(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  authenticated_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL, revoked_ms INTEGER
);
CREATE INDEX sessions_by_user ON sessions(user_id);
CREATE INDEX invites_by_user ON invitations(user_id);
