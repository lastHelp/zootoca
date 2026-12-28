// Repeating textures drawn on a canvas at startup - main.js turns them into
// Pixi textures. Both tile seamlessly, so they can repeat across the whole
// field.

const smoothstep = (t) => t * t * (3 - 2 * t);

const channels = (color) => [
  (color >> 16) & 0xff,
  (color >> 8) & 0xff,
  color & 0xff,
];

// --- Fog of war (see FogOfWar) ---

const FOG_OCTAVES = [
  { cells: 3, weight: 0.6 },
  { cells: 6, weight: 0.3 },
  { cells: 12, weight: 0.1 },
];
// Noise below this is the bare veil, above it fades up to a full cloud.
const CLEAR_BELOW = 0.3;
const OPAQUE_ABOVE = 0.8;

// Value noise at (u, v) in [0, 1): a random value per lattice cell corner,
// blended smoothly in between. Corners wrap, so u = 1 matches u = 0.
const sampleNoise = (lattice, cells, u, v) => {
  const x = u * cells;
  const y = v * cells;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smoothstep(x - x0);
  const fy = smoothstep(y - y0);
  const at = (cx, cy) => lattice[(cy % cells) * cells + (cx % cells)];
  const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
  const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
  return top + (bottom - top) * fy;
};

// A dense veil of `veilColor` with lighter `cloudColor` clouds in it. Alpha
// goes from veilAlpha (between clouds) up to cloudAlpha (inside one).
export function createFogCanvas({
  size = 256,
  veilColor,
  veilAlpha,
  cloudColor,
  cloudAlpha,
}) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  const image = context.createImageData(size, size);

  const lattices = FOG_OCTAVES.map(({ cells }) =>
    Array.from({ length: cells * cells }, () => Math.random()),
  );
  const veil = channels(veilColor);
  const cloud = channels(cloudColor);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let noise = 0;
      FOG_OCTAVES.forEach(({ cells, weight }, index) => {
        noise += weight * sampleNoise(lattices[index], cells, x / size, y / size);
      });
      const density = smoothstep(
        Math.min(
          Math.max((noise - CLEAR_BELOW) / (OPAQUE_ABOVE - CLEAR_BELOW), 0),
          1,
        ),
      );
      const offset = (y * size + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        image.data[offset + channel] = Math.round(
          veil[channel] + (cloud[channel] - veil[channel]) * density,
        );
      }
      image.data[offset + 3] = Math.round(
        (veilAlpha + (cloudAlpha - veilAlpha) * density) * 255,
      );
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

// --- Disabled tiles (see Figure.disabledPattern) ---

// White diagonal stripes on transparent - the fill color tints them. `size`
// is the stripe period in pixels; 45° stripes repeat seamlessly in a square
// of exactly that size.
export function createHatchCanvas({ size = 8, lineWidth = 1.5 } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  const image = context.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      // Distance (along x) from the pixel center to the nearest stripe
      // x + y = k * size, with one pixel of antialiasing at its edges.
      const along = (x + y + 1) % size;
      const distance = Math.min(along, size - along);
      const coverage = Math.min(Math.max(lineWidth / 2 + 0.5 - distance, 0), 1);
      const offset = (y * size + x) * 4;
      image.data[offset] = 255;
      image.data[offset + 1] = 255;
      image.data[offset + 2] = 255;
      image.data[offset + 3] = Math.round(coverage * 255);
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}
