import {
  Terrain,
  getTerrainRules,
  getTerrainTint,
} from "../helpers/terrain.js";
import { hasPattern } from "../helpers/tileArt.js";
import { drawBlends, evenLayers } from "../helpers/blend.js";
import { mixColors, multiplyColors, toGrayscale } from "../helpers/color.js";
import { traceBand } from "../helpers/outline.js";
import { drawShore } from "../helpers/shore.js";
import { getAnimator } from "../helpers/animator.js";

// A tile is either inactive (untouched, gray) or active (seen by a lizard
// nearby, green). Tiles fade into their new color with activate() - the
// one a new lizard hatches on included; flip() turns a tile over instead.
export const FigureStatus = Object.freeze({
  INACTIVE: "inactive",
  ACTIVE: "active",
});
// As numbers rather than color names, so they can be blended into their
// grayscale (see draw).
const STATUS_FILL_COLORS = {
  [FigureStatus.INACTIVE]: 0x808080,
  [FigureStatus.ACTIVE]: 0x008000,
};
// A tile with terrain (see setTerrain) is filled with its terrain's painted
// picture instead: in full color while active, under a veil of the
// inactive gray this thick while inactive.
const INACTIVE_TERRAIN_MUTE = 0.3;
// Pixels a picture reaches past its outline (see traceArtShape), covering
// the hairline seam antialiasing would leave between it and the next tile
// - painted tiles have no grid line to hide it.
const JOIN_OVERLAP = 1;
// How far the sea's tones fade into each other (see drawArt): layers out to
// nearly the tile's center, so a tile is the mean of its neighbors' tones
// there rather than its own all over.
const SEA_TONE_REACH = evenLayers(8, 0.85);
// Cache of shared GraphicsContexts, one per distinct visual style - see draw().
const SHARED_CONTEXTS = new Map();
let EMPTY_CONTEXT = null;
// Goes up whenever any tile's x or y changes - see getNeighbors().
let layoutVersion = 0;
const GROW_DURATION_MS = 1000;
const GROW_FINISH_SCALE = 1.5;
// Every tile gets a thin black grid line; a hovered tile swaps it for a
// colored border (see setBorderColor). Groups of tiles are outlined as a
// whole by RegionOutline, on top of the grid lines.
const BORDER_STROKE_WIDTH = 2;
// Also covers the seams: antialiased edges of neighbors that touch exactly
// would otherwise let the background show through.
const GRID_STROKE_WIDTH = 1;
const GRID_STROKE_COLOR = "black";
// A disabled tile (seen by a lizard that has since moved on, see
// setDisabled) gets the usual "inactive" look: desaturated to black and
// white, dimmed toward DISABLED_DIM_COLOR (less brightness and contrast,
// like a lowered opacity over a dark background) and hatched with thin
// diagonal lines (Figure.disabledPattern). It fades in and out over
// FADE_MS, in FADE_STEPS discrete shades, so only that many extra shared
// GraphicsContexts are ever built per color. activate() fades between the
// status colors the same way.
const FADE_MS = 700;
const FADE_STEPS = 12;
// The fog recedes easing in and out, so it never starts or stops with a
// jolt. A tile that comes out of the fog is already active under it (see
// activate); one that was seen before turns active over ACTIVATE_MS.
const REVEAL_MS = 1400;
const ACTIVATE_MS = 700;
const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
export const DISABLED_DIM_COLOR = 0x2b2b2b;
export const DISABLED_DIM = 0.4;
export const DISABLED_HATCH_COLOR = 0x000000;
export const DISABLED_HATCH_ALPHA = 0.35;

// A bit of volume on every tile, lit from the top left (LIGHT_X/Y, toward
// the light): a pale band just inside the sides facing the light, a dark
// one inside the sides facing away - see drawBevel.
const LIGHT_X = -0.6;
const LIGHT_Y = -0.8;
// A side counts as facing toward/away from the light past this (cosine).
const BEVEL_FACING = 0.2;
const BEVEL_WIDTH_RATIO = 0.1; // of the radius
const BEVEL_LIGHT_ALPHA = 0.22;
const BEVEL_SHADE_ALPHA = 0.22;

