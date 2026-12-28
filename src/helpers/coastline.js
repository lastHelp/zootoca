// The coastline as one smooth curve over the whole map instead of the
// zigzag of tile sides: it runs through the middle of every side between
// sea and land, and bends round the corners in between (a Catmull-Rom
// spline through those middles). Each tile then draws the bit of it near
// itself (see shore.js) - everything comes from the same curve, so the
// beach, surf and foam carry on seamlessly from tile to tile, and land
// reaches a little way into the corners of sea tiles and the other way
// round.

const nearest = (offset, period) =>
  offset - Math.round(offset / period) * period;
const wrap = (value, period) => value - Math.floor(value / period) * period;

// tiles: per tile { x, y } - its center in the field, before any camera
// wrapping - plus isSea and neighbors (indices, one per side of `edges`,
// see Figure.getEdges). periodX/Y: one period of the endless field, so
// the coastline closes up across its seams. Returns per tile the curve
// pieces that may reach into it, as cubic Béziers around its center:
// [{ from, control1, control2, to }] - always with the sea on the side of
// the normal (dy, -dx), see shore.js.
export function traceCoastline({ tiles, edges, periodX, periodY }) {
  const vector = (from, to) => ({
    x: nearest(to.x - from.x, periodX),
    y: nearest(to.y - from.y, periodY),
  });
  const keyOf = ({ x, y }) =>
    `${Math.round(wrap(x, periodX) * 4) % Math.round(periodX * 4)}|` +
    `${Math.round(wrap(y, periodY) * 4) % Math.round(periodY * 4)}`;

  // Walking a land tile's sides in getEdges() order keeps the sea on one
  // side - flip them if that isn't the side of (dy, -dx).
  const first = edges[0];
  const seaSide =
    (first.toY - first.fromY) * first.neighborX -
    (first.toX - first.fromX) * first.neighborY;
  const flip = seaSide < 0;

  // Every side between land and sea, seen from its land tile.
  const coast = [];
  tiles.forEach((tile, index) => {
    if (tile.isSea) return;
    tile.neighbors.forEach((neighbor, side) => {
      if (!tiles[neighbor].isSea) return;
      const { fromX, fromY, toX, toY } = edges[side];
      const start = { x: tile.x + fromX, y: tile.y + fromY };
      const end = { x: tile.x + toX, y: tile.y + toY };
      coast.push({
        land: index,
        sea: neighbor,
        start: flip ? end : start,
        end: flip ? start : end,
        middle: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
      });
    });
  });

  // Chained end to start: where one coastal side ends, exactly one starts.
  const byStart = new Map(coast.map((side) => [keyOf(side.start), side]));
  coast.forEach((side) => {
    side.next = byStart.get(keyOf(side.end)) ?? null;
    if (side.next) side.next.previous = side;
  });
  // Catmull-Rom: the curve passes each middle heading from the previous
  // middle toward the next one.
  coast.forEach((side) => {
    const before = side.previous?.middle ?? side.start;
    const after = side.next?.middle ?? side.end;
    const toAfter = vector(side.middle, after);
    const fromBefore = vector(before, side.middle);
    side.tangent = {
      x: (toAfter.x + fromBefore.x) / 2,
      y: (toAfter.y + fromBefore.y) / 2,
    };
  });

  const pieces = tiles.map(() => []);
  coast.forEach((side) => {
    const { next } = side;
    if (!next) return;
    // The piece from this middle to the next one, around this middle.
    const to = vector(side.middle, next.middle);
    const piece = {
      from: { x: 0, y: 0 },
      control1: { x: side.tangent.x / 3, y: side.tangent.y / 3 },
      control2: { x: to.x - next.tangent.x / 3, y: to.y - next.tangent.y / 3 },
      to,
    };
    // The three tiles around the corner it bends round.
    const near = new Set([side.land, side.sea, next.land, next.sea]);
    near.forEach((index) => {
      const offset = vector(tiles[index], side.middle);
      const move = ({ x, y }) => ({ x: x + offset.x, y: y + offset.y });
      pieces[index].push({
        from: move(piece.from),
        control1: move(piece.control1),
        control2: move(piece.control2),
        to: move(piece.to),
      });
    });
  });
  return pieces;
}
