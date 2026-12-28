import { Terrain } from "./terrain.js";
import { createRandom } from "./random.js";
import { createNoise, mod, smoothstep } from "./noise.js";
import { mixColors } from "./color.js";

// Painted pictures that fill a whole tile, in the spirit of Catan's
// terrain hexes: a little landscape seen from above, with light and shade.
// Each one is painted once on a canvas (main.js turns it into a texture,
// Figure fills the tile with it) - none of this runs per frame.
//
// Every terrain is a height map plus a color for each pixel; the height
// map is lit like shaded relief on a map (hillshading): every pixel is
// brighter the more its slope faces the light, darker the more it faces
// away. Ridges and peaks, tree crowns, dunes and ripples all get their
// volume from that one step.
//
// Heights are in units of the picture's height, so a slope of 1 is 45
// degrees whatever the resolution.

// Mountains pick one of this many pictures at random (and lead their
// crests toward the mountains next door, see paintTileArt's ridgeEnds).
export const ART_VARIANTS = 6;

// Every other terrain isn't a set of pictures of its own but one pattern
// laid over the whole map - dunes, trees, ripples - with each tile showing
// the patch of it under its spot, so neighboring tiles of a terrain carry
// it on into each other. The pattern repeats every PATTERN_COLS columns
// and PATTERN_ROWS rows (even, so odd rows' half-tile shift lines up),
// which makes that many patches. The endless field is a whole number of
// repeats each way (see createFigureGrid), so the patterns carry on across
// the seam where it wraps, too.
export const PATTERN_COLS = 4;
export const PATTERN_ROWS = 4;
// One repeat in tile radii: pointy-top hexagons sit √3 radii apart in a
// row, rows 1.5 radii apart.
const PERIOD_X = PATTERN_COLS * Math.sqrt(3);
const PERIOD_Y = PATTERN_ROWS * 1.5;
const PATTERN_ASPECT = PERIOD_X / PERIOD_Y;

// The patch of every pattern at the tile's spot in the grid (col, row).
export const getPatternPatch = (col, row) =>
  mod(col, PATTERN_COLS) + mod(row, PATTERN_ROWS) * PATTERN_COLS;

// Which of its terrain's pictures a tile gets: from a random 0..1 for
// mountains, its pattern patch (see getPatternPatch) for the rest.
export const hasPattern = (terrain) => terrain !== Terrain.MOUNTAIN;
export const getArtVariant = (terrain, detail, col, row) =>
  hasPattern(terrain)
    ? getPatternPatch(col, row)
    : Math.min(Math.floor(detail * ART_VARIANTS), ART_VARIANTS - 1);

// Whether a terrain's pictures depend on which sides join the next tile
// (see paintTileArt's ridgeEnds) - only mountains: their crests lead
// there. The patterns of the other terrains line up by themselves.
export const artFollowsJoins = (terrain) => terrain === Terrain.MOUNTAIN;

// Toward the light: from the top left (same side as Figure's bevel) and
// well above.
const LIGHT = (() => {
  const x = -0.5;
  const y = -0.6;
  const z = 0.62;
  const length = Math.hypot(x, y, z);
  return { x: x / length, y: y / length, z: z / length };
})();
// Light that reaches even slopes facing away, so shadows aren't black.
const AMBIENT = 0.35;
// Per-pixel brightness jitter, for a painted rather than airbrushed look.
const GRAIN = 0.07;

// Colors between stops [[t, color], ...], t ascending.
const ramp = (stops, t) => {
  if (t <= stops[0][0]) return stops[0][1];
  for (let index = 1; index < stops.length; index += 1) {
    const [toT, toColor] = stops[index];
    if (t <= toT) {
      const [fromT, fromColor] = stops[index - 1];
      return mixColors(fromColor, toColor, (t - fromT) / (toT - fromT));
    }
  }
  return stops[stops.length - 1][1];
};

const clamp01 = (value) => Math.min(Math.max(value, 0), 1);

