import en from "../locales/en.json" with { type: "json" };
import uk from "../locales/uk.json" with { type: "json" };

// The game's languages: every word it shows is in locales/<language>.json,
// under the same keys in each.
export const LOCALES = { en, uk };

// Where the player's choice is kept - survives "New game" (see newGame.js).
export const LANGUAGE_KEY = "zootoca.language";

const readLanguage = () => {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    if (Object.hasOwn(LOCALES, saved ?? "")) return saved;
  } catch {
    // Storage switched off - the browser's own language, then.
  }
  return globalThis.navigator?.language?.startsWith("uk") ? "uk" : "en";
};

const listeners = new Set();
let language;
let plurals;

const use = (next) => {
  language = next;
  plurals = new Intl.PluralRules(next);
  if (globalThis.document?.documentElement) {
    document.documentElement.lang = next;
  }
};
use(readLanguage());

export const getLanguage = () => language;

// The language the switch on the main screen leads to.
export const getNextLanguage = () => {
  const all = Object.keys(LOCALES);
  return all[(all.indexOf(language) + 1) % all.length];
};

export const setLanguage = (next) => {
  if (!Object.hasOwn(LOCALES, next) || next === language) return;
  use(next);
  try {
    localStorage.setItem(LANGUAGE_KEY, next);
  } catch {
    // The choice lasts this visit only.
  }
  listeners.forEach((listener) => listener(next));
};

// Calls `listener(language)` on every change; returns the unsubscribe.
export const onLanguageChange = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

// The text under `key` ("menu.newGame") in the current language, its
// "{name}"s filled in from `params`. A text with plural forms ({ one, few,
// many, other }) goes by params.count. To be called when the text is shown,
// never as a module loads: it would stay in the language of that moment.
export const tr = (key, params = {}) => {
  let text = key.split(".").reduce((node, part) => node?.[part], LOCALES[language]);
  if (text && typeof text === "object") {
    text = text[plurals.select(params.count)] ?? text.other;
  }
  if (typeof text !== "string") return key;
  return text.replace(/\{(\w+)\}/g, (whole, name) => params[name] ?? whole);
};
