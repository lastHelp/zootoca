// Small geometry helpers shared by the coastline (shore.js) and the
// blends between terrains (blend.js).

// Wiggles keyed to the spot in the field, not along the curve, so they
// match up from tile to tile: -1..1.
export const wiggle = (x, y, radius) =>
  Math.sin(((x * 0.9 + y * 1.3) / radius) * 2.3) * 0.6 +
  Math.sin(((x * 1.7 - y * 0.8) / radius) * 3.1) * 0.4;

// Sutherland-Hodgman: `polygon` cut down to what lies inside the convex
// `clip` ([{ x, y }], either winding).
export const clipToConvex = (polygon, clip) => {
  const winding = Math.sign(
    clip.reduce((sum, point, index) => {
      const next = clip[(index + 1) % clip.length];
      return sum + point.x * next.y - next.x * point.y;
    }, 0),
  );
  let output = polygon;
  clip.forEach((from, index) => {
    if (output.length === 0) return;
    const to = clip[(index + 1) % clip.length];
    const side = (point) =>
      winding *
      ((to.x - from.x) * (point.y - from.y) -
        (to.y - from.y) * (point.x - from.x));
    const input = output;
    output = [];
    input.forEach((current, pointIndex) => {
      const previous = input[(pointIndex + input.length - 1) % input.length];
      const currentSide = side(current);
      const previousSide = side(previous);
      if (currentSide >= 0 !== previousSide >= 0) {
        const t = previousSide / (previousSide - currentSide);
        output.push({
          x: previous.x + (current.x - previous.x) * t,
          y: previous.y + (current.y - previous.y) * t,
        });
      }
      if (currentSide >= 0) output.push(current);
    });
  });
  return output;
};

// The triangle from a tile's center out to its side `side`, as corners of
// `outline` ([{ x, y }], corner k starting side k) - the part of the tile
// nearest that side. The wedges of all sides make up the whole tile.
export const wedgeOf = (outline, side) => [
  { x: 0, y: 0 },
  outline[side],
  outline[(side + 1) % outline.length],
];

// How many straight pieces each rounded corner of createSmoothPath is
// sampled into.
const CORNER_SAMPLES = 12;

// A path through `points` ([{ x, y }], at least 2) with every corner
// rounded off: a quadratic curve with the corner as its control point,
// from `rounding` of the way back along the segment before it to as far
// along the one after (at most 0.5, so neighboring corners never overlap).
// Returns { length, at(u) }: at(u) is the spot `u` along the path and the
// path's direction there, { x, y, dirX, dirY }; past either end it carries
// straight on, the way the end segment points.
export const createSmoothPath = (points, rounding) => {
  const samples = [{ x: points[0].x, y: points[0].y }];
  for (let i = 1; i < points.length - 1; i += 1) {
    const previous = points[i - 1];
    const corner = points[i];
    const next = points[i + 1];
    const entry = {
      x: corner.x + (previous.x - corner.x) * rounding,
      y: corner.y + (previous.y - corner.y) * rounding,
    };
    const exit = {
      x: corner.x + (next.x - corner.x) * rounding,
      y: corner.y + (next.y - corner.y) * rounding,
    };
    for (let k = 0; k <= CORNER_SAMPLES; k += 1) {
      const t = k / CORNER_SAMPLES;
      const s = 1 - t;
      samples.push({
        x: s * s * entry.x + 2 * s * t * corner.x + t * t * exit.x,
        y: s * s * entry.y + 2 * s * t * corner.y + t * t * exit.y,
      });
    }
  }
  const end = points[points.length - 1];
  samples.push({ x: end.x, y: end.y });

  // Straight pieces between the samples, with how far along each starts.
  const pieces = [];
  let length = 0;
  for (let i = 1; i < samples.length; i += 1) {
    const from = samples[i - 1];
    const to = samples[i];
    const pieceLength = Math.hypot(to.x - from.x, to.y - from.y);
    if (pieceLength < 1e-6) continue; // a corner that isn't one
    pieces.push({
      from,
      start: length,
      length: pieceLength,
      dirX: (to.x - from.x) / pieceLength,
      dirY: (to.y - from.y) / pieceLength,
    });
    length += pieceLength;
  }

  const at = (u) => {
    // Binary search for the piece `u` falls on; the first and last ones
    // are extended past the path's ends.
    let low = 0;
    let high = pieces.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (pieces[middle].start <= u) low = middle;
      else high = middle - 1;
    }
    const piece = pieces[low];
    const offset = u - piece.start;
    return {
      x: piece.from.x + piece.dirX * offset,
      y: piece.from.y + piece.dirY * offset,
      dirX: piece.dirX,
      dirY: piece.dirY,
    };
  };

  return { length, at };
};

// Two-bone inverse kinematics (an arm or a leg), solved exactly by the law
// of cosines: the bones from `root` (upper, then lower long) and the line
// from `root` to `target` make a triangle, whose angle at `root` says how
// far the upper bone turns off that line. `bendSign` (1 or -1) picks which
// of the two mirror-image solutions the middle joint bends to - the sign of
// cross(target - root, joint - root). A target out of reach is clamped to
// the nearest spot the limb can get to, so the limb just stretches toward
// it. Returns { joint, end } (the elbow/knee and the wrist/ankle).
export const solveTwoBoneIK = (root, target, upper, lower, bendSign) => {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const distance = Math.hypot(dx, dy) || 1e-6;
  const reach = Math.min(
    Math.max(distance, Math.abs(upper - lower) + 1e-6),
    (upper + lower) * 0.9999,
  );
  const dirX = dx / distance;
  const dirY = dy / distance;
  const cosine =
    (upper * upper + reach * reach - lower * lower) / (2 * upper * reach);
  const angle = Math.acos(Math.min(Math.max(cosine, -1), 1)) * bendSign;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    joint: {
      x: root.x + upper * (dirX * cos - dirY * sin),
      y: root.y + upper * (dirX * sin + dirY * cos),
    },
    end: { x: root.x + dirX * reach, y: root.y + dirY * reach },
  };
};
