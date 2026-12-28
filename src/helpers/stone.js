// A hexagonal slab of stone for tokens: a mottled, speckled, scratched face
// with a chiselled rim and a few random cracks running in from its edges.
// The grain, the scratches and the shades of the stone are also what the
// rock in the token panel is made of (see RockItem) - one look for both. Drawn
// into `graphics` around its origin, as a pointy-top hexagon of `radius`
// (the same shape TokenSlot.drawHexagon traces); `random` is a seeded PRNG
// (see helpers/random.js), so the same seed always gives the same stone.
import { mixColors } from "./color.js";

// Light falls from the upper left - the rim and cracks are lit and shaded
// to match, and so is anything carved into the stone (see TokenSlot).
const LIGHT_X = -Math.SQRT1_2;
const LIGHT_Y = -Math.SQRT1_2;

// Corners of a pointy-top hexagon of `radius`, as [x, y] pairs.
const hexCorners = (radius) =>
  Array.from({ length: 6 }, (_, corner) => {
    const angle = Math.PI / 6 + (corner * Math.PI) / 3;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });

const isInsideHexagon = (x, y, radius) =>
  Math.abs(x) <= radius * Math.cos(Math.PI / 6) &&
  Math.abs(x) * Math.tan(Math.PI / 6) + Math.abs(y) <= radius;

// A random point inside a hexagon of `radius`.
const randomPointInside = (radius, random) => {
  for (;;) {
    const x = (random() * 2 - 1) * radius;
    const y = (random() * 2 - 1) * radius;
    if (isInsideHexagon(x, y, radius)) return [x, y];
  }
};

// The stone every token and the rock are cut from, and its outline.
export const STONE_COLOR = 0x8f8a83;
export const STONE_EDGE_COLOR = 0x2f2c29;

// The stone's own base color - `color` nudged a little lighter or darker,
// so no two tokens are quite the same gray. Use it to tint what's carved
// into this stone (see TokenSlot.createCarving).
export function getStoneTone(color, random) {
  const toward = random() < 0.5 ? 0xffffff : 0x000000;
  return mixColors(color, toward, random() * 0.14);
}

// Stone of `tone` in the light, for a stone with sides (see RockItem):
// [in the shade, side-on, lit, catching the light] - `tone` itself is the
// side-on one, the same as a token's flat face.
export function getStoneShades(tone) {
  return [
    mixColors(tone, 0x000000, 0.2),
    tone,
    mixColors(tone, 0xffffff, 0.16),
    mixColors(tone, 0xffffff, 0.3),
  ];
}

// One grain of the stone: a tiny light or dark speck. Its size is a part of
// the stone's radius - see drawSpeck.
export function rollSpeck(random) {
  return {
    size: 0.015 + random() * 0.025,
    isLight: random() < 0.5,
    alpha: 0.2 + random() * 0.2,
  };
}

// Draws `speck` (see rollSpeck) at (x, y) on a stone of `radius`, `fade`
// times as strong.
export function drawSpeck(graphics, x, y, speck, radius, fade = 1) {
  graphics.circle(x, y, radius * speck.size).fill({
    color: speck.isLight ? 0xffffff : 0x000000,
    alpha: speck.alpha * fade,
  });
}

// A scratch across the stone: how far its middle bows out sideways (a part
// of its length) and how deep it is - see scratchPath, strokeScratch.
export function rollScratch(random) {
  return {
    bend: (random() - 0.5) * 0.3,
    depth: 0.4 + random() * 0.6,
  };
}

// The points of `scratch` from `from` to `to` ([x, y] each): bowed a little
// in the middle.
export function scratchPath([x1, y1], [x2, y2], scratch) {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const bow = scratch.bend * length;
  const normalX = length ? -(y2 - y1) / length : 0;
  const normalY = length ? (x2 - x1) / length : 0;
  return [
    [x1, y1],
    [(x1 + x2) / 2 + normalX * bow, (y1 + y2) / 2 + normalY * bow],
    [x2, y2],
  ];
}

