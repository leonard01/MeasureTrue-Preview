CREATE TABLE IF NOT EXISTS revisions (
 pack TEXT NOT NULL,
 test TEXT NOT NULL,
 version INTEGER NOT NULL,
 state TEXT NOT NULL,
 PRIMARY KEY (pack, test, version)
);
PRAGMA user_version = 1;
