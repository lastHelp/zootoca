import { mixColors, multiplyColors, toGrayscale } from "./color.js";
import { clipToConvex, wiggle, wedgeOf } from "./geometry.js";

// Draws the coastline (see coastline.js) over a tile: bands along the
// curve - shallow water fading out to sea, a narrow sandy beach with a
// ragged inner edge, wet sand, surf and a wavy line of foam - each cut to
// the tile's outline. Every tile cuts its share out of the very same
// bands, so they meet seamlessly on the sides between tiles.
//
// Each band spans a stretch of signed distance from the curve, in tile
// radii: positive out to sea, negative inland; `wave` makes it wiggle
// (amplitude in radii). The curve cuts up to a quarter radius into tile
// corners, and whichever of two tiles is drawn last, both must show the
// same along the side between them: the shallow water is solid and wider
// than that, and a sea tile fills the bit of it on the land side with the
// land next door (landFills, LAND_REACH wide) - the very same picture the
// land tile shows there, since land pictures run on across the map.

const SAND = 0xe6d199;
const WET_SAND = 0xc4a466;
const SHALLOW_WATER = 0x6cb9d6;
const LAND_REACH = 0.32;
const COAST_BANDS = [
  { from: 0, to: 0.32, color: SHALLOW_WATER, alpha: 1 },
  { from: 0.32, to: 0.4, color: SHALLOW_WATER, alpha: 0.55 },
  { from: 0.4, to: 0.48, color: SHALLOW_WATER, alpha: 0.25 },
  { from: -0.14, to: -0.09, color: SAND, alpha: 0.6, wave: 0.025 },
  { from: -0.11, to: 0, color: SAND, alpha: 0.95 },
  { from: -0.025, to: 0, color: WET_SAND, alpha: 0.8 },
  { from: 0, to: 0.05, color: 0xffffff, alpha: 0.85 },
  { from: 0.11, to: 0.14, color: 0xffffff, alpha: 0.6, wave: 0.02 },
];
// Points each curve piece is drawn with.
const PIECE_STEPS = 12;

// A curve piece as points, each with the unit normal toward the sea.
const samplePiece = ({ from, control1, control2, to }) =>
  Array.from({ length: PIECE_STEPS + 1 }, (_, step) => {
    const t = step / PIECE_STEPS;
    const s = 1 - t;
    const at = (key) =>
      s * s * s * from[key] +
      3 * s * s * t * control1[key] +
      3 * s * t * t * control2[key] +
      t * t * t * to[key];
    const slope = (key) =>
      3 * s * s * (control1[key] - from[key]) +
      6 * s * t * (control2[key] - control1[key]) +
      3 * t * t * (to[key] - control2[key]);
    const dx = slope("x");
    const dy = slope("y");
    const length = Math.hypot(dx, dy) || 1;
    return {
      x: at("x"),
      y: at("y"),
      normalX: dy / length,
      normalY: -dx / length,
    };
  });

// The strip along a sampled curve piece between two signed distances.
const stripAlong = (points, band, origin, radius) => {
  const offsetAt = (point, distance) => {
    const shift = band.wave
      ? wiggle(origin.x + point.x, origin.y + point.y, radius) * band.wave
      : 0;
    const along = (distance + shift) * radius;
    return {
      x: point.x + point.normalX * along,
      y: point.y + point.normalY * along,
    };
  };
  return [
    ...points.map((point) => offsetAt(point, band.from)),
    ...points.map((point) => offsetAt(point, band.to)).reverse(),
  ];
};

const fillPolygon = (graphics, polygon, style) => {
  if (polygon.length < 3) return;
  graphics.poly(polygon.flatMap(({ x, y }) => [x, y])).fill(style);
};

// pieces: the curve near this tile (see traceCoastline). outline: the
// outline to cut to - the same one the tile's picture fills, corner k
// starting side k. origin: the tile's center in the field, for the
// wiggles. landFills (sea tiles): per side, the fill styles of the land
// across it, or null where there's none. grayness and tint: the tile's
// disabled look and shade (see Figure.drawArt).
export function drawShore(graphics, options) {
  const { pieces, outline, origin, radius, landFills = [] } = options;
  const { grayness, tint, alpha } = options;
  if (pieces.length === 0) return;
  const sampled = pieces.map(samplePiece);
  // Each side's wedge of the tile takes the land across that side.
  const landBand = { from: -LAND_REACH, to: 0 };
  landFills.forEach((styles, side) => {
    if (!styles) return;
    const wedge = wedgeOf(outline, side);
    sampled.forEach((points) => {
      const piece = clipToConvex(
        stripAlong(points, landBand, origin, radius),
        wedge,
      );
      styles.forEach((style) => fillPolygon(graphics, piece, style));
    });
  });
  COAST_BANDS.forEach((band) => {
    const color = multiplyColors(
      mixColors(band.color, toGrayscale(band.color), grayness),
      tint,
    );
    sampled.forEach((points) => {
      fillPolygon(
        graphics,
        clipToConvex(stripAlong(points, band, origin, radius), outline),
        { color, alpha: band.alpha * alpha },
      );
    });
  });
}