// A scratch is a hairline groove: dark, with its lower-right lip catching
// the light - like a crack (see strokeCrack), only finer. `fade` scales how
// strongly it shows.
export function strokeScratch(graphics, path, radius, scratch, fade = 1) {
  const width = Math.max(0.6, radius * 0.022 * scratch.depth);
  const lip = width * 0.7;
  const points = (offset) => path.flatMap(([x, y]) => [x + offset, y + offset]);
  graphics
    .poly(points(lip), false)
    .stroke({ width, color: 0xffffff, alpha: 0.22 * fade, cap: "round" });
  graphics.poly(points(0), false).stroke({
    width,
    color: 0x1e1c1a,
    alpha: 0.6 * fade,
    cap: "round",
    join: "round",
  });
}

// Makes whatever `makeView(color)` draws look cut into stone of `tone`:
// three copies of it - the groove's lit lower-right lip peeking out
// below-right, its shaded upper-left wall above-left, and on top the
// groove itself, darker than the stone around it. Light falls from the
// upper left, as on the stone's rim and cracks. `depth` is how far the
// lip and wall show (in px) - deeper looks cut further in.
export function createCarving(
  Container,
  radius,
  tone,
  makeView,
  { depth = Math.max(0.6, radius * 0.035) } = {},
) {
  const carving = new Container();
  const layers = [
    { color: 0xffffff, alpha: 0.4, offset: depth },
    { color: 0x000000, alpha: 0.55, offset: -depth },
    { color: mixColors(tone, 0x000000, 0.45), alpha: 1, offset: 0 },
  ];
  layers.forEach(({ color, alpha, offset }) => {
    const view = makeView(color);
    view.alpha = alpha;
    view.position.set(offset, offset);
    carving.addChild(view);
  });
  return carving;
}

export function drawStoneHexagon(
  graphics,
  radius,
  random,
  { tone, edgeColor },
) {
  const corners = hexCorners(radius);
  graphics.poly(corners.flat()).fill({ color: tone });

  // Mottling: soft lighter and darker blotches, each kept whole inside the
  // slab (its center within a hexagon shrunk by its own size).
  for (let blotch = 0; blotch < 7; blotch += 1) {
    const size = radius * (0.15 + random() * 0.25);
    const [x, y] = randomPointInside(
      radius - size / Math.cos(Math.PI / 6),
      random,
    );
    graphics.circle(x, y, size).fill({
      color: random() < 0.5 ? 0xffffff : 0x000000,
      alpha: 0.05 + random() * 0.06,
    });
  }

  // Grain: tiny light and dark specks.
  for (let speck = 0; speck < 30; speck += 1) {
    const [x, y] = randomPointInside(radius * 0.95, random);
    drawSpeck(graphics, x, y, rollSpeck(random), radius);
  }

  // Chiselled rim: a band just inside each side, lit on the sides facing
  // the light and shaded on the others.
  const rimWidth = radius * 0.09;
  const inset = hexCorners(radius - rimWidth / 2);
  inset.forEach(([x1, y1], corner) => {
    const [x2, y2] = inset[(corner + 1) % 6];
    const normalAngle = Math.PI / 3 + (corner * Math.PI) / 3;
    const facing =
      Math.cos(normalAngle) * LIGHT_X + Math.sin(normalAngle) * LIGHT_Y;
    graphics
      .moveTo(x1, y1)
      .lineTo(x2, y2)
      .stroke({
        width: rimWidth,
        color: facing > 0 ? 0xffffff : 0x000000,
        alpha: Math.abs(facing) * 0.3,
        cap: "round",
      });
  });

  drawCracks(graphics, radius, random, corners);
  drawScratches(graphics, radius, random);

  graphics.poly(corners.flat()).stroke({ width: 2, color: edgeColor });
}