// Base class for every tile shape on the field. Holds all shared state and
// behavior (drawing pipeline, hover border, flip/pulse animations, hit-test
// cache, neighbor lookup); a concrete shape only has to implement the
// abstract methods below:
// - drawShape(graphics) - trace the outline around the local origin
// - getNeighborDistance() - center-to-center distance to an adjacent tile
// - getEdges() - its sides and the neighbor across each one
// - getGridLayout() - how tiles of this shape are spaced on the field
//
// SceneCamera and main.js only rely on this class's API, never on a
// specific shape.
export class Figure {
  // Repeating stripe texture for the disabled look, set once by main.js
  // (see helpers/patterns.js) - Figure itself has no access to Texture.
  // Left null, disabled tiles just go without the stripes.
  static disabledPattern = null;
  // Set once (by FieldScene) when the dim and stripes of the disabled look
  // are laid over the tiles as one rounded shape (see InactiveVeil): a
  // disabled tile then only turns black and white itself.
  static disabledOverlay = false;
  // Painted terrain pictures, set once by main.js (see helpers/tileArt.js):
  // (terrain, variant, isGray, joinSides) => Texture. Left null, terrain
  // tiles fall back to the plain status colors.
  static terrainArt = null;

  // Forgets every shared look (see draw), e.g. after the terrain pictures
  // were painted anew at another size - the tiles then have to draw()
  // again. Returns the forgotten contexts for the caller to destroy once no
  // tile uses them any more.
  static resetLooks() {
    const old = [...SHARED_CONTEXTS.values()];
    SHARED_CONTEXTS.clear();
    return old;
  }
  // Set by main.js while the fog of war is on: a tile not explored yet
  // keeps the plain status colors instead of its terrain, so nothing of
  // the map shows through the fog. Revealing it brings the terrain in,
  // under the fog fading away.
  static hidesUnexploredTerrain = false;
  // Pixi's Matrix, set once by main.js - for laying a neighbor's picture
  // over part of this tile (see artFill).
  static Matrix = null;

  #x = 0;
  #y = 0;
  #neighbors = null;

  constructor(Graphics, radius, alpha = 1, x = 0, y = 0) {
    if (new.target === Figure) {
      throw new TypeError("Figure is abstract - extend it instead");
    }
    this.Graphics = Graphics;
    // Real context is assigned by draw() below; start on a shared empty one
    // so no throwaway per-figure GraphicsContext gets allocated.
    EMPTY_CONTEXT ??= new Graphics().context;
    this.figure = new Graphics(EMPTY_CONTEXT);
    this.radius = radius;
    this.status = FigureStatus.INACTIVE;
    // A Terrain (see helpers/terrain.js) and its shade, or null for the
    // plain status colors - set by main.js once the map is rolled.
    this.terrain = null;
    this.terrainTint = 0xffffff;
    // How deep/low it lies (see generateTerrain) - e.g. the deep sea is
    // closed to swimmers (see helpers/terrain.js).
    this.terrainTone = 0.5;
    // Which of its terrain's pictures the tile shows.
    this.artVariant = 0;
    // Per side (see getEdges): whether the coastline runs along it, and
    // whether the tile flows on into its neighbor there (see setTerrain).
    this.joinSides = [];
    this.neighborTerrains = [];
    this.neighborTones = [];
    this.patch = 0;
    this.origin = { x: 0, y: 0 };
    this.coast = null;
    // 0 = inactive color, 1 = active color - in between while fading (see
    // activate). Lags behind status during a flip until its midpoint.
    this.activeAmount = 0;
    this.alpha = alpha;
    this.x = x;
    this.y = y;
    this.isFlipping = false;
    this.isDisabled = false;
    // 0 = full color, 1 = fully disabled look - in between while fading.
    this.disabledAmount = 0;
    // Under the fog of war until a lizard first sees it (see reveal):
    // 1 = full fog, 0 = clear. FogOfWar draws it, the tile itself doesn't.
    this.isExplored = false;
    this.fogAmount = 1;
    // Ticker callbacks of running fades, by property - see fadeTo().
    this.fades = new Map();
    // Hover border, kept so redraws (a flip, getting disabled) don't drop it.
    this.borderColor = null;
    // On-screen position/radius, kept current by SceneCamera every frame -
    // see containsScreenPoint().
    this.screenX = x;
    this.screenY = y;
    this.screenRadius = radius;
    // Globe squash (see SceneCamera.applyGlobeTransform): scale across and
    // along the unit vector pointing away from the viewport center.
    this.screenScale = 1;
    this.screenRadialScale = 1;
    this.screenUnitX = 1;
    this.screenUnitY = 0;
    this.setPosition(x, y);
    this.draw();
  }

