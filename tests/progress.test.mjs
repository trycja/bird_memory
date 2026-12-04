import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../progress.js", import.meta.url), "utf8");

async function settle() {
  for (let i = 0; i < 30; i++) await new Promise(resolve => setImmediate(resolve));
}

async function setup(pending = [], data = [], initiallyFailGet = false) {
  const stores = {
    events: new Map(pending.map(event => [event.id, event])),
    data: new Map([["selected", "profile"], ...data])
  };
  const database = {
    transaction() {
      const tx = {
        objectStore(name) {
          const store = stores[name];
          return {
            get(key) { return { result: structuredClone(store.get(key)) }; },
            getAll() { return { result: structuredClone([...store.values()]) }; },
            put(value, key) { store.set(key, structuredClone(value)); return {}; },
            add(value) { store.set(value.id, structuredClone(value)); return {}; },
            delete(key) { store.delete(key); return {}; }
          };
        }
      };
      setImmediate(() => tx.oncomplete?.());
      return tx;
    }
  };
  const elements = new Map();
  const document = {
    hidden: false,
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, {
        value: id === "language-pair" ? "pl-en" : "",
        listeners: {},
        addEventListener(type, handler) { this.listeners[type] = handler; }
      });
      return elements.get(id);
    },
    querySelector() { return { content: "https://worker.example/progress" }; }
  };
  const timers = new Map();
  const intervals = [];
  let nextTimer = 0;
  const requests = [];
  const requestDetails = [];
  const birdUpdates = [];
  const birdErrors = [];
  const serverEvents = new Map();
  let failNextGet = initiallyFailGet;
  const context = vm.createContext({
    document, URL, structuredClone, crypto: { randomUUID },
    languagePairs: { "pl-en": {}, "da-en": {}, "pl-da": {} },
    console: { error() {} },
    indexedDB: {
      open() {
        const request = { result: database };
        setImmediate(() => request.onsuccess());
        return request;
      }
    },
    window: {
      addEventListener() {},
      setInterval(callback) { intervals.push(callback); },
      setTimeout(callback) { const id = ++nextTimer; timers.set(id, callback); return id; },
      clearTimeout(id) { timers.delete(id); }
    },
    async fetch(url, options = {}) {
      requests.push(options.method || "GET");
      if (options.method === "POST") {
        const body = JSON.parse(options.body);
        requestDetails.push({ method: "POST", ...body });
        for (const event of body.events) serverEvents.set(event.id, { ...event, pair: body.pair });
        return { ok: true, json: async () => ({ saved: body.events.length }) };
      }
      const pair = new URL(url).searchParams.get("pair");
      requestDetails.push({ method: "GET", pair });
      if (failNextGet) {
        failNextGet = false;
        return { ok: false, status: 503, json: async () => ({ error: "Database unavailable." }) };
      }
      const seen = [...serverEvents.values()].filter(event => event.kind === "seen" && event.pair === pair).length;
      return {
        ok: true,
        json: async () => ({
          birds: seen ? [{ birdId: "bird", seen, correct: 0, mistakes: 0 }] : [],
          settings: null, scores: []
        })
      };
    }
  });
  context.birdUpdates = birdUpdates;
  context.birdErrors = birdErrors;
  vm.runInContext(`${source}\nthis.progress = createSharedProgress({ onSettings() {}, onPairChange() {}, onBirdStats(rows, error) { birdUpdates.push(rows === null ? null : structuredClone(rows)); if (error) birdErrors.push(error); } });`, context);
  await settle();
  return {
    progress: context.progress, stores, requests, requestDetails, timers, intervals, elements, document, birdUpdates, birdErrors,
    async changePair(pair) {
      const input = elements.get("language-pair");
      input.value = pair;
      await input.listeners.change();
      await settle();
    },
    failGet() { failNextGet = true; },
    async flushTimer() {
      for (const [id, callback] of [...timers]) {
        timers.delete(id);
        callback();
      }
      await settle();
    }
  };
}

test("batches nearby events and refreshes once after uploading, not twice", async () => {
  const app = await setup();
  assert.deepEqual(app.requests, ["GET"]);
  for (let i = 0; i < 5; i++) app.progress.record("seen", "bird");
  await settle();
  assert.equal(app.stores.events.size, 5);
  assert.equal(app.timers.size, 1);
  assert.deepEqual(app.requests, ["GET"]);
  await app.flushTimer();
  assert.deepEqual(app.requests, ["GET", "POST", "GET"]);
  assert.equal(app.stores.events.size, 0);
  assert.equal(app.stores.data.get("pair-profile:pl-en:profile").birds[0].seen, 5);
  assert.match(app.elements.get("profile-summary-text").textContent, /Seen: 5/);
});

