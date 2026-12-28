import { SCORE, SCORE_PHASE, STAR_SCORES, RANKS } from "../settings.js";
export { SCORE, SCORE_PHASE, STAR_SCORES, RANKS };


// What a lizard is worth: { total, parts: { life, features, phases, ticks
// } }. A dead one (`alive` false) is worth nothing.
export const scoreLizard = (lizard, alive) => {
  if (!alive) {
    return { total: 0, parts: { life: 0, features: 0, phases: 0, ticks: 0 } };
  }
  const parts = {
    life: SCORE.lizard,
    features: SCORE.feature * lizard.features.length,
    phases: SCORE.phase * lizard.phaseCount,
    ticks: SCORE.tick * (lizard.ticks?.length ?? 0),
  };
  const total = parts.life + parts.features + parts.phases + parts.ticks;
  return { total, parts };
};

// Where the best score is kept between games.
export const BEST_SCORE_KEY = "zootoca.bestScore";
