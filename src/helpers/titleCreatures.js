import { mixColors } from "./color.js";
import { GLYPHS, chain, normalAt, rad, ribbon } from "./titleGlyphs.js";

// Two of the title's letters turned into whole animals (see titleStyles.js,
// where a mix picks them up as sources):
// - turtleStyle: an O as a turtle's shell seen from above - the ring its
//   marginal plates (drawTurtleRim, painted with the skin), the hole the
//   carapace with its vertebral and costal plates; now and then the turtle
//   pokes its head out under it.
// - chameleonStyle: the C as a chameleon - it keeps changing color, a
//   helmeted head on its upper end with a turret eye swiveling on its own,
//   a tail curled into a spiral at its lower end, and a tongue that shoots
//   out for the fly buzzing over it.
// Both take the usual (g, t, context, state) and honor state.parts.

const TAU = Math.PI * 2;
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const smooth = (t) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
const has = (state, part) => !state.parts || state.parts.has(part);
const darker = (color, amount) => mixColors(color, 0x000000, amount);
const lighter = (color, amount) => mixColors(color, 0xffffff, amount);

// --- turtle -----------------------------------------------------------------

const TURTLE = {
  seam: 0x24140a,
  plate: 0x5e3a18,
  plateDark: 0x3f2610,
  areola: 0xd9a53a,
  ray: 0xf0c75a,
  skin: 0x7c8a3c,
  stripe: 0xe8d36a,
};

// The O's (cx, 50) ellipses - its outer edge and its hole (see GLYPHS.O).
const O_OUTER = { a: 48, b: 50 };
const O_HOLE = { a: 31, b: 45 };

// One plate of a shell: its color, growth rings toward its middle, a golden
// areola there with rays out to its corners (like a star tortoise's), and
// the dark seam round it.
const drawScute = (g, points, shade = 0) => {
  const count = points.length / 2;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < count; i += 1) {
    cx += points[i * 2];
    cy += points[i * 2 + 1];
  }
  cx /= count;
  cy /= count;
  const toward = (share) =>
    points.map((value, i) =>
      i % 2 === 0 ? cx + (value - cx) * share : cy + (value - cy) * share,
    );
  g.poly(points).fill({ color: mixColors(TURTLE.plate, TURTLE.plateDark, shade) });
  const areola = toward(0.3);
  for (let i = 0; i < count; i += 1) {
    g.moveTo(areola[i * 2], areola[i * 2 + 1]).lineTo(points[i * 2], points[i * 2 + 1]);
  }
  g.stroke({ width: 1.6, color: TURTLE.ray, alpha: 0.75, cap: "round" });
  [0.78, 0.56].forEach((share) =>
    g.poly(toward(share)).stroke({ width: 1, color: TURTLE.plateDark, alpha: 0.7 }),
  );
  g.poly(areola).fill({ color: TURTLE.areola }).stroke({ width: 1, color: TURTLE.plateDark });
  g.poly(points).stroke({ width: 2, color: TURTLE.seam, join: "round" });
};

// The ring of marginal plates round an O whose left edge is `x0` - painted
// into the skin (the letters' mask cuts it to the ring).
export const drawTurtleRim = (g, x0) => {
  const cx = x0 + 48;
  const count = 22;
  for (let k = 0; k < count; k += 1) {
    const from = (k / count) * TAU - Math.PI / 2;
    const to = ((k + 1) / count) * TAU - Math.PI / 2;
    const at = (angle, a, b) => [cx + Math.cos(angle) * a, 50 + Math.sin(angle) * b];
    const points = [
      ...at(from, O_OUTER.a + 4, O_OUTER.b + 4),
      ...at(to, O_OUTER.a + 4, O_OUTER.b + 4),
      ...at(to, O_HOLE.a - 1, O_HOLE.b - 1),
      ...at(from, O_HOLE.a - 1, O_HOLE.b - 1),
    ];
    drawScute(g, points, k % 2 === 0 ? 0.15 : 0.45);
  }
};

