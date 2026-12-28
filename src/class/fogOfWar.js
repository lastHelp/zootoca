import { createFogCanvas } from "../helpers/patterns.js";
import { RegionOutline } from "./regionOutline.js";

// Fog of war over the tiles no lizard has ever seen (Figure.fogAmount, see
// Figure.reveal and VisionScenario): a dense veil with slowly drifting
// clouds that hides what's underneath. Tiles a lizard has seen but doesn't
// see any more aren't fogged - they get the disabled look instead
// (Figure.setDisabled).
//
// The fog over tiles no lizard has seen is one shape with smooth, rounded
// corners (a filled RegionOutline), so its edge is as round as the frames
// drawn round it. A tile that has just been seen fades out on its own, as a
// plain hexagon, until it's gone.
//
// Clearing the fog is a show (VisionScenario sets it off): puffs of fog are
// blown off a clearing tile, away from the lizard (burst()). They are tied
// to the tile and follow it, like everything else here, and are drawn with
// the fog (view), soft under its blur.
//
// Like RegionOutline, the fog follows each tile's current on-screen
// transform (camera pan, globe squash, a flip in progress), so update() has
// to run every frame after SceneCamera.update(). Only tiles SceneCamera
// currently renders get fog drawn over them.
const FOG_STYLE = {
  veilColor: 0x56657a,
  veilAlpha: 0.88,
  cloudColor: 0xdde4ee,
  cloudAlpha: 0.97,
};
// Field pixels per fog texture pixel - above 1 makes the clouds bigger.
const CLOUD_SCALE = 3;
// Field pixels per millisecond the clouds drift by.
const DRIFT_X = 0.006;
const DRIFT_Y = 0.002;

// Puffs of fog blown off a clearing tile. Sizes and speeds are in tile
// radii (per millisecond for speeds).
const PUFF_COUNT = 7;
const PUFF_COLOR = 0xe6edf6;
const PUFF_ALPHA = 0.6;
const PUFF_LIFE_MS = [1000, 1800];
const PUFF_SIZE = [0.22, 0.5];
const PUFF_GROWTH = [1, 2.2]; // times its size, by the end
const PUFF_SPEED = [0.0003, 0.0008];
const PUFF_SPREAD = 1.7; // radians, the cone they fly out in

const TAU = Math.PI * 2;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const between = ([low, high]) => low + Math.random() * (high - low);

export class FogOfWar {
  constructor(
    Container,
    Graphics,
    Matrix,
    Texture,
    sceneCamera,
    layout,
    cornerRadius,
  ) {
    this.view = new Container();
    // The tiles clearing off one by one, drawn over the shape.
    this.fadingTiles = new Graphics();
    this.puffs = [];
    this.sceneCamera = sceneCamera;
    this.fogTexture = Texture.from(createFogCanvas(FOG_STYLE));
    // Maps fog texture pixels to field coordinates; moved every frame to
    // make the clouds drift.
    this.cloudMatrix = new Matrix();
    // The tiles nobody has seen yet, as one rounded shape.
    this.shape = new RegionOutline(
      Graphics,
      sceneCamera,
      layout,
      null,
      cornerRadius,
      {
        // Fully fogged - a tile waiting its turn to clear (see Figure.reveal)
        // stays in the shape, and keeps its rounded corners, until it starts.
        membership: (fig) => fig.fogAmount >= 1,
        getFill: () => this.getFill(1),
      },
    );
    this.view.addChild(this.shape.view, this.fadingTiles);
    this.elapsed = 0;
    // Figure.getEdges() per tile radius - every tile of a size shares them.
    this.edgesByRadius = new Map();
  }

  getEdges(fig) {
    let edges = this.edgesByRadius.get(fig.radius);
    if (!edges) {
      edges = fig.getEdges();
      this.edgesByRadius.set(fig.radius, edges);
    }
    return edges;
  }

