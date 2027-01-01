-- Each row is both a submitted step and its immutable retry receipt.
-- The whole task expires together so a later draft never loses its context.
CREATE TABLE ec_answers (
  learner_id TEXT NOT NULL REFERENCES users(id),
  subject TEXT NOT NULL CHECK(subject='zh-Hant'),
  source TEXT NOT NULL CHECK(source='practice'),
  task TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
  step INTEGER NOT NULL CHECK(step>=0),
  request_id TEXT NOT NULL, answer TEXT NOT NULL,
  started_ms INTEGER NOT NULL, answered_ms INTEGER NOT NULL,
  PRIMARY KEY(learner_id,subject,source,task,revision,step),
  UNIQUE(learner_id,request_id)
);
CREATE INDEX ec_expiry ON ec_answers(started_ms);
