import { SCENT_FOOD_TILES as FOOD_TILES } from "../settings.js";

// What a sniffing lizard smells - shared by SniffScenario (outlined for the
// player) and BotScenario (where a bot heads).

const SPREAD_ANGLES = [Math.PI / 2, Math.PI / 3, Math.PI / 6, 0];

// Tiles with the most food there is - anywhere, seen yet or not: it smells
// them. FOOD_TILES of them, spread out round `home` rather than one
// cluster: the nearest, then each time the nearest at least
// SPREAD_ANGLES[0] round from every one picked so far - the angle narrowing
// (see SPREAD_ANGLES) when no more are that far round, down to just the
// nearest left. None if there's no food anywhere.
export const pickScentTiles = (home, figures) => {
  const others = figures.filter((figure) => figure !== home);
  const most = Math.max(0, ...others.map((figure) => figure.food ?? 0));
  if (most === 0) return [];
  const candidates = others
    .filter((figure) => figure.food === most)
    .map((figure) => ({
      figure,
      distance: Math.hypot(figure.x - home.x, figure.y - home.y),
      angle: Math.atan2(figure.y - home.y, figure.x - home.x),
    }))
    .sort((a, b) => a.distance - b.distance);
  // How far round from each other two directions are (0..PI).
  const apart = (a, b) =>
    Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const picked = [];
  while (picked.length < FOOD_TILES && picked.length < candidates.length) {
    const next = SPREAD_ANGLES.map((spread) =>
      candidates.find(
        (candidate) =>
          !picked.includes(candidate) &&
          picked.every(
            (other) => apart(candidate.angle, other.angle) >= spread,
          ),
      ),
    ).find(Boolean);
    picked.push(next);
  }
  return picked.map(({ figure }) => figure);
};

// The `count` nearest tiles with lizard remains on them (see rollRemains) -
// anywhere, seen yet or not, like food.
export const pickNearestRemains = (home, figures, count) =>
  figures
    .filter((figure) => figure !== home && figure.remains)
    .sort(
      (a, b) =>
        Math.hypot(a.x - home.x, a.y - home.y) -
        Math.hypot(b.x - home.x, b.y - home.y),
    )
    .slice(0, count);