  // The tile's local -> parent transform, composed the way Pixi does it from
  // position/scale/skew/rotation: its position plus the matrix a, b, c, d.
  getTransform(fig) {
    const { position, scale, skew, rotation } = fig.figure;
    return {
      x: position.x,
      y: position.y,
      a: Math.cos(rotation + skew.y) * scale.x,
      b: Math.sin(rotation + skew.y) * scale.x,
      c: -Math.sin(rotation - skew.x) * scale.y,
      d: Math.cos(rotation - skew.x) * scale.y,
    };
  }

  // Throws puffs of fog off `fig` as it clears, away from `from` (the tile
  // the lizard that sees it is on), `delayMs` from now - when its fog starts
  // to clear.
  burst(fig, from, delayMs = 0) {
    const radius = fig.radius;
    const onLizard = !from || (fig.x === from.x && fig.y === from.y);
    const away = onLizard ? 0 : Math.atan2(fig.y - from.y, fig.x - from.x);
    for (let index = 0; index < PUFF_COUNT; index += 1) {
      const angle = onLizard
        ? Math.random() * TAU
        : away + (Math.random() - 0.5) * PUFF_SPREAD;
      const speed = between(PUFF_SPEED) * radius;
      this.puffs.push({
        fig,
        delayMs,
        age: 0,
        lifeMs: between(PUFF_LIFE_MS),
        // Where it starts on the tile, and where it's heading, in tile units.
        x: (Math.random() - 0.5) * radius * 1.1,
        y: (Math.random() - 0.5) * radius * 1.1,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: between(PUFF_SIZE) * radius,
        growth: between(PUFF_GROWTH),
      });
    }
  }

  // Draws the puffs, advancing them. Over a tile SceneCamera doesn't render
  // right now they're skipped - they carry on aging.
  updatePuffs(deltaMs, graphics) {
    this.puffs = this.puffs.filter((puff) => {
      puff.age += deltaMs;
      const flying = puff.age - puff.delayMs;
      if (flying < 0) return true;
      const t = flying / puff.lifeMs;
      if (t >= 1) return false;
      if (!puff.fig.figure.renderable) return true;
      const { x, y, a, b, c, d } = this.getTransform(puff.fig);
      // Eases out as it travels, and is in and out softly.
      const travel = easeOutCubic(t) * puff.lifeMs;
      const localX = puff.x + puff.vx * travel;
      const localY = puff.y + puff.vy * travel;
      const squash = Math.sqrt(Math.abs(a * d - b * c));
      const fade = Math.min(t * 8, 1) * Math.pow(1 - t, 1.4);
      graphics
        .circle(
          x + a * localX + c * localY,
          y + b * localX + d * localY,
          puff.size * (1 + (puff.growth - 1) * t) * squash,
        )
        .fill({ color: PUFF_COLOR, alpha: PUFF_ALPHA * fade });
      return true;
    });
  }

  getFill(alpha) {
    return {
      texture: this.fogTexture,
      textureSpace: "global",
      matrix: this.cloudMatrix,
      alpha,
    };
  }

  update(ticker) {
    this.elapsed += ticker.deltaMS;
    const visible = this.sceneCamera.visibleFigures ?? this.sceneCamera.figures;

    this.cloudMatrix
      .identity()
      .translate(this.elapsed * DRIFT_X, this.elapsed * DRIFT_Y)
      .scale(CLOUD_SCALE, CLOUD_SCALE);

    this.shape.update();

    const fog = this.fadingTiles;
    fog.clear();
    for (const fig of visible) {
      // Only the tiles clearing off - the rest is in the shape above.
      const amount = fig.fogAmount;
      if (amount >= 1 || amount <= 0) continue;
      const { x, y, a, b, c, d } = this.getTransform(fig);
      const points = [];
      for (const edge of this.getEdges(fig)) {
        points.push(
          x + a * edge.fromX + c * edge.fromY,
          y + b * edge.fromX + d * edge.fromY,
        );
      }
      fog.poly(points).fill(this.getFill(amount));
    }

    this.updatePuffs(ticker.deltaMS, fog);
  }
}
