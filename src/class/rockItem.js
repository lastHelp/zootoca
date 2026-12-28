import { createRandom } from "../helpers/random.js";
import {
  STONE_COLOR,
  createCarving,
  drawSpeck,
  getStoneShades,
  getStoneTone,
  rollScratch,
  rollSpeck,
  scratchPath,
  strokeScratch,
} from "../helpers/stone.js";
import { mixColors } from "../helpers/color.js";

// Default look and feel of a RockItem - anything passed to the
// constructor's `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  size: 80, // the square slot it sits in - the rock fills it, hovered too
  // The stone it's cut from - the tokens' own by default (see TokenSlot).
  color: STONE_COLOR,
  seed: null, // its shape, grain and where the icons are; random by default
  ticker: null, // app.ticker - drives every animation
  // A container above everything (and not clipped by the panel) for the
  // break's flash, flying pieces and dust. Without one they're drawn in the
  // rock's own slot and cut off at its edge.
  effects: null,
  // { width, height } of the screen - the pieces stay on it when they fly.
  bounds: null,
  hoverScale: 1.12,
  // Turning speed while hovered, in radians per second.
  spinSpeed: 0.15,
  holdDurationMs: 3500,
  // Called every frame while the rock is held down, with how far along the
  // hold is (0..1) and the pointer's global position - and once with
  // (0, null) when a hold is let go of before it's done.
  onHoldProgress: () => {},
  // Called once a hold has lasted holdDurationMs.
  onHoldComplete: () => {},
};

// The rock is seen a little from above - its top tilted toward the viewer
// by this much.
const PITCH = 0.3;
// Light falls from the upper left and a little from the front - the same
// side as on the tokens' stone (see helpers/stone.js). Screen axes: x right,
// y down, z toward the viewer.
const LIGHT = normalize({ x: -0.7, y: -0.6, z: 0.4 });
// Flat cartoon stone: every facet takes one of three shades of the stone
// (see getStoneShades) by how squarely it faces the light (above LIT, above
// SHADED, or neither), and some carry a sliver of a lighter one - a
// chipped, light-catching edge. Within TONE_BLEND either side of a
// threshold the two shades are mixed, so a facet turning through it while
// the rock spins shades over gradually instead of flicking from one to the
// next.
const LIT = 0.72;
const SHADED = 0.3;
const TONE_BLEND = 0.12;
const CHIP_CHANCE = 0.3;
// Each icon's size, as a part of the rock's radius, and how far apart (in
// radians, round the rock's middle) any two of them are at least.
const ICON_SCALE = 0.3;
const ICON_SPACING = 0.8;
// Grain and scratches over the whole rock (see helpers/stone.js) - set into
// its facets, so they turn with it.
const SPECKS = 60;
const SCRATCHES = 14;
// How deep the icons are cut in - the carving's lip and wall, as a part of
// the icon's radius (a token's is 0.035).
const ICON_DEPTH = 0.1;
// Bumps pushed into / pulled out of a sphere to make it a rock.
const BUMPS = 7;
// Where the rock sits flat on the ground, below its middle (rock units).
const FLOOR = -0.38;
// Its outline on the ground, near to far, seen from above (see
// getFootprint) - a little squashed, as the tiles are.
const FOOTPRINT_SQUASH = 0.85;

// Cracks opening across the rock while it's held (see buildCracks): this
// many, each this many segments long, glowing like the power inside.
const CRACKS = 9;
const CRACK_STEPS = 7;
const GOLD = 0xffcf5a;
const GOLD_LIGHT = 0xfff0b8;

// The break: a flash and a shockwave, the pieces bursting out over the first
// BURST_END of BREAK_DURATION_MS and then hovering, glowing brighter and
// brighter (see break()), then flashing out (see vanish()).
const BREAK_DURATION_MS = 1150;
const BURST_END = 0.5;
const FLASH_MS = 420;
const VANISH_DURATION_MS = 480;
// The pieces fan out between these angles (radians, 0 = to the right, down
// is positive) - the rock sits at the screen's edge, so mostly rightward -
// away from the screen's near edge: mirrored when the rock is in its lower
// half (see break()).
const FAN_FROM = -0.5;
const FAN_TO = 1.3;
// Particles (dust, sparks, chips of stone) alive at once, at most, and how
// hard the chips fall (units per ms squared).
const MAX_PARTICLES = 260;
const GRAVITY = 0.0011;

function normalize({ x, y, z }) {
  const length = Math.hypot(x, y, z) || 1;
  return { x: x / length, y: y / length, z: z / length };
}

const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const clamp01 = (value) => Math.min(1, Math.max(0, value));
const smoothstep = (from, to, value) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

// A sphere of 80 triangles: an icosahedron with every face split in four.
// Vertices are unit vectors; faces index into them.
function createIcosphere() {
  const t = (1 + Math.sqrt(5)) / 2;
  // prettier-ignore
  const vertices = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map(([x, y, z]) => normalize({ x, y, z }));
  // prettier-ignore
  const faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];

  const midpoints = new Map();
  const midpoint = (a, b) => {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (!midpoints.has(key)) {
      const va = vertices[a];
      const vb = vertices[b];
      vertices.push(
        normalize({ x: va.x + vb.x, y: va.y + vb.y, z: va.z + vb.z }),
      );
      midpoints.set(key, vertices.length - 1);
    }
    return midpoints.get(key);
  };
  const split = faces.flatMap(([a, b, c]) => {
    const ab = midpoint(a, b);
    const bc = midpoint(b, c);
    const ca = midpoint(c, a);
    return [
      [a, ab, ca],
      [b, bc, ab],
      [c, ca, bc],
      [ab, bc, ca],
    ];
  });
  return { vertices, faces: split };
}