// Height change per pixel at (x, y) along (stepX, stepY), from the
// neighbors on either side - or just the one inside on the picture's
// edge, where halving a one-sided difference would flatten the slope into
// a pale line along the tile's sides. size: the picture's extent that way.
const slopeAlong = (at, x, y, stepX, stepY, size) => {
  const position = stepX ? x : y;
  const back = Math.min(position, 1);
  const ahead = Math.min(size - 1 - position, 1);
  const from = at(x - stepX * back, y - stepY * back);
  const to = at(x + stepX * ahead, y + stepY * ahead);
  return (to - from) / (back + ahead);
};

// 1 on the noise's middle line, 0 at its extremes - for sharp ridges.
const ridge = (value) => 1 - Math.abs(2 * value - 1);

// Raises round (or, `pointed`, conical) bumps on the height map - tree
// crowns, bushes, rocks: { x, y, radius, lift, pointed } in pixels, lift
// in picture heights. Where bumps overlap the taller one wins, and `owners`
// remembers whose it is, so it can be colored as that bump.
const raiseBumps = (picture, bumps) => {
  const { width, height, heights, owners } = picture;
  bumps.forEach((bump, index) => {
    const { x, y, radius, lift, pointed } = bump;
    const left = Math.max(0, Math.floor(x - radius));
    const right = Math.min(width - 1, Math.ceil(x + radius));
    const top = Math.max(0, Math.floor(y - radius));
    const bottom = Math.min(height - 1, Math.ceil(y + radius));
    for (let py = top; py <= bottom; py += 1) {
      for (let px = left; px <= right; px += 1) {
        const t = Math.hypot(px - x, py - y) / radius;
        if (t >= 1) continue;
        const shape = pointed ? 1 - t : Math.sqrt(1 - t * t);
        const z = bump.base + shape * lift;
        const pixel = py * width + px;
        if (z > heights[pixel]) {
          heights[pixel] = z;
          owners[pixel] = index;
        }
      }
    }
  });
};

// --- Patterns over the whole map (see PATTERN_COLS) ---

// Patch `variant` of a pattern: where its pixels lie in the pattern
// (toUV: 0..1 per repeat), and where a spot in the pattern, in tile radii,
// lands in it (toPixel: the copy of the spot nearest the patch - a patch is
// less than half a repeat across, so that's the only copy it can show).
const patchOf = (picture, variant) => {
  const { width, height } = picture;
  const col = variant % PATTERN_COLS;
  const row = Math.floor(variant / PATTERN_COLS);
  // The tile's center in the pattern - odd rows half a tile to the right.
  const centerX = (col + (row % 2) * 0.5) * Math.sqrt(3);
  const centerY = row * 1.5;
  const radius = height / 2;
  const nearest = (offset, period) =>
    offset - Math.round(offset / period) * period;
  return {
    radius,
    toUV: (x, y) => ({
      u: (centerX + (x - width / 2) / radius) / PERIOD_X,
      v: (centerY + (y - height / 2) / radius) / PERIOD_Y,
    }),
    toPixel: (patternX, patternY) => ({
      x: width / 2 + nearest(patternX - centerX, PERIOD_X) * radius,
      y: height / 2 + nearest(patternY - centerY, PERIOD_Y) * radius,
    }),
  };
};

// Noise over the pattern, with blobs `cells` across one repeat's height.
const patternNoise = (random, octaves) =>
  createNoise(random, octaves, PATTERN_ASPECT);

// Spots about `spacing` tile radii apart over one repeat: a jittered grid,
// every other row shifted half a step, sized to fit the repeat exactly so
// it carries on seamlessly into the next.
const scatterOverPattern = (random, spacing, jitter = 0.8) => {
  const cols = Math.max(1, Math.round(PERIOD_X / spacing));
  const rows = Math.max(2, Math.round(PERIOD_Y / spacing / 2) * 2);
  const stepX = PERIOD_X / cols;
  const stepY = PERIOD_Y / rows;
  const spots = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      spots.push({
        x: (col + (row % 2) * 0.5 + (random() - 0.5) * jitter) * stepX,
        y: (row + (random() - 0.5) * jitter) * stepY,
      });
    }
  }
  return spots;
};

