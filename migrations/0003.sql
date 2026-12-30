-- Owner-configured labels. Retain only counters after the companion confirms archival.
CREATE TABLE IF NOT EXISTS topic_goals (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  label TEXT NOT NULL UNIQUE,
  rev INTEGER NOT NULL DEFAULT 0 CHECK (rev >= 0),
  topics INTEGER NOT NULL DEFAULT 0 CHECK (topics >= 0),
  checked INTEGER NOT NULL DEFAULT 0 CHECK (checked BETWEEN 0 AND topics),
  standalone INTEGER NOT NULL DEFAULT 0 CHECK (standalone >= 0)
);
