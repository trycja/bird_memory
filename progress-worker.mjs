const categories = new Set(["breeding", "migrating", "rare", "exceptional", "historical", "captive"]);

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
    if (!["/progress", "/leaderboard"].includes(url.pathname)) return response({ error: "Not found." }, 404, origin);
    if (url.pathname === "/leaderboard" && request.method !== "GET") {
      return response({ error: "Method not allowed." }, 405, origin);
    }
    if (!["GET", "POST"].includes(request.method)) return response({ error: "Method not allowed." }, 405, origin);
    if (!env.PROGRESS_DB) return response({ error: "Progress database is not configured." }, 503, origin);

    try {
      if (request.method === "GET") {
        if (url.pathname === "/leaderboard") {
          const leaders = await env.PROGRESS_DB.prepare(
            "WITH personal_scores AS (SELECT profile, mode, score, total, mistakes, occurred_at, id, ROW_NUMBER() OVER (PARTITION BY profile, mode ORDER BY score DESC, mistakes ASC, total DESC, occurred_at DESC, id DESC) AS personal_rank FROM progress_scores), ranked_scores AS (SELECT profile, mode, score, total, mistakes, ROW_NUMBER() OVER (PARTITION BY mode ORDER BY score DESC, mistakes ASC, total DESC, profile COLLATE NOCASE ASC) AS leaderboard_rank FROM personal_scores WHERE personal_rank = 1) SELECT profile, mode, score, total, mistakes FROM ranked_scores WHERE leaderboard_rank <= 3 ORDER BY mode, leaderboard_rank"
          ).all();
          return response({ scores: leaders.results }, 200, origin);
        }
        const profile = normalizeProfile(url.searchParams.get("profile"));
        if (!profile) return response({ error: "Enter a profile name of 1–40 characters." }, 400, origin);
        const stats = await env.PROGRESS_DB.prepare(
          "SELECT bird_id AS birdId, SUM(kind = 'seen') AS seen, SUM(kind = 'correct') AS correct, SUM(kind = 'mistake') AS mistakes FROM progress_events WHERE profile = ? AND bird_id IS NOT NULL GROUP BY bird_id"
        ).bind(profile).all();
        const latest = await env.PROGRESS_DB.prepare(
          "SELECT settings, occurred_at AS occurredAt, id FROM progress_events WHERE profile = ? AND kind = 'settings' ORDER BY occurred_at DESC, id DESC LIMIT 1"
        ).bind(profile).first();
        const scoreRows = await env.PROGRESS_DB.prepare(
          "SELECT mode, score, total, mistakes FROM progress_scores WHERE profile = ? ORDER BY score DESC, mistakes ASC, occurred_at DESC, id DESC"
        ).bind(profile).all();
        const scores = new Map();
        for (const row of scoreRows.results) {
          if (!scores.has(row.mode)) scores.set(row.mode, row);
        }
        return response({
          birds: stats.results,
          settings: latest ? { value: JSON.parse(latest.settings), occurredAt: latest.occurredAt, id: latest.id } : null,
          scores: [...scores.values()]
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
      if (!profile || !Array.isArray(body.events) || body.events.length < 1 || body.events.length > 100
        || !body.events.every(validEvent)) return response({ error: "Invalid profile or progress events." }, 400, origin);
      const statement = "INSERT OR IGNORE INTO progress_events (id, profile, kind, bird_id, occurred_at, settings) VALUES (?, ?, ?, ?, ?, ?)";
      const scoreStatement = "INSERT OR IGNORE INTO progress_scores (id, profile, mode, score, total, mistakes, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?)";
      await env.PROGRESS_DB.batch(body.events.map(event => event.kind === "score"
        ? env.PROGRESS_DB.prepare(scoreStatement).bind(
          event.id, profile, event.score.mode, event.score.score, event.score.total, event.score.mistakes, event.occurredAt
        )
        : env.PROGRESS_DB.prepare(statement).bind(
          event.id, profile, event.kind, event.kind === "settings" ? null : event.birdId,
          event.occurredAt, event.kind === "settings" ? JSON.stringify(event.settings) : null
        )));
      return response({ saved: body.events.length }, 200, origin);
    } catch (error) {
      console.error("Progress service error:", error);
      return response({ error: "Could not access progress. Please try again." }, 500, origin);
    }
  }
};
