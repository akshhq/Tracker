-- Single-owner planner, deliberately outside the companion's task register.
CREATE TABLE IF NOT EXISTS planner (
 id INTEGER PRIMARY KEY CHECK(id=1),
 rev INTEGER NOT NULL,
 mutation TEXT,
 body TEXT CHECK(body IS NULL OR json_valid(body))
);
INSERT OR IGNORE INTO planner(id,rev) VALUES (1,0);
