-- English practice is never assessment evidence. A run owns its optional display card.
CREATE TABLE eg_runs(
  learner_id TEXT NOT NULL REFERENCES users(id),
  activity TEXT NOT NULL,
  version TEXT NOT NULL,
  goal TEXT NOT NULL,
  answers TEXT NOT NULL,
  draft TEXT,
  revision INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL,
  PRIMARY KEY(learner_id,activity,version)
);
CREATE TABLE eg_dress(
  learner_id TEXT PRIMARY KEY REFERENCES users(id),
  theme TEXT NOT NULL,
  updated_ms INTEGER NOT NULL
);
CREATE TABLE eg_showcase(
  id TEXT PRIMARY KEY,
  learner_id TEXT NOT NULL,
  activity TEXT NOT NULL,
  version TEXT NOT NULL,
  design TEXT NOT NULL CHECK(design IN ('kite','sun','leaf')),
  caption TEXT NOT NULL CHECK(caption IN ('curious','patient','brave')),
  UNIQUE(learner_id,activity,version),
  FOREIGN KEY(learner_id,activity,version) REFERENCES eg_runs(learner_id,activity,version) ON DELETE CASCADE
);
CREATE TABLE eg_rooms(
  class_id TEXT PRIMARY KEY REFERENCES classrooms(id),
  open INTEGER NOT NULL CHECK(open IN (0,1)),
  revision INTEGER NOT NULL
);
CREATE TABLE eg_posts(
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES eg_rooms(class_id),
  showcase_id TEXT NOT NULL REFERENCES eg_showcase(id) ON DELETE CASCADE,
  UNIQUE(class_id,showcase_id)
);
CREATE TABLE eg_reactions(
  post_id TEXT NOT NULL REFERENCES eg_posts(id) ON DELETE CASCADE,
  learner_id TEXT NOT NULL REFERENCES users(id),
  phrase TEXT NOT NULL CHECK(phrase IN ('inspired','thanks','keep')),
  updated_ms INTEGER NOT NULL,
  PRIMARY KEY(post_id,learner_id)
);
