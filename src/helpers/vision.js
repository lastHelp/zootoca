// What a lizard sees - shared by VisionScenario (the player's lizards,
// clearing the fog) and BotScenario (what a bot knows of the field).

// The tile whose center is closest to (x, y) among `tiles` - on a hex
// grid, the one that point lies in.
const tileAt = (tiles, x, y) => {
  let closest = null;
  let closestDistanceSq = Infinity;
  tiles.forEach((tile) => {
    const distanceSq = (tile.x - x) ** 2 + (tile.y - y) ** 2;
    if (distanceSq < closestDistanceSq) {
      closest = tile;
      closestDistanceSq = distanceSq;
    }
  });
  return closest;
};

// Whether `to` can be seen from `from`: a straight line between their
// centers, sampled at short steps, mustn't pass through a tile that
// blocks the view (Figure.blocksView - mountains, say) on the way.
// `from` and `to` themselves don't count: a lizard sees the mountain
// itself, just nothing behind it, and the tile it stands on never
// blocks its own view. `lizard` is the one looking. A line that
// runs exactly along the side between two tiles is tried twice, nudged
// a hair to either side - it's clear if either way is, so a lizard can
// still peek between a mountain and open ground.
const hasLineOfSight = (from, to, tiles, lizard) => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const neighborDistance = from.getNeighborDistance();
  const steps = Math.ceil((length / neighborDistance) * 4);
  const nudge = neighborDistance * 0.001;
  return [-1, 1].some((side) => {
    const offsetX = (-dy / length) * nudge * side;
    const offsetY = (dx / length) * nudge * side;
    for (let i = 1; i < steps; i += 1) {
      const t = i / steps;
      const tile = tileAt(
        tiles,
        from.x + dx * t + offsetX,
        from.y + dy * t + offsetY,
      );
      if (tile === from || tile === to) continue;
      if (tile.blocksView(lizard)) return false;
    }
    return true;
  });
};

// The tiles the lizard sees from `figure`: its own tile plus `visionRange`
// rings of tiles around it - minus the ones hidden behind mountains (see
// hasLineOfSight). The ring right next to it is always in view: nothing
// stands between. On a broadening tile (sand or mountain, see
// Figure.overlooks) it sees a second ring, forests and mountains or not -
// unless sharp eyes give it that ring already, they don't add up.
// `figure` is the tile the lizard sits on - or, for a lizard on the move,
// the route tile it has got to (see Lizard.visionTile), which isn't its
// own (it has no lizard, or one down its burrow it's crossing over), so
// `lizard` is passed along.
export const getTilesInView = (figure, figures, lizard = figure.lizard) => {
  const overlooking = !lizard.hasSharpSight && figure.overlooks(lizard);
  const inRange = new Set([figure]);
  let ring = [figure];
  for (let step = 0; step < (overlooking ? 2 : lizard.visionRange); step += 1) {
    const nextRing = [];
    ring.forEach((tile) =>
      tile.getNeighbors(figures).forEach((neighbor) => {
        if (inRange.has(neighbor)) return;
        inRange.add(neighbor);
        nextRing.push(neighbor);
      }),
    );
    ring = nextRing;
  }
  const tiles = [...inRange];
  if (overlooking) return new Set(tiles);
  return new Set(
    tiles.filter((tile) => hasLineOfSight(figure, tile, tiles, lizard)),
  );
};

// Whether the player sees `figure` right now - an active tile: out of the
// fog and in one of their lizards' view (see VisionScenario). With the fog
// off (state.fogOfWar) the whole field is in view.
export const isInPlayerView = (figure, fogOfWar) =>
  !fogOfWar || (figure.isExplored && !figure.isDisabled);
