import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import worker from "../progress-worker.mjs";

const [major, minor] = process.versions.node.split(".").map(Number);
const sqlite = major >= 24 || (major === 23 && minor >= 4) || (major === 22 && minor >= 13)
  ? await import("node:sqlite") : null;
const origin = "https://trycja.github.io";

async function setup({ legacy = false } = {}) {
  const db = new sqlite.DatabaseSync(":memory:");
  const schema = await readFile(new URL("../progress-schema.sql", import.meta.url), "utf8");
  db.exec(legacy ? schema.slice(0, schema.indexOf("CREATE INDEX IF NOT EXISTS progress_events_settings")) : schema);
  const queries = [];
  const binding = {
    prepare(sql) {
      function all(params = []) {
        queries.push({ sql, params });
        return { results: db.prepare(sql).all(...params) };
      }
      return {
        all() { return all(); },
        bind(...params) {
          return {
            run() {
              return db.prepare(sql).columns().length ? all(params) : db.prepare(sql).run(...params);
            },
            all() { return all(params); },
            first() { return all(params).results[0] || null; }
          };
        }
      };
    },
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const results = statements.map(statement => statement.run());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
  };
  const env = { ALLOWED_ORIGINS: origin, PROGRESS_DB: binding };
  function call(method, profile, events, path = "/progress", pair) {
    const url = new URL(`https://worker.example${path}`);
    if (method === "GET" && path === "/progress") url.searchParams.set("profile", profile);
    if (method === "GET" && pair !== undefined) url.searchParams.set("pair", pair);
    return worker.fetch(new Request(url, {
      method,
      headers: { Origin: origin, "Content-Type": "application/json" },
      ...(method === "POST" ? { body: JSON.stringify({ profile, pair, events }) } : {})
    }), env);
  }
  function callLeaderboard(method = "GET", pair) {
    return call(method, "", [], "/leaderboard", pair);
  }
  function seedLegacy(profile, events) {
    for (const event of events) {
      if (event.kind === "score") db.prepare(
        "INSERT OR IGNORE INTO progress_scores (id, profile, mode, score, total, mistakes, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).run(event.id, profile, event.score.mode, event.score.score, event.score.total, event.score.mistakes, event.occurredAt);
      else db.prepare(
        "INSERT OR IGNORE INTO progress_events (id, profile, kind, bird_id, occurred_at, settings) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(event.id, profile, event.kind, event.birdId || null, event.occurredAt,
        event.kind === "settings" ? JSON.stringify(event.settings) : null);
    }
  }
  return { db, call, callLeaderboard, queries, schema, seedLegacy };
}

function event(id, kind, extra = {}) {
  return { id: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`, kind, occurredAt: "2026-01-01T00:00:00.000Z", ...extra };
}

function weighted(row, overallCorrect = row.score) {
  return { ...row, overallCorrect, weightedScore: row.accuracy * overallCorrect / (overallCorrect + 10) };
}

test("syncs profiles independently and retries events without double-counting", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call } = await setup();
  try {
    const events = [
      event(1, "seen", { birdId: "Columba livia" }),
      event(2, "mistake", { birdId: "Columba livia" }),
      event(3, "correct", { birdId: "Columba livia" }),
      event(4, "settings", { settings: { mode: 3, statuses: ["breeding"], practice: true } })
    ];
    assert.equal((await call("POST", "  Bird Fan  ", events)).status, 200);
    assert.equal((await call("POST", "bird fan", events)).status, 200);
    assert.equal((await call("POST", "other", [event(5, "seen", { birdId: "Columba livia" })])).status, 200);
    const data = await (await call("GET", "BIRD FAN")).json();
    assert.deepEqual(data.birds, [{ birdId: "Columba livia", seen: 1, correct: 1, mistakes: 1 }]);
    assert.deepEqual(data.settings.value, { mode: 3, statuses: ["breeding"], practice: true });
    assert.deepEqual(data.scores, []);
    assert.equal((await (await call("GET", "other")).json()).birds[0].seen, 1);
  } finally {
    db.close();
  }
});

test("details returns daily counts and accepted pending IDs for the selected profile and pair", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call } = await setup();
  try {
    const events = [
      event(10, "correct", { birdId: "bird", occurredAt: "2026-01-02T00:00:00.000Z" }),
      event(11, "mistake", { birdId: "bird", occurredAt: "2026-01-31T23:59:59.999Z" }),
      event(12, "correct", { birdId: "bird", occurredAt: "2026-01-01T23:59:59.999Z" }),
      event(13, "correct", { birdId: "bird", occurredAt: "2026-02-01T00:00:00.000Z" })
    ];
    assert.equal((await call("POST", "profile", events, "/progress", "pl-da")).status, 200);
    const request = new Request("https://worker.example/progress/details", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ profile: "profile", pair: "pl-da", today: "2026-01-31", pendingIds: [events[0].id, event(99, "seen").id] })
    });
    const env = {
      ALLOWED_ORIGINS: origin,
      PROGRESS_DB: {
        prepare(sql) {
          return { bind(...args) { return { run() { return { results: db.prepare(sql).all(...args) }; } }; } };
        },
        async batch(statements) { return statements.map(statement => statement.run()); }
      }
    };
    const response = await worker.fetch(request, env);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.deepEqual(result.daily, [
      { day: "2026-01-02", correct: 1, mistakes: 0 },
      { day: "2026-01-31", correct: 0, mistakes: 1 }
    ]);
    assert.deepEqual(result.acceptedIds, [events[0].id]);
    assert.equal(result.birds[0].correct, 3);
    assert.equal(result.birds[0].mistakes, 1);
  } finally {
    db.close();
  }
});

test("keeps the best score per mode and breaks ties by fewer mistakes", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call } = await setup();
  try {
    const scores = [
      event(1, "score", { score: { mode: 1, score: 4, total: 5, mistakes: 0 } }),
      event(2, "score", { score: { mode: 1, score: 5, total: 5, mistakes: 2 } }),
      event(3, "score", { score: { mode: 1, score: 5, total: 5, mistakes: 1 } }),
      event(4, "score", { score: { mode: 2, score: 3, total: 3, mistakes: 0 } })
    ];
    assert.equal((await call("POST", "profile", scores)).status, 200);
    assert.equal((await call("POST", "profile", [scores[2]])).status, 200);
    const data = await (await call("GET", "profile")).json();
    assert.deepEqual(data.scores, [
      { mode: 1, score: 5, total: 5, mistakes: 1 },
      { mode: 2, score: 3, total: 3, mistakes: 0 }
    ]);
    assert.deepEqual((await (await call("GET", "other")).json()).scores, []);
  } finally {
    db.close();
  }
});

test("ranks the top three profiles per game by weighted accuracy", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call, callLeaderboard } = await setup();
  try {
    const scores = [
      event(1, "score", { score: { mode: 1, score: 5, total: 5, mistakes: 2 } }),
      event(2, "score", { score: { mode: 1, score: 4, total: 5, mistakes: 1 } }),
      event(3, "score", { score: { mode: 1, score: 5, total: 5, mistakes: 0 } }),
      event(4, "score", { score: { mode: 1, score: 4, total: 5, mistakes: 1 } }),
      event(5, "score", { score: { mode: 1, score: 3, total: 5, mistakes: 2 } }),
      event(6, "score", { score: { mode: 2, score: 3, total: 3, mistakes: 1 } })
    ];
    for (const [index, profile] of ["alpha", "beta", "charlie", "delta", "echo", "alpha"].entries()) {
      assert.equal((await call("POST", profile, [scores[index]])).status, 200);
    }
    const data = await (await callLeaderboard()).json();
    assert.deepEqual(data.scores, [
      weighted({ profile: "charlie", mode: 1, score: 5, total: 5, mistakes: 0, rounds: 1, accuracy: 100 }),
      weighted({ profile: "alpha", mode: 1, score: 5, total: 5, mistakes: 2, rounds: 1, accuracy: 500 / 7 }, 8),
      weighted({ profile: "beta", mode: 1, score: 4, total: 5, mistakes: 1, rounds: 1, accuracy: 80 }),
      weighted({ profile: "alpha", mode: 2, score: 3, total: 3, mistakes: 1, rounds: 1, accuracy: 75 }, 8)
    ]);
    assert.equal((await callLeaderboard("POST")).status, 405);
  } finally {
    db.close();
  }
});

test("rewards experience across games and keeps language pairs separate", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call, callLeaderboard } = await setup();
  try {
    const experienced = Array.from({ length: 20 }, (_, i) =>
      event(i + 1, "score", { score: { mode: 2, score: 5, total: 5, mistakes: i < 3 ? 3 : 2 } }));
    const otherGame = Array.from({ length: 20 }, (_, i) =>
      event(i + 21, "score", { score: { mode: 1, score: 5, total: 5, mistakes: 0 } }));
    await call("POST", "experienced", experienced, "/progress", "pl-en");
    await call("POST", "new", [event(41, "score", { score: { mode: 2, score: 1, total: 1, mistakes: 0 } })], "/progress", "pl-en");
    await call("POST", "new", otherGame, "/progress", "da-en");
    await call("POST", "veteran", [
      ...otherGame.map((entry, i) => ({ ...entry, id: event(i + 42, "score").id })),
      event(62, "score", { score: { mode: 2, score: 1, total: 1, mistakes: 0 } })
    ], "/progress", "pl-en");
    const leaders = (await (await callLeaderboard("GET", "pl-en")).json()).scores.filter(row => row.mode === 2);
    assert.deepEqual(leaders.map(row => row.profile), ["veteran", "experienced", "new"]);
    assert.deepEqual(leaders.map(row => row.overallCorrect), [101, 100, 1]);
    assert.ok(Math.abs(leaders[1].accuracy - 70) < 0.1);
    assert.ok(Math.abs(leaders[1].weightedScore - 63.6) < 0.1);
    assert.ok(Math.abs(leaders[2].weightedScore - 9.1) < 0.1);
  } finally {
    db.close();
  }
});

test("rejects invalid batches without saving any events", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call } = await setup();
  try {
    const good = event(1, "seen", { birdId: "Columba livia" });
    const bad = event(2, "settings", { settings: { mode: 9, statuses: [] } });
    assert.equal((await call("POST", "profile", [good, bad])).status, 400);
    assert.deepEqual((await (await call("GET", "profile")).json()).birds, []);
    assert.equal((await call("POST", "profile", [event(3, "score", { score: { mode: 0, score: 6, total: 5, mistakes: -1 } })])).status, 400);
    assert.deepEqual((await (await call("GET", "profile")).json()).scores, []);
    assert.equal((await call("POST", " ", [good])).status, 400);
  } finally {
    db.close();
  }
});

test("keeps the newest settings when an older device synchronizes later", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call } = await setup();
  try {
    const newer = event(1, "settings", { occurredAt: "2026-01-02T00:00:00.000Z", settings: { mode: 3, statuses: ["rare"] } });
    const older = event(2, "settings", { settings: { mode: 1, statuses: [] } });
    assert.equal((await call("POST", "profile", [newer])).status, 200);
    assert.equal((await call("POST", "profile", [older])).status, 200);
    const data = await (await call("GET", "profile")).json();
    assert.deepEqual(data.settings.value, newer.settings);
  } finally {
    db.close();
  }
});

test("backfills existing history and safely reapplies the schema without double-counting", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call, callLeaderboard, schema, seedLegacy } = await setup({ legacy: true });
  try {
    seedLegacy("profile", [
      event(1, "seen", { birdId: "bird" }),
      event(2, "correct", { birdId: "bird" }),
      event(3, "settings", { settings: { mode: 1, statuses: [] } }),
      event(4, "score", { score: { mode: 1, score: 3, total: 3, mistakes: 0 } }),
      event(5, "score", { occurredAt: "2026-01-02T00:00:00.000Z", score: { mode: 1, score: 3, total: 5, mistakes: 0 } }),
      event(6, "score", { occurredAt: "2026-01-03T00:00:00.000Z", score: { mode: 1, score: 3, total: 4, mistakes: 0 } })
    ]);
    db.exec(schema);
    const before = await (await call("GET", "profile")).json();
    assert.deepEqual(before.birds, [{ birdId: "bird", seen: 1, correct: 1, mistakes: 0 }]);
    assert.deepEqual(before.scores, [{ mode: 1, score: 3, total: 4, mistakes: 0 }]);
    assert.deepEqual((await (await callLeaderboard()).json()).scores,
      [weighted({ profile: "profile", mode: 1, score: 9, total: 12, mistakes: 0, rounds: 3, accuracy: 100 })]);
    db.exec(schema);
    assert.deepEqual(await (await call("GET", "profile")).json(), before);
    const next = event(7, "mistake", { birdId: "bird" });
    await call("POST", "profile", [next, next]);
    db.exec("DELETE FROM progress_schema_migrations");
    db.exec(schema);
    db.exec(schema);
    assert.deepEqual((await (await call("GET", "profile")).json()).birds,
      [{ birdId: "bird", seen: 1, correct: 1, mistakes: 1 }]);
    await call("POST", "profile", [event(8, "score", { score: { mode: 1, score: 4, total: 5, mistakes: 1 } })]);
    assert.deepEqual((await (await callLeaderboard()).json()).scores,
      [weighted({ profile: "profile", mode: 1, score: 13, total: 17, mistakes: 1, rounds: 4, accuracy: 100 * 13 / 14 })]);
  } finally {
    db.close();
  }
});

test("uses indexed summaries even with a large event and score history", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call, callLeaderboard, queries } = await setup();
  try {
    db.exec(`
      WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i + 1 FROM n WHERE i < 20000)
      INSERT INTO learning_events (id, profile, kind, bird_id, occurred_at)
      SELECT 'seen-' || i, 'profile', 'seen', 'bird', '2026-01-01T00:00:00.000Z' FROM n;
      WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i + 1 FROM n WHERE i < 20000)
      INSERT INTO learning_scores (id, profile, mode, score, total, mistakes, occurred_at)
      SELECT 'score-' || i, 'profile', 1, 5, 5, i, '2026-01-01T00:00:00.000Z' FROM n;
    `);
    const data = await (await call("GET", "profile")).json();
    assert.deepEqual(data.birds, [{ birdId: "bird", seen: 20000, correct: 0, mistakes: 0 }]);
    assert.deepEqual(data.scores, [{ mode: 1, score: 5, total: 5, mistakes: 1 }]);
    assert.equal((await (await callLeaderboard()).json()).scores.length, 1);
    for (const { sql, params } of queries) {
      const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params).map(row => row.detail).join("\n");
      assert.match(plan, /SEARCH .* USING (?:COVERING )?INDEX/, sql);
      assert.doesNotMatch(plan, /SCAN /, sql);
      if (sql.includes("AS weightedScore")) assert.match(plan, /TEMP B-TREE FOR ORDER BY/, sql);
      else assert.doesNotMatch(plan, /TEMP B-TREE/, sql);
      if (!sql.includes("learning_bird_totals")) assert.match(sql, /LIMIT [13]$/);
    }
    assert.equal(queries.length, 8);
  } finally {
    db.close();
  }
});

test("preserves personal best scores while leaderboard matches cumulative attempt totals", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call, callLeaderboard } = await setup();
  try {
    for (const [index, profile] of ["alpha", "beta", "charlie", "delta", "echo"].entries()) {
      const events = Array.from({ length: 30 }, (_, i) => event(index * 30 + i + 1, "score", {
        occurredAt: `2026-01-01T00:00:00.${String(i).padStart(3, "0")}Z`,
        score: { mode: i % 3 + 1, score: (i + index) % 6, total: 5, mistakes: i % 4 }
      }));
      assert.equal((await call("POST", profile, [...events].reverse())).status, 200);
      const expected = new Map();
      for (const row of db.prepare("SELECT mode, score, total, mistakes FROM learning_scores WHERE profile = ? ORDER BY score DESC, mistakes ASC, occurred_at DESC, id DESC").all(profile)) {
        if (!expected.has(row.mode)) expected.set(row.mode, { ...row });
      }
      assert.deepEqual((await (await call("GET", profile)).json()).scores, [...expected.values()]);
    }
    const expected = db.prepare(`
      WITH totals AS (
        SELECT profile, mode, SUM(score) AS score, SUM(total) AS total,
          SUM(mistakes) AS mistakes, COUNT(*) AS rounds,
          100.0 * SUM(score) / (SUM(score) + SUM(mistakes)) AS accuracy
        FROM learning_scores GROUP BY profile, mode HAVING SUM(score) + SUM(mistakes) > 0
      ), weighted AS (
        SELECT *, SUM(score) OVER (PARTITION BY profile) AS overallCorrect
        FROM totals
      ), ranked_scores AS (
        SELECT *, accuracy * overallCorrect / (overallCorrect + 10.0) AS weightedScore,
          ROW_NUMBER() OVER (
            PARTITION BY mode ORDER BY accuracy * overallCorrect / (overallCorrect + 10.0) DESC,
              mistakes ASC, total DESC, profile COLLATE NOCASE ASC
          ) AS leaderboard_rank FROM weighted
      )
      SELECT profile, mode, score, total, mistakes, rounds, accuracy, overallCorrect, weightedScore FROM ranked_scores
      WHERE leaderboard_rank <= 3 ORDER BY mode, leaderboard_rank
    `).all().map(row => ({ ...row }));
    assert.deepEqual((await (await callLeaderboard()).json()).scores, expected);
  } finally {
    db.close();
  }
});

test("accumulates all rounds once and weights accuracy by attempts, including Connect mistakes", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call, callLeaderboard } = await setup();
  try {
    const scores = [
      event(1, "score", { score: { mode: 1, score: 1, total: 1, mistakes: 0 } }),
      event(2, "score", { score: { mode: 1, score: 0, total: 5, mistakes: 5 } }),
      event(3, "score", { score: { mode: 2, score: 5, total: 5, mistakes: 2 } }),
      event(4, "score", { score: { mode: 2, score: 3, total: 3, mistakes: 0 } }),
      event(5, "score", { score: { mode: 3, score: 0, total: 5, mistakes: 5 } })
    ];
    assert.equal((await call("POST", "profile", scores)).status, 200);
    assert.equal((await call("POST", "PROFILE", scores)).status, 200);
    assert.deepEqual((await (await callLeaderboard()).json()).scores, [
      weighted({ profile: "profile", mode: 1, score: 1, total: 6, mistakes: 5, rounds: 2, accuracy: 100 / 6 }, 9),
      weighted({ profile: "profile", mode: 2, score: 8, total: 8, mistakes: 2, rounds: 2, accuracy: 80 }, 9),
      weighted({ profile: "profile", mode: 3, score: 0, total: 5, mistakes: 5, rounds: 1, accuracy: 0 }, 9)
    ]);
  } finally {
    db.close();
  }
});

test("upgrades the best-round schema and retries cumulative backfill without double-counting", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call, callLeaderboard, schema, seedLegacy } = await setup({ legacy: true });
  try {
    const oldSchema = schema.slice(0, schema.indexOf("CREATE TABLE IF NOT EXISTS progress_leaderboard_totals"));
    db.exec(oldSchema);
    const scores = [
      event(1, "score", { score: { mode: 2, score: 5, total: 5, mistakes: 2 } }),
      event(2, "score", { score: { mode: 2, score: 3, total: 3, mistakes: 0 } })
    ];
    seedLegacy("profile", scores);
    db.exec(schema);
    db.exec(schema);
    const expected = [weighted({ profile: "profile", mode: 2, score: 8, total: 8, mistakes: 2, rounds: 2, accuracy: 80 })];
    assert.deepEqual((await (await callLeaderboard()).json()).scores, expected);
    await call("POST", "profile", scores);
    db.exec("DELETE FROM progress_schema_migrations WHERE version = 2");
    db.exec(schema);
    db.exec(schema);
    assert.deepEqual((await (await callLeaderboard()).json()).scores, expected);
    await call("POST", "profile", [event(3, "score", { score: { mode: 2, score: 2, total: 2, mistakes: 3 } })]);
    assert.deepEqual((await (await callLeaderboard()).json()).scores,
      [weighted({ profile: "profile", mode: 2, score: 10, total: 10, mistakes: 5, rounds: 3, accuracy: 100 * 10 / 15 })]);
  } finally {
    db.close();
  }
});

test("breaks weighted ties by fewer mistakes then more questions and excludes no-attempt scores", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call, callLeaderboard } = await setup();
  try {
    await call("POST", "more-mistakes", [event(1, "score", { score: { mode: 1, score: 4, total: 5, mistakes: 4 } })]);
    await call("POST", "fewer-mistakes", [event(2, "score", { score: { mode: 1, score: 1, total: 2, mistakes: 1 } })]);
    await call("POST", "more-questions", [event(3, "score", { score: { mode: 1, score: 1, total: 5, mistakes: 1 } })]);
    await call("POST", "no-attempts", [event(4, "score", { score: { mode: 1, score: 0, total: 5, mistakes: 0 } })]);
    await call("POST", "fewer-mistakes", [event(5, "score", { score: { mode: 2, score: 3, total: 3, mistakes: 0 } })]);
    await call("POST", "more-questions", [event(6, "score", { score: { mode: 2, score: 3, total: 3, mistakes: 0 } })]);
    const data = await (await callLeaderboard()).json();
    const modeOne = data.scores.filter(row => row.mode === 1);
    assert.deepEqual(modeOne.map(row => row.profile), ["more-questions", "fewer-mistakes", "more-mistakes"]);
    assert.ok(modeOne.every(row => row.accuracy === 50 && row.overallCorrect === 4));
  } finally {
    db.close();
  }
});

test("rolls back summaries together with a failed event batch", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async t => {
  const { db, call, callLeaderboard } = await setup();
  t.mock.method(console, "error", () => {});
  try {
    db.exec(`
      CREATE TRIGGER reject_test_event BEFORE INSERT ON learning_events
      WHEN NEW.bird_id = 'reject'
      BEGIN SELECT RAISE(ABORT, 'Test write failure'); END;
    `);
    const result = await call("POST", "profile", [
      event(1, "seen", { birdId: "bird" }),
      event(2, "score", { score: { mode: 1, score: 5, total: 5, mistakes: 0 } }),
      event(3, "seen", { birdId: "reject" })
    ]);
    assert.equal(result.status, 500);
    assert.deepEqual(await (await call("GET", "profile")).json(), { birds: [], settings: null, scores: [] });
    assert.deepEqual((await (await callLeaderboard()).json()).scores, []);
  } finally {
    db.close();
  }
});

test("isolates bird counts, settings, personal scores and rankings for every language pair", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call, callLeaderboard, queries } = await setup();
  try {
    for (const [index, pair] of ["pl-en", "da-en", "pl-da"].entries()) {
      const events = [
        ...Array.from({ length: index + 1 }, (_, i) => event(index * 10 + i + 1, "seen", { birdId: "bird", pair })),
        event(index * 10 + 5, "settings", { pair, settings: { mode: index + 1, statuses: ["rare"] } }),
        event(index * 10 + 6, "score", { pair, score: { mode: 1, score: index + 1, total: 5, mistakes: 4 - index } })
      ];
      assert.equal((await call("POST", "profile", events, "/progress", pair)).status, 200);
      assert.equal((await call("POST", "profile", events, "/progress", pair)).status, 200);
      const data = await (await call("GET", "profile", undefined, "/progress", pair)).json();
      assert.deepEqual(data.birds, [{ birdId: "bird", seen: index + 1, correct: 0, mistakes: 0 }]);
      assert.equal(data.settings.value.mode, index + 1);
      assert.equal(data.scores[0].score, index + 1);
      const leaders = (await (await callLeaderboard("GET", pair)).json()).scores;
      assert.equal(leaders.length, 1);
      assert.equal(leaders[0].score, index + 1);
      assert.equal(leaders[0].rounds, 1);
      assert.equal(leaders[0].accuracy, 20 * (index + 1));
    }
    for (const { sql, params } of queries) {
      const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params).map(row => row.detail).join("\n");
      assert.match(plan, /SEARCH .* USING (?:COVERING )?INDEX/);
      assert.doesNotMatch(plan, /SCAN /);
      if (sql.includes("AS weightedScore")) assert.match(plan, /TEMP B-TREE FOR ORDER BY/);
      else assert.doesNotMatch(plan, /TEMP B-TREE/);
    }
  } finally {
    db.close();
  }
});

test("upgrades cumulative history to Polish-English and forwards legacy rollout writes exactly once", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call, callLeaderboard, schema, seedLegacy } = await setup({ legacy: true });
  try {
    db.exec(schema.slice(0, schema.indexOf("-- Pair-aware history")));
    const old = [
      event(1, "seen", { birdId: "bird" }),
      event(2, "score", { score: { mode: 2, score: 5, total: 5, mistakes: 2 } })
    ];
    seedLegacy("profile", old);
    db.exec(schema);
    seedLegacy("profile", [
      event(3, "correct", { birdId: "bird" }),
      event(4, "score", { score: { mode: 2, score: 3, total: 3, mistakes: 0 } })
    ]);
    db.exec("DELETE FROM progress_schema_migrations WHERE version = 3");
    db.exec(schema);
    db.exec(schema);
    assert.equal((await call("POST", "profile", old)).status, 200);
    assert.deepEqual((await (await call("GET", "profile")).json()).birds,
      [{ birdId: "bird", seen: 1, correct: 1, mistakes: 0 }]);
    assert.deepEqual((await (await callLeaderboard()).json()).scores,
      [weighted({ profile: "profile", mode: 2, score: 8, total: 8, mistakes: 2, rounds: 2, accuracy: 80 })]);
    for (const pair of ["da-en", "pl-da"]) {
      assert.deepEqual(await (await call("GET", "profile", undefined, "/progress", pair)).json(),
        { birds: [], settings: null, scores: [] });
      assert.deepEqual((await (await callLeaderboard("GET", pair)).json()).scores, []);
    }
  } finally {
    db.close();
  }
});

test("rejects unsupported pairs and mixed-pair batches without saving events", { skip: !sqlite && "A Node version with built-in SQLite is required" }, async () => {
  const { db, call, callLeaderboard } = await setup();
  try {
    assert.equal((await call("GET", "profile", undefined, "/progress", "pl-de")).status, 400);
    assert.equal((await callLeaderboard("GET", "pl-de")).status, 400);
    const good = event(1, "seen", { birdId: "bird", pair: "da-en" });
    const mixed = event(2, "seen", { birdId: "bird", pair: "pl-da" });
    assert.equal((await call("POST", "profile", [good], "/progress", "pl-de")).status, 400);
    assert.equal((await call("POST", "profile", [good, mixed], "/progress", "da-en")).status, 400);
    assert.deepEqual((await (await call("GET", "profile", undefined, "/progress", "da-en")).json()).birds, []);
  } finally {
    db.close();
  }
});