  // A still picture of the tile as it looks now - for showing elsewhere
  // (the lizard property screen). Drawn from a copy sharing its drawing,
  // in the tile's own local units around its center, untouched by where
  // the camera has it. `resolution` - texture pixels per local unit.
  // Returns { texture, bounds } - bounds ({ x, y, width, height }) the
  // local area the texture covers.
  snapshot(renderer, resolution) {
    const copy = new this.Graphics(this.figure.context);
    const local = copy.getLocalBounds();
    const bounds = {
      x: local.minX,
      y: local.minY,
      width: local.maxX - local.minX,
      height: local.maxY - local.minY,
    };
    const texture = renderer.generateTexture({
      target: copy,
      resolution,
      antialias: true,
    });
    // Not its context - that's still the tile's own.
    copy.destroy();
    return { texture, bounds };
  }

  // --- Abstract: must be implemented by subclasses ---

  // Trace the shape's outline (moveTo/lineTo/...) around the figure's own
  // local origin, so scale transforms (flip/grow) pivot around its center.
  // Fill and stroke are applied by draw() afterwards.
  // eslint-disable-next-line no-unused-vars
  drawShape(graphics) {
    throw new Error(`${this.constructor.name} must implement drawShape()`);
  }

  // Center-to-center distance between this figure and an adjacent one in
  // the tiling - used by getNeighbors().
  getNeighborDistance() {
    throw new Error(
      `${this.constructor.name} must implement getNeighborDistance()`,
    );
  }

  // The shape's sides, for outlining a group of tiles (RegionOutline):
  // [{ fromX, fromY, toX, toY, neighborX, neighborY }] - each side's end
  // points around the local origin, plus the center offset of the tile on
  // the other side of it.
  getEdges() {
    throw new Error(`${this.constructor.name} must implement getEdges()`);
  }

  // How figures of this shape tile the field - used by createFigureGrid():
  // - colSpacing: horizontal distance between centers in one row
  // - rowSpacing: vertical distance between rows
  // - oddRowOffsetX: extra x shift applied to every odd row (0 for a
  //   plain rectangular grid)
  getGridLayout() {
    throw new Error(`${this.constructor.name} must implement getGridLayout()`);
  }

  // --- Shared behavior ---

  get isActive() {
    return this.status === FigureStatus.ACTIVE;
  }

  get isInactive() {
    return this.status === FigureStatus.INACTIVE;
  }

  // Whether this tile is high ground for `viewer` - asked of its terrain's
  // overlooks rule (see helpers/terrain.js).
  overlooks(viewer) {
    return getTerrainRules(this.terrain).overlooks(this, viewer);
  }

  // Whether this tile hides what lies behind it from `viewer` - asked of
  // its terrain's blocksView rule (see helpers/terrain.js).
  blocksView(viewer) {
    return getTerrainRules(this.terrain).blocksView(this, viewer);
  }

  // Whether the lizard `mover` may crawl onto (or through) this tile -
  // asked of its terrain's canEnter rule (see helpers/terrain.js).
  canEnter(mover) {
    return getTerrainRules(this.terrain).canEnter(this, mover);
  }

  // How many tiles like this one the lizard `mover` gets across in one
  // move - asked of its terrain's moveRange rule (see helpers/terrain.js).
  moveRange(mover) {
    return getTerrainRules(this.terrain).moveRange(this, mover);
  }

  // Whether a flyer `mover` may come down on this tile - asked of its
  // terrain's canLand rule (see helpers/terrain.js).
  canLand(mover) {
    return getTerrainRules(this.terrain).canLand(this, mover);
  }

