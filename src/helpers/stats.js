// Every game's result, kept in localStorage between games: [[id, score,
// phases], ...] oldest first - id is the game's own (see ScoreScenario),
// so a game updates its row as it goes on instead of adding new ones.
export const HISTORY_KEY = "zootoca.history";
// The most games kept - the oldest go first.
const MAX_GAMES = 100;

export const loadHistory = () => {
  try {
    const history = JSON.parse(localStorage.getItem(HISTORY_KEY));
    return Array.isArray(history) ? history : [];
  } catch {
    return [];
  }
};

// The game `id` has `score` points after `phases` phases.
export const recordGame = (id, score, phases) => {
  const history = loadHistory();
  const row = history.find(([rowId]) => rowId === id);
  if (row) {
    row[1] = score;
    row[2] = phases;
  } else {
    history.push([id, score, phases]);
  }
  try {
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify(history.slice(-MAX_GAMES)),
    );
  } catch {
    // Nothing to keep it in.
  }
};

// A new game's id: short, and unique enough on one device.
export const newGameId = () => Date.now().toString(36);