// None to three cracks, each starting somewhere on the rim and wandering in
// toward the middle, thinning as it goes - some fork once on the way.
function drawCracks(graphics, radius, random, corners) {
  const roll = random();
  const count = roll < 0.25 ? 0 : roll < 0.65 ? 1 : roll < 0.9 ? 2 : 3;
  for (let crack = 0; crack < count; crack += 1) {
    const side = Math.floor(random() * 6);
    const [x1, y1] = corners[side];
    const [x2, y2] = corners[(side + 1) % 6];
    const along = 0.2 + random() * 0.6;
    const start = [x1 + (x2 - x1) * along, y1 + (y2 - y1) * along];
    // Roughly toward the center, give or take.
    const heading = Math.atan2(-start[1], -start[0]) + (random() - 0.5) * 1.2;
    const path = walkCrack(
      start,
      heading,
      4 + Math.floor(random() * 4),
      radius,
      random,
    );
    strokeCrack(graphics, path, radius, 1);

    if (path.length > 3 && random() < 0.4) {
      const fork = 1 + Math.floor(random() * (path.length - 2));
      const forkHeading =
        heading + (random() < 0.5 ? -1 : 1) * (0.6 + random() * 0.5);
      const branch = walkCrack(
        path[fork],
        forkHeading,
        2 + Math.floor(random() * 2),
        radius,
        random,
      );
      strokeCrack(graphics, branch, radius, 0.6);
    }
  }
}

// One to three fine scratches, each a short straight-ish score somewhere on
// the slab, kept off its rim.
function drawScratches(graphics, radius, random) {
  const count = 1 + Math.floor(random() * 3);
  for (let index = 0; index < count; index += 1) {
    const from = randomPointInside(radius * 0.75, random);
    const angle = random() * Math.PI * 2;
    const length = radius * (0.25 + random() * 0.3);
    const to = [
      from[0] + Math.cos(angle) * length,
      from[1] + Math.sin(angle) * length,
    ];
    if (!isInsideHexagon(to[0], to[1], radius * 0.85)) continue;
    const scratch = rollScratch(random);
    strokeScratch(graphics, scratchPath(from, to, scratch), radius, scratch);
  }
}

// The points of a crack: `steps` short, jittered steps from `start` along
// `heading`, stopping early rather than leaving the slab.
function walkCrack(start, heading, steps, radius, random) {
  const path = [start];
  let [x, y] = start;
  let angle = heading;
  for (let step = 0; step < steps; step += 1) {
    angle += (random() - 0.5) * 1.0;
    const length = radius * (0.1 + random() * 0.12);
    const nextX = x + Math.cos(angle) * length;
    const nextY = y + Math.sin(angle) * length;
    if (!isInsideHexagon(nextX, nextY, radius * 0.97)) break;
    x = nextX;
    y = nextY;
    path.push([x, y]);
  }
  return path;
}

// A crack is a groove: its lower-right lip catches the light (a pale line
// just below-right of it), the groove itself is dark - segment by segment,
// each thinner than the last.
function strokeCrack(graphics, path, radius, thickness) {
  const baseWidth = Math.max(0.8, radius * 0.045 * thickness);
  const lip = baseWidth * 0.6;
  const segments = path.length - 1;
  for (let i = 0; i < segments; i += 1) {
    const [x1, y1] = path[i];
    const [x2, y2] = path[i + 1];
    const width = baseWidth * (1 - (i / segments) * 0.7);
    graphics
      .moveTo(x1 + lip, y1 + lip)
      .lineTo(x2 + lip, y2 + lip)
      .stroke({ width, color: 0xffffff, alpha: 0.25, cap: "round" });
    graphics
      .moveTo(x1, y1)
      .lineTo(x2, y2)
      .stroke({ width, color: 0x1e1c1a, alpha: 0.75, cap: "round" });
  }
}