  // Only the look - fill, border, disabled stripes. Position lives on
  // figure.position (see setPosition), where SceneCamera also applies its
  // globe offset/squash, so redrawing never touches it: fades redraw every
  // frame after the camera has run, and resetting the position here used
  // to leave fading tiles drawn at their plain spot for the frame, pulled
  // out of the globe with gaps between them.
  draw(overrides = {}) {
    const toStep = (amount) => Math.round(amount * FADE_STEPS) / FADE_STEPS;
    const activeStep = toStep(this.activeAmount);
    const baseFillColor =
      overrides.fillColor ??
      mixColors(
        STATUS_FILL_COLORS[FigureStatus.INACTIVE],
        STATUS_FILL_COLORS[FigureStatus.ACTIVE],
        activeStep,
      );
    const grayness = toStep(this.disabledAmount);
    const disabledColor = Figure.disabledOverlay
      ? toGrayscale(baseFillColor)
      : mixColors(toGrayscale(baseFillColor), DISABLED_DIM_COLOR, DISABLED_DIM);
    const fillColor =
      grayness > 0
        ? mixColors(baseFillColor, disabledColor, grayness)
        : baseFillColor;
    // No border color = just the thin grid line (the default look).
    const borderColor = overrides.strokeColor ?? this.borderColor;
    const alpha = overrides.alpha ?? this.alpha;

    // Every figure with the same look shares ONE GraphicsContext (geometry +
    // fill/stroke), so Pixi tessellates each distinct look once and reuses
    // the GPU geometry instead of rebuilding it per tile.
    const hatch =
      grayness > 0 && !Figure.disabledOverlay ? Figure.disabledPattern : null;
    const hasArt =
      Boolean(this.terrain && Figure.terrainArt) &&
      !overrides.fillColor &&
      (this.isExplored || !Figure.hidesUnexploredTerrain);
    // A painted tile's look is its picture, tint, how active and how
    // disabled it is, and which of its sides are coast or joined; a plain
    // one's is just its fill color.
    const sideFlags = (sides) => sides.map(Number).join("");
    const look = hasArt
      ? [
          this.terrain,
          this.artVariant,
          this.terrainTint,
          activeStep,
          grayness,
          sideFlags(this.joinSides),
          this.neighborTerrains.join(","),
          this.getToneBlendTints().join(","),
          this.patch,
          this.coast?.key ?? "",
        ].join(":")
      : fillColor;
    const key = `${this.constructor.name}|${this.radius}|${look}|${alpha}|${borderColor}|${hatch ? grayness : 0}`;
    let context = SHARED_CONTEXTS.get(key);
    if (!context) {
      const builder = new this.Graphics();
      if (hasArt) {
        this.drawArt(builder, activeStep, grayness, alpha);
      } else {
        this.drawShape(builder);
        builder.fill({ color: fillColor, alpha });
      }
      if (hatch) {
        // fill() uses up the path, so the shape is traced again. "global"
        // keeps the stripes the same size and angle on every tile.
        this.drawShape(builder);
        builder.fill({
          texture: hatch,
          textureSpace: "global",
          color: DISABLED_HATCH_COLOR,
          alpha: DISABLED_HATCH_ALPHA * grayness * alpha,
        });
      }
      // Painted tiles have no edge of their own - they run on into each
      // other, so the map reads as one landscape. Plain ones keep the
      // bevel and the grid line, and the hover border goes round either.
      if (!hasArt) this.drawBevel(builder, alpha);
      if (borderColor !== null || !hasArt) {
        // The bevel used up the path - trace the outline again.
        this.drawShape(builder);
        builder.stroke(
          borderColor === null
            ? { width: GRID_STROKE_WIDTH, color: GRID_STROKE_COLOR, alpha }
            : { width: BORDER_STROKE_WIDTH, color: borderColor, alpha: 1 },
        );
      }
      context = builder.context;
      SHARED_CONTEXTS.set(key, context);
    }
    if (this.figure.context !== context) this.figure.context = context;
    return this;
  }

  // tone: 0 = the terrain's lightest shade, 1 = its darkest (see
  // getTerrainTint). artVariant: which of its terrain's pictures (see
  // getArtVariant). Placement on the map, in `sides`:
  // - joinSides: per side (see getEdges), whether the tile across it is
  //   the same terrain (mountains lead their crests there, see
  //   helpers/tileArt.js)
  // - neighborTerrains: per side, the terrain across it - land fades into
  //   different land next door (see drawBlends), sea shows the land next
  //   door in the corners the coastline cuts off (see drawShore)
  // - neighborTones: per side, the tone of the tile across it - sea fades
  //   into the sea's other tones next door (see getToneBlendTints)
  // - patch: the tile's patch of the map-wide patterns (see
  //   getPatternPatch), for showing other terrains there
  // - origin: its center in the field, before camera wrapping
  // - coast: null, or { pieces, key } - the coastline near the tile (see
  //   traceCoastline), and a key telling it apart from every other tile's
  //   for the shared contexts
  setTerrain(terrain, tone = 0.5, artVariant = 0, sides = {}) {
    this.terrain = terrain;
    this.terrainTone = tone;
    this.terrainTint = getTerrainTint(terrain, tone);
    this.artVariant = artVariant;
    this.joinSides = sides.joinSides ?? [];
    this.neighborTerrains = sides.neighborTerrains ?? [];
    this.neighborTones = sides.neighborTones ?? [];
    this.patch = sides.patch ?? 0;
    this.origin = sides.origin ?? { x: 0, y: 0 };
    this.coast = sides.coast ?? null;
    this.draw();
  }

