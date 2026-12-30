// Saved progress - the Memento pattern:
// - GameMemento is the memento: a frozen snapshot of the game, parts by key,
//   that nobody but the part's own originator reads into.
// - The originators are the scenarios that own some of the game: each one
//   puts its part in on "memento:save" and takes it back out (see
//   SaveScenario) - only it knows what its part means.
// - GameCaretaker keeps the memento (in localStorage) without ever looking
//   inside it.
//
// Every part is packed as tightly as its originator can (short keys, arrays
// of numbers, one-letter feature codes - see helpers/pack.js), so the whole
// save stays a few hundred bytes.

// Bumped whenever a part's packing changes - an older save is dropped.
const SAVE_VERSION = 1;

export class GameMemento {
  #parts;

  constructor(parts) {
    this.#parts = Object.freeze({ ...parts });
  }

  // The part kept under `key` - undefined if there is none.
  get(key) {
    return this.#parts[key];
  }

  toJSON() {
    return { v: SAVE_VERSION, ...this.#parts };
  }

  static fromJSON(json) {
    if (!json || json.v !== SAVE_VERSION) return null;
    const { v, ...parts } = json;
    return new GameMemento(parts);
  }
}

export class GameCaretaker {
  constructor(key, storage = window.localStorage) {
    this.key = key;
    this.storage = storage;
  }

  save(memento) {
    try {
      this.storage.setItem(this.key, JSON.stringify(memento));
    } catch (error) {
      // Full or switched off - the game goes on unsaved.
      console.warn("Progress not saved", error);
    }
  }

  // The memento kept last - null if there's none (or it can't be read).
  load() {
    try {
      return GameMemento.fromJSON(JSON.parse(this.storage.getItem(this.key)));
    } catch {
      return null;
    }
  }

  clear() {
    try {
      this.storage.removeItem(this.key);
    } catch {
      // Nothing to clear.
    }
  }
}

// Every key the game keeps in localStorage starts with this.
const STORAGE_PREFIX = "zootoca.";

// The tutorial's progress - apart from the game's own, which a new game
// wipes (see TutorialSaveScenario).
export const TUTORIAL_KEY = `${STORAGE_PREFIX}tutorial`;

// Wipes everything the game keeps in localStorage but the `keep` keys
// (e.g. the best score - see ScoreScenario).
export const clearGameStorage = (keep = []) => {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(STORAGE_PREFIX) && !keep.includes(key))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Storage switched off - nothing kept anyway.
  }
};
