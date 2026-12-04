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

CREATE INDEX IF NOT EXISTS progress_events_settings
  ON progress_events(profile, occurred_at DESC, id DESC) WHERE kind = 'settings';
CREATE INDEX IF NOT EXISTS progress_scores_best
  ON progress_scores(profile, mode, score DESC, mistakes ASC, occurred_at DESC, id DESC, total);

CREATE TABLE IF NOT EXISTS progress_bird_totals (
  profile TEXT NOT NULL,
  bird_id TEXT NOT NULL,
  seen INTEGER NOT NULL,
  correct INTEGER NOT NULL,
  mistakes INTEGER NOT NULL,
  PRIMARY KEY (profile, bird_id)
);

CREATE TABLE IF NOT EXISTS progress_leaderboard_best (
  profile TEXT NOT NULL,
  mode INTEGER NOT NULL,
  score INTEGER NOT NULL,
  total INTEGER NOT NULL,
  mistakes INTEGER NOT NULL,
  occurred_at TEXT NOT NULL,
  id TEXT NOT NULL,
  PRIMARY KEY (profile, mode)
);

CREATE INDEX IF NOT EXISTS progress_leaderboard_top
  ON progress_leaderboard_best(mode, score DESC, mistakes ASC, total DESC, profile COLLATE NOCASE ASC);

-- AFTER INSERT runs only for new events, so retried IDs never increment totals.
CREATE TRIGGER IF NOT EXISTS progress_events_totals_insert
AFTER INSERT ON progress_events
WHEN NEW.bird_id IS NOT NULL
BEGIN
  INSERT INTO progress_bird_totals (profile, bird_id, seen, correct, mistakes)
  VALUES (NEW.profile, NEW.bird_id, NEW.kind = 'seen', NEW.kind = 'correct', NEW.kind = 'mistake')
  ON CONFLICT (profile, bird_id) DO UPDATE SET
    seen = seen + excluded.seen,
    correct = correct + excluded.correct,
    mistakes = mistakes + excluded.mistakes;
END;

CREATE TRIGGER IF NOT EXISTS progress_scores_best_insert
AFTER INSERT ON progress_scores
BEGIN
  INSERT INTO progress_leaderboard_best (profile, mode, score, total, mistakes, occurred_at, id)
  VALUES (NEW.profile, NEW.mode, NEW.score, NEW.total, NEW.mistakes, NEW.occurred_at, NEW.id)
  ON CONFLICT (profile, mode) DO UPDATE SET
    score = excluded.score, total = excluded.total, mistakes = excluded.mistakes,
    occurred_at = excluded.occurred_at, id = excluded.id
  WHERE (excluded.score, -excluded.mistakes, excluded.total, excluded.occurred_at, excluded.id)
    > (progress_leaderboard_best.score, -progress_leaderboard_best.mistakes,
       progress_leaderboard_best.total, progress_leaderboard_best.occurred_at, progress_leaderboard_best.id);
END;

CREATE TABLE IF NOT EXISTS progress_schema_migrations (version INTEGER PRIMARY KEY);

-- Backfill existing history once. Replacement (not addition) also makes interrupted runs retryable.
INSERT INTO progress_bird_totals (profile, bird_id, seen, correct, mistakes)
SELECT profile, bird_id, SUM(kind = 'seen'), SUM(kind = 'correct'), SUM(kind = 'mistake')
FROM progress_events
WHERE bird_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM progress_schema_migrations WHERE version = 1)
GROUP BY profile, bird_id
ON CONFLICT (profile, bird_id) DO UPDATE SET
  seen = excluded.seen, correct = excluded.correct, mistakes = excluded.mistakes;

