CREATE TABLE IF NOT EXISTS progress_events (
  id TEXT PRIMARY KEY,
  profile TEXT NOT NULL,
  kind TEXT NOT NULL,
  bird_id TEXT,
  occurred_at TEXT NOT NULL,
  settings TEXT
);

CREATE INDEX IF NOT EXISTS progress_events_profile ON progress_events(profile);

CREATE TABLE IF NOT EXISTS progress_scores (
  id TEXT PRIMARY KEY,
  profile TEXT NOT NULL,
  mode INTEGER NOT NULL,
  score INTEGER NOT NULL,
  total INTEGER NOT NULL,
  mistakes INTEGER NOT NULL,
  occurred_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS progress_scores_profile ON progress_scores(profile);
CREATE INDEX IF NOT EXISTS progress_scores_leaderboard ON progress_scores(mode, profile, score DESC, mistakes ASC, total DESC);
