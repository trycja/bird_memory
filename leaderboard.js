const modeNames = ["Starter show", "Pick a translation", "Connect", "Type it in"];
const api = document.querySelector('meta[name="bird-progress-api"]').content.trim();
const status = document.getElementById("leaderboard-status");
const list = document.getElementById("leaderboard-list");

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
      item.textContent = `${score.profile} — ${score.score}/${score.total} · ${score.mistakes} ${score.mistakes === 1 ? "mistake" : "mistakes"}`;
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
  try {
    const response = await fetch(new URL("/leaderboard", api));
    if (!response.ok) throw new Error(`Leaderboard service returned HTTP ${response.status}.`);
    const data = await response.json();
    if (!data || !Array.isArray(data.scores)) throw new Error("Leaderboard service returned invalid score data.");
    render(data.scores);
    status.textContent = "";
  } catch (error) {
    console.error("Could not load global leaderboard:", error);
    status.textContent = `Could not load scores: ${error.message}`;
  }
}

void load();