INSERT INTO progress_leaderboard_best (profile, mode, score, total, mistakes, occurred_at, id)
SELECT profile, mode, score, total, mistakes, occurred_at, id
FROM (
  SELECT *, ROW_NUMBER() OVER (
    PARTITION BY profile, mode ORDER BY score DESC, mistakes ASC, total DESC, occurred_at DESC, id DESC
  ) AS personal_rank
  FROM progress_scores
  WHERE NOT EXISTS (SELECT 1 FROM progress_schema_migrations WHERE version = 1)
)
WHERE personal_rank = 1
ON CONFLICT (profile, mode) DO UPDATE SET
  score = excluded.score, total = excluded.total, mistakes = excluded.mistakes,
  occurred_at = excluded.occurred_at, id = excluded.id;

INSERT OR IGNORE INTO progress_schema_migrations (version) VALUES (1);

CREATE TABLE IF NOT EXISTS progress_leaderboard_totals (
  profile TEXT NOT NULL,
  mode INTEGER NOT NULL,
  score INTEGER NOT NULL,
  total INTEGER NOT NULL,
  mistakes INTEGER NOT NULL,
  rounds INTEGER NOT NULL,
  PRIMARY KEY (profile, mode)
);

CREATE INDEX IF NOT EXISTS progress_leaderboard_accuracy
  ON progress_leaderboard_totals(
    mode, (100.0 * score / (score + mistakes)) DESC, mistakes ASC, total DESC, profile COLLATE NOCASE ASC
  ) WHERE score + mistakes > 0;

CREATE TRIGGER IF NOT EXISTS progress_scores_totals_insert
AFTER INSERT ON progress_scores
BEGIN
  INSERT INTO progress_leaderboard_totals (profile, mode, score, total, mistakes, rounds)
  VALUES (NEW.profile, NEW.mode, NEW.score, NEW.total, NEW.mistakes, 1)
  ON CONFLICT (profile, mode) DO UPDATE SET
    score = score + excluded.score,
    total = total + excluded.total,
    mistakes = mistakes + excluded.mistakes,
    rounds = rounds + excluded.rounds;
END;

INSERT INTO progress_leaderboard_totals (profile, mode, score, total, mistakes, rounds)
SELECT profile, mode, SUM(score), SUM(total), SUM(mistakes), COUNT(*)
FROM progress_scores
WHERE NOT EXISTS (SELECT 1 FROM progress_schema_migrations WHERE version = 2)
GROUP BY profile, mode
ON CONFLICT (profile, mode) DO UPDATE SET
  score = excluded.score, total = excluded.total, mistakes = excluded.mistakes, rounds = excluded.rounds;

INSERT OR IGNORE INTO progress_schema_migrations (version) VALUES (2);

-- Pair-aware history leaves legacy tables intact for a safe, repeatable upgrade.
CREATE TABLE IF NOT EXISTS learning_events (
  id TEXT PRIMARY KEY,
  profile TEXT NOT NULL,
  pair TEXT NOT NULL DEFAULT 'pl-en' CHECK (pair IN ('pl-en', 'da-en', 'pl-da')),
  kind TEXT NOT NULL,
  bird_id TEXT,
  occurred_at TEXT NOT NULL,
  settings TEXT
);
CREATE INDEX IF NOT EXISTS learning_events_settings
  ON learning_events(profile, pair, occurred_at DESC, id DESC) WHERE kind = 'settings';
CREATE INDEX IF NOT EXISTS learning_events_daily
  ON learning_events(profile, pair, occurred_at, kind) WHERE kind IN ('correct', 'mistake');