// The O's carapace plates, in the O's own units round its middle: a column
// of five vertebral plates, four costal plates on each side. Clamped inside
// the O's outer edge - the ring covers the rest.
const carapacePlates = () => {
  const inside = (x, y) => {
    const yy = clamp(y, -O_OUTER.b + 3, O_OUTER.b - 3);
    const half = O_OUTER.a * Math.sqrt(1 - (yy / O_OUTER.b) ** 2) * 0.9;
    return [clamp(x, -half, half), yy];
  };
  const plates = [];
  const edges = [-52, -27, -9, 9, 27, 52];
  for (let k = 0; k < 5; k += 1) {
    const top = edges[k];
    const bottom = edges[k + 1];
    const mid = (top + bottom) / 2;
    const w = 11;
    plates.push(
      [
        ...inside(-w, top),
        ...inside(w, top),
        ...inside(w + 4, mid),
        ...inside(w, bottom),
        ...inside(-w, bottom),
        ...inside(-w - 4, mid),
      ],
    );
  }
  const costal = [-54, -27, 0, 27, 54];
  [-1, 1].forEach((side) => {
    for (let k = 0; k < 4; k += 1) {
      const y0 = costal[k];
      const y1 = costal[k + 1];
      const inner = (y) => {
        // The vertebral column's zigzag edge.
        const near = edges.reduce((best, e) => (Math.abs(e - y) < Math.abs(best - y) ? e : best));
        return 11 + (Math.abs(near - y) < 1 ? 0 : 2);
      };
      plates.push([
        ...inside(side * inner(y0), y0 * 0.95),
        ...inside(side * 40, y0 * 1.15),
        ...inside(side * 40, y1 * 1.15),
        ...inside(side * inner(y1), y1 * 0.95),
      ]);
    }
  });
  return plates;
};

const peekAt = (t) => {
  const p = (t % 7) / 7;
  if (p < 0.35) return 0;
  if (p < 0.45) return smooth((p - 0.35) / 0.1);
  if (p < 0.8) return 1;
  if (p < 0.86) return 1 - smooth((p - 0.8) / 0.06);
  return 0;
};

export const turtleStyle = {
  name: "Turtle",
  create: () => ({ plates: carapacePlates() }),
  back(g, t, c, s) {
    const cx = c.pos[4] + 48;
    if (has(s, "head")) {
      // The head out under the shell, looking round.
      const out = peekAt(t);
      if (out > 0.01) {
        const look = Math.sin(t * 1.3) * 0.25 * out;
        const hx = cx + Math.sin(look) * 10;
        const hy = 92 + out * 16;
        g.roundRect(cx - 6, 84, 12, hy - 84, 5).fill({ color: TURTLE.skin }).stroke({
          width: 1.6,
          color: TURTLE.seam,
        });
        g.ellipse(hx, hy, 9, 10).fill({ color: TURTLE.skin }).stroke({ width: 1.8, color: TURTLE.seam });
        [-4, 0, 4].forEach((dx) =>
          g.moveTo(hx + dx, hy - 8).lineTo(hx + dx * 0.6, hy + 2),
        );
        g.stroke({ width: 1.3, color: TURTLE.stripe, alpha: 0.85, cap: "round" });
        const blink = (t % 3.1) < 0.15;
        [-1, 1].forEach((side) => {
          const ex = hx + side * 5.2;
          const ey = hy + 1;
          if (blink) {
            g.moveTo(ex - 2, ey).lineTo(ex + 2, ey).stroke({ width: 1.4, color: TURTLE.seam });
          } else {
            g.circle(ex, ey, 2.2).fill({ color: 0x120a04 });
            g.circle(ex - 0.6, ey - 0.7, 0.7).fill({ color: 0xffffff });
          }
        });
        g.moveTo(hx - 3.5, hy + 6.5)
          .quadraticCurveTo(hx, hy + 8.5, hx + 3.5, hy + 6.5)
          .stroke({ width: 1.3, color: TURTLE.seam, cap: "round" });
      }
    }
    if (!has(s, "carapace")) return;
    // The carapace in the hole, rising and falling a little as it breathes.
    const breath = 1 + 0.025 * Math.sin(t * 1.6);
    g.ellipse(cx, 50, O_HOLE.a + 6, O_HOLE.b + 4).fill({ color: TURTLE.seam });
    s.plates.forEach((plate, k) => {
      const points = plate.map((value, i) =>
        i % 2 === 0 ? cx + value * breath : 50 + value * breath,
      );
      drawScute(g, points, (k * 0.37) % 0.5);
    });
    // A dome: lighter on top.
    g.ellipse(cx - 4, 32, 14, 16).fill({ color: 0xffffff, alpha: 0.08 });
  },
};

