-- One immutable English classroom edition, shared only with the roster frozen at issue.
CREATE TABLE ew_packs (
  id TEXT NOT NULL, version INTEGER NOT NULL, teacher_id TEXT NOT NULL, class_id TEXT NOT NULL,
  title TEXT NOT NULL, activity TEXT NOT NULL CHECK(activity IN ('meaning','spelling','exam')),
  entries TEXT NOT NULL, request_id TEXT NOT NULL, command TEXT NOT NULL, published_ms INTEGER NOT NULL,
  PRIMARY KEY(id,version), UNIQUE(teacher_id,request_id)
);
-- A word has one private schedule, even when it occurs in several classroom editions.
CREATE TABLE ew_memory (
  learner_id TEXT NOT NULL, term TEXT NOT NULL, due TEXT NOT NULL,
  step INTEGER NOT NULL DEFAULT 0 CHECK(step BETWEEN 0 AND 3),
  starred INTEGER NOT NULL DEFAULT 0, missed INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0, updated_ms INTEGER NOT NULL,
  PRIMARY KEY(learner_id,term)
);
-- Private review and explicit class submission use distinct opaque card IDs.
CREATE TABLE ew_cards (
  card_id TEXT PRIMARY KEY, learner_id TEXT NOT NULL, term TEXT NOT NULL,
  pack_id TEXT NOT NULL, version INTEGER NOT NULL, position INTEGER NOT NULL,
  assignment_card TEXT UNIQUE, result TEXT CHECK(result IN ('known','again')),
  story TEXT, updated_ms INTEGER NOT NULL,
  CHECK ((story IS NULL) = (assignment_card IS NOT NULL)),
  UNIQUE(learner_id,pack_id,version,term),
  FOREIGN KEY(learner_id,term) REFERENCES ew_memory(learner_id,term) ON DELETE CASCADE
);
CREATE INDEX ew_recipient ON ew_cards(pack_id,version,learner_id);
CREATE TABLE ew_reviews (
  learner_id TEXT NOT NULL, review_id TEXT NOT NULL, card_id TEXT NOT NULL,
  command TEXT NOT NULL, receipt TEXT NOT NULL, reviewed_ms INTEGER NOT NULL,
  PRIMARY KEY(learner_id,review_id)
);
