import { Terrain } from "./terrain.js";
import { createRandom } from "./random.js";
import { createNoise } from "./noise.js";

// Rolls the terrain of every tile, in the same order of steps Civ-style
// generators use: elevation -> sea -> mountain ranges -> moisture ->
// forest / desert / steppe -> cleanup. Every step reads smooth noise rather
// than a fresh dice roll per tile, so terrain comes in patches and chains
// instead of a checkerboard. All noise wraps around, like the endless
// field itself (see SceneCamera.setWrapEnabled), so there's no seam.

// Shares of the map, picked by rank rather than fixed noise thresholds -
// the way Civ V's map scripts cut sea level and mountain height at
// percentiles of the height map. Whatever the noise rolls, every map gets
// the same mix; only the shapes differ.
const SEA_SHARE = 0.4; // of all tiles
const MOUNTAIN_SHARE = 0.08; // of land
const FOREST_SHARE = 0.32; // of land left after mountains
const DESERT_SHARE = 0.16; // ditto - the rest is steppe

// Octaves in lattice cells across the field's height: big blobs
// (continents) plus ever smaller, weaker detail on top.
const ELEVATION_OCTAVES = [
  { cells: 3, weight: 1 },
  { cells: 6, weight: 0.5 },
  { cells: 12, weight: 0.25 },
  { cells: 24, weight: 0.125 },
];
const MOISTURE_OCTAVES = [
  { cells: 3, weight: 1 },
  { cells: 6, weight: 0.5 },
  { cells: 12, weight: 0.25 },
];
// Mountains follow ridge lines - where this noise crosses its middle - so
// they come out as long chains rather than round blobs.
const RIDGE_CELLS = 6;
const RIDGE_DETAIL_CELLS = 12;
// 0 = mountains anywhere along a ridge, 1 = only on the highest ground.
const RIDGE_ELEVATION_BIAS = 0.3;
// Domain warping: coordinates are nudged by another noise before sampling,
// so coasts and forest edges wiggle instead of tracing the smooth lattice.
const WARP_OCTAVES = [
  { cells: 4, weight: 1 },
  { cells: 8, weight: 0.5 },
];
const WARP_STRENGTH = 0.07; // as a fraction of the field
// Sea makes the land next to it wetter: up to COAST_MOISTURE extra, fading
// out over COAST_REACH tiles inland - forests lean toward the coasts,
// deserts end up inland.
const COAST_MOISTURE = 0.12;
const COAST_REACH = 3;
const SMOOTHING_PASSES = 2;
// Tone (see getTerrainTint): sea goes from its lightest right along the
// coast to its darkest DEEP_SEA_DISTANCE tiles out; land is darker the
// lower it lies, mixed half and half with a finer noise so the shading
// isn't just the elevation map again.
const DEEP_SEA_DISTANCE = 4;
const SEA_TONE_NOISE = 0.2;
const LAND_TONE_ELEVATION = 0.5;
const TONE_OCTAVES = [
  { cells: 10, weight: 1 },
  { cells: 20, weight: 0.5 },
];

// 1 on the noise's middle line, 0 at its extremes.
const ridge = (value) => 1 - Math.abs(2 * value - 1);

// The `share` of `indices` scoring highest.
const pickTop = (indices, score, share) =>
  [...indices]
    .sort((a, b) => score(b) - score(a))
    .slice(0, Math.round(indices.length * share));

// Each of `indices` mapped to its rank by `score`, spread evenly over 0..1 -
// noise sums bunch up around the middle, ranks don't.
const toRanks = (indices, score) => {
  const ranks = new Map();
  const sorted = [...indices].sort((a, b) => score(a) - score(b));
  sorted.forEach((index, rank) =>
    ranks.set(index, sorted.length > 1 ? rank / (sorted.length - 1) : 0.5),
  );
  return ranks;
};

// Steps from each tile to the nearest of `sources` (breadth-first).
const distancesFrom = (sources, tiles) => {
  const distances = new Array(tiles.length).fill(Infinity);
  let ring = [...sources];
  ring.forEach((index) => (distances[index] = 0));
  for (let step = 1; ring.length > 0; step += 1) {
    const nextRing = [];
    ring.forEach((index) =>
      tiles[index].neighbors.forEach((neighbor) => {
        if (distances[neighbor] !== Infinity) return;
        distances[neighbor] = step;
        nextRing.push(neighbor);
      }),
    );
    ring = nextRing;
  }
  return distances;
};

// Cellular-automaton cleanup: a tile with no neighbor of its own kind is
// noise rather than a feature (a lone tree, a one-tile pond) - it takes
// the most common terrain around it.
const smooth = (terrain, tiles) =>
  terrain.map((own, index) => {
    const counts = new Map();
    tiles[index].neighbors.forEach((neighbor) => {
      const kind = terrain[neighbor];
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    });
    if (counts.has(own) || counts.size === 0) return own;
    let best = own;
    let bestCount = 0;
    counts.forEach((count, kind) => {
      if (count > bestCount) {
        best = kind;
        bestCount = count;
      }
    });
    return best;
  });

