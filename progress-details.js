const api = document.querySelector('meta[name="bird-progress-api"]').content.trim();
const profileElement = document.getElementById("details-profile");
const status = document.getElementById("details-status");
const list = document.getElementById("details-list");
const chart = document.getElementById("daily-chart");
const chartPlot = document.getElementById("chart-plot");
const chartColumns = document.getElementById("chart-columns");
const chartLabels = document.getElementById("chart-labels");
const dailyValues = document.getElementById("daily-values");
const dailyValuesList = document.getElementById("daily-values-list");
const title = document.getElementById("details-title");
const result = document.getElementById("details-result");
const overallGauge = document.getElementById("overall-gauge");
const gaugeFill = document.getElementById("gauge-fill");
const gaugeValue = document.getElementById("gauge-value");
const gaugeCounts = document.getElementById("gauge-counts");
const viewButtons = [...document.querySelectorAll(".views button")];
const profile = new URLSearchParams(location.search).get("profile")?.trim().normalize("NFC").toLowerCase();
const pair = new URLSearchParams(location.search).get("pair") ?? "pl-en";
const languages = Object.hasOwn(languagePairs, pair) ? languagePairs[pair] : null;
const birdsById = new Map(birds.map(bird => [bird.id, bird]));

function increment(stats, event) {
  if (!["seen", "correct", "mistake"].includes(event.kind)) return;
  const row = stats.get(event.birdId) || { birdId: event.birdId, seen: 0, correct: 0, mistakes: 0 };
  if (event.kind === "seen") row.seen++;
  if (event.kind === "correct") row.correct++;
  if (event.kind === "mistake") row.mistakes++;
  stats.set(event.birdId, row);
}

function renderBirds(rows) {
  list.replaceChildren();
  rows.sort((a, b) => (birdsById.get(a.birdId)?.[languages.source] || a.birdId)
    .localeCompare(birdsById.get(b.birdId)?.[languages.source] || b.birdId, languages.source));
  for (const row of rows) {
    const bird = birdsById.get(row.birdId);
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.className = "bird-name";
    name.textContent = bird ? `${bird[languages.source]} / ${bird[languages.target]}` : row.birdId;
    const counts = document.createElement("span");
    counts.className = "bird-counts";
    counts.textContent = `Seen: ${row.seen} · Correct: ${row.correct} · Mistakes: ${row.mistakes}`;
    item.append(name, counts);
    list.append(item);
  }
}

function formatPercent(correct, total) {
  return `${(100 * correct / total).toFixed(1)}%`;
}

function formatRate(correct, mistakes) {
  const total = correct + mistakes;
  return total ? `${formatPercent(correct, total)} (${correct} correct, ${mistakes} incorrect)` : "No attempts";
}

function last30Days(today, rows) {
  const values = new Map(rows.map(row => [row.day, row]));
  const end = Date.parse(`${today}T00:00:00.000Z`);
  return Array.from({ length: 30 }, (_, index) => {
    const day = new Date(end - (29 - index) * 86400000).toISOString().slice(0, 10);
    return values.get(day) || { day, correct: 0, mistakes: 0 };
  });
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("bird-words-progress", 1);
    request.onupgradeneeded = () => {
      const storeNames = request.result.objectStoreNames;
      if (!storeNames.contains("events")) request.result.createObjectStore("events", { keyPath: "id" });
      if (!storeNames.contains("data")) request.result.createObjectStore("data");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Local progress database is blocked by another tab."));
  });
}

async function readLocalProgress(selected) {
  const database = await openDatabase();
  try {
    const cached = await new Promise((resolve, reject) => {
      const transaction = database.transaction("data", "readonly");
      const store = transaction.objectStore("data");
      const request = store.get(`pair-profile:${pair}:${selected}`);
      const legacy = pair === "pl-en" ? store.get(`profile:${selected}`) : null;
      const daily = store.get(`details-daily:${pair}:${selected}`);
      transaction.oncomplete = () => resolve({ progress: request.result || legacy?.result, daily: daily.result });
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error("Could not read local profile data."));
    });
    const pending = await new Promise((resolve, reject) => {
      const transaction = database.transaction("events", "readonly");
      const request = transaction.objectStore("events").getAll();
      transaction.oncomplete = () => resolve(request.result.filter(event =>
        event.profile === selected && (event.pair || "pl-en") === pair));
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error("Could not read pending profile events."));
    });
    return { cached: cached.progress, daily: cached.daily, pending };
  } finally {
    database.close();
  }
}

async function saveDailyCache(selected, daily) {
  const database = await openDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction("data", "readwrite");
      transaction.objectStore("data").put(daily, `details-daily:${pair}:${selected}`);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error("Could not cache daily progress."));
    });
  } finally {
    database.close();
  }
}