// A big, unhewn lump of stone in a panel slot, drawn as a real 3D mesh in
// a flat cartoon look: a boulder flat on the ground with one peak off to
// a side, its facets in three grays by the light, some with a light chip.
// A feature icon is chiselled into it for each of `drawIcons`
// (drawIcon(graphics, radius, color), as on the tokens), each on a facet of
// its own. The shape, the peak and where the icons are come from `seed` -
// a new rock every time by default.
//
// Hovered, it grows a little and slowly turns, the icons sweeping round
// with it. Held down, it reports the hold's progress and shakes harder
// and harder while glowing cracks creep over it and dust and sparks fall
// off; let go early and the cracks heal. After holdDurationMs it calls
// onHoldComplete - see break(). Its `view` is what goes into a Panel.
export class RockItem {
  constructor(Container, Graphics, Matrix, drawIcons, options = {}) {
    this.Container = Container;
    this.Graphics = Graphics;
    this.Matrix = Matrix;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const seed = this.options.seed ?? Math.floor(Math.random() * 0x100000000);
    this.random = createRandom(seed);
    // Shades of the same kind of stone as the tokens', toned the same way.
    this.shades = getStoneShades(getStoneTone(this.options.color, this.random));

    const { size, hoverScale } = this.options;
    // As big as fits the slot once hovered.
    this.radius = size / 2 / (hoverScale * 1.02);
    this.yaw = 0;
    this.scale = 1;
    this.isHovered = false;
    this.hold = null; // { elapsed, pointer } while held down
    this.isBroken = false;
    this.isDestroyed = false;
    // How cracked the rock looks (0..1): follows the hold, and heals again
    // once it's let go of.
    this.charge = 0;
    this.time = 0;
    this.particles = [];
    this.hasDrawnParticles = false;
    this.dustDebt = 0;
    this.sparkDebt = 0;
    // Whether the break's fan points up (the rock is in the screen's lower
    // half) instead of down.
    this.fansUp = false;

    this.buildMesh();
    this.buildMarks();
    this.buildCracks();
    this.icons = this.buildIcons(drawIcons);
    this.yaw = this.findStartYaw();

    this.view = new Container();
    this.view.eventMode = "static";
    this.view.cursor = "pointer";
    // A circle round the rock - what's under the pointer shouldn't depend
    // on it shaking or growing.
    const center = size / 2;
    this.view.hitArea = {
      contains: (x, y) =>
        Math.hypot(x - center, y - center) <= this.radius * this.scale,
    };
    this.body = new Container();
    this.body.position.set(center);
    this.shadow = new Graphics();
    this.mesh = new Graphics();
    this.crackLayer = new Graphics();
    this.iconLayer = new Container();
    this.iconLayer.sortableChildren = true;
    this.icons.forEach(({ holder }) => this.iconLayer.addChild(holder));
    this.body.addChild(this.shadow, this.mesh, this.crackLayer, this.iconLayer);
    this.view.addChild(this.body);
    this.drawShadow();

    // Everything the break throws about: the flash and the pieces behind,
    // the particles on top.
    this.fx = new Container();
    this.fx.eventMode = "none";
    this.fxBack = new Container();
    this.particleLayer = new Graphics();
    this.fx.addChild(this.fxBack, this.particleLayer);
    (this.options.effects ?? this.view).addChild(this.fx);

    this.listenForPointer();
    this.draw();
    this.onTick = (ticker) => this.update(ticker.deltaMS);
    this.options.ticker?.add(this.onTick);
  }

  // The rock's vertices (in its own space: x right, y up, z to the front)
  // and its faces, each turned outward, some with a chip.
  buildMesh() {
    const { random } = this;
    const { vertices, faces } = createIcosphere();
    this.bumps = Array.from({ length: BUMPS }, () => ({
      direction: normalize({
        x: random() * 2 - 1,
        y: random() * 2 - 1,
        z: random() * 2 - 1,
      }),
      strength: (random() * 2 - 1) * 0.22,
    }));
    // One peak, high up and off to some side, pulled out to a point.
    const peakAzimuth = random() * Math.PI * 2;
    const peakElevation = 0.75 + random() * 0.4;
    this.peak = {
      direction: {
        x: Math.cos(peakElevation) * Math.sin(peakAzimuth),
        y: Math.sin(peakElevation),
        z: Math.cos(peakElevation) * Math.cos(peakAzimuth),
      },
      strength: 0.6 + random() * 0.5,
    };
    // Wider than tall, like a boulder lying on its side.
    this.stretch = {
      x: 1.05 + random() * 0.2,
      y: 0.65 + random() * 0.15,
      z: 0.9 + random() * 0.15,
    };

    const points = vertices.map((direction) => this.surfacePoint(direction));
    const furthest = Math.max(...points.map((p) => Math.hypot(p.x, p.y, p.z)));
    this.unit = this.radius / furthest;
    this.vertices = points.map(({ x, y, z }) => ({
      x: x * this.unit,
      y: y * this.unit,
      z: z * this.unit,
    }));

    this.faces = faces.map((indices) => {
      const [a, b, c] = indices.map((index) => this.vertices[index]);
      const centroid = {
        x: (a.x + b.x + c.x) / 3,
        y: (a.y + b.y + c.y) / 3,
        z: (a.z + b.z + c.z) / 3,
      };
      let normal = normalize(
        cross(
          { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z },
          { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z },
        ),
      );
      // The icosphere's winding isn't guaranteed to point out.
      if (dot(normal, centroid) < 0) {
        normal = { x: -normal.x, y: -normal.y, z: -normal.z };
        indices.reverse();
      }
      return {
        indices,
        centroid,
        normal,
        // A thin wedge out of one corner, along one of its edges.
        chip:
          random() < CHIP_CHANCE
            ? {
                corner: Math.floor(random() * 3),
                length: 0.55 + random() * 0.3,
                width: 0.12 + random() * 0.15,
              }
            : null,
        part: 0, // which piece it breaks off with - see buildIcons
      };
    });
  }

