function createSharedProgress({ onSettings, onPairChange, onBirdStats = () => {} }) {
  const form = document.getElementById("profile-form");
  const nameInput = document.getElementById("profile-name");
  const guestButton = document.getElementById("profile-guest");
  const status = document.getElementById("profile-status");
  const summary = document.getElementById("profile-summary-text");
  const detailsLink = document.getElementById("profile-details-link");
  const pairInput = document.getElementById("language-pair");
  const api = document.querySelector('meta[name="bird-progress-api"]').content.trim();
  let profile = "";
  let pair = pairInput.value;
  const guestStats = new Map();
  const guestBirdStats = new Map();
  let guestSettings = null;
  let selection = 0;
  let renderVersion = 0;
  let statsHaveCache = false;
  let settingsVersion = 0;
  let syncing = null;
  let syncAgain = false;
  let syncTimer = null;

  function profileKey(selected, selectedPair) {
    return `pair-profile:${selectedPair}:${selected}`;
  }

  function guestTotals() {
    if (!guestStats.has(pair)) guestStats.set(pair, { seen: 0, correct: 0, mistakes: 0 });
    return guestStats.get(pair);
  }

  function setStatus(text) {
    status.textContent = text;
  }

  function renderGuest() {
    const totals = guestTotals();
    summary.textContent = `Guest · Seen: ${totals.seen} · Correct: ${totals.correct} · Mistakes: ${totals.mistakes}.`;
    detailsLink.hidden = true;
    onBirdStats([...(guestBirdStats.get(pair)?.values() || [])]);
  }

  const database = new Promise((resolve, reject) => {
    const request = indexedDB.open("bird-words-progress", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("events", { keyPath: "id" });
      request.result.createObjectStore("data");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Local progress database is blocked by another tab."));
  });

  async function transaction(storeName, mode, action) {
    const db = await database;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const request = action(tx.objectStore(storeName));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Local progress transaction was aborted."));
    });
  }

  async function commitBatch(selected, selectedPair, data, events) {
    const db = await database;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(["events", "data"], "readwrite");
      tx.objectStore("data").put(data, profileKey(selected, selectedPair));
      for (const event of events) tx.objectStore("events").delete(event.id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Could not store synced progress."));
    });
  }

  function normalizeName(value) {
    const result = value.trim().normalize("NFC").toLowerCase();
    return result.length && result.length <= 40 && !/[\u0000-\u001f\u007f]/.test(result) ? result : "";
  }

  async function snapshot(selected, selectedPair) {
    let cached = await transaction("data", "readonly", store => store.get(profileKey(selected, selectedPair)));
    if (!cached && selectedPair === "pl-en") {
      cached = await transaction("data", "readonly", store => store.get(`profile:${selected}`));
    }
    const pending = (await transaction("events", "readonly", store => store.getAll()))
      .filter(event => event.profile === selected && (event.pair || "pl-en") === selectedPair);
    const stats = new Map((cached?.birds || []).map(item => [item.birdId, { ...item }]));
    let settings = cached?.settings || null;
    for (const event of pending) {
      if (event.kind === "score") {
        continue;
      } else if (event.kind === "settings") {
        if (!settings || event.occurredAt > settings.occurredAt
          || (event.occurredAt === settings.occurredAt && event.id > settings.id)) {
          settings = { value: event.settings, occurredAt: event.occurredAt, id: event.id };
        }
      } else {
        const row = stats.get(event.birdId) || { birdId: event.birdId, seen: 0, correct: 0, mistakes: 0 };
        if (event.kind === "seen") row.seen++;
        if (event.kind === "correct") row.correct++;
        if (event.kind === "mistake") row.mistakes++;
        stats.set(event.birdId, row);
      }
    }
    return { birds: [...stats.values()], settings, pending: pending.length, hasCached: Boolean(cached) };
  }

  async function render(selected, selectedPair = pair) {
    const version = ++renderVersion;
    if (!selected) {
      renderGuest();
      return null;
    }
    const data = await snapshot(selected, selectedPair);
    if (profile !== selected || pair !== selectedPair || version !== renderVersion) return null;
    const total = data.birds.reduce((sum, row) => {
      sum.seen += row.seen;
      sum.correct += row.correct;
      sum.mistakes += row.mistakes;
      return sum;
    }, { seen: 0, correct: 0, mistakes: 0 });
    summary.textContent = `Profile: ${selected} · Seen: ${total.seen} · Correct: ${total.correct} · Mistakes: ${total.mistakes}.`;
    detailsLink.href = `progress-details.html?profile=${encodeURIComponent(selected)}&pair=${selectedPair}`;
    detailsLink.hidden = false;
    statsHaveCache = data.hasCached;
    if (statsHaveCache) onBirdStats(data.birds);
    return data;
  }

  async function request(url, options) {
    const result = await fetch(url, options);
    if (!result.ok) {
      let message = `HTTP ${result.status}`;
      try {
        const body = await result.json();
        if (typeof body.error === "string") message = body.error;
      } catch (error) {
        console.error("Could not read progress service error:", error);
      }
      throw new Error(message);
    }
    return result.json();
  }

  function fetchProfile(selected, selectedPair) {
    const url = new URL(api);
    url.searchParams.set("profile", selected);
    url.searchParams.set("pair", selectedPair);
    return request(url.href);
  }

  function sync() {
    window.clearTimeout(syncTimer);
    syncTimer = null;
    if (syncing) {
      syncAgain = true;
      return syncing;
    }
    if (!api) {
      if (profile) setStatus("Progress is saved on this device. Configure the progress service to sync.");
      return Promise.resolve();
    }
    syncing = (async () => {
      try {
        const refreshed = new Set();
        do {
          syncAgain = false;
          const pending = await transaction("events", "readonly", store => store.getAll());
          if (pending.length) {
            const selected = pending[0].profile;
            const selectedPair = pending[0].pair || "pl-en";
            const batch = pending.filter(event => event.profile === selected
              && (event.pair || "pl-en") === selectedPair).slice(0, 100);
            await request(api, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ profile: selected, pair: selectedPair, events: batch })
            });
            const data = await fetchProfile(selected, selectedPair);
            await commitBatch(selected, selectedPair, data, batch);
            refreshed.add(profileKey(selected, selectedPair));
            syncAgain = true;
            continue;
          }
          const selected = profile;
          const selectedPair = pair;
          if (selected) {
            if (!refreshed.has(profileKey(selected, selectedPair))) {
              const data = await fetchProfile(selected, selectedPair);
              await transaction("data", "readwrite", store => store.put(data, profileKey(selected, selectedPair)));
            }
            if (profile === selected && pair === selectedPair) {
              await render(selected, selectedPair);
              setStatus("Progress synced.");
            }
          }
        } while (syncAgain);
      } catch (error) {
        console.error("Progress sync failed:", error);
        setStatus(`Progress sync failed; locally saved changes will retry: ${error.message}`);
        if (profile && !statsHaveCache) {
          onBirdStats(null, `Bird progress is unavailable: ${error.message}`);
        }
      } finally {
        syncing = null;
      }
    })();
    return syncing;
  }

  async function queue(kind, value) {
    const selected = profile;
    const selectedPair = pair;
    if (!selected) return;
    try {
      const event = {
        id: crypto.randomUUID(),
        profile: selected,
        pair: selectedPair,
        kind,
        occurredAt: new Date().toISOString(),
        ...(kind === "settings" ? { settings: value } : kind === "score" ? { score: value } : { birdId: value })
      };
      await transaction("events", "readwrite", store => store.add(event));
      if (profile === selected && pair === selectedPair) await render(selected, selectedPair);
      if (syncTimer === null) syncTimer = window.setTimeout(() => { void sync(); }, 1000);
    } catch (error) {
      console.error("Could not save progress locally:", error);
      setStatus(`Could not save progress on this device: ${error.message}`);
    }
  }

  async function openProfile(name) {
    const selected = normalizeName(name);
    if (!selected) {
      setStatus("Enter a profile name of 1–40 characters without control characters.");
      return;
    }
    const currentSelection = ++selection;
    const version = settingsVersion;
    const selectedPair = pair;
    profile = selected;
    nameInput.value = selected;
    renderVersion++;
    statsHaveCache = false;
    onBirdStats(null);
    try {
      await transaction("data", "readwrite", store => store.put(selected, "selected"));
      if (currentSelection !== selection) return;
      const cached = await render(selected, selectedPair);
      if (cached?.settings && settingsVersion === version) onSettings(cached.settings.value);
      await sync();
      if (profile === selected && pair === selectedPair && currentSelection === selection && settingsVersion === version) {
        const updated = await render(selected, selectedPair);
        if (updated?.settings && settingsVersion === version) onSettings(updated.settings.value);
      }
    } catch (error) {
      console.error("Could not open profile:", error);
      setStatus(`Could not open profile: ${error.message}`);
      if (profile === selected && pair === selectedPair && currentSelection === selection) {
        onBirdStats(null, `Could not load bird progress: ${error.message}`);
      }
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    void openProfile(nameInput.value);
  });
  guestButton.addEventListener("click", async () => {
    selection++;
    profile = "";
    nameInput.value = "";
    guestStats.clear();
    guestBirdStats.clear();
    guestSettings = null;
    await render("");
    try {
      await transaction("data", "readwrite", store => store.delete("selected"));
      setStatus("Playing as guest. Previously queued changes will still sync.");
      void sync();
    } catch (error) {
      console.error("Could not update profile selection:", error);
      setStatus(`Could not update profile selection: ${error.message}`);
    }
  });
  pairInput.addEventListener("change", async () => {
    const selectedPair = pairInput.value;
    if (!Object.hasOwn(languagePairs, selectedPair)) {
      setStatus("Select a supported language pair.");
      return;
    }
    const currentSelection = ++selection;
    settingsVersion++;
    pair = selectedPair;
    renderVersion++;
    statsHaveCache = false;
    onBirdStats(null);
    onPairChange(pair);
    try {
      await transaction("data", "readwrite", store => store.put(pair, "pair"));
      if (currentSelection !== selection) return;
      if (profile) await openProfile(profile);
      else {
        await render("");
        setStatus("Playing as guest.");
        void sync();
      }
    } catch (error) {
      console.error("Could not change language pair:", error);
      setStatus(`Could not change language pair: ${error.message}`);
      if (currentSelection === selection) onBirdStats(null, `Could not load bird progress: ${error.message}`);
    }
  });
  window.addEventListener("online", () => { void sync(); });
  window.setInterval(() => {
    if (!document.hidden) void sync();
  }, 30000);
  void (async () => {
    const initialSelection = selection;
    try {
      const savedPair = await transaction("data", "readonly", store => store.get("pair"));
      if (selection !== initialSelection) return;
      if (savedPair) {
        if (!Object.hasOwn(languagePairs, savedPair)) throw new Error("Saved language pair is not supported.");
        pair = savedPair;
        pairInput.value = pair;
        onBirdStats(null);
        onPairChange(pair);
      }
      const selected = await transaction("data", "readonly", store => store.get("selected"));
      if (selection !== initialSelection) return;
      if (selected) await openProfile(selected);
      else {
        await render("");
        setStatus("Playing as guest. Open a profile to save progress.");
        await sync();
      }
    } catch (error) {
      console.error("Could not initialize progress:", error);
      setStatus(`Progress storage is unavailable: ${error.message}`);
      if (selection === initialSelection) onBirdStats(null, `Could not load bird progress: ${error.message}`);
    }
  })();

  return {
    record(kind, birdId) {
      if (profile) {
        void queue(kind, birdId);
      } else if (kind === "seen" || kind === "correct" || kind === "mistake") {
        const counter = kind === "mistake" ? "mistakes" : kind;
        guestTotals()[counter]++;
        if (!guestBirdStats.has(pair)) guestBirdStats.set(pair, new Map());
        const pairStats = guestBirdStats.get(pair);
        const row = pairStats.get(birdId) || { birdId, seen: 0, correct: 0, mistakes: 0 };
        row[counter]++;
        pairStats.set(birdId, row);
        renderGuest();
      }
    },
    recordScore(mode, score, total, mistakes) {
      void queue("score", { mode, score, total, mistakes });
    },
    saveSettings(settings) {
      if (profile) {
        settingsVersion++;
        void queue("settings", settings);
      } else {
        guestSettings = settings;
        renderGuest();
      }
    }
  };
}
