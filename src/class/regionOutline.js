// Outlines a group of tiles as one shape: only the sides between a tile in
// the group and one outside it are drawn, so the group reads as a single
// region rather than a honeycomb of separately outlined cells.
//
// The sides are chained into continuous loops and every corner is rounded
// off (see cornerRadius), so the outline reads as one smooth curve that
// keeps its shape while the field bends and scrolls under it.
//
// The region can also be filled as that same rounded shape (getFill), with
// its holes cut out - e.g. the fog of war, whose edge is then as smooth as
// a frame drawn round it.
//
// The outline follows each tile's current on-screen transform (camera pan,
// globe squash, a flip in progress), so update() has to run every frame
// after SceneCamera.update() - main.js registers it on the ticker the same
// way. Only tiles SceneCamera currently renders count; a side whose
// neighbor is culled lies off screen anyway - it still closes the shape for
// filling, but is never stroked.
export class RegionOutline {
  // cornerRadius: how far from each corner (in px) the line starts curving;
  // capped at half the side so neighboring corners never overlap. 0 keeps
  // the corners sharp.
  // style: Pixi stroke style, or null to only fill.
  // options.membership: (tile) => boolean - the region is decided per tile
  //   every frame, instead of by setTiles().
  // options.getFill: () => Pixi fill style (or null) - also fills the
  //   region itself every frame.
  // options.sharpOutsideCorners: leave the corners that point out of the
  //   region unrounded, so the line runs right along the tiles' tips and
  //   none of them pokes out past it (a frame between tiles that look
  //   different, see FieldScene).
  constructor(
    Graphics,
    sceneCamera,
    layout,
    style,
    cornerRadius = 0,
    options = {},
  ) {
    this.view = new Graphics();
    this.sceneCamera = sceneCamera;
    // colSpacing/rowSpacing from Figure.getGridLayout() - tile centers sit
    // on a lattice of half a column by one row, which is what cellKey()
    // snaps to.
    this.halfColSpacing = layout.colSpacing / 2;
    this.rowSpacing = layout.rowSpacing;
    this.style = style;
    this.cornerRadius = cornerRadius;
    this.membership = options.membership ?? null;
    this.getFill = options.getFill ?? null;
    this.sharpOutsideCorners = options.sharpOutsideCorners ?? false;
    this.tiles = new Set();
    // Tiles that aren't part of the region's own tiles but count as inside
    // it, so no line is drawn between them and it - e.g. the selected
    // lizard's own tile in the middle of the tiles it can move to. Their
    // sides facing anything else (the sea next to a lizard on the shore) are
    // still outlined, like any side of the region.
    this.filler = new Set();
    // Figure.getEdges() per tile radius - every tile of a size shares them.
    this.edgesByRadius = new Map();
  }

  setTiles(tiles, filler = []) {
    this.tiles = new Set(tiles);
    this.filler = new Set(filler);
    if (this.tiles.size === 0) this.view.clear();
  }

  cellKey(x, y) {
    return `${Math.round(x / this.halfColSpacing)}:${Math.round(y / this.rowSpacing)}`;
  }

  getEdges(fig) {
    let edges = this.edgesByRadius.get(fig.radius);
    if (!edges) {
      edges = fig.getEdges();
      this.edgesByRadius.set(fig.radius, edges);
    }
    return edges;
  }

  // Identity of a tile corner, from its undistorted position: the same
  // corner reached from two neighboring tiles gives the same key even though
  // each tile's globe squash puts it at a slightly different screen spot.
  // Corners sit on a lattice, so rounding to a tenth of a radius is safe.
  vertexKey(x, y, radius) {
    const step = radius / 10;
    return Math.round(x / step) * 100003 + Math.round(y / step);
  }

  isInside(fig) {
    return this.tiles.has(fig) || this.filler.has(fig);
  }

