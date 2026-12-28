import { clipToConvex, wiggle, wedgeOf } from "./geometry.js";

// Soft, ragged transitions between different land terrains: along a side
// with other land across it, the tile lays that land's picture over its
// own, thickest at the side and thinning out inland. The land pictures
// run on across the whole map (see tileArt.js), so what fades in is the
// very picture the neighbor shows there.
//
// The fade is a few nested layers out from the side, each a little
// see-through and reaching a little further, with wavy far edges (keyed
// to the spot in the field) so the border wanders like a real one instead
// of tracing the hexagon. `coverage` is how much of the other land shows
// right at the side: 0.5 when both tiles fade into each other - they then
// look the same there - or 1 when only this one does.
//
// The same fade smooths the tone from one sea tile to the next (see
// Figure.drawArt) - the picture is the same, only its tint differs - over
// a wider reach, in more layers.

// How far each layer reaches inland, in tile radii, and how much its far
// edge wavers.
const LAYER_REACH = [0.08, 0.16, 0.26, 0.36];
const LAYER_WAVE = 0.05;
// Points along a side, and how far past its corners the strips run (the
// wedge cuts them off there).
const SIDE_STEPS = 10;
const SIDE_OVERRUN = 0.25;

// `count` layers reaching evenly out to `farthest` radii.
export const evenLayers = (count, farthest) =>
  Array.from({ length: count }, (_, layer) => (farthest * (layer + 1)) / count);

// Per layer, innermost first, the alpha that makes the stack show
// `coverage` at the side, fading evenly to nothing at the last layer.
const layerAlphas = (coverage, count) => {
  const shown = (layer) => (coverage * (count - layer)) / count;
  return Array.from(
    { length: count },
    (_, layer) => 1 - (1 - shown(layer)) / (1 - shown(layer + 1)),
  );
};

// blends: [{ side, coverage, styles }] - styles: the fill styles of the
// land across that side (see Figure.drawArt). edges: the tile's sides
// (see Figure.getEdges); outline: the corners its picture fills, corner k
// starting side k - `overlap` pixels past the sides, and so do the
// layers, or the overlap would show the picture unblended. origin: the
// tile's center in the field. reach: how far each layer reaches inland, in
// radii (LAYER_REACH by default).
export function drawBlends(graphics, options) {
  const {
    blends,
    edges,
    outline,
    overlap,
    origin,
    radius,
    reach: layerReach = LAYER_REACH,
  } = options;
  blends.forEach(({ side, coverage, styles }) => {
    const { fromX, fromY, toX, toY, neighborX, neighborY } = edges[side];
    const length = Math.hypot(neighborX, neighborY);
    const inX = -neighborX / length;
    const inY = -neighborY / length;
    const along = Array.from({ length: SIDE_STEPS + 1 }, (_, step) => {
      const t = -SIDE_OVERRUN + (step / SIDE_STEPS) * (1 + 2 * SIDE_OVERRUN);
      return {
        x: fromX + (toX - fromX) * t - inX * overlap,
        y: fromY + (toY - fromY) * t - inY * overlap,
      };
    });
    const wedge = wedgeOf(outline, side);
    const alphas = layerAlphas(coverage, layerReach.length);
    layerReach.forEach((reach, layer) => {
      const far = along.map(({ x, y }) => {
        // Each layer wavers its own way.
        const shift =
          wiggle(
            origin.x + x + layer * 7.3 * radius,
            origin.y + y - layer * 3.1 * radius,
            radius,
          ) * LAYER_WAVE;
        const distance = Math.max(reach + shift, 0) * radius + overlap;
        return { x: x + inX * distance, y: y + inY * distance };
      });
      const strip = clipToConvex([...along, ...far.reverse()], wedge);
      if (strip.length < 3) return;
      const points = strip.flatMap(({ x, y }) => [x, y]);
      styles.forEach((style) =>
        graphics
          .poly(points)
          .fill({ ...style, alpha: style.alpha * alphas[layer] }),
      );
    });
  });
}
