import assert from "node:assert/strict";
import { test } from "node:test";
import { LOCALES, getLanguage, setLanguage, tr } from "../src/core/i18n.js";
import { FEATURE_INFO, getFeatureInfo } from "../src/helpers/featureInfo.js";
import { TUTORIAL_STEPS } from "../src/helpers/tutorialSteps.js";
import { FEATURE_FIGHT, FEATURES, RANKS } from "../src/settings.js";

// { "menu.newGame": [its text, or each of its plural forms] }.
const flatten = (node, path = "") =>
  Object.entries(node).reduce((all, [key, value]) => {
    const name = path ? `${path}.${key}` : key;
    if (typeof value === "string") return { ...all, [name]: [value] };
    if ("other" in value) return { ...all, [name]: Object.values(value) };
    return { ...all, ...flatten(value, name) };
  }, {});

const paramsOf = (texts) =>
  [...new Set(texts.join().match(/\{\w+\}/g) ?? [])].sort();

const inEach = (check) => {
  const before = getLanguage();
  Object.keys(LOCALES).forEach((language) => {
    setLanguage(language);
    check(language);
  });
  setLanguage(before);
};

test("i18n: every language has the same texts with the same params", () => {
  const en = flatten(LOCALES.en);
  const uk = flatten(LOCALES.uk);
  assert.deepEqual(Object.keys(uk).sort(), Object.keys(en).sort());
  Object.keys(en).forEach((key) =>
    assert.deepEqual(paramsOf(uk[key]), paramsOf(en[key]), key),
  );
});

test("i18n: every key the code asks for is there", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const src = new URL("../src/", import.meta.url);
  const keys = Object.keys(flatten(LOCALES.en));
  readdirSync(src, { recursive: true })
    .filter((file) => file.endsWith(".js"))
    .forEach((file) => {
      const code = readFileSync(new URL(file, src), "utf8");
      const sections = Object.keys(LOCALES.en).join("|");
      const asked = code.matchAll(
        new RegExp(`"((?:${sections})\\.[\\w.]+)"`, "g"),
      );
      [...asked].forEach(([, key]) => {
        if (key.endsWith(".js")) return;
        assert.ok(keys.includes(key), `${file}: ${key}`);
      });
    });
});

test("i18n: features, ranks and tutorial steps are told in every language", () => {
  const isTold = (text) => {
    assert.equal(typeof text, "string");
    assert.doesNotMatch(text, /^\w+(\.\w+)+$|[{}]|undefined/);
  };
  // Enough of TutorialScenario for the words.
  const tutorial = {
    isPlusOne: () => false,
    game: { nextButton: { isShown: false } },
    lizards: [{ isFull: false, phaseTurn: 1 }],
    wasSpared: true,
    outcome: "won",
    fight: { isPlayers: true },
  };
  inEach(() => {
    Object.keys(FEATURES).forEach((id) => assert.ok(FEATURE_INFO[id], id));
    Object.keys(FEATURE_INFO).forEach((id) => {
      const { title, description, fightLabel, fightLines } = getFeatureInfo({
        id,
      });
      [title, description, fightLabel, ...fightLines].forEach(isTold);
      if (FEATURE_FIGHT[id]) assert.ok(fightLines.length > 0);
    });
    RANKS.forEach((rank) => isTold(tr(`score.ranks.${rank}`)));
    TUTORIAL_STEPS.forEach(({ title, body }) => {
      isTold(title(tutorial));
      if (body) isTold(body(tutorial));
    });
  });
});

test("i18n: plural forms and params", () => {
  inEach((language) => {
    const phase = tr("tutorial.phases.body", { count: 4 });
    assert.ok(phase.startsWith({ en: "A phase is 4 turns.", uk: "Фаза - це 4 ходи." }[language]));
    assert.equal(
      tr("ticks.title", { count: 1 }),
      { en: "Tick", uk: "Кліщ" }[language],
    );
  });
});
