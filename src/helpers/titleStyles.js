import { mixColors } from "./color.js";
import {
  layoutTitle,
  chain,
  ellipseAt,
  normalAt,
  rad,
  ribbon,
} from "./titleGlyphs.js";
import { createRandom } from "./random.js";
import {
  chameleonStyle,
  dracoStyle,
  drawTurtleRim,
  turtleStyle,
} from "./titleCreatures.js";

// The game's title's look (see TitleLogo): TITLE_STYLE at the bottom, made
// of parts of the looks above it (eyes, fangs, fins...). Each look is:
//   name, palette { fill, outline } - the letters' colors;
//   extent - how far its extras reach past the letters' box;
//   skin(g, size, random, palette) - paints the surface once, cut to the
//     letters' shape afterwards;
//   create(context) -> state - optional, made once;
//   back(g, t, context, state) / front(g, t, context, state) - redrawn
//     every frame, behind / in front of the letters; t is seconds.
// `context` has `pos` (every letter's left edge), `width`, `pointer` (in the
// title's own units, or null) and `dt`.
//
// Letters in order: 0 Z, 1 O, 2 O, 3 T, 4 O, 5 C, 6 A.

const TAU = Math.PI * 2;
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const smooth = (t) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
const darker = (color, amount) => mixColors(color, 0x000000, amount);
const lighter = (color, amount) => mixColors(color, 0xffffff, amount);

const OUTLINE_WIDTH = 1.6;

// Whether a style draws one of its parts: a mix (see mixStyle) names the
// parts it wants in `state.parts`; a style on its own draws them all.
const has = (state, part) => !state.parts || state.parts.has(part);

// --- shared drawing -------------------------------------------------------

