// Traces the sides of `edges` (see Figure.getEdges) picked by
// isInBand(index), pulled `inset` of the way in toward the center, as
// unbroken runs: each run starts at a side whose predecessor isn't picked,
// so a run wrapping past the last side doesn't get split at a corner. With
// every side picked it's one closed loop. Returns whether it traced
// anything.
//
// wave: { amplitude, length } in pixels to make the line wiggle in and
// out across the sides instead of running straight - continuing smoothly
// around the corners of a run.
export const traceBand = (graphics, edges, isInBand, inset, wave = null) => {
  const count = edges.length;
  let start = edges.findIndex(
    (_, index) => isInBand(index) && !isInBand((index + count - 1) % count),
  );
  const isLoop = start < 0 && isInBand(0);
  if (isLoop) start = 0;
  else if (start < 0) return false;
  let isTracing = false;
  // Distance traced along the current run, to keep the wave in phase.
  let along = 0;
  for (let step = 0; step < count; step += 1) {
    const index = (start + step) % count;
    if (!isInBand(index)) {
      isTracing = false;
      continue;
    }
    const { fromX, fromY, toX, toY, neighborX, neighborY } = edges[index];
    const x0 = fromX * inset;
    const y0 = fromY * inset;
    const x1 = toX * inset;
    const y1 = toY * inset;
    if (!isTracing) {
      graphics.moveTo(x0, y0);
      along = 0;
    }
    if (!wave) {
      graphics.lineTo(x1, y1);
    } else {
      const length = Math.hypot(x1 - x0, y1 - y0);
      const normal = Math.hypot(neighborX, neighborY);
      // Pointing inward, away from the neighbor across this side.
      const inX = -neighborX / normal;
      const inY = -neighborY / normal;
      const segments = Math.max(2, Math.ceil((length / wave.length) * 8));
      for (let segment = 1; segment <= segments; segment += 1) {
        const t = segment / segments;
        // Pinned to the straight line at the ends of the run, so runs
        // still meet the corners cleanly.
        const isRunEnd =
          segment === segments && !isLoop && !isInBand((index + 1) % count);
        const offset = isRunEnd
          ? 0
          : Math.sin(((along + t * length) / wave.length) * Math.PI * 2) *
            wave.amplitude;
        graphics.lineTo(
          x0 + (x1 - x0) * t + inX * offset,
          y0 + (y1 - y0) * t + inY * offset,
        );
      }
      along += length;
    }
    isTracing = true;
  }
  if (isLoop) graphics.closePath();
  return true;
};