// `count` spots anywhere over one repeat.
const spreadOverPattern = (random, count) =>
  Array.from({ length: count }, () => ({
    x: random() * PERIOD_X,
    y: random() * PERIOD_Y,
  }));

// Bumps placed over the pattern ({ x, y, radius } in tile radii, the rest
// as raiseBumps takes it) as `patch` shows them, in pixels - the ones that
// don't reach into it left out.
const bumpsInPatch = (picture, patch, bumps) =>
  bumps
    .map((bump) => ({
      ...bump,
      ...patch.toPixel(bump.x, bump.y),
      radius: bump.radius * patch.radius,
    }))
    .filter(
      ({ x, y, radius }) =>
        x + radius >= 0 &&
        x - radius < picture.width &&
        y + radius >= 0 &&
        y - radius < picture.height,
    );

// --- One painter per terrain: (picture, random, options) - fills
// picture.heights and returns { colorAt(pixel, x, y), relief }; relief
// scales the slopes for lighting. The pattern terrains seed their pattern
// with a fixed number, the same for every patch, so they all cut from one
// and the same pattern; `random` is the patch's own.

const FOREST_SEED = 3301;
const FOREST_FLOOR = 0x1f3a1d;
const TREE_COLORS = [0x2f6b2a, 0x3b7a2e, 0x285c2b, 0x4a8a35, 0x2d5f39];
const TREE_SPACING = 0.17; // tile radii

const paintForest = (picture, random, { variant }) => {
  const patternRandom = createRandom(FOREST_SEED);
  const trees = scatterOverPattern(patternRandom, TREE_SPACING).map(
    (spot) => {
      const radius = TREE_SPACING * (0.6 + patternRandom() * 0.3);
      return {
        ...spot,
        radius,
        // Half the radius in picture heights (a radius is half of one).
        lift: (radius / 2) * (0.8 + patternRandom() * 0.4),
        base: patternRandom() * 0.01,
        // Conifers are cones - they catch the light on one side only.
        pointed: patternRandom() < 0.35,
        color: TREE_COLORS[Math.floor(patternRandom() * TREE_COLORS.length)],
      };
    },
  );
  const shown = bumpsInPatch(picture, patchOf(picture, variant), trees);
  raiseBumps(picture, shown);
  return {
    colorAt: (pixel) => {
      const owner = picture.owners[pixel];
      return owner < 0 ? FOREST_FLOOR : shown[owner].color;
    },
    relief: 1.2,
  };
};

const MOUNTAIN_COLORS = [
  // Grassy valleys, in the steppe's greens so the foothills blend into
  // the plains around.
  [0, 0x6f9a42],
  [0.16, 0x86a84a],
  [0.24, 0x77716a], // bare rock
  [0.5, 0x9c968c],
  [0.6, 0xbcb7af],
  [0.68, 0xf3f5f7], // snow on the highest peaks
];
const MOUNTAIN_HEIGHT = 0.45;
const MOUNTAIN_SHARPNESS = 1.4;
// Ridged multifractal (see paintMountain): lattice cells of each octave,
// how much weaker each next octave is, and a scale that brings the sum
// back up to about the range of the plain ridged noise the color stops
// and SEAM_RIDGE were tuned for.
const RIDGE_OCTAVES = [3, 6, 12, 24, 48, 96];
const RIDGE_GAIN = 0.6;
const RIDGE_SCALE = 1.5;
// Coordinates are bent by a coarse noise before the ridges are sampled,
// so the crests break and wander instead of following smooth arcs.
const RIDGE_WARP = 0.04; // of the picture
// Steep faces show bare, darker rock: up high the color stop is lowered by
// this much per unit of slope (1 = 45 degrees) - snow doesn't stick there -
// though never below the rock line, and rock darkens toward
// STEEP_ROCK_COLOR.
const STEEP_LEVEL_DROP = 0.1;
const ROCK_LINE = 0.24;
const STEEP_ROCK_COLOR = 0x4a4540;
const STEEP_DARKEN = 0.35;
// A mountain tile next to other mountains (see paintTileArt's ridgeEnds)
// is a crest instead of a lone massif: a spine from a hub near the center
// out to the middle of each side shared with another mountain, where the
// next tile's spine picks it up. Widths in tile radii.
const SPINE_WIDTH = 0.8;
const HUB_RADIUS = 0.75;
// Near a shared side the noise hands over to this fixed ridge value (and
// the color jitter fades out), within SEAM_REACH of the side's middle - so
// both tiles show the very same crest where they meet.
const SEAM_RIDGE = 0.8;
const SEAM_REACH = 0.3;