  // The region's boundary sides as { from, to, x0, y0, x1, y1, virtual }:
  // corner keys plus the on-screen end points, for every side between a
  // tile of the region and a tile outside it. `virtual` marks a side facing
  // a tile that isn't rendered - off screen, there only so the shape stays
  // closed.
  collectSides(visible) {
    const byCell = new Map();
    for (const fig of visible) byCell.set(this.cellKey(fig.x, fig.y), fig);

    const sides = [];
    for (const fig of visible) {
      if (!this.isInside(fig)) continue;
      // The tile's local -> parent transform, composed the way Pixi does it
      // from position/scale/skew/rotation.
      const { position, scale, skew, rotation } = fig.figure;
      const a = Math.cos(rotation + skew.y) * scale.x;
      const b = Math.sin(rotation + skew.y) * scale.x;
      const c = -Math.sin(rotation - skew.x) * scale.y;
      const d = Math.cos(rotation - skew.x) * scale.y;
      for (const edge of this.getEdges(fig)) {
        const neighbor = byCell.get(
          this.cellKey(fig.x + edge.neighborX, fig.y + edge.neighborY),
        );
        if (neighbor && this.isInside(neighbor)) continue;
        sides.push({
          from: this.vertexKey(
            fig.x + edge.fromX,
            fig.y + edge.fromY,
            fig.radius,
          ),
          to: this.vertexKey(fig.x + edge.toX, fig.y + edge.toY, fig.radius),
          x0: position.x + a * edge.fromX + c * edge.fromY,
          y0: position.y + b * edge.fromX + d * edge.fromY,
          x1: position.x + a * edge.toX + c * edge.toY,
          y1: position.y + b * edge.toX + d * edge.toY,
          virtual: !neighbor,
          used: false,
        });
      }
    }
    return sides;
  }

  // Every tile walks its sides in the same direction, so the sides of the
  // region's boundary join head to tail: each one ends where the next
  // begins. Returns the chains as { sides, closed }: a chain that comes back
  // to its start is closed (they all are, virtual sides included, apart from
  // odd pinch points).
  buildChains(sides) {
    const outgoing = new Map();
    const hasIncoming = new Set();
    for (const side of sides) {
      const list = outgoing.get(side.from);
      if (list) list.push(side);
      else outgoing.set(side.from, [side]);
      hasIncoming.add(side.to);
    }

    const follow = (first) => {
      const chain = [first];
      first.used = true;
      let current = first;
      for (;;) {
        const next = outgoing.get(current.to)?.find((side) => !side.used);
        if (!next) break;
        next.used = true;
        chain.push(next);
        current = next;
      }
      return chain;
    };

    // Open chains first, from their real start - starting one in the middle
    // would split it in two and leave a sharp end where they meet.
    const chains = [];
    for (const side of sides) {
      if (!side.used && !hasIncoming.has(side.from)) chains.push(follow(side));
    }
    for (const side of sides) {
      if (!side.used) chains.push(follow(side));
    }
    return chains.map((chain) => ({
      sides: chain,
      closed: chain[chain.length - 1].to === chain[0].from,
    }));
  }

  // The parts of a chain that are drawn as lines: its real sides, in runs
  // that break wherever a virtual side was.
  strokeRuns({ sides, closed }) {
    if (!sides.some((side) => side.virtual)) return [{ sides, closed }];
    let list = sides;
    if (closed) {
      // Start right at a virtual side, so no run wraps around the end.
      const first = sides.findIndex((side) => side.virtual);
      list = [...sides.slice(first), ...sides.slice(0, first)];
    }
    const runs = [];
    let run = [];
    for (const side of list) {
      if (side.virtual) {
        if (run.length > 0) runs.push({ sides: run, closed: false });
        run = [];
      } else {
        run.push(side);
      }
    }
    if (run.length > 0) runs.push({ sides: run, closed: false });
    return runs;
  }

  // The corner points of a run of sides, for traceRounded(). `sharp` marks
  // a corner touching a virtual side - off screen, so it stays unrounded and
  // the shape reaches right out to the edge of what's rendered.
  chainPoints({ sides, closed }) {
    // A corner joins two sides; each tile's own squash puts it at a
    // slightly different spot, so take the middle.
    const corner = (before, after) => ({
      x: (before.x1 + after.x0) / 2,
      y: (before.y1 + after.y0) / 2,
      sharp: before.virtual || after.virtual,
    });
    const points = [];
    if (!closed) points.push({ x: sides[0].x0, y: sides[0].y0, sharp: true });
    sides.forEach((side, index) => {
      const before = index === 0 ? sides[sides.length - 1] : sides[index - 1];
      if (index > 0 || closed) points.push(corner(before, side));
    });
    if (!closed) {
      const last = sides[sides.length - 1];
      points.push({ x: last.x1, y: last.y1, sharp: true });
    }
    return { points, closed };
  }