CREATE TABLE IF NOT EXISTS learning_scores (
  id TEXT PRIMARY KEY,
  profile TEXT NOT NULL,
  pair TEXT NOT NULL DEFAULT 'pl-en' CHECK (pair IN ('pl-en', 'da-en', 'pl-da')),
  mode INTEGER NOT NULL,
  score INTEGER NOT NULL,
  total INTEGER NOT NULL,
  mistakes INTEGER NOT NULL,
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS learning_scores_best
  ON learning_scores(profile, pair, mode, score DESC, mistakes ASC, occurred_at DESC, id DESC, total);

CREATE TABLE IF NOT EXISTS learning_bird_totals (
  profile TEXT NOT NULL,
  pair TEXT NOT NULL,
  bird_id TEXT NOT NULL,
  seen INTEGER NOT NULL,
  correct INTEGER NOT NULL,
  mistakes INTEGER NOT NULL,
  PRIMARY KEY (profile, pair, bird_id)
);

CREATE TABLE IF NOT EXISTS learning_leaderboard_totals (
  profile TEXT NOT NULL,
  pair TEXT NOT NULL,
  mode INTEGER NOT NULL,
  score INTEGER NOT NULL,
  total INTEGER NOT NULL,
  mistakes INTEGER NOT NULL,
  rounds INTEGER NOT NULL,
  PRIMARY KEY (profile, pair, mode)
);
CREATE INDEX IF NOT EXISTS learning_leaderboard_accuracy
  ON learning_leaderboard_totals(
    pair, mode, (100.0 * score / (score + mistakes)) DESC, mistakes ASC, total DESC, profile COLLATE NOCASE ASC
  ) WHERE score + mistakes > 0;

CREATE TRIGGER IF NOT EXISTS learning_events_totals_insert
AFTER INSERT ON learning_events
WHEN NEW.bird_id IS NOT NULL
BEGIN
  INSERT INTO learning_bird_totals (profile, pair, bird_id, seen, correct, mistakes)
  VALUES (NEW.profile, NEW.pair, NEW.bird_id, NEW.kind = 'seen', NEW.kind = 'correct', NEW.kind = 'mistake')
  ON CONFLICT (profile, pair, bird_id) DO UPDATE SET
    seen = seen + excluded.seen, correct = correct + excluded.correct, mistakes = mistakes + excluded.mistakes;
END;

CREATE TRIGGER IF NOT EXISTS learning_scores_totals_insert
AFTER INSERT ON learning_scores
BEGIN
  INSERT INTO learning_leaderboard_totals (profile, pair, mode, score, total, mistakes, rounds)
  VALUES (NEW.profile, NEW.pair, NEW.mode, NEW.score, NEW.total, NEW.mistakes, 1)
  ON CONFLICT (profile, pair, mode) DO UPDATE SET
    score = score + excluded.score, total = total + excluded.total,
    mistakes = mistakes + excluded.mistakes, rounds = rounds + excluded.rounds;
END;

-- Forward writes from an older Worker during rollout before copying its history.
CREATE TRIGGER IF NOT EXISTS progress_events_forward_insert
AFTER INSERT ON progress_events
BEGIN
  INSERT OR IGNORE INTO learning_events (id, profile, pair, kind, bird_id, occurred_at, settings)
  VALUES (NEW.id, NEW.profile, 'pl-en', NEW.kind, NEW.bird_id, NEW.occurred_at, NEW.settings);
END;

CREATE TRIGGER IF NOT EXISTS progress_scores_forward_insert
AFTER INSERT ON progress_scores
BEGIN
  INSERT OR IGNORE INTO learning_scores (id, profile, pair, mode, score, total, mistakes, occurred_at)
  VALUES (NEW.id, NEW.profile, 'pl-en', NEW.mode, NEW.score, NEW.total, NEW.mistakes, NEW.occurred_at);
END;

INSERT OR IGNORE INTO learning_events (id, profile, pair, kind, bird_id, occurred_at, settings)
SELECT id, profile, 'pl-en', kind, bird_id, occurred_at, settings FROM progress_events
WHERE NOT EXISTS (SELECT 1 FROM progress_schema_migrations WHERE version = 3);

INSERT OR IGNORE INTO learning_scores (id, profile, pair, mode, score, total, mistakes, occurred_at)
SELECT id, profile, 'pl-en', mode, score, total, mistakes, occurred_at FROM progress_scores
WHERE NOT EXISTS (SELECT 1 FROM progress_schema_migrations WHERE version = 3);

INSERT OR IGNORE INTO progress_schema_migrations (version) VALUES (3);
