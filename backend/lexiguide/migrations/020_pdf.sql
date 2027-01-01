-- One immutable, reconstructed set of page pixels and OCR per revision. No source PDFs.
CREATE TABLE ep_revisions (
  id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision >= 1),
  owner_id TEXT NOT NULL REFERENCES users(id),
  created_ms INTEGER NOT NULL,
  pages TEXT NOT NULL,
  license TEXT,
  status TEXT NOT NULL CHECK(status IN ('private', 'draft', 'published', 'withdrawn')),
  class_id TEXT REFERENCES classrooms(id),
  question TEXT,
  reviewed_ms INTEGER,
  PRIMARY KEY(id, revision),
  CHECK((status = 'private') = (license IS NULL)),
  CHECK((status IN ('published', 'withdrawn')) = (question IS NOT NULL AND reviewed_ms IS NOT NULL AND class_id IS NOT NULL))
);
CREATE INDEX ep_owner ON ep_revisions(owner_id, created_ms);
CREATE INDEX ep_class ON ep_revisions(class_id, status);
