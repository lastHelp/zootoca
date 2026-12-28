// Where a lizard can go on the steps it has left this turn - shared by
// SelectionScenario (the player's lizards) and BotScenario.

// Step costs can be fractions (see Lizard.stepCost) - this close counts as
// equal.
const COST_EPSILON = 1e-9;

// How far `tile` is from the straight line between `from` and `to`.
const distanceFromLine = (tile, from, to) => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return (
    Math.abs(dy * (tile.x - from.x) - dx * (tile.y - from.y)) /
    (Math.hypot(dx, dy) || 1)
  );
};

// Whether a lizard is down its burrow on `tile` (Lizard.inBurrow) - not
// still digging in or coming out: underground, it's out of the way, so
// others may cross its tile (see findRoutes' canCross) - just not stop on
// it.
export const isOverBurrow = (tile) =>
  Boolean(tile.lizard?.inBurrow) && !tile.lizard.isDigging;

// Free tiles the lizard on `figure` can get to on the steps it has left
// this turn (Lizard.stepsLeft), each with the cheapest way there.
// Entering a tile takes Lizard.stepCost steps (from Figure.moveRange - its
// terrain says how far the lizard gets across it: land as far as it
// walks, water as far as it swims), so legs take it 2 tiles over land,
// swimming 2 tiles through water. Only through tiles the mover knows of
// (`isKnown`) and free ones (`isFree`) its terrain lets it onto
// (Figure.canEnter - no sea or mountains without the right feature), so a
// lizard never crawls over another one (or anything else in the way) and
// goes round it instead - the cheapest ways first (uniform-cost search).
// Tiles `canCross` lets through (a lizard down its burrow - see
// isOverBurrow) it may cross on the way, but never stop on.
// Returns Map(tile -> route), a route being the tiles from `figure` itself
// to that tile. Where two ways cost the same (a tile two away, off the
// straight lines from `figure`, can be reached via either of two tiles),
// the one through the tile nearer the straight line wins - the least
// roundabout.
export const findRoutes = (
  figure,
  figures,
  { isKnown, isFree, canCross = () => false },
) => {
  const { lizard } = figure;
  const cost = new Map([[figure, 0]]);
  const cameFrom = new Map([[figure, null]]);
  const open = [figure];
  const settled = new Set();
  while (open.length > 0) {
    open.sort((a, b) => cost.get(a) - cost.get(b));
    const tile = open.shift();
    if (settled.has(tile)) continue;
    settled.add(tile);
    tile.getNeighbors(figures).forEach((neighbor) => {
      // A flyer glides over other lizards (it just can't come down on
      // one - see below); anything else goes round them.
      if (
        settled.has(neighbor) ||
        !isKnown(neighbor) ||
        (!lizard.canFly && !isFree(neighbor) && !canCross(neighbor)) ||
        !neighbor.canEnter(lizard)
      ) {
        return;
      }
      const total = cost.get(tile) + lizard.stepCost(neighbor);
      if (total > lizard.stepsLeft + COST_EPSILON) return;
      const known = cost.get(neighbor);
      if (known === undefined || total < known - COST_EPSILON) {
        cost.set(neighbor, total);
        cameFrom.set(neighbor, tile);
        open.push(neighbor);
        return;
      }
      if (
        Math.abs(total - known) <= COST_EPSILON &&
        distanceFromLine(tile, figure, neighbor) <
          distanceFromLine(cameFrom.get(neighbor), figure, neighbor)
      ) {
        cameFrom.set(neighbor, tile);
      }
    });
  }

  const routes = new Map();
  cameFrom.forEach((_, tile) => {
    // Only free tiles to end up on - not one a flyer only passed over, nor
    // a burrow it crossed.
    if (tile === figure || !isFree(tile)) return;
    const route = [];
    for (let step = tile; step; step = cameFrom.get(step)) {
      route.unshift(step);
    }
    routes.set(tile, route);
  });
  return routes;
};

// What `route` costs the lizard on its first tile, in steps.
export const routeCost = (route) => {
  const { lizard } = route[0];
  return route
    .slice(1)
    .reduce((steps, tile) => steps + lizard.stepCost(tile), 0);
};
