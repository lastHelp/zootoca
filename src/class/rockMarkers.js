// How much of the tile's width (its radius, doubled) a stone lying on it
// fills.
const TILE_SHARE = 0.62;

// The crater a stone fell into, following the stone's own outline on the
// ground (see RockItem.getFootprint) - PIT_POINTS points round it - each
// part this many times as far out from its middle: the scorched earth, the
// rays thrown out of it, the raised rim, the dark pit; the near rim's mound
// reaches in to MOUND_IN over the stone's foot.
const PIT_POINTS = 28;
const PIT_RAYS = 11;
const SCORCH = 1.75;
const RIM = 1.4;
const PIT = 1.1;
const MOUND_IN = 0.3;
// How far the stone sits down into its crater, of the tile's radius.
const SUNK_DEPTH = 0.15;

// The convex hull of `points` ({ x, y }), round in order.
const convexHull = (points) => {
  const sorted = [...points].sort((p, q) => p.x - q.x || p.y - q.y);
  const cross = (o, a, b) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list) => {
    const out = [];
    list.forEach((point) => {
      while (
        out.length >= 2 &&
        cross(out[out.length - 2], out[out.length - 1], point) <= 0
      ) {
        out.pop();
      }
      out.push(point);
    });
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
};

// `polygon` (convex) sampled at `count` evenly turned rays out of its middle
// - starting straight right, turning toward +y (the tile's near side) - as
// [x, y] pairs.
const sampleRound = (polygon, count) => {
  const cx = polygon.reduce((sum, p) => sum + p.x, 0) / polygon.length;
  const cy = polygon.reduce((sum, p) => sum + p.y, 0) / polygon.length;
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let reach = 0;
    polygon.forEach((p, k) => {
      const q = polygon[(k + 1) % polygon.length];
      const ex = q.x - p.x;
      const ey = q.y - p.y;
      const denom = dx * ey - dy * ex;
      if (Math.abs(denom) < 1e-9) return;
      const t = ((p.x - cx) * ey - (p.y - cy) * ex) / denom;
      const u = ((p.x - cx) * dy - (p.y - cy) * dx) / denom;
      if (t > 0 && u >= -1e-9 && u <= 1 + 1e-9) reach = Math.max(reach, t);
    });
    return [cx + dx * reach, cy + dy * reach];
  });
};

// The feature stones lying on the map's tiles (see RockScenario): each one a
// RockItem's view, kept in a holder that follows its tile's current
// on-screen transform - the way FoodMarkers and RemainsMarkers do - so
// update() runs every frame after SceneCamera.update(), and a stone shows
// only on tiles in the lizard's view zone.
//
// The stones are drawn at the size of the panel's slot and shrunk to the
// tile here, so picking one up is only a matter of scaling it (see take).
export class RockMarkers {
  constructor(Container) {
    this.Container = Container;
    this.view = new Container();
    // Craters go under every stone.
    this.pitLayer = new Container();
    this.stoneLayer = new Container();
    // The crater's near rim goes over the stone's foot: it sits sunk in it.
    this.lipLayer = new Container();
    this.view.addChild(this.pitLayer, this.stoneLayer, this.lipLayer);
    // Each tile's stone, by Figure: { holder, view, size }.
    this.markers = new Map();
    // Each crater's, by Figure: { holder }. They stay once the stone is
    // taken.
    this.pits = new Map();
  }