// tiles: [{ u, v, neighbors }] - where each tile sits as a fraction of
// one period of the field (0..1 in both directions) and the indices of
// the tiles next to it. aspect: the field's width / height. Returns
// { terrain, tone, detail } per tile, in the same order - a Terrain, its
// shade from light (0) to dark (1) (see getTerrainTint), and a random
// 0..1 that picks which of its terrain's pictures it gets (see
// helpers/tileArt.js).
export function generateTerrain(tiles, { aspect = 1, seed = 1 } = {}) {
  const random = createRandom(seed);
  const warpU = createNoise(random, WARP_OCTAVES, aspect);
  const warpV = createNoise(random, WARP_OCTAVES, aspect);
  const elevationNoise = createNoise(random, ELEVATION_OCTAVES, aspect);
  const moistureNoise = createNoise(random, MOISTURE_OCTAVES, aspect);
  const ridgeNoise = createNoise(
    random,
    [{ cells: RIDGE_CELLS, weight: 1 }],
    aspect,
  );
  const ridgeDetailNoise = createNoise(
    random,
    [{ cells: RIDGE_DETAIL_CELLS, weight: 1 }],
    aspect,
  );
  // Rolled last, so the noises above - and with them the terrain of a
  // given seed - stay the same.
  const toneNoise = createNoise(random, TONE_OCTAVES, aspect);

  const points = tiles.map(({ u, v }) => ({
    u: u + (warpU(u, v) - 0.5) * 2 * WARP_STRENGTH,
    v: v + (warpV(u, v) - 0.5) * 2 * WARP_STRENGTH,
  }));
  const elevation = points.map(({ u, v }) => elevationNoise(u, v));
  const all = tiles.map((_, index) => index);
  let terrain = new Array(tiles.length).fill(Terrain.STEPPE);

  // Sea fills the lowest ground.
  const sea = pickTop(all, (index) => -elevation[index], SEA_SHARE);
  sea.forEach((index) => (terrain[index] = Terrain.SEA));
  const land = all.filter((index) => terrain[index] !== Terrain.SEA);

  // Mountains along ridge lines, favoring high ground. The detail octave
  // only counts on a ridge (scaled by it), so it roughens the chains
  // without starting new ones in between.
  const landElevation = land.map((index) => elevation[index]);
  const lowest = Math.min(...landElevation);
  const highest = Math.max(...landElevation);
  const mountainScore = (index) => {
    const { u, v } = points[index];
    const main = ridge(ridgeNoise(u, v));
    const detail = ridge(ridgeDetailNoise(u, v)) * main;
    const height = (elevation[index] - lowest) / (highest - lowest || 1);
    return (
      ((main + 0.5 * detail) / 1.5) *
      (1 - RIDGE_ELEVATION_BIAS + RIDGE_ELEVATION_BIAS * height)
    );
  };
  pickTop(land, mountainScore, MOUNTAIN_SHARE).forEach(
    (index) => (terrain[index] = Terrain.MOUNTAIN),
  );

  // The wettest lowland grows forest, the driest turns to desert.
  const seaDistance = distancesFrom(sea, tiles);
  const moisture = points.map(
    ({ u, v }, index) =>
      moistureNoise(u, v) +
      COAST_MOISTURE * Math.max(0, 1 - seaDistance[index] / COAST_REACH),
  );
  const lowland = land.filter((index) => terrain[index] !== Terrain.MOUNTAIN);
  pickTop(lowland, (index) => moisture[index], FOREST_SHARE).forEach(
    (index) => (terrain[index] = Terrain.FOREST),
  );
  pickTop(lowland, (index) => -moisture[index], DESERT_SHARE).forEach(
    (index) => (terrain[index] = Terrain.DESERT),
  );

  for (let pass = 0; pass < SMOOTHING_PASSES; pass += 1) {
    terrain = smooth(terrain, tiles);
  }

  // Shading, from the final terrain - smoothing may have moved a coast.
  const isSea = (index) => terrain[index] === Terrain.SEA;
  const landDistance = distancesFrom(
    all.filter((index) => !isSea(index)),
    tiles,
  );
  const landTones = toRanks(
    all.filter((index) => !isSea(index)),
    (index) => {
      const { u, v } = points[index];
      const height = (elevation[index] - lowest) / (highest - lowest || 1);
      return (
        LAND_TONE_ELEVATION * height +
        (1 - LAND_TONE_ELEVATION) * toneNoise(u, v)
      );
    },
  );
  const toneOf = (kind, index) => {
    if (kind !== Terrain.SEA) return 1 - landTones.get(index);
    const { u, v } = points[index];
    const depth = Math.min(
      (landDistance[index] - 1) / (DEEP_SEA_DISTANCE - 1),
      1,
    );
    // Noise only out in the deep, so the shallows stay one clean ring.
    const noise = (toneNoise(u, v) - 0.5) * 2 * SEA_TONE_NOISE * depth;
    return Math.min(Math.max(depth + noise, 0), 1);
  };
  // Drawn after all the noise above, so it doesn't change the terrain.
  return terrain.map((kind, index) => ({
    terrain: kind,
    tone: toneOf(kind, index),
    detail: random(),
  }));
}
