// Geometry of the game's title: the letters of "ZOOTOCA" drawn as Roman
// inscription capitals - thick stems, hairline bars, flared serifs - built
// from plain polygons, so the title needs no font. Every letter is a list of
// polygons (flat [x0, y0, x1, y1, ...]) in its own box, CAP units tall with
// y running down; where two overlap they simply merge into one shape.
// Letters that have a hole (O) carry it in `hole`, so a style can put
// something in it (an eye, a mouth...).
//
// Also the little tools the title's styles draw their reptilian parts with:
// chains of points that bend (tails, claws, tongues) and the tapered ribbon
// round them.

export const CAP = 100;
export const TITLE = "ZOOTOCA";

export const rad = (degrees) => (degrees * Math.PI) / 180;

const arc = (cx, cy, a, b, from, to, steps) => {
  const points = [];
  for (let step = 0; step <= steps; step += 1) {
    const angle = from + ((to - from) * step) / steps;
    points.push(cx + Math.cos(angle) * a, cy + Math.sin(angle) * b);
  }
  return points;
};

const rect = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1];

const reversePairs = (points) => {
  const out = [];
  for (let i = points.length - 2; i >= 0; i -= 2) out.push(points[i], points[i + 1]);
  return out;
};

// A ring as one polygon with a hairline seam - the outer ellipse, then the
// inner one back the other way.
const ring = (cx, cy, a, b, innerA, innerB) => [
  ...arc(cx, cy, a, b, 0, Math.PI * 2, 56),
  ...reversePairs(arc(cx, cy, innerA, innerB, 0, Math.PI * 2, 56)),
];

const C_CENTER = { cx: 46, cy: 50, a: 44, b: 50, innerA: 28, innerB: 45 };

export const GLYPHS = {
  Z: {
    width: 76,
    polys: [
      rect(0, 0, 76, 7),
      rect(0, 0, 6, 19),
      [40, 6, 72, 6, 36, 94, 4, 94],
      rect(0, 93, 76, 100),
      rect(70, 81, 76, 100),
    ],
  },
  O: {
    width: 96,
    polys: [ring(48, 50, 48, 50, 31, 45)],
    hole: { cx: 48, cy: 50, a: 31, b: 45 },
    outer: { cx: 48, cy: 50, a: 48, b: 50 },
  },
  T: {
    width: 80,
    polys: [
      rect(0, 0, 80, 7),
      rect(0, 0, 6, 21),
      rect(74, 0, 80, 21),
      rect(32, 6, 48, 94),
      rect(20, 93, 60, 100),
    ],
  },
  C: {
    width: 84,
    polys: [
      [
        ...arc(
          C_CENTER.cx,
          C_CENTER.cy,
          C_CENTER.a,
          C_CENTER.b,
          rad(42),
          rad(318),
          44,
        ),
        ...arc(
          C_CENTER.cx,
          C_CENTER.cy,
          C_CENTER.innerA,
          C_CENTER.innerB,
          rad(318),
          rad(42),
          44,
        ),
      ],
      [66, 19, 82, 17, 82, 37, 74, 37],
      [66, 81, 82, 83, 82, 63, 74, 63],
    ],
    outer: { cx: C_CENTER.cx, cy: C_CENTER.cy, a: C_CENTER.a, b: C_CENTER.b },
  },
  A: {
    width: 100,
    polys: [
      [45, 0, 53, 0, 13, 100, 4, 100],
      [47, 0, 57, 0, 96, 100, 74, 100],
      rect(18, 62, 78, 68),
      rect(0, 94, 22, 100),
      rect(66, 94, 100, 100),
    ],
  },
};

// The word laid out in one line: every letter's left edge, and the whole
// width. `gap` is the room between letters.
export const layoutTitle = (gap = 24) => {
  let x = 0;
  const letters = [...TITLE].map((character) => {
    const glyph = GLYPHS[character];
    const letter = { character, glyph, x };
    x += glyph.width + gap;
    return letter;
  });
  return { letters, width: x - gap };
};

// The glyph's polygons moved to where its letter stands.
export const placePolys = (letter) =>
  letter.glyph.polys.map((poly) =>
    poly.map((value, i) => value + (i % 2 === 0 ? letter.x : 0)),
  );

// --- chains and ribbons ---------------------------------------------------

// Points of a bendy chain: `count` steps of `step` units from `start`, each
// one heading where `angleAt(i, fraction)` says. Returns count + 1 points.
export const chain = (start, count, step, angleAt) => {
  const points = [{ x: start.x, y: start.y }];
  let { x, y } = start;
  for (let i = 0; i < count; i += 1) {
    const angle = angleAt(i, i / count);
    x += Math.cos(angle) * step;
    y += Math.sin(angle) * step;
    points.push({ x, y });
  }
  return points;
};

// The unit normal of a chain at point `i`.
export const normalAt = (points, i) => {
  const before = points[Math.max(i - 1, 0)];
  const after = points[Math.min(i + 1, points.length - 1)];
  const dx = after.x - before.x;
  const dy = after.y - before.y;
  const length = Math.hypot(dx, dy) || 1;
  return { x: -dy / length, y: dx / length };
};

// A polygon round a chain, `widths[i]` wide at point i.
export const ribbon = (points, widths) => {
  const left = [];
  const right = [];
  points.forEach((point, i) => {
    const normal = normalAt(points, i);
    const half = widths[i] / 2;
    left.push(point.x + normal.x * half, point.y + normal.y * half);
    right.push(point.x - normal.x * half, point.y - normal.y * half);
  });
  return [...left, ...reversePairs(right)];
};

// A point on an ellipse at `angle`, with the outward unit normal there.
export const ellipseAt = (cx, cy, a, b, angle) => {
  const x = Math.cos(angle) * a;
  const y = Math.sin(angle) * b;
  const nx = Math.cos(angle) / a;
  const ny = Math.sin(angle) / b;
  const length = Math.hypot(nx, ny);
  return {
    x: cx + x,
    y: cy + y,
    nx: nx / length,
    ny: ny / length,
  };
};
