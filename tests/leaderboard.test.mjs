import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../leaderboard.js", import.meta.url), "utf8");

test("shows cumulative accuracy, attempts and rounds separately for each game", async () => {
  function element() {
    return {
      children: [], textContent: "",
      append(...children) { this.children.push(...children); },
      replaceChildren() { this.children = []; }
    };
  }
  const list = element();
  const status = element();
  const pairInput = { value: "pl-en", addEventListener() {} };
  const context = vm.createContext({
    URL, URLSearchParams, console, location: { search: "?pair=pl-da" },
    languagePairs: { "pl-en": {}, "da-en": {}, "pl-da": {} },
    document: {
      querySelector() { return { content: "https://worker.example/progress" }; },
      getElementById(id) { return id === "leaderboard-list" ? list : id === "leaderboard-pair" ? pairInput : status; },
      createElement: element
    },
    async fetch(url) {
      assert.equal(url.pathname, "/leaderboard");
      assert.equal(url.searchParams.get("pair"), "pl-da");
      return {
        ok: true,
        json: async () => ({
          scores: [
            { profile: "overall", mode: 1, score: 1, total: 6, mistakes: 5, rounds: 2, accuracy: 100 / 6, overallCorrect: 1, weightedScore: 100 / 66 },
            { profile: "connect", mode: 2, score: 1, total: 1, mistakes: 1, rounds: 1, accuracy: 50, overallCorrect: 5, weightedScore: 50 / 3 }
          ]
        })
      };
    }
  });
  vm.runInContext(source, context);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(status.textContent, "");
  assert.equal(list.children.length, 3);
  assert.equal(list.children[0].children[0].textContent, "Pick a translation");
  assert.match(list.children[0].children[1].children[0].textContent, /1\.5% ranking score.*16\.7% accuracy.*1 correct.*5 mistakes.*2 rounds.*1 correct across games/);
  assert.equal(list.children[1].children[0].textContent, "Connect");
  assert.match(list.children[1].children[1].children[0].textContent, /16\.7% ranking score.*50\.0% accuracy.*1 correct.*1 mistake \u00b7 1 round.*5 correct across games$/);
  assert.equal(list.children[2].children[0].textContent, "Type it in");
  assert.equal(list.children[2].children[1].children[0].textContent, "No scores yet");
});

test("reports when the Worker does not yet provide weighted ranking data", async () => {
  const status = {};
  const list = { replaceChildren() {} };
  const pairInput = { value: "pl-en", addEventListener() {} };
  const context = vm.createContext({
    URL, URLSearchParams, console: { error() {} }, location: { search: "" },
    languagePairs: { "pl-en": {} },
    document: {
      querySelector() { return { content: "https://worker.example/progress" }; },
      getElementById(id) { return id === "leaderboard-list" ? list : id === "leaderboard-pair" ? pairInput : status; }
    },
    async fetch() { return { ok: true, json: async () => ({ scores: [{ accuracy: 100 }] }) }; }
  });
  vm.runInContext(source, context);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(status.textContent, /update the progress Worker/);
});