  // Specks and scratches, each on one facet at a spot given in that
  // facet's own corners' terms (u, v - how far toward its 2nd and 3rd
  // corner), so they stay put on it whichever way the rock turns. Facets
  // get them by size.
  buildMarks() {
    const { random } = this;
    const areas = this.faces.map(({ indices }) => {
      const [a, b, c] = indices.map((index) => this.vertices[index]);
      const edge1 = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
      const edge2 = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z };
      const { x, y, z } = cross(edge1, edge2);
      return Math.hypot(x, y, z) / 2;
    });
    const total = areas.reduce((sum, area) => sum + area, 0);
    const pickFace = () => {
      let roll = random() * total;
      return this.faces.find((_, index) => (roll -= areas[index]) <= 0);
    };
    // A random spot inside a facet, off its very edges.
    const spot = () => {
      let u = random();
      let v = random();
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      return [0.1 + u * 0.8, 0.1 + v * 0.8];
    };
    this.faces.forEach((face) => {
      face.specks = [];
      face.scratches = [];
    });
    for (let index = 0; index < SPECKS; index += 1) {
      pickFace().specks.push({ at: spot(), speck: rollSpeck(random) });
    }
    // Long enough to read as a scratch: most of the way across its facet.
    const farApart = ([u1, v1], [u2, v2]) => Math.hypot(u1 - u2, v1 - v2) > 0.5;
    for (let index = 0; index < SCRATCHES; index += 1) {
      const from = spot();
      let to = spot();
      for (let tries = 0; tries < 10 && !farApart(from, to); tries += 1) {
        to = spot();
      }
      pickFace().scratches.push({ from, to, scratch: rollScratch(random) });
    }
  }

  // The cracks that open while the rock is held: each a wandering line over
  // the surface from a point somewhere above the ground, as `points` - the
  // direction from the rock's middle and the spot on its surface - plus the
  // charge it starts to show at, so they open one after another.
  buildCracks() {
    const { random } = this;
    this.crackNetwork = Array.from({ length: CRACKS }, (_, index) => {
      let direction = normalize({
        x: random() * 2 - 1,
        y: random() * 1.2 - 0.1,
        z: random() * 2 - 1,
      });
      let heading = random() * Math.PI * 2;
      const points = [];
      for (let step = 0; step <= CRACK_STEPS; step += 1) {
        const surface = this.surfacePoint(direction);
        points.push({
          direction,
          anchor: {
            x: surface.x * this.unit,
            y: surface.y * this.unit,
            z: surface.z * this.unit,
          },
        });
        // On along the surface, turning a little each step.
        const up =
          Math.abs(direction.y) > 0.9
            ? { x: 1, y: 0, z: 0 }
            : { x: 0, y: 1, z: 0 };
        const east = normalize(cross(up, direction));
        const north = cross(direction, east);
        heading += (random() - 0.5) * 1.1;
        const stride = 0.16 + random() * 0.08;
        direction = normalize({
          x:
            direction.x +
            (east.x * Math.cos(heading) + north.x * Math.sin(heading)) * stride,
          y:
            direction.y +
            (east.y * Math.cos(heading) + north.y * Math.sin(heading)) * stride,
          z:
            direction.z +
            (east.z * Math.cos(heading) + north.z * Math.sin(heading)) * stride,
        });
      }
      return { points, start: (index / CRACKS) * 0.6 };
    });
  }

  // The rock's outline on the ground, as seen from straight above - how far
  // it reaches all round, turned the way it's drawn now, its near side
  // (toward the viewer) down - round a spot halfway down to where it sits,
  // in its body's own coordinates: { x, y } for every vertex (see
  // RockMarkers.pitOutline).
  getFootprint() {
    const floor = this.project({ x: 0, y: FLOOR * this.unit, z: 0 });
    const cosYaw = Math.cos(this.yaw);
    const sinYaw = Math.sin(this.yaw);
    return this.vertices.map(({ x, z }) => ({
      x: x * cosYaw + z * sinYaw,
      y: floor.y * 0.5 + (-x * sinYaw + z * cosYaw) * FOOTPRINT_SQUASH,
    }));
  }

  // A soft dark ellipse under the rock, where it sits on the ground.
  drawShadow() {
    const floor = this.project({ x: 0, y: FLOOR * this.unit, z: 0 });
    this.shadow
      .ellipse(0, floor.y, this.radius * 0.98, this.radius * 0.26)
      .fill({ color: 0x000000, alpha: 0.18 })
      .ellipse(0, floor.y, this.radius * 0.72, this.radius * 0.18)
      .fill({ color: 0x000000, alpha: 0.2 });
  }

  // Where the rock's surface is in `direction` (a unit vector), before
  // scaling it to the slot: a sphere with bumps pushed in and out of it
  // and its peak pulled out, stretched into a boulder and cut flat
  // underneath.
  surfacePoint(direction) {
    const lumps = this.bumps.reduce((sum, { direction: bump, strength }) => {
      const along = dot(direction, bump);
      return sum + (along > 0 ? strength * along * along * along : 0);
    }, 1);
    // The peak goes on after the squashing, so it keeps its full height.
    const toPeak = Math.max(0, dot(direction, this.peak.direction));
    const peak = this.peak.strength * Math.pow(toPeak, 4);
    return {
      x: direction.x * (lumps * this.stretch.x + peak),
      y: Math.max(FLOOR, direction.y * (lumps * this.stretch.y + peak)),
      z: direction.z * (lumps * this.stretch.z + peak),
    };
  }

  // One chiselled icon per drawIcon, each on a facet of its own somewhere
  // random above the ground - no two closer than ICON_SPACING. Every face
  // then belongs to the piece of the icon nearest it, so each piece
  // carries one icon when the rock breaks.
  buildIcons(drawIcons) {
    const iconRadius = this.radius * ICON_SCALE;
    const taken = [];
    const icons = drawIcons.map((drawIcon) => {
      const face = this.pickIconFace(taken);
      taken.push(face);
      const direction = normalize(face.centroid);
      // On the facet itself, a hair above it so it never sinks in.
      const anchor = {
        x: face.centroid.x + face.normal.x * 0.5,
        y: face.centroid.y + face.normal.y * 0.5,
        z: face.centroid.z + face.normal.z * 0.5,
      };
      const holder = this.createHewnIcon(drawIcon, iconRadius);
      return { direction, anchor, normal: face.normal, holder };
    });

    this.faces.forEach((face) => {
      const direction = normalize(face.centroid);
      let best = -Infinity;
      icons.forEach((icon, index) => {
        const closeness = dot(direction, icon.direction);
        if (closeness > best) {
          best = closeness;
          face.part = index;
        }
      });
    });
    return icons;
  }

  // A random facet for an icon: not facing the ground, not on the very
  // peak, and at least ICON_SPACING away from the `taken` ones - relaxing
  // that if the rock has no room left.
  pickIconFace(taken) {
    const candidates = this.faces.filter(
      (face) =>
        face.normal.y > -0.2 && face.normal.y < 0.92 && !taken.includes(face),
    );
    for (let spacing = ICON_SPACING; spacing >= 0; spacing -= 0.2) {
      const minimum = Math.cos(spacing);
      const free = candidates.filter((face) =>
        taken.every(
          (other) =>
            dot(normalize(face.centroid), normalize(other.centroid)) < minimum,
        ),
      );
      if (free.length > 0) {
        return free[Math.floor(this.random() * free.length)];
      }
    }
    return candidates[0] ?? this.faces[0];
  }

  // drawIcon cut deep into the stone - no frame round it, just the carving
  // (see createCarving) in the rock's side-on shade.
  createHewnIcon(drawIcon, iconRadius) {
    const holder = new this.Container();
    holder.addChild(
      createCarving(
        this.Container,
        iconRadius,
        this.shades[1],
        (color) => {
          const icon = new this.Graphics();
          drawIcon(icon, iconRadius, color);
          return icon;
        },
        { depth: Math.max(1, iconRadius * ICON_DEPTH) },
      ),
    );
    return holder;
  }

  // The turn the rock starts at: the one showing the most icons.
  findStartYaw() {
    let best = { yaw: 0, shown: -1 };
    for (let step = 0; step < 24; step += 1) {
      this.yaw = (step * Math.PI * 2) / 24;
      const shown = this.icons.filter(
        ({ normal }) => normalize(this.project(normal)).z > 0.35,
      ).length;
      if (shown > best.shown) best = { yaw: this.yaw, shown };
    }
    return best.yaw;
  }

  // Rock space -> screen space (x right, y down, z toward the viewer), for
  // the rock's current turn: spun round its upright axis, then its top
  // tilted toward the viewer.
  project({ x, y, z }) {
    const cosYaw = Math.cos(this.yaw);
    const sinYaw = Math.sin(this.yaw);
    const x1 = x * cosYaw + z * sinYaw;
    const z1 = -x * sinYaw + z * cosYaw;
    const y2 = y * Math.cos(PITCH) - z1 * Math.sin(PITCH);
    const z2 = y * Math.sin(PITCH) + z1 * Math.cos(PITCH);
    return { x: x1, y: -y2, z: z2 };
  }

  // The facets facing the viewer, furthest first, each with its screen
  // corners and shaded color - optionally only those of piece `part`.
  getVisibleFaces(part = null) {
    const screen = this.vertices.map((vertex) => this.project(vertex));
    return this.faces
      .filter((face) => part === null || face.part === part)
      .map((face) => ({
        face,
        normal: this.project(face.normal),
        corners: face.indices.map((index) => screen[index]),
      }))
      .filter(({ normal }) => normal.z > 0)
      .map((entry) => ({
        ...entry,
        depth:
          (entry.corners[0].z + entry.corners[1].z + entry.corners[2].z) / 3,
      }))
      .sort((a, b) => a.depth - b.depth);
  }

  // How lit a facet turned toward `normal` (screen space) is, as a place
  // on the shades' scale: 0 in the shade, 1 side-on, 2 lit - in between
  // near a threshold (see TONE_BLEND).
  toneOf(normal) {
    const light = dot(normal, LIGHT);
    const step = (threshold) =>
      smoothstep(threshold - TONE_BLEND, threshold + TONE_BLEND, light);
    return step(SHADED) + step(LIT);
  }

  // The shade at `tone` on the shades' scale, mixing the two either side.
  colorAt(tone) {
    const { shades } = this;
    const lower = Math.min(Math.floor(tone), shades.length - 2);
    return mixColors(shades[lower], shades[lower + 1], tone - lower);
  }

  // A spot on a facet (see buildMarks) -> screen point, from the facet's
  // screen `corners`.
  pointOn(corners, [u, v]) {
    const [a, b, c] = corners;
    return [
      a.x + (b.x - a.x) * u + (c.x - a.x) * v,
      a.y + (b.y - a.y) * u + (c.y - a.y) * v,
    ];
  }

  // `flat` draws every facet in that one color and nothing else - e.g. white,
  // for a piece to flash with.
  drawFaces(graphics, faces, flat = null) {
    faces.forEach(({ face, normal, corners }) => {
      const tone = this.toneOf(normal);
      const color = flat ?? this.colorAt(tone);
      // Stroked in its own color too, so neighbors of the same gray merge
      // into one plane without a hairline between them.
      graphics
        .poly(corners.flatMap(({ x, y }) => [x, y]))
        .fill({ color })
        .stroke({ width: 1, color, join: "round" });
      if (flat !== null) return;
      // Chips catch the light only - they fade out as the facet turns into
      // the shade.
      const chipAlpha = Math.min(1, tone);
      if (face.chip && chipAlpha > 0) {
        const { corner, length, width } = face.chip;
        const a = corners[corner];
        const b = corners[(corner + 1) % 3];
        const c = corners[(corner + 2) % 3];
        graphics
          .poly([
            a.x,
            a.y,
            a.x + (b.x - a.x) * length,
            a.y + (b.y - a.y) * length,
            a.x + (c.x - a.x) * width,
            a.y + (c.y - a.y) * width,
          ])
          .fill({ color: this.colorAt(tone + 1), alpha: chipAlpha });
      }
      // Grain and scratches, fading out toward the rock's outline, where
      // the facet is seen edge-on.
      const fade = Math.min(1, normal.z * 2.5);
      face.specks.forEach(({ at, speck }) => {
        const [x, y] = this.pointOn(corners, at);
        drawSpeck(graphics, x, y, speck, this.radius, fade);
      });
      face.scratches.forEach(({ from, to, scratch }) => {
        const path = scratchPath(
          this.pointOn(corners, from),
          this.pointOn(corners, to),
          scratch,
        );
        strokeScratch(graphics, path, this.radius, scratch, fade);
      });
    });
  }

  draw() {
    this.mesh.clear();
    this.drawFaces(this.mesh, this.getVisibleFaces());
    this.drawCracks();
    this.icons.forEach((icon) => this.placeIcon(icon));
  }

  // The cracks opened so far (see `charge`), in the rock's current turn: a
  // dark groove with a golden glow along it and a bright core, longer and
  // brighter the more charged the rock is. Only the stretches turned toward
  // the viewer show.
  drawCracks() {
    const layer = this.crackLayer;
    layer.clear();
    const { charge } = this;
    if (charge <= 0) return;

    const segments = [];
    this.crackNetwork.forEach(({ points, start }) => {
      const reach =
        clamp01((charge - start) / (1 - start)) * (points.length - 1);
      for (
        let index = 0;
        index < points.length - 1 && index < reach;
        index += 1
      ) {
        const from = points[index];
        const to = points[index + 1];
        const facing = Math.min(
          this.project(from.direction).z,
          this.project(to.direction).z,
        );
        if (facing < 0.08) continue;
        const a = this.project(from.anchor);
        const b = this.project(to.anchor);
        // The last one is only partly open.
        const open = Math.min(1, reach - index);
        segments.push([
          a.x,
          a.y,
          a.x + (b.x - a.x) * open,
          a.y + (b.y - a.y) * open,
        ]);
      }
    });
    if (segments.length === 0) return;

    const width = Math.max(1, this.radius * 0.03);
    const pulse = 0.85 + 0.15 * Math.sin(this.time * 0.012 * (1 + charge * 3));
    const strokeAll = (style) => {
      segments.forEach(([x1, y1, x2, y2]) =>
        layer.moveTo(x1, y1).lineTo(x2, y2),
      );
      layer.stroke({ cap: "round", join: "round", ...style });
    };
    strokeAll({ width: width * 1.8, color: 0x120f0c, alpha: 0.75 });
    strokeAll({
      width: width * 3.4,
      color: GOLD,
      alpha: (0.12 + 0.3 * charge) * pulse,
    });
    strokeAll({
      width,
      color: GOLD_LIGHT,
      alpha: clamp01(0.25 + charge) * pulse,
    });
  }

  // Lays `icon` flat on the rock where its anchor is now, fading it out as
  // it turns away.
  placeIcon({ anchor, normal, holder }) {
    const at = this.project(anchor);
    const facing = normalize(this.project(normal));
    const visibility = Math.min(1, Math.max(0, (facing.z - 0.1) / 0.35));
    holder.visible = visibility > 0;
    if (!holder.visible) return;
    holder.alpha = visibility;
    holder.zIndex = at.z;
    // Two directions along the surface there: screen-right pressed onto it,
    // and the one square to that - the icon's own x and y axes.
    const right = normalize({
      x: 1 - facing.x * facing.x,
      y: -facing.x * facing.y,
      z: -facing.x * facing.z,
    });
    const down = cross(facing, right);
    holder.setFromMatrix(
      new this.Matrix(right.x, right.y, down.x, down.y, at.x, at.y),
    );
  }

  listenForPointer() {
    this.view.on("pointerover", () => {
      this.isHovered = true;
    });
    this.view.on("pointerout", () => {
      this.isHovered = false;
      this.cancelHold();
    });
    this.view.on("pointerdown", (event) => {
      if (this.isBroken) return;
      this.hold = { elapsed: 0, pointer: event.global.clone() };
    });
    this.view.on("globalpointermove", (event) => {
      this.hold?.pointer.copyFrom(event.global);
    });
    this.view.on("pointerup", () => this.cancelHold());
    this.view.on("pointerupoutside", () => this.cancelHold());
  }

  cancelHold() {
    if (!this.hold) return;
    this.hold = null;
    this.body.position.set(this.options.size / 2);
    this.options.onHoldProgress(0, null);
  }

  update(deltaMS) {
    this.time += deltaMS;
    this.updateParticles(deltaMS);
    if (this.isBroken) return;
    const { hoverScale, spinSpeed, holdDurationMs } = this.options;
    const active = this.isHovered || this.hold;
    const target = active ? hoverScale : 1;
    this.scale += (target - this.scale) * Math.min(1, deltaMS * 0.012);
    this.body.scale.set(this.scale);
    if (active) this.yaw += (spinSpeed * deltaMS) / 1000;

    if (this.hold) this.hold.elapsed += deltaMS;
    const progress = this.hold
      ? Math.min(1, this.hold.elapsed / holdDurationMs)
      : 0;
    // The cracks follow the hold, and heal over the better part of a second
    // once it's let go of.
    this.charge =
      progress >= this.charge
        ? progress
        : Math.max(progress, this.charge - deltaMS / 700);
    if (active || this.charge > 0) this.draw();
    if (!this.hold) return;

    // Shaking harder and harder as the hold goes on, dust and chips
    // coming off it.
    const shake = this.radius * 0.06 * progress * progress;
    const center = this.options.size / 2;
    this.body.position.set(
      center + (this.random() - 0.5) * 2 * shake,
      center + (this.random() - 0.5) * 2 * shake,
    );
    this.shedWhileHeld(deltaMS, progress);
    this.options.onHoldProgress(progress, this.hold.pointer);
    if (progress < 1) return;
    this.hold = null;
    this.options.onHoldComplete();
  }

  // --- Particles: dust, sparks and chips of stone, drawn together ---

  // Where the rock's middle is, in the effects layer's own coordinates.
  getOrigin() {
    const half = this.options.size / 2;
    return this.fx.toLocal(this.view.toGlobal({ x: half, y: half }));
  }

  emit(particle) {
    if (this.particles.length >= MAX_PARTICLES) return;
    this.particles.push({
      age: 0,
      rotation: 0,
      spin: 0,
      gravity: 0,
      drag: 0,
      alpha: 1,
      ...particle,
    });
  }

  updateParticles(deltaMS) {
    const layer = this.particleLayer;
    if (this.particles.length === 0) {
      if (this.hasDrawnParticles) layer.clear();
      this.hasDrawnParticles = false;
      return;
    }
    layer.clear();
    this.hasDrawnParticles = true;
    this.particles = this.particles.filter(
      (particle) => (particle.age += deltaMS) < particle.life,
    );
    this.particles.forEach((p) => {
      p.vy += p.gravity * deltaMS;
      const damping = Math.max(0, 1 - p.drag * deltaMS);
      p.vx *= damping;
      p.vy *= damping;
      p.x += p.vx * deltaMS;
      p.y += p.vy * deltaMS;
      p.rotation += p.spin * deltaMS;
      const t = p.age / p.life;
      if (p.kind === "dust") {
        layer
          .circle(p.x, p.y, p.size * (1 + 1.5 * t))
          .fill({ color: p.color, alpha: p.alpha * (1 - t) });
      } else if (p.kind === "spark") {
        // A short streak behind it, along where it's heading.
        layer
          .moveTo(p.x - p.vx * 40, p.y - p.vy * 40)
          .lineTo(p.x, p.y)
          .stroke({
            width: p.size * (1 - t * 0.6),
            color: p.color,
            alpha: 1 - t,
            cap: "round",
          });
      } else {
        // A chip of stone: a little triangle, turning as it falls.
        const points = [0, 1, 2].flatMap((corner) => {
          const angle = p.rotation + (corner * Math.PI * 2) / 3;
          const reach = p.size * (corner === 0 ? 1.3 : 0.8);
          return [p.x + Math.cos(angle) * reach, p.y + Math.sin(angle) * reach];
        });
        layer.poly(points).fill({ color: p.color, alpha: 1 - t * t });
      }
    });
  }

  // `count` puffs of dust billowing out of the rock's middle.
  puffDust(origin, reach, count) {
    for (let index = 0; index < count; index += 1) {
      const angle = Math.random() * Math.PI * 2;
      const distance = Math.sqrt(Math.random()) * reach * 0.8;
      this.emit({
        kind: "dust",
        x: origin.x + Math.cos(angle) * distance,
        y: origin.y + Math.sin(angle) * distance,
        vx: Math.cos(angle) * (0.04 + Math.random() * 0.1),
        vy: Math.sin(angle) * (0.04 + Math.random() * 0.1) - 0.02,
        life: 700 + Math.random() * 500,
        size: reach * (0.1 + Math.random() * 0.14),
        color: 0xcfc9bf,
        alpha: 0.45,
        drag: 0.003,
      });
    }
  }

  // The angle `spread` (0 first, 1 last) of the way across the fan, which
  // runs `extra` further either end - top to bottom, or the other way round
  // (mirrored) when it fans up.
  fanAngle(spread, extra = 0) {
    const from = FAN_FROM - extra;
    const to = FAN_TO + extra;
    return this.fansUp
      ? -(to + (from - to) * spread)
      : from + (to - from) * spread;
  }

  // `count` golden sparks shooting out of (x, y), mostly to the right.
  sparkBurst(x, y, count) {
    for (let index = 0; index < count; index += 1) {
      const angle = this.fanAngle(Math.random(), 0.5);
      const speed = 0.35 + Math.random() * 0.6;
      this.emit({
        kind: "spark",
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 300 + Math.random() * 350,
        size: 1.2 + Math.random() * 1.8,
        color: Math.random() < 0.5 ? GOLD : GOLD_LIGHT,
        drag: 0.002,
      });
    }
  }

  // A chip of the rock's stone flying off (x, y) - a spot on the rock - in
  // `angle` and falling.
  chipOff(x, y, angle, speed, size, life) {
    this.emit({
      kind: "chip",
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life,
      size,
      color: mixColors(
        this.shades[Math.floor(Math.random() * 3)],
        0x000000,
        Math.random() * 0.25,
      ),
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.02,
      gravity: GRAVITY,
      drag: 0.0008,
    });
  }

  // While held: more and more dust and chips fall off the lower half of the
  // rock, and near the end sparks fly out of its cracks.
  shedWhileHeld(deltaMS, charge) {
    const origin = this.getOrigin();
    const reach = this.radius * this.scale;
    this.dustDebt += (deltaMS / 1000) * (3 + 22 * charge * charge);
    while (this.dustDebt >= 1) {
      this.dustDebt -= 1;
      const x = origin.x + (Math.random() - 0.5) * reach * 1.4;
      const y = origin.y + reach * (0.05 + Math.random() * 0.35);
      if (charge > 0.35 && Math.random() < 0.3) {
        this.chipOff(
          x,
          y,
          Math.PI / 2 + (Math.random() - 0.5),
          0.03,
          reach * 0.06,
          700,
        );
      } else {
        this.emit({
          kind: "dust",
          x,
          y,
          vx: (Math.random() - 0.5) * 0.02,
          vy: 0.03 + Math.random() * 0.03,
          life: 600 + Math.random() * 300,
          size: reach * (0.05 + Math.random() * 0.04),
          color: 0xcfc9bf,
          alpha: 0.4,
          gravity: 0.00005,
        });
      }
    }
    if (charge <= 0.7) return;
    this.sparkDebt += (deltaMS / 1000) * ((18 * (charge - 0.7)) / 0.3);
    while (this.sparkDebt >= 1) {
      this.sparkDebt -= 1;
      this.sparkBurst(
        origin.x + (Math.random() - 0.5) * reach,
        origin.y + (Math.random() - 0.5) * reach * 0.6,
        1,
      );
    }
  }

  // --- The break ---

  // The rock bursts: a flash and a ring of shockwave, a cloud of dust,
  // sparks and chips of stone, and one piece per icon - the facets nearest
  // it, with the icon on them - fly out in a fan, turning, to hover there,
  // glowing brighter and brighter. Resolves with each piece's global (screen)
  // center where it hovers, in icon order. The pieces stay until vanish().
  break() {
    this.isBroken = true;
    this.hold = null;
    this.view.eventMode = "none";
    const { ticker, bounds } = this.options;
    const origin = this.getOrigin();
    const bodyScale = this.scale;
    const reach = this.radius * bodyScale;
    const faces = this.getVisibleFaces();
    this.fansUp = Boolean(bounds) && origin.y > bounds.height / 2;

    // The pieces are drawn out here, over the rock, where it was; the rock
    // itself is gone.
    this.body.visible = false;
    this.parts = this.icons.map(({ holder }, index) => {
      const pieceFaces = this.getVisibleFaces(index);
      const corners = pieceFaces.flatMap(
        ({ corners: faceCorners }) => faceCorners,
      );
      const middle = corners.length
        ? {
            x: corners.reduce((sum, { x }) => sum + x, 0) / corners.length,
            y: corners.reduce((sum, { y }) => sum + y, 0) / corners.length,
          }
        : { x: 0, y: 0 };
      const size = Math.max(
        reach * 0.25,
        ...corners.map(({ x, y }) => Math.hypot(x - middle.x, y - middle.y)),
      );

      const piece = new this.Container();
      // A golden glow behind it, white flash over it - both off until the
      // piece starts gathering its power.
      const halo = new this.Graphics();
      [
        [1.7, 0.1],
        [1.3, 0.14],
        [0.95, 0.2],
      ].forEach(([scale, alpha]) =>
        halo
          .circle(middle.x, middle.y, size * scale)
          .fill({ color: GOLD, alpha }),
      );
      halo.alpha = 0;
      const shell = new this.Graphics();
      this.drawFaces(shell, pieceFaces);
      const flash = new this.Graphics();
      this.drawFaces(flash, pieceFaces, 0xffffff);
      flash.alpha = 0;
      piece.addChild(halo, shell, flash);
      if (holder.visible) piece.addChild(holder);
      // Turning round its own middle.
      piece.pivot.set(middle.x, middle.y);
      piece.scale.set(bodyScale);
      const from = {
        x: origin.x + middle.x * bodyScale,
        y: origin.y + middle.y * bodyScale,
      };
      piece.position.set(from.x, from.y);
      this.fxBack.addChild(piece);
      return {
        piece,
        halo,
        flash,
        middle,
        from,
        to: from,
        spin: 0,
        phase: Math.random() * 6,
      };
    });

    // Fanned out top to bottom in the order they sat on the rock, so they
    // don't cross; kept on the screen.
    const order = [...this.parts].sort((a, b) => a.middle.y - b.middle.y);
    order.forEach((part, rank) => {
      const spread = order.length > 1 ? rank / (order.length - 1) : 0.5;
      const angle = this.fanAngle(spread);
      const distance = reach * (1.9 + Math.random() * 0.7);
      let x = origin.x + Math.cos(angle) * distance;
      let y = origin.y + Math.sin(angle) * distance;
      if (bounds) {
        const margin = reach * 0.6;
        x = Math.min(Math.max(x, margin), bounds.width - margin);
        y = Math.min(Math.max(y, margin), bounds.height - margin);
      }
      part.to = { x, y };
      part.spin = (Math.random() - 0.5) * 3.6;
    });

    // The flash and the shockwave, behind the pieces.
    const burst = new this.Graphics();
    this.fxBack.addChildAt(burst, 0);

    // Everything that comes off it: dust, sparks and chips from the rock's
    // own facets.
    this.puffDust(origin, reach, 16);
    this.sparkBurst(origin.x, origin.y, 26);
    for (let index = 0; index < 32 && faces.length > 0; index += 1) {
      const { corners: faceCorners } =
        faces[Math.floor(Math.random() * faces.length)];
      const [x, y] = this.pointOn(faceCorners, [
        Math.random() * 0.5,
        Math.random() * 0.5,
      ]);
      this.chipOff(
        origin.x + x * bodyScale,
        origin.y + y * bodyScale,
        this.fanAngle(Math.random(), 0.5),
        0.2 + Math.random() * 0.45,
        reach * (0.04 + Math.random() * 0.06),
        800 + Math.random() * 500,
      );
    }

    return new Promise((resolve) => {
      let elapsed = 0;
      const onTick = () => {
        if (this.isDestroyed) {
          ticker.remove(onTick);
          resolve([]);
          return;
        }
        elapsed += ticker.deltaMS;
        const t = Math.min(elapsed / BREAK_DURATION_MS, 1);
        const burstT = Math.min(1, t / BURST_END);
        const flight = easeOutCubic(burstT);
        // After the burst the pieces gather their power.
        const gather = smoothstep(BURST_END, 1, t);
        this.parts.forEach((part) => {
          const { piece, halo, flash, from, to, spin, phase } = part;
          const float = Math.sin(elapsed * 0.006 + phase) * 3 * flight;
          piece.position.set(
            from.x + (to.x - from.x) * flight,
            from.y + (to.y - from.y) * flight + float,
          );
          piece.rotation = spin * flight;
          part.scale =
            bodyScale * (1 + 0.1 * Math.sin(Math.PI * burstT) + 0.08 * gather);
          piece.scale.set(part.scale);
          halo.alpha = Math.min(1, burstT * 2) * (0.45 + 0.55 * gather);
          flash.alpha = 0.5 * gather * (0.6 + 0.4 * Math.sin(elapsed * 0.03));
        });
        this.drawBurst(burst, origin, reach, Math.min(1, elapsed / FLASH_MS));
        if (t < 1) return;
        ticker.remove(onTick);
        burst.destroy();
        resolve(
          this.parts.map(({ piece }) => this.fx.toGlobal(piece.position)),
        );
      };
      ticker.add(onTick);
    });
  }

  // The flash - a pale golden disc swelling and thinning out - and the
  // ring of shockwave running out from it, `u` (0..1) of the way through.
  drawBurst(graphics, origin, reach, u) {
    graphics.clear();
    if (u >= 1) return;
    const fade = 1 - u;
    const spread = easeOutCubic(u);
    graphics
      .circle(origin.x, origin.y, reach * (0.3 + 1.5 * spread))
      .fill({ color: 0xfff1c2, alpha: 0.8 * fade * fade });
    graphics.circle(origin.x, origin.y, reach * (0.5 + 2.4 * spread)).stroke({
      width: Math.max(1, reach * 0.1 * fade),
      color: GOLD,
      alpha: 0.85 * fade,
    });
  }

  // The hovering pieces flash white and burst into sparks as the tokens
  // they turn into appear in their place.
  vanish() {
    const { ticker } = this.options;
    const parts = this.parts ?? [];
    parts.forEach(({ piece }) =>
      this.sparkBurst(piece.position.x, piece.position.y, 10),
    );
    return new Promise((resolve) => {
      let elapsed = 0;
      const onTick = () => {
        if (this.isDestroyed) {
          ticker.remove(onTick);
          resolve();
          return;
        }
        elapsed += ticker.deltaMS;
        const t = Math.min(elapsed / VANISH_DURATION_MS, 1);
        parts.forEach((part) => {
          part.halo.alpha = 1;
          part.flash.alpha = Math.min(1, 0.5 + t * 3);
          part.piece.alpha = 1 - smoothstep(0.4, 1, t);
          part.piece.scale.set(part.scale * (1 - 0.6 * smoothstep(0.3, 1, t)));
        });
        if (t < 1) return;
        ticker.remove(onTick);
        resolve();
      };
      ticker.add(onTick);
    });
  }

  destroy() {
    this.isDestroyed = true;
    this.options.ticker?.remove(this.onTick);
    this.fx.destroy({ children: true });
    this.view.destroy({ children: true });
  }
}
