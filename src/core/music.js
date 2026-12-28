// Where the player's mute choice is kept - survives "New game" (see
// MainScenario).
export const MUTED_KEY = "zootoca.muted";

const readMuted = () => {
  try {
    return localStorage.getItem(MUTED_KEY) === "1";
  } catch {
    return false;
  }
};

// The background track: loops forever and lives for the whole game (it is
// kept in the game's state, so switching scenes doesn't stop it). Browsers
// don't let a page start sound by itself - it starts on the player's first
// tap or key press. The mute choice is remembered between visits.
export class Music {
  constructor(url, { volume = 0.5 } = {}) {
    this.audio = new Audio(url);
    this.audio.loop = true;
    this.audio.volume = volume;
    this.muted = readMuted();
    this.listeners = new Set();

    const unlock = () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      this.unlocked = true;
      this.sync();
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    this.sync();
  }

  // Plays or pauses the track to match `muted`.
  sync() {
    if (this.muted) {
      this.audio.pause();
      return;
    }
    // Before the first gesture this may be refused - unlock() retries.
    this.audio.play().catch(() => {});
  }

  setMuted(muted) {
    this.muted = muted;
    try {
      localStorage.setItem(MUTED_KEY, muted ? "1" : "0");
    } catch {
      // Storage switched off - the choice lasts this visit only.
    }
    this.sync();
    this.listeners.forEach((listener) => listener(muted));
  }

  toggle() {
    this.setMuted(!this.muted);
  }

  // Calls `listener(muted)` on every change; returns the unsubscribe.
  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
