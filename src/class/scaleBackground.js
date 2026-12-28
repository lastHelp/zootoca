import { createRandom } from "../helpers/random.js";
import { mixColors } from "../helpers/color.js";

// Default look of a ScaleBackground - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  // The skin between the scales, and the greens the scales pick from.
  baseColor: 0x0b2a14,
  scaleColors: [0x1f6e2e, 0x2b8a3a, 0x3da24a, 0x16572a],
  highlightColor: 0xa8f0a0,
  // Scale radius, in the screen's units.
  radius: 22,
  seed: 11,
};

// A full-screen picture of green lizard skin: rows of hexagonal scales,
// every other row shifted half a scale, each a little different in shade and
// with a lighter ridge along its upper edge - like the body's scales (see
// Lizard.buildScales). Painted once per size (layout), from a seeded
// random, so the same screen always looks the same.
export class ScaleBackground {
  constructor(Graphics, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.view = new Graphics();
  }

  layout(width, height) {
    const { baseColor, scaleColors, highlightColor, radius, seed } =
      this.options;
    const random = createRandom(seed);
    const cellX = radius * Math.sqrt(3);
    const cellY = radius * 1.5;
    const g = this.view.clear();
    g.rect(0, 0, width, height).fill({ color: baseColor });
    const hexagon = (x, y, r) => {
      for (let side = 0; side < 6; side += 1) {
        const angle = Math.PI / 6 + (side * Math.PI) / 3;
        const px = x + Math.cos(angle) * r;
        const py = y + Math.sin(angle) * r;
        if (side === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
    };
    const rows = Math.ceil(height / cellY) + 1;
    const columns = Math.ceil(width / cellX) + 1;
    for (let row = -1; row <= rows; row += 1) {
      const y = row * cellY;
      // Darker toward the bottom of the screen.
      const depth = Math.min(Math.max(y / height, 0), 1);
      for (let column = -1; column <= columns; column += 1) {
        const x = column * cellX + (row % 2 === 0 ? 0 : cellX / 2);
        const color = mixColors(
          scaleColors[Math.floor(random() * scaleColors.length)],
          baseColor,
          0.15 + depth * 0.45 + random() * 0.15,
        );
        hexagon(x, y, radius * 0.93);
        g.fill({ color }).stroke({
          width: 1.5,
          color: baseColor,
          alpha: 0.7,
        });
        // The ridge: a lighter line along the scale's upper two edges.
        const r = radius * 0.8;
        g.moveTo(x - r * Math.cos(Math.PI / 6), y - r * 0.5)
          .lineTo(x, y - r)
          .lineTo(x + r * Math.cos(Math.PI / 6), y - r * 0.5)
          .stroke({
            width: 1.5,
            color: highlightColor,
            alpha: 0.05 + random() * 0.12,
            cap: "round",
            join: "round",
          });
      }
    }
    // A dark veil toward the edges, so the middle - the cards - stands out:
    // bands along each edge, stacked from wide and faint to narrow.
    const veil = Math.min(width, height) * 0.3;
    const steps = 8;
    for (let step = 0; step < steps; step += 1) {
      const t = veil * (1 - step / steps);
      const fill = { color: 0x000000, alpha: 0.05 };
      g.rect(0, 0, width, t).fill(fill);
      g.rect(0, height - t, width, t).fill(fill);
      g.rect(0, 0, t, height).fill(fill);
      g.rect(width - t, 0, t, height).fill(fill);
    }
  }
}
