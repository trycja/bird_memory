import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../progress-details.js", import.meta.url), "utf8");

function node() {
  return {
    children: [], textContent: "", dataset: {}, listeners: {}, style: {},
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    setAttribute(name, value) { this[name] = value; },
    addEventListener(name, callback) { this.listeners[name] = callback; }
  };
}

async function setup({ pending = [], response, offline = false, cached = null, daily = null } = {}) {
  const elements = new Map();
  const buttons = ["daily", "overall", "birds"].map(view => Object.assign(node(), { dataset: { view } }));
  const data = new Map([["pair-profile:pl-en:player", cached], ["details-daily:pl-en:player", daily]]);
  const database = {
    close() {},
    transaction() {
      const tx = {
        objectStore(name) {
          return {
            get(key) { return { result: data.get(key) }; },
            getAll() { return { result: pending }; },
            put(value, key) { data.set(key, value); }
          };
        }
      };
      setImmediate(() => tx.oncomplete());
      return tx;
    }
  };
  const context = vm.createContext({
    document: {
      getElementById(id) { if (!elements.has(id)) elements.set(id, node()); return elements.get(id); },
      querySelector() { return { content: "https://example.test/progress" }; },
      querySelectorAll() { return buttons; },
      createElement: node
    },
    indexedDB: { open() { const request = { result: database }; setImmediate(() => request.onsuccess()); return request; } },
    birds: [{ id: "bird", pl: "Wróbel", en: "Sparrow" }],
    languagePairs: { "pl-en": { source: "pl", target: "en", label: "Polish–English" } },
    location: { search: "?profile=player&pair=pl-en" }, URL, URLSearchParams,
    console: { error() {} },
    async fetch() {
      if (offline) throw new Error("offline");
      return { ok: true, json: async () => response };
    }
  });
  vm.runInContext(source, context);
  for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
  return { elements, buttons };
}

test("switches views and excludes accepted pending events from server totals and daily rates", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const pending = [
    { id: "already-synced", profile: "player", pair: "pl-en", kind: "correct", birdId: "bird", occurredAt: `${today}T10:00:00.000Z` },
    { id: "new", profile: "player", pair: "pl-en", kind: "mistake", birdId: "bird", occurredAt: `${today}T11:00:00.000Z` }
  ];
  const app = await setup({
    pending,
    response: { birds: [{ birdId: "bird", seen: 1, correct: 1, mistakes: 0 }], daily: [{ day: today, correct: 1, mistakes: 0 }], acceptedIds: ["already-synced"] }
  });
  assert.equal(app.buttons[0]["aria-pressed"], "true");
  assert.equal(app.elements.get("details-title").textContent, "Success rate: last 30 days");
  app.buttons[1].listeners.click();
  assert.equal(app.elements.get("overall-gauge").hidden, false);
  assert.equal(app.elements.get("gauge-fill")["stroke-dasharray"], "50 100");
  assert.equal(app.elements.get("gauge-value").textContent, "50.0%");
  assert.equal(app.elements.get("gauge-counts").textContent, "1 correct, 1 incorrect");
  assert.equal(app.buttons[1]["aria-pressed"], "true");
  app.buttons[0].listeners.click();
  assert.equal(app.elements.get("overall-gauge").hidden, true);
  const rows = app.elements.get("daily-values-list").children;
  const bars = app.elements.get("chart-columns").children;
  const labels = app.elements.get("chart-labels").children;
  assert.equal(rows.length, 30);
  assert.equal(bars.length, 1);
  assert.equal(labels.length, 1);
  assert.equal(rows[29].children[0].textContent, today);
  assert.equal(labels[0].textContent, today.slice(5));
  assert.equal(bars[0].children[0].style.height, "50%");
  assert.equal(bars[0].children[0].children[0].textContent, "50.0%");
  assert.equal(rows[29].children[1].textContent, "50.0% (1 correct, 1 incorrect)");
  assert.equal(rows[0].children[1].textContent, "No attempts");
});

test("overall gauge handles zero, full success and no attempts", async () => {
  for (const [correct, mistakes, fill, value] of [[0, 1, "0 100", "0.0%"], [1, 0, "100 100", "100.0%"]]) {
    const app = await setup({ response: { birds: [{ birdId: "bird", seen: 1, correct, mistakes }], daily: [], acceptedIds: [] } });
    app.buttons[1].listeners.click();
    assert.equal(app.elements.get("overall-gauge").hidden, false);
    assert.equal(app.elements.get("gauge-fill")["stroke-dasharray"], fill);
    assert.equal(app.elements.get("gauge-value").textContent, value);
  }
  const app = await setup({ response: { birds: [], daily: [], acceptedIds: [] } });
  app.buttons[1].listeners.click();
  assert.equal(app.elements.get("overall-gauge").hidden, true);
  assert.equal(app.elements.get("details-result").textContent, "No attempts");
});

test("chart distinguishes zero success from days without attempts", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const previous = new Date(Date.parse(`${today}T00:00:00.000Z`) - 86400000).toISOString().slice(0, 10);
  const app = await setup({
    response: {
      birds: [{ birdId: "bird", seen: 2, correct: 1, mistakes: 1 }],
      daily: [{ day: previous, correct: 1, mistakes: 0 }, { day: today, correct: 0, mistakes: 1 }],
      acceptedIds: []
    }
  });
  app.buttons[0].listeners.click();
  const rows = app.elements.get("daily-values-list").children;
  const bars = app.elements.get("chart-columns").children;
  assert.equal(bars.length, 2);
  assert.equal(bars[0].children[0].style.height, "100%");
  assert.equal(bars[0].children[0].children[0].textContent, "100.0%");
  assert.equal(bars[1].children[0].style.height, "0%");
  assert.equal(bars[1].children[0].children[0].textContent, "0.0%");
  assert.equal(bars[1].children[0].className, "chart-bar zero");
  assert.equal(rows[29].children[1].textContent, "0.0% (0 correct, 1 incorrect)");
  assert.equal(rows[0].children[1].textContent, "No attempts");
  app.buttons[2].listeners.click();
  assert.equal(app.elements.get("details-list").children.length, 1);
  assert.equal(app.elements.get("daily-chart").hidden, true);
});

test("shows an empty state when none of the last 30 days has attempts", async () => {
  const app = await setup({ response: { birds: [], daily: [], acceptedIds: [] } });
  app.buttons[0].listeners.click();
  assert.equal(app.elements.get("daily-chart").hidden, true);
  assert.equal(app.elements.get("chart-columns").children.length, 0);
  assert.equal(app.elements.get("daily-values-list").children.length, 30);
  assert.match(app.elements.get("details-result").textContent, /No attempts in the last 30 days/);
});

test("reports missing offline daily history rather than showing zero rates", async () => {
  const app = await setup({ offline: true, cached: { birds: [] } });
  app.buttons[0].listeners.click();
  assert.match(app.elements.get("details-status").textContent, /unavailable offline/);
  assert.equal(app.elements.get("details-list").children.length, 0);
});
