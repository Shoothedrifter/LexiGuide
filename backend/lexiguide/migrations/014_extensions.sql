-- The absence of a row is a hard stop. There is no public enable endpoint.
CREATE TABLE pilot_extensions(
  school_id TEXT NOT NULL REFERENCES schools(id),
  feature TEXT NOT NULL,
  PRIMARY KEY(school_id,feature)
);
