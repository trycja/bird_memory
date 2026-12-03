const api = document.querySelector('meta[name="bird-progress-api"]').content.trim();
const profileElement = document.getElementById("details-profile");
const status = document.getElementById("details-status");
const list = document.getElementById("details-list");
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

function render(rows) {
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
      transaction.oncomplete = () => resolve(request.result || legacy?.result);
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
    return { cached, pending };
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

  let baseRows;
  let synced = true;
  try {
    const url = new URL(api);
    url.searchParams.set("profile", profile);
    url.searchParams.set("pair", pair);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Progress service returned HTTP ${response.status}.`);
    const data = await response.json();
    if (!data || !Array.isArray(data.birds)) throw new Error("Progress service returned invalid profile data.");
    baseRows = data.birds;
  } catch (error) {
    console.error("Could not load per-bird profile details:", error);
    if (!local?.cached && !local?.pending.length) {
      status.textContent = `Could not load per-bird details: ${error.message}`;
      return;
    }
    synced = false;
    baseRows = local.cached?.birds || [];
  }

  const stats = new Map(baseRows.map(row => [row.birdId, { ...row }]));
  if (local) {
    for (const event of local.pending) increment(stats, event);
  }
  render([...stats.values()]);
  if (localError) {
    status.textContent = `Showing server-synced progress; local pending changes could not be read: ${localError.message}`;
  } else if (!synced) {
    status.textContent = "Showing this device's saved progress; the progress service is unavailable.";
  } else if (!stats.size) {
    status.textContent = "No per-bird progress yet.";
  } else {
    status.textContent = "";
  }
}

void load();
