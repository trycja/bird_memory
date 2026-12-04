import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("../birds.js", import.meta.url), "utf8");
const birds = vm.runInNewContext(source + "\nbirds");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const start = html.indexOf("    function filteredBirds()");
const end = html.indexOf("    function updateStatusFilter()", start);
assert.ok(start !== -1 && end !== -1);

test("the source statuses have explicit, valid category mappings", () => {
  const valid = new Set(["breeding", "migrating", "rare", "exceptional", "historical", "captive"]);
  assert.equal(new Set(birds.map(bird => bird.status)).size, 75);
  for (const bird of birds) {
    assert.ok(bird.status && bird.categories.length);
    assert.ok(bird.categories.every(category => valid.has(category)));
  }
  const examples = [
    ["Gęsiówka egipska", "lęgowy sporadycznie, zalatuje rzadko", ["breeding", "rare"]],
    ["Wieszczek", "dawniej lęgowy sporadycznie, zalatuje wyjątkowo", ["exceptional", "historical"]],
    ["Raróg górski", "pochodzący z niewoli", ["captive"]],
    ["Rybitwa różowa", "zalatuje wyjatkowo", ["exceptional"]],
    ["Kulik cienkodzioby", "zalatuje wyjątkowo (wymarły)", ["historical"]]
  ];
  for (const [pl, status, categories] of examples) {
    const bird = birds.find(item => item.pl === pl);
    assert.equal(bird?.status, status);
    assert.deepEqual(Array.from(bird.categories), categories);
  }
});

test("status selection includes any selected category and no selection includes all birds", () => {
  const statusInputs = [
    { value: "breeding", checked: false },
    { value: "rare", checked: false },
    { value: "captive", checked: false }
  ];
  const game = vm.createContext({ birds, statusInputs, practiceFilter: { getAttribute: () => "false" }, birdStats: new Map() });
  vm.runInContext(html.slice(start, end), game);
  assert.equal(game.filteredBirds().length, birds.length);
  statusInputs[0].checked = true;
  statusInputs[2].checked = true;
  const result = game.filteredBirds();
  assert.ok(result.some(bird => bird.pl === "Raróg górski"));
  assert.ok(result.every(bird => bird.categories.includes("breeding") || bird.categories.includes("captive")));
  assert.equal(result.length, birds.filter(bird => bird.categories.includes("breeding") || bird.categories.includes("captive")).length);
});

test("practice selects the lowest 20 percent after status filtering, filling with unanswered birds", () => {
  const candidates = Array.from({ length: 11 }, (_, i) => ({ id: String(i), categories: [i === 10 ? "rare" : "breeding"] }));
  const statusInputs = [{ value: "breeding", checked: true }, { value: "rare", checked: false }];
  const practiceFilter = { pressed: "true", getAttribute() { return this.pressed; } };
  const birdStats = new Map([
    ["3", { correct: 0, mistakes: 1 }],
    ["5", { correct: 1, mistakes: 1 }],
    ["7", { correct: 1, mistakes: 0 }],
    ["10", { correct: 0, mistakes: 2 }]
  ]);
  const game = vm.createContext({ birds: candidates, statusInputs, practiceFilter, birdStats });
  vm.runInContext(html.slice(start, end), game);
  assert.deepEqual(Array.from(game.filteredBirds(), bird => bird.id), ["3", "5"]);
  birdStats.delete("5");
  birdStats.delete("7");
  assert.deepEqual(Array.from(game.filteredBirds(), bird => bird.id), ["3", "0"]);
  statusInputs[1].checked = true;
  assert.deepEqual(Array.from(game.filteredBirds(), bird => bird.id), ["3", "10", "0"]);
  practiceFilter.pressed = "false";
  assert.equal(game.filteredBirds().length, 11);
});

test("practice button toggles the filter and clear filter resets it", () => {
  const start = html.indexOf('    practiceFilter.addEventListener("click"');
  const end = html.indexOf("    difficultyButtons.forEach(button => {", start);
  assert.ok(start !== -1 && end !== -1);
  const practiceFilter = {
    pressed: "false",
    getAttribute() { return this.pressed; },
    setAttribute(name, value) { this.pressed = value; },
    addEventListener(name, callback) { this.click = callback; }
  };
  const clearStatusFilter = { addEventListener(name, callback) { this.click = callback; } };
  const statusInputs = [{ checked: true }];
  const saved = [];
  const game = vm.createContext({
    practiceFilter, clearStatusFilter, statusInputs,
    updateStatusFilter() {},
    saveProgressSettings() { saved.push(practiceFilter.pressed); }
  });
  vm.runInContext(html.slice(start, end), game);
  practiceFilter.click();
  assert.equal(practiceFilter.pressed, "true");
  practiceFilter.click();
  assert.equal(practiceFilter.pressed, "false");
  practiceFilter.click();
  clearStatusFilter.click();
  assert.equal(practiceFilter.pressed, "false");
  assert.equal(statusInputs[0].checked, false);
  assert.deepEqual(saved, ["true", "false", "true", "false"]);
});