const distanceToSegment = (x, y, fromX, fromY, toX, toY) => {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const along = (x - fromX) * dx + (y - fromY) * dy;
  const t = clamp01(along / (dx * dx + dy * dy));
  return Math.hypot(x - (fromX + dx * t), y - (fromY + dy * t));
};

const paintMountain = (picture, random, { ridgeEnds = [] }) => {
  const { width, height, heights } = picture;
  const aspect = width / height;
  const octaves = RIDGE_OCTAVES.map((cells) =>
    createNoise(random, [{ cells, weight: 1 }], aspect),
  );
  const tint = createNoise(random, [{ cells: 8, weight: 1 }], aspect);
  const warpU = createNoise(random, [{ cells: 4, weight: 1 }], aspect);
  const warpV = createNoise(random, [{ cells: 4, weight: 1 }], aspect);
  // Ridged multifractal (Musgrave): each octave's ridge is squared, which
  // pinches it into a sharp crest, and weighted by the octaves before it,
  // so the fine detail piles up along the crests while the valleys stay
  // smooth.
  const ridges = (u, v) => {
    const warpedU = u + (warpU(u, v) - 0.5) * 2 * RIDGE_WARP;
    const warpedV = v + (warpV(u, v) - 0.5) * 2 * RIDGE_WARP;
    let sum = 0;
    let total = 0;
    let weight = 1;
    let amplitude = 1;
    octaves.forEach((noise) => {
      const crest = ridge(noise(warpedU, warpedV));
      const signal = crest * crest * weight;
      weight = clamp01(signal * 2);
      sum += signal * amplitude;
      total += amplitude;
      amplitude *= RIDGE_GAIN;
    });
    return Math.min((sum / total) * RIDGE_SCALE, 1);
  };
  // In pixels: the picture spans the tile's bounds, so its radius is half
  // the picture's height and its center the picture's center.
  const radius = height / 2;
  const hubX = width / 2 + (random() - 0.5) * 0.3 * radius;
  const hubY = height / 2 + (random() - 0.5) * 0.3 * radius;
  const ends = ridgeEnds.map((end) => ({
    x: width / 2 + end.x * radius,
    y: height / 2 + end.y * radius,
  }));
  const seams = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const u = x / width;
      const v = y / height;
      const fromHub = Math.hypot(x - hubX, y - hubY) / radius;
      let mask;
      let seam = 0;
      if (ends.length === 0) {
        // On its own: grass around the rim, the massif in the middle.
        mask = smoothstep(clamp01(1.5 - fromHub));
      } else {
        const fromSpine = Math.min(
          ...ends.map((end) =>
            distanceToSegment(x, y, hubX, hubY, end.x, end.y),
          ),
        );
        // The square root keeps the crest broad and drops it steeply only
        // toward its foot.
        mask = Math.sqrt(
          Math.max(
            smoothstep(clamp01(1 - fromSpine / radius / SPINE_WIDTH)),
            smoothstep(clamp01(1 - fromHub / HUB_RADIUS)),
          ),
        );
        seam = Math.max(
          ...ends.map((end) =>
            smoothstep(
              clamp01(
                1 - Math.hypot(x - end.x, y - end.y) / radius / SEAM_REACH,
              ),
            ),
          ),
        );
      }
      const pixel = y * width + x;
      seams[pixel] = seam;
      const crest = ridges(u, v) * (1 - seam) + SEAM_RIDGE * seam;
      // The power pushes the low ground down into broad grassy valleys,
      // leaving sharp ridges standing between them.
      heights[pixel] = (crest * mask) ** MOUNTAIN_SHARPNESS * MOUNTAIN_HEIGHT;
    }
  }
  // Slope in picture heights per picture height (1 = 45 degrees).
  const slopeAt = (x, y) => {
    const at = (px, py) =>
      heights[
        Math.min(Math.max(py, 0), height - 1) * width +
          Math.min(Math.max(px, 0), width - 1)
      ];
    const dx = slopeAlong(at, x, y, 1, 0, width) * height;
    const dy = slopeAlong(at, x, y, 0, 1, height) * height;
    return Math.hypot(dx, dy);
  };
  return {
    colorAt: (pixel, x, y) => {
      const slope = slopeAt(x, y);
      const level = heights[pixel] / MOUNTAIN_HEIGHT;
      const jitter =
        (tint(x / width, y / height) - 0.5) * 0.12 * (1 - seams[pixel]);
      const stop = level + jitter;
      const color = ramp(
        MOUNTAIN_COLORS,
        stop > ROCK_LINE
          ? Math.max(stop - slope * STEEP_LEVEL_DROP, ROCK_LINE)
          : stop,
      );
      // Only rock darkens - steep grass at the foot stays green.
      const rockiness = smoothstep(clamp01((level - ROCK_LINE + 0.06) * 8));
      const steepness = clamp01(slope / 2) * rockiness;
      return mixColors(color, STEEP_ROCK_COLOR, steepness * STEEP_DARKEN);
    },
    relief: 1.8,
  };
};