// --- chameleon --------------------------------------------------------------

// The colors it passes through, one after another.
const CHAMELEON_COLORS = [0x45a84a, 0x23a99a, 0x9cc53a, 0xe0a63a, 0xd8643a, 0x3f9a6a];
const CHAMELEON_LINE = 0x10200e;
const COLOR_STEP_S = 2.6;

const chameleonColor = (t, shift = 0) => {
  const at = t / COLOR_STEP_S + shift;
  const k = Math.floor(at);
  const n = CHAMELEON_COLORS.length;
  const from = CHAMELEON_COLORS[((k % n) + n) % n];
  const to = CHAMELEON_COLORS[(((k + 1) % n) + n) % n];
  return mixColors(from, to, smooth((at - k) * 1.4));
};

// One shot of the tongue, `period` seconds: the fly buzzes about, the tongue
// shoots out and comes back with it, the next one flies in.
const TONGUE_PERIOD = 5.5;

export const chameleonStyle = {
  name: "Chameleon",
  create: () => ({ pupil: { x: 0, y: 0 } }),
  front(g, t, c, s) {
    const x0 = c.pos[5];
    const color = chameleonColor(t);
    const belly = lighter(chameleonColor(t, 0.5), 0.35);
    const P = (x, y) => ({ x: x0 + x, y });

    if (has(s, "body")) {
      // The C's own body takes the color, over its scales.
      GLYPHS.C.polys.forEach((poly) =>
        g
          .poly(poly.map((value, i) => (i % 2 === 0 ? value + x0 : value)))
          .fill({ color, alpha: 0.62 }),
      );
      // A pale band along its flank, and spots.
      for (let angle = 70; angle <= 300; angle += 11) {
        const a = rad(angle);
        const x = x0 + 46 + Math.cos(a) * 36;
        const y = 50 + Math.sin(a) * 47.5;
        g.ellipse(x, y, 3, 2.3).fill({ color: belly, alpha: 0.85 });
      }
      for (let k = 0; k < 9; k += 1) {
        const a = rad(95 + k * 23);
        g.circle(x0 + 46 + Math.cos(a) * 40.5, 50 + Math.sin(a) * 48.5, 1.3).fill({
          color: darker(color, 0.45),
          alpha: 0.8,
        });
      }
    }

    if (has(s, "tail")) {
      // The tail out of the lower end, curled into a spiral that winds
      // tighter and looser.
      const curl = 2.1 * Math.PI + 0.35 * Math.PI * Math.sin(t * 0.9);
      const count = 30;
      const points = chain(P(74, 86), count, 64 / count, (i, f) => 0.25 - curl * Math.pow(f, 1.5));
      const widths = points.map((_, i) => 8 * (1 - i / count) + 1.4);
      g.poly(ribbon(points, widths.map((w) => w + 3))).fill({ color: CHAMELEON_LINE });
      g.poly(ribbon(points, widths)).fill({ color });
      for (let i = 2; i < points.length - 2; i += 3) {
        const normal = normalAt(points, i);
        const half = widths[i] / 2;
        g.moveTo(points[i].x + normal.x * half, points[i].y + normal.y * half).lineTo(
          points[i].x - normal.x * half * 0.2,
          points[i].y - normal.y * half * 0.2,
        );
      }
      g.stroke({ width: 1.3, color: darker(color, 0.4), alpha: 0.7 });
    }

    // The fly and the tongue.
    const p = (t % TONGUE_PERIOD) / TONGUE_PERIOD;
    const snout = P(95, 15);
    const buzz = (time) =>
      P(116 + Math.sin(time * 7.3) * 6 + Math.sin(time * 2.1) * 4, -18 + Math.cos(time * 5.1) * 5);
    const shootAt = 0.62;
    const hitAt = 0.66;
    const backAt = 0.76;
    const fly = buzz(t);
    if (has(s, "tongue")) {
      let reach = 0;
      if (p >= shootAt && p < hitAt) reach = smooth((p - shootAt) / (hitAt - shootAt));
      else if (p >= hitAt && p < backAt) reach = 1 - smooth((p - hitAt) / (backAt - hitAt));
      // Where the fly was when the tongue struck - it stays stuck there.
      const target = buzz(Math.floor(t / TONGUE_PERIOD) * TONGUE_PERIOD + hitAt * TONGUE_PERIOD);
      if (reach > 0.01) {
        const tip = {
          x: snout.x + (target.x - snout.x) * reach,
          y: snout.y + (target.y - snout.y) * reach,
        };
        g.moveTo(snout.x, snout.y).lineTo(tip.x, tip.y).stroke({ width: 4, color: 0x5a0d1a, cap: "round" });
        g.moveTo(snout.x, snout.y).lineTo(tip.x, tip.y).stroke({ width: 2.4, color: 0xe2607a, cap: "round" });
        g.circle(tip.x, tip.y, 4).fill({ color: 0xe2607a }).stroke({ width: 1.3, color: 0x5a0d1a });
        if (p >= hitAt) drawFly(g, tip.x, tip.y + 1, t, 0.8);
      }
      // The next fly flies in a while after the last one was caught.
      const comeBack = smooth((p - 0.05) / 0.2);
      if (p < shootAt + 0.04 && p > 0.05) {
        drawFly(g, fly.x + (1 - comeBack) * 40, fly.y - (1 - comeBack) * 30, t, comeBack);
      }
    } else {
      drawFly(g, fly.x, fly.y, t, 1);
    }

    if (has(s, "head")) {
      // The head on the C's upper end: a tall helmet (casque), a long jaw.
      const head = [
        P(60, 30), P(58, 12), P(62, -4), P(70, -16), P(76, -6), P(86, 2),
        P(96, 12), P(94, 19), P(88, 25), P(78, 31), P(68, 34),
      ];
      const flat = head.flatMap(({ x, y }) => [x, y]);
      g.poly(flat).fill({ color }).stroke({ width: 2.2, color: CHAMELEON_LINE, join: "round" });
      // The casque's ridge, the jaw line and a pale lip.
      g.moveTo(...Object.values(P(62, 0)))
        .quadraticCurveTo(...Object.values(P(68, -12)), ...Object.values(P(76, -5)))
        .stroke({ width: 1.4, color: darker(color, 0.35), cap: "round" });
      g.moveTo(...Object.values(P(95, 15)))
        .quadraticCurveTo(...Object.values(P(84, 20)), ...Object.values(P(72, 22)))
        .stroke({ width: 1.6, color: CHAMELEON_LINE, cap: "round" });
      g.moveTo(...Object.values(P(93, 18)))
        .quadraticCurveTo(...Object.values(P(83, 25)), ...Object.values(P(70, 30)))
        .stroke({ width: 2, color: belly, alpha: 0.9, cap: "round" });
      // Tubercles along the casque.
      [[64, -1], [67, -7], [71, -12]].forEach(([x, y]) =>
        g.circle(x0 + x, y, 1.4).fill({ color: lighter(color, 0.4) }),
      );

      // The turret eye: a scaly cone, the pupil darting about on its own -
      // at the fly while it's there, anywhere else otherwise.
      const eye = P(79, 8);
      const jump = Math.floor(t / 0.9);
      const wander = {
        x: Math.sin(jump * 12.9898) * 2.6,
        y: Math.cos(jump * 78.233) * 2.2,
      };
      const aim = p < shootAt + 0.02 && p > 0.15
        ? (() => {
            const dx = fly.x - eye.x;
            const dy = fly.y - eye.y;
            const length = Math.hypot(dx, dy) || 1;
            return { x: (dx / length) * 2.8, y: (dy / length) * 2.8 };
          })()
        : wander;
      const follow = 1 - Math.exp(-18 * c.dt);
      s.pupil.x += (aim.x - s.pupil.x) * follow;
      s.pupil.y += (aim.y - s.pupil.y) * follow;
      g.circle(eye.x, eye.y, 7).fill({ color: darker(color, 0.15) }).stroke({
        width: 1.8,
        color: CHAMELEON_LINE,
      });
      [5.2, 3.6].forEach((r) =>
        g.circle(eye.x + s.pupil.x * (1 - r / 7), eye.y + s.pupil.y * (1 - r / 7), r).stroke({
          width: 1,
          color: darker(color, 0.4),
          alpha: 0.8,
        }),
      );
      g.circle(eye.x + s.pupil.x, eye.y + s.pupil.y, 2.2).fill({ color: 0xf2e27a });
      g.circle(eye.x + s.pupil.x, eye.y + s.pupil.y, 1.2).fill({ color: 0x050505 });
    }
  },
};

