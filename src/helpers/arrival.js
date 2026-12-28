// Where a new bug comes onto the field from (see FoodMarkers, TickMarkers):
// out of what no lizard sees - one of the nearest tiles on screen out of
// view (under the fog, or inactive) - or, when every tile on screen is in
// view, off the screen's edge.

// Picks among this many of the nearest tiles out of view.
const START_CHOICES = 4;
// A start at the screen's edge is this far off it, px.
const EDGE_MARGIN = 30;

// Whether a lizard sees `fig` right now.
export const isInView = (fig) => fig.isActive && !fig.isDisabled;

// Whether the on-screen point (x, y) - in the tiles' parent's units, like
// their figure.position - is over a tile a lizard sees: a bug or tick on its
// way is shown only there, never over the fog or an inactive tile.
export const isOverView = (figures, x, y) => {
  let closest = null;
  let closestDistanceSq = Infinity;
  figures.forEach((fig) => {
    const { figure } = fig;
    if (!figure.renderable) return;
    const distanceSq = (figure.position.x - x) ** 2 + (figure.position.y - y) ** 2;
    if (distanceSq < closestDistanceSq) {
      closest = fig;
      closestDistanceSq = distanceSq;
    }
  });
  return Boolean(closest) && isInView(closest);
};

// Eases `shown` (0..1) toward 1 over a tile in view, toward 0 elsewhere, in
// REVEAL_MS - so a bug crossing out of the fog fades in rather than pops.
const REVEAL_MS = 150;
export const stepReveal = (shown, isOver, deltaMS) => {
  const step = deltaMS / REVEAL_MS;
  return isOver ? Math.min(1, shown + step) : Math.max(0, shown - step);
};

// The tiles on screen a bug can come from - worked out once per batch.
export const findStartTiles = (figures) =>
  figures.filter((fig) => fig.figure.renderable && !isInView(fig));

// One of the nearest of `starts` to `fig`, or null if there are none.
export const pickStartTile = (starts, fig) => {
  const { position } = fig.figure;
  const nearest = starts
    .map((other) => ({
      other,
      distance: Math.hypot(
        other.figure.position.x - position.x,
        other.figure.position.y - position.y,
      ),
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, START_CHOICES);
  return nearest[Math.floor(Math.random() * nearest.length)]?.other ?? null;
};

// A point (screen coordinates) EDGE_MARGIN off the edge of `screen`
// (app.screen), roughly on the far side of `fig` from the screen's middle -
// the way a bug comes in from.
export const edgePointToward = (screen, fig) => {
  const { x, y, width, height } = screen ?? {
    x: 0,
    y: 0,
    width: 800,
    height: 600,
  };
  const centerX = x + width / 2;
  const centerY = y + height / 2;
  const target = fig.figure.toGlobal({ x: 0, y: 0 });
  const angle =
    Math.atan2(target.y - centerY, target.x - centerX) + (Math.random() - 0.5);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  // Out along the ray until it leaves the screen.
  const reach = Math.min(
    Math.abs(dx) > 1e-6 ? (width / 2 + EDGE_MARGIN) / Math.abs(dx) : Infinity,
    Math.abs(dy) > 1e-6 ? (height / 2 + EDGE_MARGIN) / Math.abs(dy) : Infinity,
  );
  return { x: centerX + dx * reach, y: centerY + dy * reach };
};