const SAND_COLORS = [
  [0, 0xcfa35c],
  [0.6, 0xe6c47e],
  [1, 0xf3dca4],
];
const SCRUB_COLOR = 0x8a7a3e;
const DESERT_SEED = 4241;
// Dune crests per pattern repeat across (DUNES_ACROSS) and down
// (DUNES_DOWN) - whole numbers, so the dunes run on seamlessly where the
// pattern repeats - bent by DUNE_BEND of noise. A gentle bend: much more,
// and the crests bunch up in places and spread out into wide, flat swells
// in others, which no wind would heap up.
const DUNES_ACROSS = 4;
const DUNES_DOWN = 8;
const DUNE_BEND = 0.8;
const SCRUB_PER_PATTERN = 112;

const paintDesert = (picture, random, { variant }) => {
  const { width, height, heights } = picture;
  const patch = patchOf(picture, variant);
  const patternRandom = createRandom(DESERT_SEED);
  const warp = patternNoise(patternRandom, [{ cells: 3, weight: 1 }]);
  const bumps = patternNoise(patternRandom, [
    { cells: 8, weight: 1 },
    { cells: 16, weight: 0.5 },
  ]);
  // Dunes: a long gentle windward slope, then a shorter, steeper drop.
  const duneAt = (u, v) => {
    const along = u * DUNES_ACROSS + v * DUNES_DOWN + warp(u, v) * DUNE_BEND;
    const phase = along - Math.floor(along);
    return smoothstep(phase < 0.65 ? phase / 0.65 : (1 - phase) / 0.35);
  };
  const groundAt = (u, v) => duneAt(u, v) * 0.035 + bumps(u, v) * 0.03;
  const profiles = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const { u, v } = patch.toUV(x, y);
      const pixel = y * width + x;
      profiles[pixel] = duneAt(u, v);
      heights[pixel] = groundAt(u, v);
    }
  }
  const scrub = spreadOverPattern(patternRandom, SCRUB_PER_PATTERN).map(
    (spot) => ({
      ...spot,
      radius: 0.024 + patternRandom() * 0.02,
      lift: 0.012,
      base: groundAt(spot.x / PERIOD_X, spot.y / PERIOD_Y),
    }),
  );
  raiseBumps(picture, bumpsInPatch(picture, patch, scrub));
  return {
    colorAt: (pixel) =>
      picture.owners[pixel] >= 0
        ? SCRUB_COLOR
        : ramp(SAND_COLORS, profiles[pixel]),
    relief: 1,
  };
};

