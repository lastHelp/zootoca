import {
  artFollowsJoins,
  paintTileArt,
  toGrayscaleCanvas,
} from "../helpers/tileArt.js";

// How long paintAll() paints in a row before letting a frame through, ms.
const PAINT_SLICE_MS = 8;
// Pictures this close to the size asked for just scale.
const SIZE_TOLERANCE = 0.2;

const nextTask = () => new Promise((resolve) => setTimeout(resolve));

// The painted terrain pictures of the tiles (see helpers/tileArt.js), as
// textures: each painted once, in color and in black and white (for the
// disabled look), at the tiles' size in real screen pixels. Painting one
// takes up to tens of ms - paintAll() does a whole map's ahead, under the
// loader; one that's still missing is painted the moment it's asked for.
//
// Kept from one game to the next: the same terrain, variant and joined
// sides always give the same picture.
export class TerrainArt {
  // edges, radius - the tile shape's (see Figure.getEdges): a mountain
  // joining its neighbors (see artFollowsJoins) gets a picture leading
  // toward each side it shares. toTexture(canvas) => Texture.
  constructor({ edges, radius, height, toTexture }) {
    this.edges = edges;
    this.radius = radius;
    this.height = height;
    this.toTexture = toTexture;
    this.pictures = new Map();
  }

  // The texture for one picture - see Figure.terrainArt.
  get(terrain, variant, isGray, tileJoinSides = []) {
    const joinSides = artFollowsJoins(terrain) ? tileJoinSides : [];
    const key = `${terrain}|${variant}|${joinSides.map(Number).join("")}`;
    let art = this.pictures.get(key);
    if (!art) {
      const canvas = this.paint(terrain, variant, joinSides);
      art = { canvas, color: this.toTexture(canvas), gray: null };
      this.pictures.set(key, art);
    }
    if (!isGray) return art.color;
    art.gray ??= this.toTexture(toGrayscaleCanvas(art.canvas));
    return art.gray;
  }

  paint(terrain, variant, joinSides) {
    const ridgeEnds = this.edges
      .filter((_, side) => joinSides[side])
      .map(({ neighborX, neighborY }) => ({
        x: neighborX / 2 / this.radius,
        y: neighborY / 2 / this.radius,
      }));
    return paintTileArt(terrain, variant, this.height, { ridgeEnds });
  }

  // Every picture `figures` may ever need (see Figure.getArtNeeds), a slice
  // at a time - the loader goes on moving. Stops once isOver() says so.
  async paintAll(figures, isOver = () => false) {
    let sliceEnd = performance.now() + PAINT_SLICE_MS;
    for (const figure of figures) {
      for (const [terrain, variant, joinSides] of figure.getArtNeeds()) {
        for (const isGray of [false, true]) {
          this.get(terrain, variant, isGray, joinSides);
          if (performance.now() < sliceEnd) continue;
          await nextTask();
          if (isOver()) return;
          sliceEnd = performance.now() + PAINT_SLICE_MS;
        }
      }
    }
  }

  // From now on pictures are `height` pixels tall. Returns the textures of
  // the old size, forgotten - to destroy once no tile shows them - or null
  // if they are close enough to keep.
  resize(height) {
    if (Math.abs(height / this.height - 1) < SIZE_TOLERANCE) return null;
    this.height = height;
    const old = [...this.pictures.values()].flatMap(({ color, gray }) =>
      gray ? [color, gray] : [color],
    );
    this.pictures.clear();
    return old;
  }
}