async function load() {
  if (!languages) {
    status.textContent = "Select a supported language pair in the game.";
    return;
  }
  if (!profile || profile.length > 40 || /[\u0000-\u001f\u007f]/.test(profile)) {
    status.textContent = "Select a profile in the game to view per-bird details.";
    return;
  }
  profileElement.textContent = `Profile: ${profile} · ${languages.label}`;
  let local = null;
  let localError = null;
  try {
    local = await readLocalProgress(profile);
  } catch (error) {
    localError = error;
    console.error("Could not read local profile details:", error);
  }

  const today = new Date().toISOString().slice(0, 10);
  let baseRows;
  let daily;
  let acceptedIds = new Set();
  let synced = true;
  let syncError = null;
  try {
    const url = new URL(api);
    url.pathname = `${url.pathname.replace(/\/$/, "")}/details`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        profile, pair, today,
        pendingIds: (local?.pending || []).filter(event => ["seen", "correct", "mistake"].includes(event.kind)).map(event => event.id)
      })
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || `Progress service returned HTTP ${response.status}.`);
    }
    const data = await response.json();
    if (!data || !Array.isArray(data.birds) || !Array.isArray(data.daily) || !Array.isArray(data.acceptedIds)) {
      throw new Error("Progress service returned invalid profile data.");
    }
    baseRows = data.birds;
    daily = data.daily;
    acceptedIds = new Set(data.acceptedIds);
    try {
      await saveDailyCache(profile, { daily, acceptedIds: data.acceptedIds, fetchedAt: new Date().toISOString() });
    } catch (error) {
      localError = error;
      console.error("Could not cache daily progress:", error);
    }
  } catch (error) {
    console.error("Could not load per-bird profile details:", error);
    if (!local?.cached && !local?.pending.length) {
      status.textContent = `Could not load per-bird details: ${error.message}`;
      return;
    }
    synced = false;
    syncError = error;
    baseRows = local.cached?.birds || [];
    daily = local.daily?.daily || null;
    acceptedIds = new Set(local.daily?.acceptedIds || []);
  }

  const stats = new Map(baseRows.map(row => [row.birdId, { ...row }]));
  const dayStats = new Map((daily || []).map(row => [row.day, { ...row }]));
  if (local) {
    for (const event of local.pending) {
      if (synced && acceptedIds.has(event.id)) continue;
      increment(stats, event);
      if (!acceptedIds.has(event.id) && ["correct", "mistake"].includes(event.kind)) {
        const day = event.occurredAt.slice(0, 10);
        const row = dayStats.get(day) || { day, correct: 0, mistakes: 0 };
        row[event.kind === "correct" ? "correct" : "mistakes"]++;
        dayStats.set(day, row);
      }
    }
  }
  const rows = [...stats.values()];
  let notice = "";
  if (localError) {
    notice = `Local progress could not be read or cached: ${localError.message}`;
  } else if (!synced) {
    notice = `Showing this device's saved progress; the progress service could not be reached: ${syncError.message}`;
  }
  function show(view) {
    for (const button of viewButtons) button.setAttribute("aria-pressed", String(button.dataset.view === view));
    list.replaceChildren();
    overallGauge.hidden = true;
    chart.hidden = true;
    dailyValues.hidden = true;
    chartColumns.replaceChildren();
    chartLabels.replaceChildren();
    dailyValuesList.replaceChildren();
    result.textContent = "";
    status.textContent = notice;
    if (view === "birds") {
      title.textContent = "Per-bird details";
      renderBirds(rows);
      if (!rows.length && !notice) status.textContent = "No per-bird progress yet.";
    } else if (view === "overall") {
      title.textContent = "Success rate";
      const totals = rows.reduce((sum, row) => ({ correct: sum.correct + row.correct, mistakes: sum.mistakes + row.mistakes }), { correct: 0, mistakes: 0 });
      const attempts = totals.correct + totals.mistakes;
      if (attempts) {
        overallGauge.hidden = false;
        gaugeFill.setAttribute("stroke-dasharray", `${100 * totals.correct / attempts} 100`);
        gaugeValue.textContent = formatPercent(totals.correct, attempts);
        gaugeCounts.textContent = `${totals.correct} correct, ${totals.mistakes} incorrect`;
      } else {
        result.textContent = "No attempts";
      }
    } else {
      title.textContent = "Success rate: last 30 days";
      if (!synced && !daily) {
        status.textContent = "Daily history is unavailable offline until it has been loaded online.";
        return;
      }
      result.textContent = "Success rate: 0–100%. Dates are UTC; only days with attempts are shown.";
      if (!synced) status.textContent = `Daily history was last fetched ${local.daily.fetchedAt}; it may be out of date.`;
      dailyValues.hidden = false;
      const days = last30Days(today, [...dayStats.values()]);
      const daysWithAttempts = days.filter(row => row.correct + row.mistakes > 0);
      chart.hidden = daysWithAttempts.length === 0;
      if (!daysWithAttempts.length) result.textContent = "No attempts in the last 30 days. Dates are UTC.";
      const columns = `repeat(${daysWithAttempts.length}, minmax(1.25rem, 1fr))`;
      chartColumns.style.gridTemplateColumns = columns;
      chartLabels.style.gridTemplateColumns = columns;
      chartPlot.style.minWidth = `${daysWithAttempts.length * 50}px`;
      for (const row of daysWithAttempts) {
        const attempts = row.correct + row.mistakes;
        const column = document.createElement("div");
        column.className = "chart-column";
        column.title = `${row.day}: ${formatRate(row.correct, row.mistakes)}`;
        const bar = document.createElement("div");
        bar.className = row.correct ? "chart-bar" : "chart-bar zero";
        bar.style.height = `${100 * row.correct / attempts}%`;
        const value = document.createElement("span");
        value.className = "chart-value";
        value.textContent = formatPercent(row.correct, attempts);
        bar.append(value);
        column.append(bar);
        chartColumns.append(column);
        const label = document.createElement("span");
        label.textContent = row.day.slice(5);
        chartLabels.append(label);
      }
      for (const row of days) {
        const item = document.createElement("li");
        const date = document.createElement("span");
        date.textContent = row.day;
        const rate = document.createElement("span");
        rate.className = "bird-counts";
        rate.textContent = formatRate(row.correct, row.mistakes);
        item.append(date, rate);
        dailyValuesList.append(item);
      }
    }
  }
  for (const button of viewButtons) button.addEventListener("click", () => show(button.dataset.view));
  show("daily");
}

void load();