const GRASS_GREEN = 0x86a84a;
const GRASS_DRY = 0xc2b864;
const BUSH_COLORS = [0x4e7330, 0x5a7d34, 0x46682e];
const STEPPE_SEED = 5501;
const BUSHES_PER_PATTERN = 144;

const paintSteppe = (picture, random, { variant }) => {
  const { width, height, heights } = picture;
  const patch = patchOf(picture, variant);
  const patternRandom = createRandom(STEPPE_SEED);
  const hills = patternNoise(patternRandom, [
    { cells: 9, weight: 1 },
    { cells: 18, weight: 0.5 },
  ]);
  const grass = patternNoise(patternRandom, [
    { cells: 120, weight: 1 },
    { cells: 240, weight: 0.6 },
  ]);
  const patches = patternNoise(patternRandom, [
    { cells: 12, weight: 1 },
    { cells: 27, weight: 0.5 },
  ]);
  const groundAt = (u, v) => hills(u, v) * 0.06 + grass(u, v) * 0.008;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const { u, v } = patch.toUV(x, y);
      heights[y * width + x] = groundAt(u, v);
    }
  }
  const bushes = spreadOverPattern(patternRandom, BUSHES_PER_PATTERN).map(
    (spot) => ({
      ...spot,
      radius: 0.04 + patternRandom() * 0.04,
      lift: 0.02,
      base: groundAt(spot.x / PERIOD_X, spot.y / PERIOD_Y),
      color: BUSH_COLORS[Math.floor(patternRandom() * BUSH_COLORS.length)],
    }),
  );
  const shown = bumpsInPatch(picture, patch, bushes);
  raiseBumps(picture, shown);
  return {
    colorAt: (pixel, x, y) => {
      const owner = picture.owners[pixel];
      if (owner >= 0) return shown[owner].color;
      const { u, v } = patch.toUV(x, y);
      const dryness = smoothstep(clamp01((patches(u, v) - 0.4) * 3));
      return mixColors(GRASS_GREEN, GRASS_DRY, dryness);
    },
    relief: 1.5,
  };
};

const SEA_COLORS = [
  [0, 0x3a8cbf],
  [1, 0x5cb0d8],
];
const GLINT_COLOR = 0xeaf7ff;
const SEA_SEED = 6607;
// Ripples per tile radius, give or take: three trains of waves, each a
// whole number of crests per pattern repeat so they run on seamlessly.
const RIPPLES_PER_RADIUS = [1.1, 1.9];

const paintSea = (picture, random, { variant }) => {
  const { width, height, heights } = picture;
  const patch = patchOf(picture, variant);
  const patternRandom = createRandom(SEA_SEED);
  const warp = patternNoise(patternRandom, [{ cells: 12, weight: 1 }]);
  const swell = patternNoise(patternRandom, [
    { cells: 9, weight: 1 },
    { cells: 21, weight: 0.5 },
  ]);
  const [fewest, most] = RIPPLES_PER_RADIUS;
  const waves = Array.from({ length: 3 }, () => {
    const angle = patternRandom() * Math.PI;
    const ripples = fewest + (most - fewest) * patternRandom();
    return {
      across: Math.round(ripples * Math.cos(angle) * PERIOD_X),
      down: Math.round(ripples * Math.sin(angle) * PERIOD_Y),
      phase: patternRandom() * Math.PI * 2,
    };
  });
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const { u, v } = patch.toUV(x, y);
      const bend = warp(u, v) * 4;
      const ripples = waves.reduce(
        (sum, wave) =>
          sum +
          Math.sin(
            (u * wave.across + v * wave.down) * Math.PI * 2 + wave.phase + bend,
          ),
        0,
      );
      heights[y * width + x] = ripples * 0.0025 + swell(u, v) * 0.01;
    }
  }
  return {
    colorAt: (pixel, x, y) => {
      const { u, v } = patch.toUV(x, y);
      return ramp(SEA_COLORS, swell(u, v));
    },
    relief: 1,
    // Slopes facing the light flash white, like sun on the water.
    glint: { from: 1.12, color: GLINT_COLOR },
  };
};

