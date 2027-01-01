CREATE TABLE em_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  learner TEXT NOT NULL REFERENCES users(id), thread TEXT NOT NULL,
  sender TEXT NOT NULL REFERENCES users(id), request_id TEXT NOT NULL,
  topic TEXT NOT NULL, body TEXT NOT NULL, created_ms INTEGER NOT NULL, read_ms INTEGER,
  UNIQUE(sender,request_id)
);
CREATE INDEX em_messages_thread ON em_messages(thread,id);
CREATE TABLE em_notes (
  thread TEXT NOT NULL, author TEXT NOT NULL REFERENCES users(id),
  learner TEXT NOT NULL REFERENCES users(id), body TEXT NOT NULL, version INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL, PRIMARY KEY(thread,author)
);