  // Traces the chain with each inner corner replaced by a quadratic curve
  // that has the corner itself as its control point - it starts and ends
  // `radius` away from the corner along its two sides.
  traceRounded(outline, { points, closed }) {
    const count = points.length;
    const cut = (index) => {
      const point = points[index];
      const before = points[(index - 1 + count) % count];
      const after = points[(index + 1) % count];
      const inLength = Math.hypot(before.x - point.x, before.y - point.y);
      const outLength = Math.hypot(after.x - point.x, after.y - point.y);
      // Every loop is walked with the region on the same side, so a corner
      // that turns that way points out of it.
      const pointsOut =
        (point.x - before.x) * (after.y - point.y) -
          (point.y - before.y) * (after.x - point.x) >
        0;
      const radius =
        point.sharp || (this.sharpOutsideCorners && pointsOut)
          ? 0
          : this.cornerRadius;
      const inRadius = Math.min(radius, inLength / 2);
      const outRadius = Math.min(radius, outLength / 2);
      return {
        point,
        start: inLength
          ? {
              x: point.x + ((before.x - point.x) * inRadius) / inLength,
              y: point.y + ((before.y - point.y) * inRadius) / inLength,
            }
          : point,
        end: outLength
          ? {
              x: point.x + ((after.x - point.x) * outRadius) / outLength,
              y: point.y + ((after.y - point.y) * outRadius) / outLength,
            }
          : point,
      };
    };
    const curveThrough = ({ point, start, end }) => {
      outline.lineTo(start.x, start.y);
      outline.quadraticCurveTo(point.x, point.y, end.x, end.y);
    };

    if (closed) {
      const first = cut(0);
      outline.moveTo(first.end.x, first.end.y);
      for (let index = 1; index < count; index += 1) curveThrough(cut(index));
      curveThrough(first);
      outline.closePath();
      return;
    }
    outline.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < count - 1; index += 1) {
      curveThrough(cut(index));
    }
    outline.lineTo(points[count - 1].x, points[count - 1].y);
  }

  // Fills the region's closed loops. Outer loops go clockwise on screen and
  // holes (tiles inside the region that aren't part of it) counter-clockwise,
  // which is what tells them apart; each hole is cut out of the smallest
  // outer loop that contains it.
  fillLoops(outline, chains, fill) {
    const area = (points) => {
      let sum = 0;
      points.forEach((point, index) => {
        const next = points[(index + 1) % points.length];
        sum += point.x * next.y - next.x * point.y;
      });
      return sum / 2;
    };
    const contains = (points, { x, y }) => {
      let inside = false;
      points.forEach((point, index) => {
        const other = points[(index + points.length - 1) % points.length];
        if (
          point.y > y !== other.y > y &&
          x <
            ((other.x - point.x) * (y - point.y)) / (other.y - point.y) +
              point.x
        ) {
          inside = !inside;
        }
      });
      return inside;
    };

    const loops = chains
      .filter((chain) => chain.closed)
      .map((chain) => {
        const shape = this.chainPoints(chain);
        return { shape, area: area(shape.points), holes: [] };
      });
    const outers = loops
      .filter((loop) => loop.area > 0)
      .sort((first, second) => first.area - second.area);
    for (const hole of loops.filter((loop) => loop.area < 0)) {
      const owner = outers.find((outer) =>
        contains(outer.shape.points, hole.shape.points[0]),
      );
      if (owner) owner.holes.push(hole);
    }
    for (const outer of outers) {
      this.traceRounded(outline, outer.shape);
      outline.fill(fill);
      for (const hole of outer.holes) {
        this.traceRounded(outline, hole.shape);
        outline.cut();
      }
    }
  }

  update() {
    const visible = this.sceneCamera.visibleFigures ?? this.sceneCamera.figures;
    if (this.membership) {
      this.tiles = new Set(visible.filter(this.membership));
    } else if (this.tiles.size === 0) {
      return;
    }

    const outline = this.view;
    outline.clear();
    if (this.tiles.size === 0 && this.filler.size === 0) return;
    const chains = this.buildChains(this.collectSides(visible));

    const fill = this.getFill?.();
    if (fill) this.fillLoops(outline, chains, fill);

    if (!this.style) return;
    for (const chain of chains) {
      for (const run of this.strokeRuns(chain)) {
        this.traceRounded(outline, this.chainPoints(run));
      }
    }
    outline.stroke(this.style);
  }
}