const drawFly = (g, x, y, t, alpha) => {
  if (alpha <= 0.01) return;
  const flap = Math.sin(t * 90) * 0.5 + 0.5;
  [-1, 1].forEach((side) =>
    g.ellipse(x + side * 3.2, y - 2.5 - flap * 1.5, 3.4, 1.8 + flap).fill({
      color: 0xdff4ff,
      alpha: 0.7 * alpha,
    }),
  );
  g.ellipse(x, y, 3, 2.2).fill({ color: 0x1a1a1a, alpha });
  g.circle(x + 2.4, y - 0.5, 1.4).fill({ color: 0x8a1010, alpha });
};

// --- draco (the "Flying" feature) ---------------------------------------------

// The T as a flying dragon lizard (Draco): wings of skin out of its stem's
// flanks, held up by long ribs - orange with dark bands - that fan open and
// fold back again and again, as if it were gliding.
const WING = { light: 0xf08a2a, dark: 0x3a1a08, rib: 0x24120a, edge: 0xffd08a };

export const dracoStyle = {
  name: "Draco wings",
  back(g, t, c, s) {
    if (!has(s, "wings")) return;
    const x0 = c.pos[3];
    // 0 folded along the stem, 1 spread wide - mostly open, snapping shut
    // now and then.
    const beat = 0.5 + 0.5 * Math.sin(t * 2.2);
    const open = 0.35 + 0.65 * smooth(beat * 1.3);
    const ribs = 6;
    [-1, 1].forEach((side) => {
      const bases = [];
      const tips = [];
      for (let k = 0; k < ribs; k += 1) {
        const f = k / (ribs - 1);
        const base = { x: x0 + 40 + side * 6, y: 30 + f * 40 };
        // Spread: from up-and-out to down-and-out; folded: down along the stem.
        const spreadAngle = rad(-35 + f * 80);
        const foldedAngle = rad(78);
        const angle = foldedAngle + (spreadAngle - foldedAngle) * open;
        const length = 26 + 6 * Math.sin(f * Math.PI);
        bases.push(base);
        tips.push({
          x: base.x + side * Math.cos(angle) * length,
          y: base.y + Math.sin(angle) * length,
        });
      }
      // Bands of membrane between ribs, light and dark in turn.
      for (let k = 0; k + 1 < ribs; k += 1) {
        const a = tips[k];
        const b = tips[k + 1];
        const sag = 0.2;
        const mid = {
          x: (a.x + b.x) / 2 + ((bases[k].x + bases[k + 1].x) / 2 - (a.x + b.x) / 2) * sag,
          y: (a.y + b.y) / 2 + ((bases[k].y + bases[k + 1].y) / 2 - (a.y + b.y) / 2) * sag,
        };
        g.poly([
          bases[k].x, bases[k].y, a.x, a.y, mid.x, mid.y, b.x, b.y, bases[k + 1].x, bases[k + 1].y,
        ])
          .fill({ color: k % 2 === 0 ? WING.light : WING.dark, alpha: 0.95 })
          .stroke({ width: 1.2, color: WING.rib, join: "round" });
        g.moveTo(a.x, a.y).quadraticCurveTo(mid.x, mid.y, b.x, b.y).stroke({
          width: 1,
          color: WING.edge,
          alpha: 0.7,
        });
      }
      bases.forEach((base, k) => g.moveTo(base.x, base.y).lineTo(tips[k].x, tips[k].y));
      g.stroke({ width: 1.8, color: WING.rib, cap: "round" });
      // Pale dots along the light bands.
      for (let k = 0; k + 1 < ribs; k += 2) {
        const x = (bases[k].x + tips[k].x + bases[k + 1].x + tips[k + 1].x) / 4;
        const y = (bases[k].y + tips[k].y + bases[k + 1].y + tips[k + 1].y) / 4;
        g.circle(x, y, 1.6).fill({ color: WING.edge, alpha: 0.85 });
      }
    });
  },
};
