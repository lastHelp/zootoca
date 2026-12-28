// Smooth value noise that wraps around: u = 1 matches u = 0, and the same
// for v. The endless map (see mapGenerator.js) relies on that; tile
// pictures (see tileArt.js) just don't mind it.

export const smoothstep = (t) => t * t * (3 - 2 * t);
export const mod = (value, n) => ((value % n) + n) % n;

// Value noise at (u, v): a random value per lattice cell corner, blended
// smoothly in between. Corners wrap, so u = 1 matches u = 0.
const sampleLattice = ({ cellsX, cellsY, values }, u, v) => {
  const x = u * cellsX;
  const y = v * cellsY;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smoothstep(x - x0);
  const fy = smoothstep(y - y0);
  const at = (cx, cy) => values[mod(cy, cellsY) * cellsX + mod(cx, cellsX)];
  const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
  const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
  return top + (bottom - top) * fy;
};

// Sum of octaves, back in [0, 1]. More cells across the width than the
// height on a wide field (aspect), so blobs come out round, not stretched.
export const createNoise = (random, octaves, aspect) => {
  const lattices = octaves.map(({ cells, weight }) => {
    const cellsX = Math.max(1, Math.round(cells * aspect));
    const values = Array.from({ length: cellsX * cells }, random);
    return { cellsX, cellsY: cells, values, weight };
  });
  const totalWeight = octaves.reduce((sum, { weight }) => sum + weight, 0);
  return (u, v) =>
    lattices.reduce(
      (sum, lattice) => sum + lattice.weight * sampleLattice(lattice, u, v),
      0,
    ) / totalWeight;
};