  // A crater on `fig`, as if a stone had come down out of the sky into it
  // and dug it itself: `outline` is that stone's footprint - [x, y] pairs
  // round it, PIT_POINTS of them, in units of the tile's radius (see
  // pitOutline) - and the crater follows it. Kept, with it, once the stone's
  // taken (see take) - `open`: it's gone already.
  addPit(fig, outline, Graphics, open = false) {
    if (this.pits.has(fig)) return;
    let state =
      Math.round(outline.flat().reduce((sum, v) => sum + v * 997, 0)) >>> 0 ||
      1;
    const random = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 0x100000000;
    };
    const R = fig.radius;
    const count = outline.length;
    const cx = outline.reduce((sum, [x]) => sum + x, 0) / count;
    const cy = outline.reduce((sum, [, y]) => sum + y, 0) / count;
    // The outline's point `i`, `k` times as far out, give or take `jitter`.
    const at = (i, k, jitter = 0) => {
      const [x, y] = outline[i];
      const j = k * (1 + (random() - 0.5) * 2 * jitter);
      return [(cx + (x - cx) * j) * R, (cy + (y - cy) * j) * R];
    };
    const ring = (k, jitter = 0.05) =>
      outline.flatMap((_, i) => at(i, k, jitter));
    const g = new Graphics();
    // Scorched earth round it, and the rays of earth thrown out of it.
    g.poly(ring(SCORCH, 0.1)).fill({ color: 0x2b1e14, alpha: 0.28 });
    for (let ray = 0; ray < PIT_RAYS; ray += 1) {
      const i = Math.floor(((ray + random() * 0.6) / PIT_RAYS) * count) % count;
      const [x0, y0] = at(i, RIM * 0.95);
      const [x1, y1] = at(i, SCORCH + random() * 0.5);
      g.moveTo(x0, y0)
        .lineTo(x1, y1)
        .stroke({
          width: R * (0.025 + random() * 0.03),
          color: 0x3a2b1e,
          alpha: 0.45,
          cap: "round",
        });
    }
    // The raised rim, lit on its upper left, then the pit sunk in it - the
    // stone's own shape, a little bigger.
    g.poly(ring(RIM)).fill(0x7a6247);
    g.poly(
      ring(RIM * 0.94).map((v, i) => v + (i % 2 ? R * 0.015 : -R * 0.015)),
    ).fill(0xb59a73);
    g.poly(ring(PIT, 0.03)).fill(0x3a2b1e);
    g.poly(
      ring(PIT * 0.85, 0.03).map((v, i) => v + (i % 2 ? R * 0.03 : R * 0.02)),
    ).fill({ color: 0x1e140c, alpha: 0.7 });
    // The near half of the rim - the points on the tile's near side - a
    // mound of earth heaped up in front of the stone and over its foot, its
    // inner edge ragged, clods on it.
    const near = outline
      .map((_, i) => i)
      .filter((i) => {
        const angle = (i / count) * Math.PI * 2;
        return angle > Math.PI * 0.06 && angle < Math.PI * 0.94;
      });
    const lip = new Graphics();
    const lipSeed = state;
    // The mound reaching in to `inner` - over the stone's foot while it's
    // there (MOUND_IN), just the rim once it's gone (PIT).
    const drawLip = (inner) => {
      state = lipSeed;
      lip.clear();
      const band = (outer, to, ragged = 0) => [
        ...near.flatMap((i) => at(i, outer, 0.03)),
        ...[...near].reverse().flatMap((i) => {
          const [x, y] = at(i, to);
          return [x, y - R * ragged * random()];
        }),
      ];
      lip.poly(band(RIM * 1.03, inner, 0.05)).fill(0x8a7050);
      lip.poly(band(RIM * 0.97, inner * 1.12)).fill(0xb59a73);
      lip
        .poly(band(inner * 1.12, inner))
        .fill({ color: 0x3a2b1e, alpha: 0.55 });
      for (let clod = 0; clod < 9; clod += 1) {
        const i = near[Math.floor(random() * near.length)];
        const [x, y] = at(i, inner + random() * (RIM - inner));
        lip
          .circle(x, y, R * (0.012 + random() * 0.025))
          .fill({ color: random() < 0.5 ? 0x6b5339 : 0xc9ae85 });
      }
    };
    drawLip(open ? PIT : MOUND_IN);
    const holder = new this.Container();
    holder.eventMode = "none";
    holder.addChild(g);
    this.pitLayer.addChild(holder);
    const lipHolder = new this.Container();
    lipHolder.eventMode = "none";
    lipHolder.addChild(lip);
    this.lipLayer.addChild(lipHolder);
    this.pits.set(fig, {
      holder,
      lip: lipHolder,
      outline,
      open: () => drawLip(PIT),
    });
  }

  // The crater outline for a stone of `size` (see add) lying on `fig`, out
  // of its `footprint` (RockItem.getFootprint - in its body's own pixels,
  // round its middle): where that comes to on the tile, sunk as it is, in
  // units of the tile's radius.
  pitOutline(fig, footprint, size) {
    const fit = (fig.radius * 2 * TILE_SHARE) / size;
    const sunk = this.sunkFor(fig, size);
    const onTile = convexHull(footprint).map(({ x, y }) => ({
      x: (x * fit) / fig.radius,
      y: ((y + sunk) * fit) / fig.radius,
    }));
    return sampleRound(onTile, PIT_POINTS);
  }

  sunkFor(fig, size) {
    return (fig.radius * SUNK_DEPTH) / ((fig.radius * 2 * TILE_SHARE) / size);
  }

  hasPit(fig) {
    return this.pits.has(fig);
  }

  has(fig) {
    return this.markers.has(fig);
  }

  // `view` (a RockItem's, `size` square) lies on `fig`. Not clickable there.
  add(fig, view, size) {
    this.take(fig);
    const holder = new this.Container();
    holder.eventMode = "none";
    holder.addChild(view);
    view.eventMode = "none";
    this.sunk = this.sunkFor(fig, size);
    view.position.set(-size / 2, -size / 2 + this.sunk);
    this.stoneLayer.addChild(holder);
    this.markers.set(fig, { holder, view, size });
  }

  // The stone off `fig`, view and all, for whoever picks it up - or null.
  take(fig) {
    const marker = this.markers.get(fig);
    if (!marker) return null;
    marker.holder.removeChild(marker.view);
    marker.holder.destroy();
    this.markers.delete(fig);
    // Nothing in the crater now to heap the earth against.
    this.pits.get(fig)?.open();
    return marker.view;
  }

  // How big the stone looks on `fig` right now, on screen, as a multiple of
  // its own size - and where its middle is (global).
  getLook(fig) {
    const { holder } = this.markers.get(fig);
    const { a, b } = holder.worldTransform;
    return {
      scale: Math.hypot(a, b),
      center: holder.toGlobal({ x: 0, y: this.sunk }),
    };
  }

  fit(fig) {
    return (fig.radius * 2 * TILE_SHARE) / this.markers.get(fig).size;
  }

  clear() {
    [...this.markers.keys()].forEach((fig) => this.take(fig)?.destroy());
    this.pits.forEach(({ holder, lip }) => {
      holder.destroy({ children: true });
      lip.destroy({ children: true });
    });
    this.pits.clear();
  }

  update() {
    this.pits.forEach(({ holder, lip }, fig) => {
      const tile = fig.figure;
      const alpha = fig.activeAmount * (1 - fig.disabledAmount);
      [holder, lip].forEach((part) => {
        part.alpha = alpha;
        part.visible = tile.renderable && alpha > 0;
        if (!part.visible) return;
        part.position.copyFrom(tile.position);
        part.scale.copyFrom(tile.scale);
        part.skew.copyFrom(tile.skew);
      });
    });
    this.markers.forEach(({ holder }, fig) => {
      const tile = fig.figure;
      const alpha = fig.activeAmount * (1 - fig.disabledAmount);
      holder.alpha = alpha;
      holder.visible = tile.renderable && alpha > 0;
      if (!holder.visible) return;
      const fit = this.fit(fig);
      holder.position.copyFrom(tile.position);
      holder.scale.set(tile.scale.x * fit, tile.scale.y * fit);
      holder.skew.copyFrom(tile.skew);
    });
  }
}
