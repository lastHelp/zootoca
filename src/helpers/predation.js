import { KILL_FOOD, FOOD_PER_FEATURE } from "../settings.js";
export { KILL_FOOD, FOOD_PER_FEATURE };

// Which lizards a predator can kill (see PredationScenario) - shared by the
// selection's red outline, the attack itself and the bots' hunting (see
// BotScenario).

// How much food killing `prey` gives.
export const preyFood = (prey) =>
  KILL_FOOD + FOOD_PER_FEATURE * prey.features.length;

// Whether `hunter` could kill `prey` on `tile` - not counting whether the
// hunter is hungry, has a kill left or is next to it (see findPrey): it
// could go onto the tile, the prey isn't up in the air out of its reach,
// down a burrow or mid-crawl.
export const canCatch = (hunter, prey, tile) =>
  Boolean(prey) &&
  prey !== hunter &&
  !prey.isMoving &&
  !prey.inBurrow &&
  (!prey.isAirborne || hunter.canFly) &&
  tile.canEnter(hunter);

// The tiles next to `figure` whose lizard its own one - a hungry predator
// (not full, see Lizard.isFull) with a kill left this turn
// (Lizard.bitesLeft) - can kill: one on a tile it could
// go onto (its terrain lets it - it takes the tile, for its kill, no steps),
// not up in the air out of its reach (one hovering over the water - unless
// it flies too; a flyer down on the ground is fair game), not down a burrow,
// not busy (mid-crawl, or its tile claimed - see `isClaimed`) and on a tile
// it knows of (`isKnown`).
export const findPrey = (figure, figures, { isKnown, isClaimed }) => {
  const hunter = figure.lizard;
  if (
    !hunter?.isPredator ||
    hunter.isFull ||
    hunter.bitesLeft <= 0 ||
    hunter.isMoving
  ) {
    return [];
  }
  return figure
    .getNeighbors(figures)
    .filter(
      (tile) =>
        canCatch(hunter, tile.lizard, tile) &&
        isKnown(tile) &&
        !isClaimed(tile),
    );
};

// The ways the lizard on `figure` could get away `tiles` tiles, to a tile
// exactly that far off (the hex distance) - each a shortest route [figure,
// ..., tile] (see "lizard:move"), every step taking it one tile further.
// Only through tiles its terrain lets it onto (Figure.canEnter - a sea
// swimmer's, only water), known ones (`isKnown`) and, but for a flyer, which
// glides over other lizards, free ones (`isFree`); and it only comes to rest
// on a free one. One route to each tile; none if there's nowhere to go.
export const findFleeRoutes = (figure, figures, { isKnown, isFree }, tiles) => {
  const { lizard } = figure;
  const passable = (tile) =>
    isKnown(tile) && tile.canEnter(lizard) && (lizard.canFly || isFree(tile));
  // How far every tile within reach is from the start, whatever's on it.
  const distance = new Map([[figure, 0]]);
  let ring = [figure];
  for (let step = 1; step <= tiles; step += 1) {
    const next = [];
    ring.forEach((tile) =>
      tile.getNeighbors(figures).forEach((neighbor) => {
        if (distance.has(neighbor)) return;
        distance.set(neighbor, step);
        next.push(neighbor);
      }),
    );
    ring = next;
  }
  const routes = [];
  const arrived = new Set();
  const walk = (route) => {
    const last = route[route.length - 1];
    const step = route.length;
    last.getNeighbors(figures).forEach((tile) => {
      if (distance.get(tile) !== step || !passable(tile)) return;
      if (step < tiles) {
        walk([...route, tile]);
      } else if (!arrived.has(tile) && isFree(tile)) {
        arrived.add(tile);
        routes.push([...route, tile]);
      }
    });
  };
  walk([figure]);
  return routes;
};