test("publishes pending per-bird progress and isolates guest statistics by language pair", async () => {
  const app = await setup();
  app.progress.record("mistake", "bird");
  await settle();
  assert.deepEqual(app.birdUpdates.at(-1), [{ birdId: "bird", seen: 0, correct: 0, mistakes: 1 }]);

  await app.elements.get("profile-guest").listeners.click();
  await settle();
  assert.deepEqual(app.birdUpdates.at(-1), []);
  app.progress.record("correct", "guest-bird");
  app.progress.record("mistake", "guest-bird");
  assert.deepEqual(app.birdUpdates.at(-1), [{ birdId: "guest-bird", seen: 0, correct: 1, mistakes: 1 }]);
  await app.changePair("pl-da");
  assert.deepEqual(app.birdUpdates.at(-1), []);
  app.progress.record("mistake", "other-bird");
  await app.changePair("pl-en");
  assert.deepEqual(app.birdUpdates.at(-1), [{ birdId: "guest-bird", seen: 0, correct: 1, mistakes: 1 }]);
  await app.elements.get("profile-guest").listeners.click();
  assert.deepEqual(app.birdUpdates.at(-1), []);
});

test("reports unavailable bird statistics when a profile has no cache and cannot sync", async () => {
  const app = await setup([], [], true);
  assert.equal(app.birdUpdates.at(-1), null);
  assert.match(app.birdErrors.at(-1), /Bird progress is unavailable: Database unavailable/);
  app.intervals[0]();
  await settle();
  assert.deepEqual(app.birdUpdates.at(-1), []);
});

test("drains an offline backlog without a redundant final refresh", async () => {
  const pending = Array.from({ length: 205 }, () => ({
    id: randomUUID(), profile: "profile", kind: "seen", birdId: "bird",
    occurredAt: "2026-01-01T00:00:00.000Z"
  }));
  const app = await setup(pending);
  assert.deepEqual(app.requests, ["POST", "GET", "POST", "GET", "POST", "GET"]);
  assert.equal(app.stores.events.size, 0);
  assert.equal(app.stores.data.get("pair-profile:pl-en:profile").birds[0].seen, 205);
});

test("keeps events pending when the post-upload refresh fails and retries safely", async () => {
  const app = await setup();
  app.failGet();
  app.progress.record("seen", "bird");
  await settle();
  await app.flushTimer();
  assert.equal(app.stores.events.size, 1);
  assert.match(app.elements.get("profile-status").textContent, /Database unavailable/);
  app.intervals[0]();
  await settle();
  assert.deepEqual(app.requests, ["GET", "POST", "GET", "POST", "GET"]);
  assert.equal(app.stores.events.size, 0);
  assert.equal(app.stores.data.get("pair-profile:pl-en:profile").birds[0].seen, 1);
});

test("isolates pending uploads, caches and displayed progress when switching language pairs", async () => {
  const app = await setup();
  app.progress.record("seen", "bird");
  await settle();
  await app.changePair("pl-da");
  assert.match(app.elements.get("profile-summary-text").textContent, /Seen: 0/);
  app.progress.record("seen", "bird");
  app.progress.record("seen", "bird");
  await settle();
  await app.flushTimer();
  assert.equal(app.stores.data.get("pair"), "pl-da");
  assert.equal(app.stores.data.get("pair-profile:pl-en:profile").birds[0].seen, 1);
  assert.equal(app.stores.data.get("pair-profile:pl-da:profile").birds[0].seen, 2);
  assert.match(app.elements.get("profile-details-link").href, /pair=pl-da$/);
  assert.match(app.elements.get("profile-summary-text").textContent, /Seen: 2/);
  for (const request of app.requestDetails.filter(request => request.method === "POST")) {
    assert.ok(request.events.every(event => event.pair === request.pair));
  }
  await app.changePair("pl-en");
  assert.match(app.elements.get("profile-summary-text").textContent, /Seen: 1/);
});

test("uploads legacy queued events only to Polish-English even when Danish is selected", async () => {
  const legacy = { id: randomUUID(), profile: "profile", kind: "seen", birdId: "bird", occurredAt: "2026-01-01T00:00:00.000Z" };
  const app = await setup([legacy], [["pair", "da-en"]]);
  assert.deepEqual(app.requestDetails.map(request => [request.method, request.pair]),
    [["POST", "pl-en"], ["GET", "pl-en"], ["GET", "da-en"]]);
  assert.equal(app.stores.data.get("pair-profile:pl-en:profile").birds[0].seen, 1);
  assert.deepEqual(app.stores.data.get("pair-profile:da-en:profile").birds, []);
  assert.match(app.elements.get("profile-summary-text").textContent, /Seen: 0/);
});

test("does not poll hidden tabs but continues refreshing visible profiles", async () => {
  const app = await setup();
  app.document.hidden = true;
  app.intervals[0]();
  await settle();
  assert.deepEqual(app.requests, ["GET"]);
  app.document.hidden = false;
  app.intervals[0]();
  await settle();
  assert.deepEqual(app.requests, ["GET", "GET"]);
});