  // Per side, the tint of the sea across it - where this is sea too and its
  // tone differs, so the two fade into each other there (see drawArt); null
  // elsewhere.
  getToneBlendTints() {
    if (this.terrain !== Terrain.SEA) return [];
    return this.neighborTones.map((tone, side) => {
      if (this.neighborTerrains[side] !== Terrain.SEA) return null;
      const tint = getTerrainTint(Terrain.SEA, tone);
      return tint === this.terrainTint ? null : tint;
    });
  }

  // Every painted picture drawArt() may fill this tile with, as [terrain,
  // variant, joinSides]: its own, and the patterns next door that fade into
  // it or show along its shore (a mountain's as its steppe foothills).
  getArtNeeds() {
    if (!this.terrain) return [];
    return [
      [this.terrain, this.artVariant, this.joinSides],
      ...this.neighborTerrains.map((other) => [
        hasPattern(other) ? other : Terrain.STEPPE,
        this.patch,
        [],
      ]),
    ];
  }

  // The painted picture, then - while disabled - its black and white copy
  // crossfading in over it (a texture can be tinted darker, but not
  // desaturated). The dark wash of the disabled look and the gray veil of
  // the inactive one are folded into the tint, not laid on as layers of
  // their own: where joined tiles overlap (see traceArtShape) a layer
  // would land twice and draw a dark line along the seam. The coastline
  // gets the same tint.
  drawArt(graphics, activeStep, grayness, alpha) {
    const { terrain, artVariant, terrainTint } = this;
    const veil = INACTIVE_TERRAIN_MUTE * (1 - activeStep);
    const shade = multiplyColors(
      mixColors(0xffffff, STATUS_FILL_COLORS[FigureStatus.INACTIVE], veil),
      Figure.disabledOverlay
        ? 0xffffff
        : mixColors(0xffffff, DISABLED_DIM_COLOR, DISABLED_DIM * grayness),
    );
    const tint = multiplyColors(terrainTint, shade);
    // Laid over the tile's own bounds (artFill), not stretched over the
    // overlapping outline: stretched, each picture would come out a little
    // bigger around its own center, and the dunes, trees and ripples
    // wouldn't meet the next tile's.
    this.traceArtShape(graphics);
    graphics.fill({
      ...this.artFill(
        Figure.terrainArt(terrain, artVariant, false, this.joinSides),
      ),
      color: tint,
      alpha,
    });
    if (grayness > 0) {
      this.traceArtShape(graphics);
      graphics.fill({
        ...this.artFill(
          Figure.terrainArt(terrain, artVariant, true, this.joinSides),
        ),
        color: tint,
        alpha: grayness * alpha,
      });
    }
    // Another terrain's pattern at this tile's spot, as fill styles - in
    // color, plus its black and white copy while disabled.
    const patternFills = (other, color = tint) => {
      const fill = (isGray, fillAlpha) => {
        const texture = Figure.terrainArt(other, this.patch, isGray, []);
        return { ...this.artFill(texture), color, alpha: fillAlpha };
      };
      return grayness > 0
        ? [fill(false, alpha), fill(true, grayness * alpha)]
        : [fill(false, alpha)];
    };
    const isLand = (kind) => Boolean(kind) && kind !== Terrain.SEA;
    // Fades into different land across a side - both ways when both have
    // a pattern, all the way on this side when only the neighbor does
    // (a mountain); a neighboring mountain fades into this one itself.
    const blends = [];
    if (isLand(terrain)) {
      this.neighborTerrains.forEach((other, side) => {
        if (!isLand(other) || other === terrain || !hasPattern(other)) return;
        blends.push({
          side,
          coverage: hasPattern(terrain) ? 0.5 : 1,
          styles: patternFills(other),
        });
      });
    }
    const outline = this.artOutline();
    if (blends.length > 0) {
      drawBlends(graphics, {
        blends,
        edges: this.getEdges(),
        outline,
        overlap: JOIN_OVERLAP,
        origin: this.origin,
        radius: this.radius,
      });
    }
    // The sea's tone fading into the next tone across a side - the same
    // picture in the other's tint, both ways, over most of the tile so the
    // water darkens smoothly toward the deep instead of in steps.
    const toneBlends = [];
    this.getToneBlendTints().forEach((otherTint, side) => {
      if (otherTint === null) return;
      toneBlends.push({
        side,
        coverage: 0.5,
        styles: patternFills(Terrain.SEA, multiplyColors(otherTint, shade)),
      });
    });
    if (toneBlends.length > 0) {
      drawBlends(graphics, {
        blends: toneBlends,
        edges: this.getEdges(),
        outline,
        overlap: JOIN_OVERLAP,
        origin: this.origin,
        radius: this.radius,
        reach: SEA_TONE_REACH,
      });
    }
    if (this.coast) {
      drawShore(graphics, {
        pieces: this.coast.pieces,
        // The same overlapping outline as the picture's: whichever tile is
        // drawn last repaints the overlap with its picture, then its own
        // coast over that.
        outline,
        origin: this.origin,
        radius: this.radius,
        // A mountain shows as its grassy foothills, steppe-like.
        landFills:
          terrain === Terrain.SEA
            ? this.neighborTerrains.map((other) =>
                isLand(other)
                  ? patternFills(hasPattern(other) ? other : Terrain.STEPPE)
                  : null,
              )
            : [],
        grayness,
        tint: shade,
        alpha,
      });
    }
  }

