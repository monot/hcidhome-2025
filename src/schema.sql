CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','editor','user')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1))
) STRICT;
CREATE TABLE IF NOT EXISTS content (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('people','alumni','profiles','publications','research','areas','recent','topics','videos')),
  fields TEXT NOT NULL CHECK(json_valid(fields) AND json_type(fields)='object'),
  position INTEGER NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0,1)),
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
  seed_id INTEGER UNIQUE,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by INTEGER REFERENCES users(id)
) STRICT;
CREATE INDEX IF NOT EXISTS content_order ON content(kind, archived, position, id);
CREATE UNIQUE INDEX IF NOT EXISTS research_slug ON content(json_extract(fields,'$.slug')) WHERE kind='areas';
CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes BLOB NOT NULL,
  uploaded_by INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE TABLE IF NOT EXISTS member_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('people','profiles','alumni')),
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  professor INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE(kind,name)
) STRICT;

CREATE TABLE IF NOT EXISTS remembered_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS remembered_expiry ON remembered_sessions(expires_at);

CREATE TABLE IF NOT EXISTS member_assignments (
  member_id INTEGER NOT NULL REFERENCES content(id) ON DELETE CASCADE,
  group_id INTEGER NOT NULL REFERENCES member_groups(id),
  graduate INTEGER NOT NULL CHECK(graduate IN (0,1)),
  position INTEGER NOT NULL,
  PRIMARY KEY(member_id,group_id,graduate)
) STRICT;
CREATE INDEX IF NOT EXISTS assignment_order ON member_assignments(group_id,graduate,position,member_id);

CREATE VIEW IF NOT EXISTS content_placements AS
SELECT c.id,c.kind,c.seed_id,c.visible,c.archived,c.version,
  CASE WHEN c.kind='people' THEN json_set(c.fields,'$.group',g.name,'$.graduate',a.graduate)
       ELSE c.fields END AS fields,
  coalesce(a.position,c.position) AS position,g.professor,g.position AS group_position,g.id AS group_id
FROM content c
LEFT JOIN member_assignments a ON a.member_id=c.id
LEFT JOIN member_groups g ON g.id=a.group_id;
