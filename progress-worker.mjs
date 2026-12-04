const categories = new Set(["breeding", "migrating", "rare", "exceptional", "historical", "captive"]);
const languagePairs = new Set(["pl-en", "da-en", "pl-da"]);

function response(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin"
    }
  });
}

function normalizeProfile(value) {
  if (typeof value !== "string") return null;
  const name = value.trim().normalize("NFC").toLowerCase();
  return name.length >= 1 && name.length <= 40 && !/[\u0000-\u001f\u007f]/.test(name) ? name : null;
}

function validEvent(event) {
  if (!event || typeof event !== "object"
    || typeof event.id !== "string"
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(event.id)
    || typeof event.occurredAt !== "string"
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(event.occurredAt)
    || !Number.isFinite(Date.parse(event.occurredAt))) return false;
  if (event.kind === "settings") {
    const settings = event.settings;
    return settings && Number.isInteger(settings.mode) && settings.mode >= 0 && settings.mode <= 3
      && Array.isArray(settings.statuses) && settings.statuses.length <= categories.size
      && settings.statuses.every(status => categories.has(status))
      && new Set(settings.statuses).size === settings.statuses.length;
  }
  if (event.kind === "score") {
    const score = event.score;
    return score && Number.isInteger(score.mode) && score.mode >= 1 && score.mode <= 3
      && Number.isInteger(score.score) && score.score >= 0 && score.score <= 5
      && Number.isInteger(score.total) && score.total >= 1 && score.total <= 5
      && score.score <= score.total
      && Number.isSafeInteger(score.mistakes) && score.mistakes >= 0;
  }
  return ["seen", "correct", "mistake"].includes(event.kind)
    && typeof event.birdId === "string" && event.birdId.length > 0 && event.birdId.length <= 120;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const allowedOrigins = (env.ALLOWED_ORIGINS || "").split(",").map(item => item.trim());
    if (!origin || !allowedOrigins.includes(origin)) return new Response("Origin not allowed", { status: 403 });
    if (request.method === "OPTIONS") return response(null, 200, origin);
    const url = new URL(request.url);
    if (!["/progress", "/progress/details", "/leaderboard"].includes(url.pathname)) return response({ error: "Not found." }, 404, origin);
    if (url.pathname === "/leaderboard" && request.method !== "GET") {
      return response({ error: "Method not allowed." }, 405, origin);
    }
    if (url.pathname === "/progress/details" && request.method !== "POST") {
      return response({ error: "Method not allowed." }, 405, origin);
    }
    if (!["GET", "POST"].includes(request.method)) return response({ error: "Method not allowed." }, 405, origin);
    if (!env.PROGRESS_DB) return response({ error: "Progress database is not configured." }, 503, origin);

    try {
      const dailyQuery = "SELECT substr(occurred_at, 1, 10) AS day, SUM(kind = 'correct') AS correct, SUM(kind = 'mistake') AS mistakes FROM learning_events WHERE profile = ? AND pair = ? AND kind IN ('correct', 'mistake') AND occurred_at >= ? AND occurred_at < ? GROUP BY substr(occurred_at, 1, 10) ORDER BY day";
      if (url.pathname === "/progress/details") {
        const text = await request.text();
        if (text.length > 65536) return response({ error: "Too many pending events; sync progress before viewing details." }, 413, origin);
        let body;
        try { body = JSON.parse(text); } catch { return response({ error: "Invalid JSON." }, 400, origin); }
        const profile = normalizeProfile(body?.profile);
        const pair = body?.pair;
        const ids = body?.pendingIds;
        const day = body?.today;
        if (!profile || !languagePairs.has(pair) || !Array.isArray(ids)
          || !ids.every(id => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))
          || typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)
          || !Number.isFinite(Date.parse(`${day}T00:00:00.000Z`))
          || new Date(`${day}T00:00:00.000Z`).toISOString().slice(0, 10) !== day) {
          return response({ error: "Invalid details request." }, 400, origin);
        }
        const start = new Date(Date.parse(`${day}T00:00:00.000Z`) - 29 * 86400000).toISOString();
        const end = new Date(Date.parse(`${day}T00:00:00.000Z`) + 86400000).toISOString();
        const results = await env.PROGRESS_DB.batch([
          env.PROGRESS_DB.prepare("SELECT bird_id AS birdId, seen, correct, mistakes FROM learning_bird_totals WHERE profile = ? AND pair = ? ORDER BY bird_id").bind(profile, pair),
          env.PROGRESS_DB.prepare(dailyQuery).bind(profile, pair, start, end),
          env.PROGRESS_DB.prepare("SELECT id FROM learning_events WHERE profile = ? AND pair = ? AND id IN (SELECT value FROM json_each(?))").bind(profile, pair, JSON.stringify(ids))
        ]);
        return response({ birds: results[0].results, daily: results[1].results, acceptedIds: results[2].results.map(row => row.id) }, 200, origin);
      }
      if (request.method === "GET") {
        const pair = url.searchParams.get("pair") ?? "pl-en";
        if (!languagePairs.has(pair)) return response({ error: "Invalid language pair." }, 400, origin);
        if (url.pathname === "/leaderboard") {
          const leaders = await env.PROGRESS_DB.batch([1, 2, 3].map(mode => env.PROGRESS_DB.prepare(
            `SELECT profile, mode, score, total, mistakes, rounds, accuracy, overallCorrect,
                    accuracy * overallCorrect / (overallCorrect + 10.0) AS weightedScore
             FROM (
               SELECT t.profile, t.mode, t.score, t.total, t.mistakes, t.rounds,
                      100.0 * t.score / (t.score + t.mistakes) AS accuracy,
                      COALESCE(a.score, 0) + COALESCE(b.score, 0) + COALESCE(c.score, 0) AS overallCorrect
               FROM learning_leaderboard_totals AS t
               LEFT JOIN learning_leaderboard_totals AS a ON a.profile = t.profile AND a.pair = t.pair AND a.mode = 1
               LEFT JOIN learning_leaderboard_totals AS b ON b.profile = t.profile AND b.pair = t.pair AND b.mode = 2
               LEFT JOIN learning_leaderboard_totals AS c ON c.profile = t.profile AND c.pair = t.pair AND c.mode = 3
               WHERE t.pair = ? AND t.mode = ? AND t.score + t.mistakes > 0
             )
             ORDER BY weightedScore DESC, mistakes ASC, total DESC, profile COLLATE NOCASE ASC LIMIT 3`
          ).bind(pair, mode)));
          return response({ scores: leaders.flatMap(result => result.results) }, 200, origin);
        }
        const profile = normalizeProfile(url.searchParams.get("profile"));
        if (!profile) return response({ error: "Enter a profile name of 1–40 characters." }, 400, origin);
        const stats = await env.PROGRESS_DB.prepare(
          "SELECT bird_id AS birdId, seen, correct, mistakes FROM learning_bird_totals WHERE profile = ? AND pair = ? ORDER BY bird_id"
        ).bind(profile, pair).all();
        const latest = await env.PROGRESS_DB.prepare(
          "SELECT settings, occurred_at AS occurredAt, id FROM learning_events WHERE profile = ? AND pair = ? AND kind = 'settings' ORDER BY occurred_at DESC, id DESC LIMIT 1"
        ).bind(profile, pair).first();
        const scoreRows = await env.PROGRESS_DB.batch([1, 2, 3].map(mode => env.PROGRESS_DB.prepare(
          "SELECT mode, score, total, mistakes, occurred_at, id FROM learning_scores WHERE profile = ? AND pair = ? AND mode = ? ORDER BY score DESC, mistakes ASC, occurred_at DESC, id DESC LIMIT 1"
        ).bind(profile, pair, mode)));
        const scores = scoreRows.flatMap(result => result.results);
        scores.sort((a, b) => b.score - a.score || a.mistakes - b.mistakes
          || b.occurred_at.localeCompare(a.occurred_at) || b.id.localeCompare(a.id));
        return response({
          birds: stats.results,
          settings: latest ? { value: JSON.parse(latest.settings), occurredAt: latest.occurredAt, id: latest.id } : null,
          scores: scores.map(({ mode, score, total, mistakes }) => ({ mode, score, total, mistakes }))
        }, 200, origin);
      }

      const bodyText = await request.text();
      if (bodyText.length > 65536) return response({ error: "Request is too large." }, 413, origin);
      let body;
      try {
        body = JSON.parse(bodyText);
      } catch {
        return response({ error: "Invalid JSON." }, 400, origin);
      }
      const profile = normalizeProfile(body && body.profile);
      const pair = body?.pair === undefined ? "pl-en" : body.pair;
      if (!profile || !languagePairs.has(pair) || !Array.isArray(body.events) || body.events.length < 1 || body.events.length > 100
        || !body.events.every(event => validEvent(event) && (event.pair === undefined || event.pair === pair))) {
        return response({ error: "Invalid profile, language pair or progress events." }, 400, origin);
      }
      const statement = "INSERT OR IGNORE INTO learning_events (id, profile, pair, kind, bird_id, occurred_at, settings) VALUES (?, ?, ?, ?, ?, ?, ?)";
      const scoreStatement = "INSERT OR IGNORE INTO learning_scores (id, profile, pair, mode, score, total, mistakes, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)";
      await env.PROGRESS_DB.batch(body.events.map(event => event.kind === "score"
        ? env.PROGRESS_DB.prepare(scoreStatement).bind(
          event.id, profile, pair, event.score.mode, event.score.score, event.score.total, event.score.mistakes, event.occurredAt
        )
        : env.PROGRESS_DB.prepare(statement).bind(
          event.id, profile, pair, event.kind, event.kind === "settings" ? null : event.birdId,
          event.occurredAt, event.kind === "settings" ? JSON.stringify(event.settings) : null
        )));
      return response({ saved: body.events.length }, 200, origin);
    } catch (error) {
      console.error("Progress service error:", error);
      return response({ error: "Could not access progress. Please try again." }, 500, origin);
    }
  }
};