  // Fill style laying `texture` (a tile picture) over the tile's bounds,
  // whatever shape is being filled - a plain texture fill would stretch it
  // over the filled shape instead.
  artFill(texture) {
    const corners = this.getEdges();
    const xs = corners.map(({ fromX }) => fromX);
    const ys = corners.map(({ fromY }) => fromY);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    const { width, height } = texture.source;
    return {
      texture,
      textureSpace: "global",
      matrix: new Figure.Matrix(
        (Math.max(...xs) - left) / width,
        0,
        0,
        (Math.max(...ys) - top) / height,
        left,
        top,
      ),
    };
  }

  // The tile's outline for its picture and the layers over it, pushed
  // JOIN_OVERLAP pixels out all round.
  traceArtShape(graphics) {
    graphics.poly(this.artOutline().flatMap(({ x, y }) => [x, y]));
  }

  // The corners of that outline: [{ x, y }].
  artOutline() {
    const edges = this.getEdges();
    const count = edges.length;
    const outward = edges.map(({ neighborX, neighborY }) => {
      const length = Math.hypot(neighborX, neighborY);
      return {
        x: (neighborX / length) * JOIN_OVERLAP,
        y: (neighborY / length) * JOIN_OVERLAP,
      };
    });
    // Each corner moves out with both sides it sits between.
    return edges.map(({ fromX, fromY }, index) => {
      const before = outward[(index + count - 1) % count];
      const after = outward[index];
      return { x: fromX + before.x + after.x, y: fromY + before.y + after.y };
    });
  }

  drawBevel(graphics, alpha) {
    const width = this.radius * BEVEL_WIDTH_RATIO;
    // Far enough in that the band sits fully inside the grid line.
    const inset = 1 - (width + GRID_STROKE_WIDTH) / 2 / this.radius;
    const edges = this.getEdges();
    const facing = edges.map(({ neighborX, neighborY }) => {
      const length = Math.hypot(neighborX, neighborY);
      return (neighborX * LIGHT_X + neighborY * LIGHT_Y) / length;
    });
    const bands = [
      {
        isInBand: (index) => facing[index] > BEVEL_FACING,
        color: 0xffffff,
        bandAlpha: BEVEL_LIGHT_ALPHA,
      },
      {
        isInBand: (index) => facing[index] < -BEVEL_FACING,
        color: 0x000000,
        bandAlpha: BEVEL_SHADE_ALPHA,
      },
    ];
    bands.forEach(({ isInBand, color, bandAlpha }) => {
      if (!traceBand(graphics, edges, isInBand, inset)) return;
      graphics.stroke({
        width,
        color,
        alpha: bandAlpha * alpha,
        join: "round",
      });
    });
  }