const hexagonPath = (g, x, y, r, tilt = Math.PI / 6) => {
  for (let side = 0; side < 6; side += 1) {
    const angle = tilt + (side * Math.PI) / 3;
    const px = x + Math.cos(angle) * r;
    const py = y + Math.sin(angle) * r;
    if (side === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
};

// Rows of hexagonal scales, each a little different in shade, with a light
// ridge along its upper edge (like the body's scales, see ScaleBackground).
const scaleSkin = (g, size, random, options) => {
  const { radius, colors, base, ridge, ridgeAlpha = 0.25, gap = 0.93 } = options;
  const cellX = radius * Math.sqrt(3);
  const cellY = radius * 1.5;
  g.rect(-10, -10, size.width + 20, size.height + 20).fill({ color: base });
  for (let row = -1; row <= size.height / cellY + 1; row += 1) {
    for (let column = -1; column <= size.width / cellX + 1; column += 1) {
      const x = column * cellX + (row % 2 === 0 ? 0 : cellX / 2);
      const y = row * cellY;
      const color = mixColors(
        colors[Math.floor(random() * colors.length)],
        base,
        0.1 + random() * 0.3,
      );
      hexagonPath(g, x, y, radius * gap);
      g.fill({ color }).stroke({ width: 1, color: base, alpha: 0.6 });
      const r = radius * 0.78;
      g.moveTo(x - r * Math.cos(Math.PI / 6), y - r * 0.5)
        .lineTo(x, y - r)
        .lineTo(x + r * Math.cos(Math.PI / 6), y - r * 0.5)
        .stroke({
          width: 1.1,
          color: ridge,
          alpha: ridgeAlpha * (0.4 + random() * 0.9),
          cap: "round",
          join: "round",
        });
    }
  }
};

// A tapered horn / claw / fang from `base` heading `dir`, `length` long and
// `width` wide at the root, bending by `curl` radians over its length.
// Returns its tip.
const horn = (g, base, dir, length, width, curl, look) => {
  const count = 14;
  const points = chain(base, count, length / count, (i, f) => dir + curl * f * f);
  const widths = points.map((_, i) => width * Math.pow(1 - i / count, 0.8) + 0.3);
  g.poly(ribbon(points, widths))
    .fill({ color: look.fill })
    .stroke({ width: OUTLINE_WIDTH, color: look.line, join: "round" });
  // A gleam down the outer curve.
  const gleam = points.slice(1, Math.round(count * 0.75));
  gleam.forEach((point, i) => {
    const normal = normalAt(points, i + 1);
    const offset = widths[i + 1] * 0.22;
    const x = point.x + normal.x * offset;
    const y = point.y + normal.y * offset;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  });
  g.stroke({ width: 1.1, color: look.shine ?? 0xffffff, alpha: 0.55, cap: "round" });
  return points[points.length - 1];
};

// A straight tooth: a triangle on `y`, `dy` (1 down, -1 up) long.
const tooth = (g, x, y, dy, length, width, look, lean = 0) => {
  g.poly([x - width / 2, y, x + width / 2, y, x + lean, y + dy * length])
    .fill({ color: look.fill })
    .stroke({ width: 1.3, color: look.line, join: "round" });
  g.moveTo(x - width * 0.18, y + dy * 1.5)
    .lineTo(x + lean * 0.35 - width * 0.05, y + dy * length * 0.7)
    .stroke({ width: 1, color: 0xffffff, alpha: 0.6, cap: "round" });
};

// Venom swelling on a fang's tip, then dropping.
const drip = (g, x, y, t, phase, color) => {
  const p = (t * 0.42 + phase) % 1;
  const swell = 0.34;
  if (p < swell) {
    const r = 0.8 + (p / swell) * 2.2;
    g.circle(x, y + r * 0.8, r).fill({ color });
    g.circle(x - r * 0.3, y + r * 0.4, r * 0.3).fill({ color: 0xffffff, alpha: 0.7 });
    return;
  }
  const q = (p - swell) / (1 - swell);
  const fall = q * q * 40;
  g.ellipse(x, y + 3 + fall, 2.2, 3.2 + q * 2).fill({
    color,
    alpha: 1 - q * q,
  });
  g.circle(x - 0.7, y + 2 + fall, 0.8).fill({ color: 0xffffff, alpha: (1 - q) * 0.7 });
};

// --- 1. Scales & tails ----------------------------------------------------

// A tapering, swaying tail. `begin` / `end` (0..1) draw only that piece of
// a whole tail `width` wide at its root - a stump, or a piece bitten off.
// Returns its points.
const drawTail = (g, start, angle0, curl, t, options) => {
  const { length, width, phase, fill, line, stripe, begin = 0, end = 1, alpha = 1 } = options;
  const count = Math.max(4, Math.round(28 * (end - begin)));
  const points = chain(start, count, length / count, (i, f) => {
    const sway = 0.6 * Math.pow(f, 1.1) * Math.sin(t * 2.4 - i * 0.3 + phase);
    return angle0 + curl * Math.pow(f, 1.25) + sway;
  });
  const widths = points.map(
    (_, i) => width * Math.pow(1 - (begin + ((end - begin) * i) / count), 0.85) + 1.2,
  );
  g.poly(ribbon(points, widths.map((w) => w + 3.4))).fill({ color: line, alpha });
  g.poly(ribbon(points, widths)).fill({ color: fill, alpha });
  // Bands across it, and the light along its back.
  for (let i = 2; i < points.length - 1; i += 2) {
    const normal = normalAt(points, i);
    const half = widths[i] / 2;
    g.moveTo(points[i].x + normal.x * half, points[i].y + normal.y * half)
      .lineTo(points[i].x - normal.x * half, points[i].y - normal.y * half);
  }
  g.stroke({ width: 1.6, color: stripe, alpha: 0.6 * alpha });
  points.slice(1, -2).forEach((point, i) => {
    const normal = normalAt(points, i + 1);
    const half = widths[i + 1] * 0.3;
    const x = point.x + normal.x * half;
    const y = point.y + normal.y * half;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  });
  g.stroke({ width: 1.4, color: lighter(fill, 0.5), alpha: 0.6 * alpha, cap: "round" });
  return points;
};

// The A's tail as the game's "Tail" feature: it sways, then bites off -
// the piece falls and wriggles away while the stump grows back.
const TAIL_CYCLE_S = 12;
const TAIL_BREAK_S = 7;
const TAIL_DROP_S = 2.5;
const TAIL_BREAK_AT = 0.32;

const tailDropStyle = {
  name: "Dropping tail",
  back(g, t, c) {
    const look = { fill: 0x7a8a3c, line: 0x1d1408, stripe: 0x3a4418 };
    const start = { x: c.pos[6] + 93, y: 97 };
    const full = 105;
    const width = 11;
    const time = t % TAIL_CYCLE_S;
    if (time < TAIL_BREAK_S) {
      drawTail(g, start, 0, -1.7, t, { ...look, length: full, width, phase: 2.1 });
      return;
    }
    // The stump, growing back once the piece is gone.
    const regrow = smooth((time - TAIL_BREAK_S - TAIL_DROP_S) / (TAIL_CYCLE_S - TAIL_BREAK_S - TAIL_DROP_S));
    const share = TAIL_BREAK_AT + (1 - TAIL_BREAK_AT) * regrow;
    const stump = drawTail(g, start, 0, -1.7 * share, t, {
      ...look,
      length: full * share,
      width,
      phase: 2.1,
      end: share,
    });
    // The piece: falls to the ground and wriggles, fading away.
    const since = time - TAIL_BREAK_S;
    if (since < TAIL_DROP_S) {
      const tip = stump[stump.length - 1];
      const fall = Math.min(since * since * 160, 22);
      const piece = { x: tip.x + since * 14, y: tip.y + fall };
      const fade = 1 - smooth((since - TAIL_DROP_S * 0.6) / (TAIL_DROP_S * 0.4));
      drawTail(g, piece, 0.15 + fall * 0.01, -0.6, t * 3.2, {
        ...look,
        length: full * (1 - TAIL_BREAK_AT),
        width,
        phase: 0,
        begin: TAIL_BREAK_AT,
        alpha: fade,
      });
      // A puff where it snapped.
      if (since < 0.4) {
        const puff = since / 0.4;
        for (let k = 0; k < 6; k += 1) {
          const a = (k / 6) * Math.PI * 2;
          g.circle(tip.x + Math.cos(a) * puff * 12, tip.y + Math.sin(a) * puff * 8, 2.4 * (1 - puff)).fill({
            color: 0xf0e2b0,
            alpha: 0.8 * (1 - puff),
          });
        }
      }
    }
  },
};

// --- 2. Eyes --------------------------------------------------------------

// A lizard's eye in the ellipse (cx, cy, a, b): sclera, a gold iris with
// fibres, a slit pupil and glints. `look` moves the iris, `dilate` (0..1)
// widens the pupil.
const drawEyeball = (g, e) => {
  const { cx, cy, a, b, iris, look, dilate } = e;
  g.ellipse(cx, cy, a, b).fill({ color: 0x6b5a1e });
  g.ellipse(cx, cy, a * 0.94, b * 0.95).fill({ color: 0xc9b865 });
  g.ellipse(cx - 1, cy - 2, a * 0.8, b * 0.84).fill({ color: 0xf2e9ae });
  const ix = cx + look.x;
  const iy = cy + look.y;
  g.circle(ix, iy, iris + 2).fill({ color: 0x3a2208 });
  g.circle(ix, iy, iris).fill({ color: 0xd98a12 });
  g.circle(ix, iy, iris * 0.78).fill({ color: 0xf2b530 });
  for (let k = 0; k < 32; k += 1) {
    const angle = (k / 32) * TAU;
    g.moveTo(ix + Math.cos(angle) * iris * 0.36, iy + Math.sin(angle) * iris * 0.36)
      .lineTo(ix + Math.cos(angle) * iris * 0.96, iy + Math.sin(angle) * iris * 0.96);
  }
  g.stroke({ width: 1, color: 0x8a4d06, alpha: 0.55 });
  g.circle(ix, iy, iris * 0.42).stroke({ width: 1.4, color: 0xffe08a, alpha: 0.7 });
  g.ellipse(ix, iy, iris * (0.1 + 0.16 * dilate), iris * 0.98).fill({
    color: 0x050505,
  });
  g.circle(ix - iris * 0.36, iy - iris * 0.46, iris * 0.2).fill({
    color: 0xffffff,
    alpha: 0.92,
  });
  g.circle(ix + iris * 0.3, iy + iris * 0.42, iris * 0.09).fill({
    color: 0xffffff,
    alpha: 0.55,
  });
};

// The eyelids of an eye, `closed` 0 (open) to 1 (shut): the upper one comes
// down further, the lower one up, meeting in a curve.
const drawLids = (g, e, closed, skin, line) => {
  if (closed <= 0.005) return;
  const { cx, cy, a, b } = e;
  const steps = 26;
  const upper = [];
  const lowerShape = [];
  const edgeLine = [];
  const lowerEdge = [];
  for (let k = 0; k <= steps; k += 1) {
    const u = -1 + (2 * k) / steps;
    const x = cx + u * a;
    const half = b * Math.sqrt(Math.max(1 - u * u, 0));
    const top = cy - half;
    const bottom = cy + half;
    const sag = 1 - 0.25 * u * u;
    const edge = Math.min(top + closed * 2 * b * 0.62 * sag, bottom);
    const rise = Math.max(bottom - closed * 2 * b * 0.45 * sag, top);
    upper.push({ x, top, edge });
    lowerShape.push({ x, bottom, rise });
    edgeLine.push(x, edge);
    lowerEdge.push(x, rise);
  }
  const upperPoly = [
    ...upper.flatMap((p) => [p.x, p.top]),
    ...[...upper].reverse().flatMap((p) => [p.x, p.edge]),
  ];
  const lowerPoly = [
    ...lowerShape.flatMap((p) => [p.x, p.rise]),
    ...[...lowerShape].reverse().flatMap((p) => [p.x, p.bottom]),
  ];
  g.poly(upperPoly).fill({ color: skin });
  g.poly(lowerPoly).fill({ color: darker(skin, 0.1) });
  g.poly(edgeLine, false).stroke({ width: 2.2, color: line, join: "round" });
  g.poly(lowerEdge, false).stroke({ width: 1.8, color: line, join: "round" });
  g.poly(edgeLine, false).stroke({ width: 0.9, color: lighter(skin, 0.45), alpha: 0.6 });
};

const blinkAt = (t, k) => {
  const period = 3.4 + k * 0.95;
  const p = ((t + k * 1.3) % period) / 0.34;
  return p < 1 ? Math.sin(p * Math.PI) : 0;
};

const EYE_PALETTE = { skin: 0x5d7d34, line: 0x10190a };

const eyesStyle = {
  name: "Eyes",
  palette: { fill: 0x557333, outline: 0x10190a, rim: 0xf0e29a },
  extent: { left: 10, right: 10, top: 26, bottom: 8 },
  skin: (g, size, random) =>
    scaleSkin(g, size, random, {
      radius: 5,
      colors: [0x4a6a2a, 0x5f8236, 0x6f9440, 0x3a5420],
      base: 0x1a2a0e,
      ridge: 0xe0ffb0,
    }),
  create(c) {
    const eyes = [
      { letter: 1, cx: 48, cy: 50, a: 31, b: 45, iris: 21, reach: [7, 9] },
      { letter: 2, cx: 48, cy: 50, a: 31, b: 45, iris: 21, reach: [7, 9] },
      { letter: 4, cx: 48, cy: 50, a: 31, b: 45, iris: 21, reach: [7, 9] },
      // The little one in the A's counter.
      { letter: 6, cx: 47, cy: 50, a: 8.5, b: 11, iris: 6.5, reach: [2.2, 3] },
    ].map((eye, k) => ({
      ...eye,
      k,
      x: c.pos[eye.letter] + eye.cx,
      y: eye.cy,
      look: { x: 0, y: 0 },
    }));
    return { eyes };
  },
  // The eyes to draw: the O's ("eyes") and the little one in the A ("eyeA").
  visible(s) {
    return s.eyes.filter((eye) =>
      has(s, "eyes") ||
      (eye.letter === 6 && has(s, "eyeA")) ||
      (eye.letter === 1 && has(s, "eye1")),
    );
  },
  geometry(eye, t) {
    return {
      ...eye,
      closed: Math.max(0.1 + 0.05 * Math.sin(t * 0.8 + eye.k), blinkAt(t, eye.k)),
      dilate: 0.5 + 0.5 * Math.sin(t * 0.9 + eye.k * 2),
    };
  },
  // Where every eye is looking: at the pointer, or wandering when there is
  // none - eased, so a blink-and-glance feels alive.
  aim(eye, t, c) {
    const [rx, ry] = eye.reach;
    let tx;
    let ty;
    if (c.pointer) {
      tx = clamp((c.pointer.x - eye.x) * 0.06, -rx, rx);
      ty = clamp((c.pointer.y - eye.y) * 0.06, -ry, ry);
    } else {
      tx = Math.sin(t * 0.6 + eye.k * 1.7) * rx * 0.8;
      ty = Math.sin(t * 0.45 + eye.k * 2.3) * ry * 0.6;
    }
    const follow = 1 - Math.exp(-9 * c.dt);
    eye.look.x += (tx - eye.look.x) * follow;
    eye.look.y += (ty - eye.look.y) * follow;
  },
  back(g, t, c, s) {
    this.visible(s).forEach((eye) => {
      this.aim(eye, t, c);
      const e = this.geometry(eye, t);
      drawEyeball(g, { ...e, cx: e.x, cy: e.y });
    });
  },
  front(g, t, c, s) {
    this.visible(s).forEach((eye) => {
      const e = this.geometry(eye, t);
      drawLids(g, { ...e, cx: e.x, cy: e.y }, e.closed, EYE_PALETTE.skin, EYE_PALETTE.line);
    });
    // Spiny brow ridges over the O's.
    if (has(s, "brows")) [1, 2, 4].forEach((letter) => {
      const cx = c.pos[letter] + 48;
      for (let angle = 205; angle <= 335; angle += 13) {
        const p = ellipseAt(cx, 50, 48, 50, rad(angle));
        const length =
          (6 + 5 * Math.sin(angle * 0.21 + letter)) *
          (1 + 0.14 * Math.sin(t * 2 + angle * 0.1 + letter));
        const tx = -p.ny;
        const ty = p.nx;
        g.poly([
          p.x - tx * 3.4 - p.nx,
          p.y - ty * 3.4 - p.ny,
          p.x + tx * 3.4 - p.nx,
          p.y + ty * 3.4 - p.ny,
          p.x + p.nx * length,
          p.y + p.ny * length,
        ])
          .fill({ color: 0x6f9440 })
          .stroke({ width: 1.3, color: 0x10190a, join: "round" });
      }
    });
    // The third eye on the T's crossbar.
    if (!has(s, "third")) return;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
    const tx = c.pos[3] + 40;
    g.circle(tx, 3.5, 10).fill({ color: 0x9fe8ff, alpha: 0.12 + 0.2 * pulse });
    g.circle(tx, 3.5, 5.2).fill({ color: 0x10190a });
    g.circle(tx, 3.5, 3.9).fill({ color: lighter(0x4fb8d8, pulse * 0.5) });
    g.ellipse(tx, 3.5, 1, 3.3).fill({ color: 0x021018 });
    g.circle(tx - 1.2, 2.2, 0.9).fill({ color: 0xffffff, alpha: 0.9 });
  },
};

// --- 3. Fangs -------------------------------------------------------------

const BONE = { fill: 0xfbf6e6, line: 0x2b1a14 };
const FANG = { fill: 0xfffaf0, line: 0x2b1a14, shine: 0xffffff };
const VENOM = 0x9dff3a;

const flick = (t) => {
  const p = (t % 2.6) / 2.6;
  if (p < 0.1) return smooth(p / 0.1);
  if (p < 0.28) return 1 - smooth((p - 0.1) / 0.18);
  return 0;
};

const drawTongue = (g, root, t, extension) => {
  if (extension < 0.03) return;
  const count = 14;
  const length = 12 + extension * 80;
  const points = chain(root, count, length / count, (i, f) =>
    Math.PI + Math.sin(t * 26 - i * 0.8) * 0.16 * extension * f,
  );
  const widths = points.map((_, i) => 6 * (1 - (i / count) * 0.45));
  const tip = points[points.length - 1];
  const forks = [-1, 1].map((side) => {
    const angle = Math.PI + side * (0.42 + 0.1 * Math.sin(t * 30));
    return [
      { x: tip.x, y: tip.y },
      {
        x: tip.x + Math.cos(angle) * 12,
        y: tip.y + Math.sin(angle) * 12,
      },
    ];
  });
  g.poly(ribbon(points, widths.map((w) => w + 3))).fill({ color: 0x3a0509 });
  forks.forEach((fork) =>
    g.poly(ribbon(fork, [4.2, 1.2])).fill({ color: 0x3a0509 }),
  );
  g.poly(ribbon(points, widths)).fill({ color: 0xd01f3a });
  forks.forEach((fork) =>
    g.poly(ribbon(fork, [3, 0.4])).fill({ color: 0xd01f3a }),
  );
  g.poly(ribbon(points.slice(0, -1), widths.slice(0, -1).map((w) => w * 0.22))).fill({
    color: 0xff8a9a,
    alpha: 0.7,
  });
};

const fangsStyle = {
  name: "Fangs",
  palette: { fill: 0xe6dcc0, outline: 0x24140e, rim: 0xd9b25a },
  extent: { left: 110, right: 12, top: 8, bottom: 56 },
  skin(g, size, random) {
    g.rect(-10, -10, size.width + 20, size.height + 20).fill({ color: 0xe6dcc0 });
    // Blotches, hairline cracks and pits - old bone.
    for (let k = 0; k < 90; k += 1) {
      g.circle(random() * size.width, random() * size.height, 3 + random() * 9).fill({
        color: random() < 0.5 ? 0xb8a77f : 0xfff6dc,
        alpha: 0.12 + random() * 0.12,
      });
    }
    for (let k = 0; k < 120; k += 1) {
      let x = random() * size.width;
      let y = random() * size.height;
      g.moveTo(x, y);
      for (let step = 0; step < 4; step += 1) {
        x += (random() - 0.4) * 7;
        y += (random() - 0.5) * 7;
        g.lineTo(x, y);
      }
    }
    g.stroke({ width: 0.7, color: 0x6e5c3a, alpha: 0.4 });
    for (let k = 0; k < 140; k += 1) {
      g.circle(random() * size.width, random() * size.height, 0.5 + random()).fill({
        color: 0x6e5c3a,
        alpha: 0.35,
      });
    }
  },
  back(g, t, c, s) {
    // The O's are round mouths: the throat deep red.
    if (has(s, "throat")) [1, 2, 4].forEach((letter, k) => {
      const cx = c.pos[letter] + 48;
      const pulse = 0.5 + 0.5 * Math.sin(t * 1.6 + k);
      g.ellipse(cx, 50, 31, 45).fill({ color: 0x4a070c });
      g.ellipse(cx, 50, 24, 36).fill({ color: 0x2f0409 });
      g.ellipse(cx, 50, 14, 22).fill({ color: 0x150103 });
      g.ellipse(cx, 50, 7, 11).fill({ color: 0xc8281c, alpha: 0.12 + 0.18 * pulse });
    });
    // The Z's tongue slides out of its mouth, to the left.
    if (has(s, "tongue")) drawTongue(g, { x: c.pos[0] + 26, y: 50 }, t, flick(t));
  },
  front(g, t, c, s) {
    // The O's teeth: two rings turning against each other.
    if (has(s, "lamprey")) [1, 2, 4].forEach((letter, k) => {
      const cx = c.pos[letter] + 48;
      const dir = k % 2 === 0 ? 1 : -1;
      const ring = (count, a, b, tipShare, turn, look) => {
        for (let n = 0; n < count; n += 1) {
          const angle = (n / count) * TAU + turn;
          const half = (TAU / count) * 0.36;
          const [p0, p1] = [-half, half].map((d) => ({
            x: cx + Math.cos(angle + d) * a,
            y: 50 + Math.sin(angle + d) * b,
          }));
          const lengthShare = n % 2 === 0 ? tipShare : tipShare + 0.14;
          g.poly([
            p0.x,
            p0.y,
            p1.x,
            p1.y,
            cx + Math.cos(angle) * a * lengthShare,
            50 + Math.sin(angle) * b * lengthShare,
          ])
            .fill({ color: look.fill })
            .stroke({ width: 1.2, color: look.line, join: "round" });
        }
      };
      ring(20, 32, 46, 0.55, t * 0.35 * dir, BONE);
      ring(12, 21, 31, 0.3, -t * 0.5 * dir, {
        fill: 0xe4d9bb,
        line: 0x2b1a14,
      });
    });

    // The Z's jaws: teeth hang from its upper bar and rise from its lower.
    const z = c.pos[0];
    const upper = has(s, "zjaws") ? [9, 24, 10, 14, 10, 24, 9] : [];
    upper.forEach((length, k) => {
      const x = z + 9 + k * 9.5;
      if (length > 20) {
        const tip = horn(g, { x, y: 5 }, Math.PI / 2, length + 6, 9, k < 3 ? -0.5 : 0.5, FANG);
        drip(g, tip.x, tip.y, t, k * 0.31, VENOM);
      } else {
        tooth(g, x, 6, 1, length, 7.5, BONE);
      }
    });
    if (has(s, "zjaws")) {
      [9, 13, 9, 15, 9, 13, 9].forEach((length, k) =>
        tooth(g, z + 10 + k * 9.5, 94, -1, length, 7.5, BONE),
      );
    }

    // The T's end fangs and the small teeth between them.
    const tx = c.pos[3];
    if (has(s, "tfangs")) [
      [tx + 3, -0.45],
      [tx + 77, 0.45],
    ].forEach(([x, curl], k) => {
      const tip = horn(g, { x, y: 17 }, Math.PI / 2, 38, 11, curl, FANG);
      drip(g, tip.x, tip.y, t, 0.5 + k * 0.37, VENOM);
    });
    if (has(s, "tfangs")) {
      [12, 20, 28, 52, 60, 68].forEach((x, k) =>
        tooth(g, tx + x, 6, 1, 8 + (k % 2) * 5, 7, BONE),
      );
    }

    // The C's jaws: two long fangs and a drooling lip.
    const cx = c.pos[5];
    if (has(s, "cfangs")) {
      const upperTip = horn(g, { x: cx + 77, y: 33 }, Math.PI / 2, 32, 12, 0.6, FANG);
      horn(g, { x: cx + 77, y: 67 }, -Math.PI / 2, 28, 11, -0.6, FANG);
      drip(g, upperTip.x, upperTip.y, t, 0.15, VENOM);
      [60, 52].forEach((x, k) => tooth(g, cx + x, 22, 1, 7 + k * 2, 6, BONE));
      [60, 52].forEach((x, k) => tooth(g, cx + x, 78, -1, 7 + k * 2, 6, BONE));
    }

    // The A's row of teeth under its bar.
    const ax = c.pos[6];
    if (!has(s, "ateeth")) return;
    [7, 9, 7, 11, 7, 9, 7].forEach((length, k) => {
      tooth(g, ax + 26 + k * 7, 68, 1, length, 6, BONE);
    });
    drip(g, ax + 54, 79, t, 0.7, VENOM);
  },
};

// --- 5. Fins & shell ------------------------------------------------------

// Where a letter's crest of spines stands: points along its top edge and the
// way each one points, left to right.
const crestOf = (letter, x0) => {
  const along = (cx, cy, a, b, from, to, step, glyphX = x0) => {
    const points = [];
    for (let angle = from; angle <= to; angle += step) {
      const p = ellipseAt(cx + glyphX, cy, a, b, rad(angle));
      points.push({ x: p.x, y: p.y, nx: p.nx, ny: p.ny });
    }
    return points;
  };
  const bar = (from, to, step) => {
    const points = [];
    for (let x = from; x <= to; x += step) {
      points.push({ x: x0 + x, y: 0, nx: 0, ny: -1 });
    }
    return points;
  };
  switch (letter) {
    case "Z":
      return bar(7, 71, 9.1);
    case "T":
      return bar(7, 73, 9.4);
    case "O":
      return along(48, 50, 48, 50, 196, 344, 9.9);
    case "C":
      return along(46, 50, 44, 50, 192, 322, 9.3);
    default: {
      // A: up the left leg, over the apex, down the right leg.
      const points = [];
      for (let k = 5; k >= 1; k -= 1) {
        const s = k * 0.09;
        points.push({ x: x0 + 45 - 41 * s, y: 100 * s, nx: -0.926, ny: -0.38 });
      }
      points.push({ x: x0 + 51, y: 0, nx: 0, ny: -1, tall: true });
      for (let k = 1; k <= 5; k += 1) {
        const s = k * 0.09;
        points.push({ x: x0 + 57 + 39 * s, y: 100 * s, nx: 0.93, ny: -0.36 });
      }
      return points;
    }
  }
};

const finsStyle = {
  name: "Fins & shell",
  palette: { fill: 0x1f8a8f, outline: 0x052a30, rim: 0xf3c35a },
  extent: { left: 10, right: 10, top: 90, bottom: 8 },
  skin(g, size, random) {
    // Big scutes of a shell: teal plates with amber seams and growth rings.
    const radius = 14;
    const cellX = radius * Math.sqrt(3);
    const cellY = radius * 1.5;
    g.rect(-10, -10, size.width + 20, size.height + 20).fill({ color: 0x0c4a52 });
    for (let row = -1; row <= size.height / cellY + 1; row += 1) {
      for (let column = -1; column <= size.width / cellX + 1; column += 1) {
        const x = column * cellX + (row % 2 === 0 ? 0 : cellX / 2);
        const y = row * cellY;
        const color = mixColors(0x1f8a8f, 0x3fc0a8, random() * 0.7);
        hexagonPath(g, x, y, radius * 0.95);
        g.fill({ color }).stroke({ width: 2, color: 0xe0a22a, alpha: 0.85 });
        [0.66, 0.38].forEach((share, ring) => {
          hexagonPath(g, x, y, radius * share);
          g.stroke({ width: 1, color: darker(color, 0.4), alpha: 0.5 - ring * 0.1 });
        });
      }
    }
  },
  create(c) {
    const random = createRandom(3);
    const letters = ["Z", "O", "O", "T", "O", "C", "A"];
    const crests = letters.map((letter, i) => crestOf(letter, c.pos[i]));
    const bubble = () => ({
      period: 3 + random() * 3,
      phase: random() * 6,
      radius: 1.6 + random() * 2.6,
      sway: 2 + random() * 4,
      drift: (random() - 0.2) * 14,
    });
    return {
      crests,
      mouth: Array.from({ length: 9 }, bubble),
      holes: [1, 2, 4].map(() => Array.from({ length: 4 }, bubble)),
    };
  },
  back(g, t, c, s) {
    // A tortoise shell seen from above fills the last O ("shell4").
    if (has(s, "shell4")) {
      const cx = c.pos[4] + 48;
      const r = 11;
      g.ellipse(cx, 50, 31, 45).fill({ color: 0x0b4a46 });
      const cellX = r * Math.sqrt(3);
      for (let row = -4; row <= 4; row += 1) {
        for (let col = -3; col <= 3; col += 1) {
          const x = cx + col * cellX + (row % 2 === 0 ? 0 : cellX / 2);
          const y = 50 + row * r * 1.5;
          if (((x - cx) / 28) ** 2 + ((y - 50) / 42) ** 2 > 1) continue;
          hexagonPath(g, x, y, r * 0.93);
          g.fill({ color: mixColors(0x1f8a8f, 0x7acb8a, (((row * 7 + col * 3) % 5 + 5) % 5) / 8 + 0.1) }).stroke({
            width: 1.6,
            color: 0xe0a22a,
            alpha: 0.9,
          });
          hexagonPath(g, x, y, r * 0.5);
          g.stroke({ width: 1, color: 0x063a3a, alpha: 0.5 });
        }
      }
    }
    // The O's hold pools of deep water, its surface rippling.
    [1, 2, 4].forEach((letter, k) => {
      if (!(has(s, "water") || (letter === 2 && has(s, "water2")))) return;
      const cx = c.pos[letter] + 48;
      g.ellipse(cx, 50, 31, 45).fill({ color: 0x0a4a5a });
      g.ellipse(cx, 56, 25, 36).fill({ color: 0x0b6270, alpha: 0.7 });
      [-22, -6, 12, 28].forEach((dy, row) => {
        const y = 50 + dy;
        const half = 31 * Math.sqrt(Math.max(1 - (dy / 45) ** 2, 0)) - 2;
        for (let step = 0; step <= 16; step += 1) {
          const x = cx - half + (step / 16) * half * 2;
          const wave = Math.sin(t * 2 + step * 0.7 + row * 1.3 + k) * 1.8;
          if (step === 0) g.moveTo(x, y + wave);
          else g.lineTo(x, y + wave);
        }
        g.stroke({ width: 1.3, color: 0x7ee8e0, alpha: 0.45 });
      });
    });
  },
  front(g, t, c, s) {
    // The dorsal crest: spines standing on every letter's top edge, a fin
    // membrane stretched between them, a wave running along the whole word.
    const membrane = [];
    const spines = [];
    s.crests.forEach((points, letter) => {
      // "crestO": the O's only.
      if (
        !has(s, "crest") &&
        !(has(s, "crestO") && [1, 2, 4].includes(letter)) &&
        !(has(s, "crest2") && letter === 2)
      ) {
        return;
      }
      const tips = points.map((p) => {
        const envelope = 0.7 + 0.3 * Math.cos(((p.x - c.width / 2) / c.width) * Math.PI);
        const length =
          (p.tall ? 36 : 21) * envelope * (1 + 0.2 * Math.sin(t * 2.2 - p.x * 0.045));
        const angle = Math.atan2(p.ny, p.nx) + 0.42 * Math.sin(t * 3 - p.x * 0.035);
        return {
          bx: p.x,
          by: p.y,
          tx: p.x + Math.cos(angle) * length,
          ty: p.y + Math.sin(angle) * length,
        };
      });
      for (let i = 0; i + 1 < tips.length; i += 1) membrane.push([tips[i], tips[i + 1]]);
      spines.push(...tips);
    });
    membrane.forEach(([a, b]) => {
      const mx = (a.tx + b.tx) / 2 * 0.62 + (a.bx + b.bx) / 2 * 0.38;
      const my = (a.ty + b.ty) / 2 * 0.62 + (a.by + b.by) / 2 * 0.38;
      g.poly([a.bx, a.by, a.tx, a.ty, mx, my, b.tx, b.ty, b.bx, b.by])
        .fill({ color: 0x4ff0dc, alpha: 0.8 })
        .stroke({ width: 1, color: 0x0b5a60, alpha: 0.7, join: "round" });
    });
    spines.forEach((spine) => {
      g.moveTo(spine.bx, spine.by).lineTo(spine.tx, spine.ty);
    });
    g.stroke({ width: 4, color: 0x052a30, cap: "round" });
    spines.forEach((spine) => {
      g.moveTo(spine.bx, spine.by).lineTo(spine.tx, spine.ty);
    });
    g.stroke({ width: 2, color: 0xdffcf5, cap: "round" });

    // Bubbles rising from the C's open side and inside the O's.
    const drawBubble = (x, y, radius, alpha) => {
      g.circle(x, y, radius).fill({ color: 0xffffff, alpha: alpha * 0.14 });
      g.circle(x, y, radius).stroke({ width: 1, color: 0xdffcf5, alpha: alpha * 0.9 });
      g.circle(x - radius * 0.35, y - radius * 0.35, radius * 0.25).fill({
        color: 0xffffff,
        alpha: alpha * 0.9,
      });
    };
    if (has(s, "bubbles")) s.mouth.forEach((b) => {
      const p = ((t + b.phase) % b.period) / b.period;
      const x = c.pos[5] + 80 + b.drift * p + Math.sin(p * 9 + b.phase) * b.sway;
      drawBubble(x, 50 - p * 120, b.radius * (0.6 + p * 0.6), 1 - p * p);
    });
    [1, 2, 4].forEach((letter, k) => {
      if (!(has(s, "water") || (letter === 2 && has(s, "water2")))) return;
      const cx = c.pos[letter] + 48;
      s.holes[k].forEach((b) => {
        const p = ((t + b.phase) % b.period) / b.period;
        const y = 90 - p * 80;
        const half = 31 * Math.sqrt(Math.max(1 - ((y - 50) / 45) ** 2, 0)) * 0.7;
        drawBubble(cx + Math.sin(p * 7 + b.phase) * half, y, b.radius, Math.min(1, (1 - p) * 2));
      });
    });
  },
};

// --- The title: parts of the looks above joined together -----------------

// The scaly skin of the Eyes style in other colors.
const eyeSkin = (colors, base, ridge = 0xe0ffb0, radius = 5) => (g, size, random) =>
  scaleSkin(g, size, random, { radius, colors, base, ridge });

// A style made of other styles' parts: `parts` maps a style (by key) to
// the names of the parts of it to draw; the first one's skin and palette
// are the mix's own unless given.
const SOURCES = {
  eyes: eyesStyle,
  fangs: fangsStyle,
  fins: finsStyle,
  turtle: turtleStyle,
  tail: tailDropStyle,
  draco: dracoStyle,
  chameleon: chameleonStyle,
};
const mixStyle = ({ name, palette, extent, skin, parts }) => ({
  name,
  palette,
  extent,
  skin,
  create: (c) =>
    Object.entries(parts).map(([key, names]) => {
      const style = SOURCES[key];
      return {
        style,
        state: { ...(style.create?.(c) ?? {}), parts: new Set(names) },
      };
    }),
  back(g, t, c, state) {
    state.forEach((entry) => entry.style.back?.(g, t, c, entry.state));
  },
  front(g, t, c, state) {
    state.forEach((entry) => entry.style.front?.(g, t, c, entry.state));
  },
});

// The title's look: olive scales and fangs; the O's an eye, a pool of
// water under a rippling fin and a turtle's shell; the T with Draco wings,
// the C a chameleon, the A with a tail that bites off and grows back.
export const TITLE_STYLE = mixStyle({
  name: "Zootoca",
  palette: { fill: 0x6b7a3a, outline: 0x1d1408, rim: 0xe8cf8a },
  extent: { left: 110, right: 115, top: 50, bottom: 60 },
  skin(g, size, random) {
    eyeSkin([0x76863f, 0x8a9a4c, 0x5f6e30, 0x9aa95a], 0x262a10, 0xf6ffc0)(g, size, random);
    // The last O's ring: a turtle shell's marginal plates.
    drawTurtleRim(g, layoutTitle().letters[4].x);
  },
  parts: {
    eyes: ["eye1", "eyeA", "third"],
    fangs: ["tongue", "zjaws", "tfangs", "ateeth"],
    fins: ["crest2", "water2"],
    turtle: ["carapace", "head"],
    chameleon: ["body", "head", "tongue", "tail"],
    draco: ["wings"],
    tail: ["drop"],
  },
});

