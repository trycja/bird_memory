const modeNames = ["Starter show", "Pick a translation", "Connect", "Type it in"];
const api = document.querySelector('meta[name="bird-progress-api"]').content.trim();
const status = document.getElementById("leaderboard-status");
const list = document.getElementById("leaderboard-list");
const pairInput = document.getElementById("leaderboard-pair");
const initialPair = new URLSearchParams(location.search).get("pair") ?? "pl-en";
let loadVersion = 0;

function render(scores) {
  list.replaceChildren();
  for (const mode of [1, 2, 3]) {
    const section = document.createElement("section");
    section.className = "leaderboard-mode";
    const heading = document.createElement("h3");
    heading.textContent = modeNames[mode];
    const entries = document.createElement("ol");
    for (const score of scores.filter(item => item.mode === mode)) {
      const item = document.createElement("li");
      item.textContent = `${score.profile} — ${score.weightedScore.toFixed(1)}% ranking score · ${score.accuracy.toFixed(1)}% accuracy · ${score.score} correct · ${score.mistakes} ${score.mistakes === 1 ? "mistake" : "mistakes"} · ${score.rounds} ${score.rounds === 1 ? "round" : "rounds"} · ${score.overallCorrect} correct across games`;
      entries.append(item);
    }
    if (!entries.children.length) {
      const item = document.createElement("li");
      item.textContent = "No scores yet";
      entries.append(item);
    }
    section.append(heading, entries);
    list.append(section);
  }
}

async function load() {
  const version = ++loadVersion;
  const pair = pairInput.value;
  list.replaceChildren();
  status.textContent = "Loading scores…";
  try {
    if (!Object.hasOwn(languagePairs, pair)) throw new Error("Select a supported language pair.");
    pairInput.title = languagePairs[pair].label;
    const url = new URL("/leaderboard", api);
    url.searchParams.set("pair", pair);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Leaderboard service returned HTTP ${response.status}.`);
    const data = await response.json();
    if (!data || !Array.isArray(data.scores)) throw new Error("Leaderboard service returned invalid score data.");
    if (!data.scores.every(score => Number.isFinite(score.weightedScore) && Number.isSafeInteger(score.overallCorrect))) {
      throw new Error("Leaderboard ranking data is unavailable; update the progress Worker.");
    }
    if (version !== loadVersion) return;
    render(data.scores);
    status.textContent = "";
  } catch (error) {
    console.error("Could not load global leaderboard:", error);
    if (version !== loadVersion) return;
    status.textContent = `Could not load scores: ${error.message}`;
  }
}

pairInput.addEventListener("change", () => { void load(); });
if (Object.hasOwn(languagePairs, initialPair)) {
  pairInput.value = initialPair;
  void load();
} else {
  status.textContent = "Select a supported language pair.";
}