const PAINTERS = {
  [Terrain.FOREST]: paintForest,
  [Terrain.MOUNTAIN]: paintMountain,
  [Terrain.DESERT]: paintDesert,
  [Terrain.STEPPE]: paintSteppe,
  [Terrain.SEA]: paintSea,
};

// A canvas `height` pixels tall, shaped like the bounds of a pointy-top
// hexagon (√3/2 as wide as tall), so Figure can stretch it over the tile
// as is. The same terrain, variant and options always paint the same
// picture. ridgeEnds (mountains only): [{ x, y }] - the middle of each
// side shared with another mountain, relative to the center, in radii.
export function paintTileArt(terrain, variant, height, options = {}) {
  const width = Math.round((height * Math.sqrt(3)) / 2);
  const random = createRandom(
    (Object.keys(PAINTERS).indexOf(terrain) + 1) * 7919 + variant,
  );
  const picture = {
    width,
    height,
    heights: new Float32Array(width * height),
    owners: new Int32Array(width * height).fill(-1),
  };
  const { colorAt, relief, glint } = PAINTERS[terrain](picture, random, {
    ...options,
    variant,
  });

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const image = context.createImageData(width, height);
  const { heights } = picture;
  const at = (x, y) =>
    heights[
      Math.min(Math.max(y, 0), height - 1) * width +
        Math.min(Math.max(x, 0), width - 1)
    ];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      // Slope from the neighbors on either side, in picture heights per
      // picture height (see the note at the top).
      const slopeX = slopeAlong(at, x, y, 1, 0, width) * height * relief;
      const slopeY = slopeAlong(at, x, y, 0, 1, height) * height * relief;
      const length = Math.hypot(slopeX, slopeY, 1);
      // Brightness relative to flat ground: 1 when flat, above 1 facing
      // the light, down to 0 facing away.
      const facing =
        (-slopeX * LIGHT.x - slopeY * LIGHT.y + LIGHT.z) / length / LIGHT.z;
      const light = AMBIENT + (1 - AMBIENT) * Math.max(facing, 0);
      const pixel = y * width + x;
      let color = colorAt(pixel, x, y);
      if (glint && facing > glint.from) {
        const shine = clamp01((facing - glint.from) * 3);
        color = mixColors(color, glint.color, shine);
      }
      const brightness = light * (1 + (random() - 0.5) * GRAIN);
      const offset = pixel * 4;
      image.data[offset] = Math.min(255, ((color >> 16) & 0xff) * brightness);
      image.data[offset + 1] = Math.min(
        255,
        ((color >> 8) & 0xff) * brightness,
      );
      image.data[offset + 2] = Math.min(255, (color & 0xff) * brightness);
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

// The same picture in black and white - for the disabled look (see
// Figure.draw).
export function toGrayscaleCanvas(source) {
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext("2d");
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  for (let offset = 0; offset < data.length; offset += 4) {
    const gray =
      0.299 * data[offset] +
      0.587 * data[offset + 1] +
      0.114 * data[offset + 2];
    data[offset] = gray;
    data[offset + 1] = gray;
    data[offset + 2] = gray;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}