  // Where the tile's center is - SceneCamera moves tiles round the endless
  // field as the view goes, which changes who is next to whom at its seam.
  get x() {
    return this.#x;
  }

  set x(x) {
    if (x === this.#x) return;
    this.#x = x;
    layoutVersion += 1;
  }

  get y() {
    return this.#y;
  }

  set y(y) {
    if (y === this.#y) return;
    this.#y = y;
    layoutVersion += 1;
  }

  // Position is applied via figure.position, not baked into the vertex
  // coordinates, so scale transforms keep pivoting around the center.
  setPosition(x, y) {
    this.x = x;
    this.y = y;
    this.figure.position.set(x, y);
    // That dropped any globe offset - SceneCamera skips figures on frames
    // where the camera is idle, so tell it to reapply.
    this.cameraDirty = true;
    return this;
  }

  // Raised above its neighbors while outlined - otherwise the outline gets
  // half-covered by the fills of tiles drawn after it.
  setBorderColor(borderColor) {
    this.figure.zIndex = 1;
    this.borderColor = borderColor;
    this.draw();
  }

  resetBorderColor() {
    this.figure.zIndex = 0;
    this.borderColor = null;
    this.draw();
  }

  // The disabled look while no lizard sees it any more after one has - see
  // updateVision in main.js. Purely visual: the tile still works as usual.
  // `delayMs` holds the fade back - a ripple spreading out from a lizard
  // (see VisionScenario).
  setDisabled(isDisabled, app, { delayMs = 0 } = {}) {
    if (this.isDisabled === isDisabled) return;
    this.isDisabled = isDisabled;
    this.fadeTo("disabledAmount", isDisabled ? 1 : 0, app, { delayMs });
  }

  // Turns an inactive (gray) tile active (green), fading between the two
  // colors - for tiles coming into a lizard's view. Active tiles stay as
  // they are.
  // `instant`: no fade - for a tile still under the fog, where it can't be
  // seen. Only the fog then animates over it, not the tile's own shades,
  // each of which means redrawing it.
  activate(app, { delayMs = 0, instant = false } = {}) {
    if (this.isActive) return;
    this.status = FigureStatus.ACTIVE;
    if (instant) {
      const running = this.fades.get("activeAmount");
      if (running) {
        getAnimator(app).remove(running.onTick);
        this.fades.delete("activeAmount");
      }
      this.activeAmount = 1;
      this.draw();
      return;
    }
    this.fadeTo("activeAmount", 1, app, {
      delayMs,
      durationMs: ACTIVATE_MS,
      ease: easeInOutSine,
    });
  }

  // Clears the fog of war off the tile the first time a lizard sees it. It
  // never comes back - a tile out of sight again is disabled instead. The
  // tile counts as seen at once, but the fog only starts to clear after
  // `delayMs` (see VisionScenario). Returns whether this was the first time.
  reveal(app, { delayMs = 0 } = {}) {
    if (this.isExplored) return false;
    this.isExplored = true;
    this.fadeTo("fogAmount", 0, app, {
      delayMs,
      durationMs: REVEAL_MS,
      ease: easeInOutSine,
    });
    return true;
  }

  // Seen before, out of sight now - at once, no fades: for saved progress
  // coming back (see VisionScenario).
  restoreSeen() {
    this.isExplored = true;
    this.fogAmount = 0;
    this.status = FigureStatus.ACTIVE;
    this.activeAmount = 1;
    this.isDisabled = true;
    this.disabledAmount = 1;
    this.draw();
  }

  // Animates this[property] to `to`, redrawing every frame: `durationMs` for
  // the whole way from 0 to 1 (less for a shorter one), after `delayMs`,
  // along the `ease` curve. Starts from wherever it is now, so turning back
  // halfway through a fade doesn't jump. Asked again for the same target
  // while it's still waiting or running, it carries on - the delay doesn't
  // start over.
  fadeTo(
    property,
    to,
    app,
    { delayMs = 0, durationMs: fullMs = FADE_MS, ease = (t) => t } = {},
  ) {
    const running = this.fades.get(property);
    if (running) {
      if (running.to === to) return;
      getAnimator(app).remove(running.onTick);
    }

    const from = this[property];
    const durationMs = fullMs * Math.abs(to - from);
    let elapsed = 0;

    const onTick = (ticker) => {
      elapsed += ticker.deltaMS;
      if (elapsed < delayMs) return;
      const t =
        durationMs > 0 ? Math.min((elapsed - delayMs) / durationMs, 1) : 1;
      this[property] = from + (to - from) * ease(t);
      this.draw();
      if (t >= 1) {
        getAnimator(app).remove(onTick);
        this.fades.delete(property);
      }
    };
    this.fades.set(property, { onTick, to });
    getAnimator(app).add(onTick);
  }

  isCollision(x, y) {
    const bounds = this.figure.getBounds();
    return (
      x >= bounds.x &&
      x <= bounds.x + bounds.width &&
      y >= bounds.y &&
      y <= bounds.y + bounds.height
    );
  }

  // Squared distance from the on-screen position cached by SceneCamera, in
  // units of the figure's radius and undoing the globe squash - so 1 is the
  // edge of its circle. A circle is a close enough approximation of the
  // shape for hover/click.
  screenDistanceSq(x, y) {
    const dx = x - this.screenX;
    const dy = y - this.screenY;
    const along = dx * this.screenUnitX + dy * this.screenUnitY;
    const across = dy * this.screenUnitX - dx * this.screenUnitY;
    const alongLocal = along / (this.radius * this.screenRadialScale);
    const acrossLocal = across / (this.radius * this.screenScale);
    return alongLocal * alongLocal + acrossLocal * acrossLocal;
  }

  containsScreenPoint(x, y) {
    return this.screenDistanceSq(x, y) <= 1;
  }

  // The tiles of `figures` right next to this one. Asked for thousands of
  // times in a bots' turn, so kept until any tile moves (see x, y) - the
  // same array every time, hence frozen.
  getNeighbors(figures) {
    const kept = this.#neighbors;
    if (
      kept?.figures === figures &&
      kept.count === figures.length &&
      kept.version === layoutVersion
    ) {
      return kept.tiles;
    }
    const tiles = Object.freeze(this.findNeighbors(figures));
    this.#neighbors = {
      figures,
      count: figures.length,
      version: layoutVersion,
      tiles,
    };
    return tiles;
  }

  findNeighbors(figures) {
    const neighborDistance = this.getNeighborDistance();
    const tolerance = neighborDistance * 0.1;

    return figures.filter((other) => {
      if (other === this) return false;
      const distance = Math.hypot(other.x - this.x, other.y - this.y);
      return Math.abs(distance - neighborDistance) < tolerance;
    });
  }

  flip(flipDurationMs = 800, onFinish = () => {}) {
    if (this.isFlipping) return;
    this.isFlipping = true;
    // The status switches right away, not at the visual midpoint, so a tile
    // mid-flip already counts as its new status.
    this.status = this.isActive ? FigureStatus.INACTIVE : FigureStatus.ACTIVE;

    let elapsed = 0;
    let colorSwapped = false;

    const onTick = (ticker) => {
      elapsed += ticker.deltaMS;
      const t = Math.min(elapsed / flipDurationMs, 1);
      // Squash the figure flat at the midpoint, then unsquash - a 2D stand-in for a 3D flip.
      this.figure.scale.y = Math.cos(t * Math.PI);

      if (!colorSwapped && t >= 0.5) {
        colorSwapped = true;
        this.activeAmount = this.isActive ? 1 : 0;
        this.draw();
      }

      if (t >= 1) {
        this.figure.scale.y = 1;
        this.cameraDirty = true;
        this.isFlipping = false;
        onFinish();
      }
    };

    return onTick;
  }

  pulse(app) {
    return new Promise((resolve) => {
      const GROW_ORIGINAL_SCALE = 1;
      let elapsed = 0;
      this.figure.zIndex = 2;

      const onTick = (ticker) => {
        elapsed += ticker.deltaMS;
        const t = Math.min(elapsed / GROW_DURATION_MS, 1);

        // Grow up and back down using a sine wave to create a pulsating effect.
        this.figure.scale.set(
          GROW_ORIGINAL_SCALE +
            (GROW_FINISH_SCALE - GROW_ORIGINAL_SCALE) * Math.sin(t * Math.PI),
        );

        if (t >= 1) {
          getAnimator(app).remove(onTick);
          this.cameraDirty = true;
          this.figure.zIndex = 1;
          resolve();
        }
      };

      getAnimator(app).add(onTick);
    });
  }
}
