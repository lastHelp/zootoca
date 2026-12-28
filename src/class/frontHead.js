import {
  CanvasSource,
  Container,
  FillGradient,
  Graphics,
  Texture,
  TilingSprite,
} from "pixi.js";
import { mixColors } from "../helpers/color.js";

// A predator's head face on, big - its chomp (see PredationScenario.chomp).
// Its own face, as it is on the field (see FrontHead.lookOf): its skin's
// colors, its eyes, its teeth, its kind of head.
//
// Drawn as a 2D illustration lit from one side (LIGHT, the upper left):
// every part shaded the same way - gradients for volume, soft shadows
// where parts overlap (ambient occlusion), highlights toward the light, a
// rim of light along the edges away from it - and a skin of scales of its
// kind (see SKINS) made once as a texture, laid over the shapes and cut to
// them with masks.
//
// The parts are layers of their own, back to front: the shadow under the
// chin, the lower jaw, the mouth, the tongue, the upper teeth, the upper
// lip's shadow, the upper head, a crocodile's grin, the eyes - each eye its
// own layers (the eyeball, the pupil, the cornea, the lids). What doesn't
// change as it bites is drawn once; each frame (see update) only the jaw
// moves, the mouth, teeth and tongue are redrawn and the pupils and lids
// are squeezed.

// The head is drawn this many times bigger than its units (its width - 1)
// and scaled back down, so its curves and circles come out smooth.
export const FRONT_UNIT = 100;
const U = FRONT_UNIT;
// In units of the head's width: how far the lower jaw drops when the mouth
// is wide open, how long the forked tongue reaches out, where the upper lip
// runs and where the eyes sit.
const JAW_DROP = 0.3;
const TONGUE_REACH = 0.36;
const LIP_Y = 0.14;
const EYE_Y = -0.14;
// Where the light comes from (a unit vector, x right, y down): the upper
// left. Soft shadows fall the other way, highlights face it.
const LIGHT = { x: -0.6, y: -0.8 };
// The mouth - its rim, deeper in, the throat - the gums, the teeth (tip,
// middle, root), the pupils, a fleshy tongue.
const MOUTH_COLORS = [0x8c3038, 0x5a1418, 0x14030a];
const GUM_COLOR = 0xc65d62;
const TOOTH_COLORS = [0xfffbef, 0xe9dcc0, 0xc2ab84];
const TOOTH_SHADE = 0x4a3a28;
const PUPIL_COLOR = 0x070708;
const FLESH_COLOR = 0xb44c58;
// Each kind of predator head's teeth, seen face on (see Lizard.headType):
// a snake's two long fangs, a crocodile's ragged row, an even row.
const TEETH_STYLES = { anaconda: "fangs", alligator: "chaos" };
// What each kind of head has at its eyes, as on the field (see
// Lizard.drawHeadMarks): a crocodile's raised bumps, a snake's dark stripe
// back from them, a monitor's heavy brows - and a monitor's ear openings.
const EYE_MARKS = {
  alligator: "bumps",
  anaconda: "stripes",
  varanus: "brow",
  scavenger: "brow",
};
const HAS_EARS = { varanus: true };
// Each kind of head face on, after its shape on the field (see HEAD_TYPES
// in lizard.js): how wide (of the head's unit), how high its crown rises
// (negative, up), how far its cheeks bulge, where its eyes sit (x of its
// half-width, y), how deep and wide its lower jaw is and how pointed its
// chin (smaller - more pointed), how its lips wave, whether its teeth show
// with its mouth shut (a crocodile's grin, lower ones up over the upper
// lip), whether it has big plates on its head (a snake) or small scales all
// over, where its nostrils are - on a knob at the top of the snout, for a
// crocodile - how many folds of loose skin cross its throat, and whether
// it's a snake (no eyelids - a clear scale over each eye instead).
// - alligator: long, very wide and flat, a broad square snout, the eyes up
//   on top - on their bumps - and far back, a ragged grin;
// - anaconda: narrow and rounded, eyes on the sides, a snake's plates;
// - varanus: a narrower wedge, a pointed chin, small scales all over;
// - scavenger: massive, heavy jaws.
const FRONT_SHAPES = {
  alligator: {
    breadth: 1.32,
    crown: -0.3,
    cheek: 1.02,
    eyeX: 0.52,
    eyeY: -0.29,
    jaw: 0.17,
    jawWidth: 0.95,
    chin: 0.62,
    lipWave: 0.018,
    grin: true,
    plates: false,
    nostrilY: -0.1,
    knob: true,
    folds: 0,
    snake: false,
  },
  anaconda: {
    breadth: 0.86,
    crown: -0.44,
    cheek: 1.06,
    eyeX: 0.62,
    eyeY: -0.11,
    jaw: 0.24,
    jawWidth: 0.84,
    chin: 0.42,
    lipWave: 0,
    grin: false,
    plates: true,
    nostrilY: 0.014,
    knob: false,
    folds: 0,
    snake: true,
  },
  varanus: {
    breadth: 0.92,
    crown: -0.42,
    cheek: 1.08,
    eyeX: 0.66,
    eyeY: -0.13,
    jaw: 0.27,
    jawWidth: 0.82,
    chin: 0.3,
    lipWave: 0.006,
    grin: false,
    plates: false,
    nostrilY: 0.0,
    knob: false,
    folds: 3,
    snake: false,
  },
  scavenger: {
    breadth: 1.16,
    crown: -0.46,
    cheek: 1.2,
    eyeX: 0.62,
    eyeY: -0.15,
    jaw: 0.32,
    jawWidth: 0.9,
    chin: 0.5,
    lipWave: 0,
    grin: false,
    plates: false,
    nostrilY: 0.014,
    knob: false,
    folds: 2,
    snake: false,
  },
};
// The skin of each kind of head, a texture of its scales (see
// getSkinTextures): their shape - a crocodile's rough, cracked and pitted
// hide (`sides` - corners each - and lumpy), a snake's smooth shingles overlapping row on row, a monitor's
// small round beads, a scavenger's coarse lumpy ones with warts among them
// - how big (`cell`, texture pixels; `aspect` - a row's height of that),
// how far out of line (`jitter`) and how different in size (`vary`), how
// much of their cell they fill (`width`, `height`), how lumpy their edges
// are, how much they differ in tone and hue, how dark their edges get
// (`edge` - of their middle) and the grooves between them (`gap` - how
// light the skin between them is, `groove` - the dark line round each),
// how glossy, how many pores, and how big they're laid on the head
// (`tile` - units of FRONT_UNIT per texture pixel).
const SKINS = {
  alligator: {
    shape: "bead",
    sides: 6,
    cell: 24,
    aspect: 0.86,
    jitter: 0.5,
    vary: 0.45,
    width: 0.92,
    height: 0.92,
    lumpy: 0.4,
    toneVary: 0.2,
    hue: 0.06,
    edge: 0.62,
    gap: 0.45,
    groove: 0.45,
    gloss: 0.4,
    glossSize: 0.9,
    pores: 220,
    tile: 0.14,
  },
  anaconda: {
    shape: "shingle",
    cell: 16,
    aspect: 0.62,
    jitter: 0.06,
    vary: 0.12,
    width: 0.98,
    height: 1.1,
    lumpy: 0,
    toneVary: 0.1,
    hue: 0.04,
    edge: 0.7,
    gap: 0.6,
    groove: 0.35,
    gloss: 0.75,
    glossSize: 1.1,
    pores: 10,
    tile: 0.12,
  },
  varanus: {
    shape: "bead",
    cell: 12,
    aspect: 0.88,
    jitter: 0.3,
    vary: 0.35,
    width: 0.86,
    height: 0.9,
    lumpy: 0.18,
    toneVary: 0.22,
    hue: 0.08,
    edge: 0.55,
    gap: 0.5,
    groove: 0.4,
    gloss: 0.7,
    glossSize: 0.8,
    pores: 40,
    tile: 0.13,
  },
  scavenger: {
    shape: "bead",
    cell: 17,
    aspect: 0.9,
    jitter: 0.5,
    vary: 0.5,
    width: 0.84,
    height: 0.86,
    lumpy: 0.3,
    toneVary: 0.28,
    hue: 0.1,
    edge: 0.5,
    gap: 0.4,
    groove: 0.5,
    gloss: 0.45,
    glossSize: 0.7,
    warts: true,
    pores: 140,
    tile: 0.13,
  },
};
// The skin textures are this many pixels square (they tile).
const SKIN_SIZE = 256;
// A climber without legs has darker skin, tinted by this (see
// Lizard.applySkinTint).
const CLIMBER_SKIN_TINT = 0x666666;

// `color` multiplied by `tint`, channel by channel - as a tint shows.
const multiplyColor = (color, tint) =>
  [16, 8, 0].reduce(
    (total, shift) =>
      total +
      ((Math.round((((color >> shift) & 255) * ((tint >> shift) & 255)) / 255) &
        255) <<
        shift),
    0,
  );

// A steady 0..1 "random" for (a, b) - the same each frame, so the scales
// and their shades don't flicker as the head is redrawn.
const hash = (a, b) => {
  const value = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return value - Math.floor(value);
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// `color` (0xRRGGBB) at `alpha`, as CSS - for gradient stops that fade out.
const rgba = (color, alpha = 1) =>
  `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},${alpha})`;

// `graphics`, but drawn into FRONT_UNIT times bigger: the drawing calls
// used here, their coordinates, radii and line widths scaled.
const scaledUp = (graphics) => {
  const wrapper = {};
  const pass = (name, map) => {
    wrapper[name] = (...args) => {
      graphics[name](...map(args));
      return wrapper;
    };
  };
  const times = (args) =>
    args.map((arg) => (typeof arg === "number" ? arg * U : arg));
  [
    "moveTo",
    "lineTo",
    "quadraticCurveTo",
    "bezierCurveTo",
    "circle",
    "ellipse",
  ].forEach((name) => pass(name, times));
  pass("poly", ([points, ...rest]) => [points.map((value) => value * U), ...rest]);
  pass("closePath", (args) => args);
  pass("fill", (args) => args);
  pass("stroke", ([style]) => [{ ...style, width: style.width * U }]);
  return wrapper;
};

// A path (`path(g)` draws it) stroked soft: `steps` strokes on top of each
// other, narrower and narrower, so it's darkest (or lightest) along the
// path and fades out to `width` across - a blur without a filter, the same
// at any size.
const softStroke = (g, path, { width, color, alpha, steps = 6 }) => {
  for (let i = steps; i >= 1; i -= 1) {
    path(g).stroke({
      width: (width * i) / steps,
      color,
      alpha: alpha / steps,
      join: "round",
      cap: "round",
    });
  }
};

// --- The skin textures -------------------------------------------------

// Two textures per kind of skin (see SKINS), made once and kept: `shade`,
// grays - each scale lit from the upper left, darker to its edges, the
// grooves between them darker still, pores - for multiplying over the
// skin's colors; and `gloss`, the shine on each scale toward the light, for
// screening over it. Both tile.
const skinTextures = new Map();
const getSkinTextures = (kind) => {
  if (skinTextures.has(kind)) return skinTextures.get(kind);
  const spec = SKINS[kind];
  const makeCanvas = () => {
    const canvas = document.createElement("canvas");
    canvas.width = SKIN_SIZE;
    canvas.height = SKIN_SIZE;
    return canvas;
  };
  const shadeCanvas = makeCanvas();
  const glossCanvas = makeCanvas();
  const shade = shadeCanvas.getContext("2d");
  const gloss = glossCanvas.getContext("2d");
  const gap = Math.round(255 * spec.gap);
  shade.fillStyle = `rgb(${gap},${gap},${gap})`;
  shade.fillRect(0, 0, SKIN_SIZE, SKIN_SIZE);

  // A grid of scales, every other row half a scale over - so many of them
  // a row and rows (an even number) that they tile.
  const cols = Math.max(2, Math.round(SKIN_SIZE / spec.cell));
  const rows = Math.max(
    2,
    2 * Math.round(SKIN_SIZE / (spec.cell * spec.aspect) / 2),
  );
  const cw = SKIN_SIZE / cols;
  const rh = SKIN_SIZE / rows;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const n = (k) => hash(row * 13.7 + k * 3.1, col * 7.3 + k * 1.9);
      const grow = 1 + (n(3) - 0.5) * spec.vary;
      const cell = {
        w: cw * 0.5 * grow * spec.width,
        h: rh * 0.5 * grow * spec.height,
        tone: 1 - spec.toneVary * n(4),
        warm: (n(5) - 0.5) * spec.hue,
        seed: n(6),
      };
      const cx = (col + (row % 2) * 0.5 + (n(1) - 0.5) * spec.jitter) * cw;
      const cy = (row + (n(2) - 0.5) * spec.jitter) * rh;
      // Drawn again a texture over wherever it would cross an edge.
      [-SKIN_SIZE, 0, SKIN_SIZE].forEach((dx) =>
        [-SKIN_SIZE, 0, SKIN_SIZE].forEach((dy) => {
          const x = cx + dx;
          const y = cy + dy;
          if (x < -cw * 2 || x > SKIN_SIZE + cw * 2) return;
          if (y < -rh * 2 || y > SKIN_SIZE + rh * 2) return;
          drawSkinCell(shade, gloss, x, y, cell, spec);
        }),
      );
    }
  }
  // Pores: tiny dark pits here and there.
  for (let i = 0; i < spec.pores; i += 1) {
    shade.fillStyle = `rgba(40,30,25,${0.3 + 0.3 * hash(i, 93)})`;
    shade.beginPath();
    shade.arc(
      hash(i, 91) * SKIN_SIZE,
      hash(91, i) * SKIN_SIZE,
      0.5 + hash(i, 92) * 1.1,
      0,
      Math.PI * 2,
    );
    shade.fill();
  }
  // Mipmapped: the head is drawn at all sizes, the scales mostly smaller
  // than their texture - without them they'd shimmer into moire.
  const texture = (resource) =>
    new Texture({
      source: new CanvasSource({
        resource,
        autoGenerateMipmaps: true,
        addressMode: "repeat",
        scaleMode: "linear",
        mipmapFilter: "linear",
      }),
    });
  const textures = { shade: texture(shadeCanvas), gloss: texture(glossCanvas) };
  skinTextures.set(kind, textures);
  return textures;
};

// The gray of brightness `value` (0..255), a little warmer or cooler.
const tone = (value, warm) =>
  `rgb(${clamp(Math.round(value * (1 + warm)), 0, 255)},${clamp(
    Math.round(value),
    0,
    255,
  )},${clamp(Math.round(value * (1 - warm)), 0, 255)})`;

// One scale of a skin texture at (x, y): its shape (spec.shape), lit from
// the upper left - lightest there, darker to its edges - a dark groove
// round it, a crocodile's keel down it, a scavenger's wart on some; and
// its shine on the gloss texture.
const drawSkinCell = (shade, gloss, x, y, cell, spec) => {
  const { w, h, warm, seed } = cell;
  const path = (ctx) => {
    ctx.beginPath();
    if (spec.shape === "scute") {
      const r = Math.min(w, h) * 0.45;
      ctx.moveTo(x - w + r, y - h);
      ctx.arcTo(x + w, y - h, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x - w, y + h, r);
      ctx.arcTo(x - w, y + h, x - w, y - h, r);
      ctx.arcTo(x - w, y - h, x + w, y - h, r);
    } else if (spec.shape === "shingle") {
      ctx.moveTo(x - w, y - h * 0.7);
      ctx.quadraticCurveTo(x, y - h * 1.05, x + w, y - h * 0.7);
      ctx.quadraticCurveTo(x + w * 1.02, y + h * 0.55, x, y + h);
      ctx.quadraticCurveTo(x - w * 1.02, y + h * 0.55, x - w, y - h * 0.7);
    } else {
      const sides = spec.sides ?? 10;
      for (let i = 0; i <= sides; i += 1) {
        const angle = (i / sides) * Math.PI * 2 + seed * 3;
        const lump =
          1 + (hash(seed * 50 + (i % sides), i % sides) - 0.5) * spec.lumpy;
        const px = x + Math.cos(angle) * w * lump;
        const py = y + Math.sin(angle) * h * lump;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    }
    ctx.closePath();
  };
  const high = 255 * cell.tone;
  const low = high * spec.edge;
  const lit = shade.createRadialGradient(
    x - w * 0.35,
    y - h * 0.4,
    0,
    x - w * 0.1,
    y - h * 0.1,
    Math.max(w, h) * 1.35,
  );
  lit.addColorStop(0, tone(high, warm));
  lit.addColorStop(0.55, tone((high + low) / 2 + 10, warm));
  lit.addColorStop(1, tone(low, warm));
  path(shade);
  shade.fillStyle = lit;
  shade.fill();
  shade.lineWidth = 1;
  shade.strokeStyle = `rgba(30,25,20,${spec.groove})`;
  shade.stroke();
  if (spec.keel) {
    shade.lineWidth = 1.5;
    shade.strokeStyle = "rgba(255,255,255,0.45)";
    shade.beginPath();
    shade.moveTo(x - 0.8, y - h * 0.65);
    shade.lineTo(x - 0.8, y + h * 0.65);
    shade.stroke();
    shade.strokeStyle = "rgba(40,30,20,0.4)";
    shade.beginPath();
    shade.moveTo(x + 0.9, y - h * 0.6);
    shade.lineTo(x + 0.9, y + h * 0.7);
    shade.stroke();
  }
  if (spec.warts && seed > 0.62) {
    const r = Math.min(w, h) * 0.38;
    const wart = shade.createRadialGradient(
      x - r * 0.4,
      y - r * 0.45,
      0,
      x,
      y,
      r,
    );
    wart.addColorStop(0, tone(255, warm));
    wart.addColorStop(1, tone(high * 0.55, warm));
    shade.fillStyle = wart;
    shade.beginPath();
    shade.arc(x, y, r, 0, Math.PI * 2);
    shade.fill();
  }
  const shine = gloss.createRadialGradient(
    x - w * 0.35,
    y - h * 0.45,
    0,
    x - w * 0.35,
    y - h * 0.45,
    Math.max(w, h) * spec.glossSize,
  );
  shine.addColorStop(0, `rgba(255,255,255,${spec.gloss})`);
  shine.addColorStop(1, "rgba(255,255,255,0)");
  path(gloss);
  gloss.fillStyle = shine;
  gloss.fill();
};

// --- The head ----------------------------------------------------------

export class FrontHead {
  // What `lizard`'s head looks like face on - its own face, as it is on the
  // field, worked out once: its skin's colors right now (its body's
  // gradient - camouflaged, venom-black, whatever it is - and a legless
  // climber's dark tint), its outline; its eyes - their color and size, a
  // sharp-sighted one's big rimmed ones, a burrower's shields over them;
  // how wide its head is; its own teeth (Lizard.getTeethPlan - each { x,
  // length, width } across the upper jaw, the tip of its snout in the
  // middle); its kind of head (`kind` - its shape and skin, see
  // FRONT_SHAPES, SKINS) and what it has at its eyes (EYE_MARKS, HAS_EARS)
  // and a snake's heat pits; a sniffer's tongue in its own color; a
  // venomous one's own spots off the top of its head (Lizard.getVenomDots);
  // and a seed of its own, so no two skins lie quite alike.
  static lookOf(lizard) {
    const tint = mixColors(
      0xffffff,
      CLIMBER_SKIN_TINT,
      lizard.skinDarkness ?? 0,
    );
    const [light, middle, dark] = lizard.bodyGradient.colorStops.map(
      ({ color }) => multiplyColor(color, tint),
    );
    const { scale } = lizard;
    const kind = FRONT_SHAPES[lizard.headType] ? lizard.headType : "varanus";
    const shape = FRONT_SHAPES[kind];
    const style = TEETH_STYLES[lizard.headType] ?? "row";

    // Its own teeth: each one's place along its jaw (`at`, 0 at the back ..
    // 1 at the snout's tip) put across the front, the tip in the middle.
    const plan = lizard.isPredator ? lizard.getTeethPlan() : {};
    const teeth = [-1, 1].flatMap((side) =>
      (plan[side] ?? []).map(({ at, size, width }) => ({
        x: side * (0.04 + (1 - at) * 0.36),
        length: clamp(0.055 * size, 0.025, 0.22),
        width: 0.012 + 0.012 * width,
        fang: style === "fangs",
      })),
    );

    // Its eyes, as big for its head as on the field.
    const eyeRatio = (lizard.eyeSize ?? scale * 0.033) / scale;
    const sharp = lizard.hasSharpSight;
    const eyeR =
      clamp(0.055 + ((eyeRatio - 0.022) / 0.023) * 0.035, 0.055, 0.09) *
      (sharp ? 1.3 : 1);
    // Its kind's width - a little more or less for its own head.
    const breadth =
      shape.breadth *
      clamp(1 + (lizard.getHeadHalfWidth() / scale - 0.25) * 0.6, 0.92, 1.08);

    // Its venom spots off the top of its head, from the snout's tip (low on
    // the face) back to the crown (the top of it).
    let spots = [];
    if (lizard.isVenomous) {
      const top = lizard.getSnoutTipY();
      const headBase = lizard.bodyTop - lizard.neckLength;
      const headShare = (headBase - top) / (lizard.rearY - top);
      spots = lizard
        .getVenomDots()
        .filter(({ u }) => u < headShare * 1.1)
        .map(({ u, v, r, stretch }) => ({
          x: v * 0.4,
          y: LIP_Y - 0.06 - (u / headShare) * 0.4,
          rx: r * 1.1 * stretch,
          ry: (r * 1.1) / stretch,
        }))
        .filter(
          ({ x, y }) => Math.hypot(Math.abs(x) - 0.32, y - EYE_Y) > eyeR + 0.04,
        );
    }

    return {
      kind,
      shape,
      light,
      middle,
      dark,
      belly: mixColors(light, 0xffffff, 0.4),
      outline: lizard.outline.color,
      eye: lizard.eyeColor ?? 0xd9a441,
      eyeR,
      eyeY: shape.eyeY,
      sharp,
      shield: lizard.canBurrow,
      marks: EYE_MARKS[lizard.headType] ?? null,
      ears: Boolean(HAS_EARS[lizard.headType]),
      breadth,
      teeth,
      lowerTeeth: teeth
        .filter((tooth, i) => tooth.fang || i % 2 === 1)
        .map((tooth) => ({ ...tooth, length: tooth.length * 0.5 })),
      pits: style === "fangs",
      tongue: lizard.canSniff,
      tongueColor: mixColors(
        lizard.eyeColor ?? 0x8a4a5a,
        lizard.outline.color,
        0.3,
      ),
      venom: lizard.isVenomous ? lizard.venomColor : null,
      spots,
      seed: hash(lizard.bodyLength * 100, lizard.neckLength * 10),
    };
  }

  // The head of `lizard`, all its layers in `view` - FRONT_UNIT (`unit`)
  // across: scale it down by that. Jaws shut until update says otherwise.
  constructor(lizard) {
    const look = FrontHead.lookOf(lizard);
    this.look = look;
    this.unit = U;
    this.half = 0.5 * look.breadth;
    this.gradients = [];
    this.makeFills();

    this.view = new Container();
    this.shadow = new Graphics();
    this.jaw = new Container();
    this.mouth = new Graphics();
    this.mouthMask = new Graphics();
    this.mouth.mask = this.mouthMask;
    this.tongue = new Graphics();
    this.upperTeeth = new Graphics();
    this.lipShadow = new Graphics();
    this.upper = new Container();
    this.grin = new Graphics();
    this.buildShadow();
    this.buildJaw();
    this.buildLipShadow();
    this.buildUpper();
    this.eyes = [-1, 1].map((side) => this.buildEye(side));
    this.view.addChild(
      this.shadow,
      this.jaw,
      this.mouthMask,
      this.mouth,
      this.tongue,
      this.upperTeeth,
      this.lipShadow,
      this.upper,
      this.grin,
      ...this.eyes.map((eye) => eye.view),
    );
    this.update(0);
  }

  // The jaws `open` (0..1), `elapsed` ms into the chomp (the tongue's
  // flick, the venom's drip), `bite` (0..1) how hard it's just bitten -
  // its eyes narrowing to it.
  update(open, elapsed = 0, bite = 0) {
    const drop = JAW_DROP * open;
    this.jaw.y = drop * U;
    this.shadow.y = drop * U;
    this.shadow.alpha = 1 - 0.3 * open;
    this.drawMouth(open);
    this.drawTongue(open, elapsed);
    this.drawUpperTeeth(open, elapsed);
    this.drawGrin(open);
    // Anything held in its jaws (see hold) between them.
    this.held?.position.set(0, (LIP_Y + 0.03 + drop * 0.5) * U);
    // The pupils narrow as it strikes; the lids close in as it bites.
    const pupil = (0.011 + 0.013 * (1 - open)) / 0.024;
    const squint = Math.min(1, bite * 0.9 + (1 - open) * 0.12);
    this.eyes.forEach((eye) => {
      eye.pupil.scale.x = pupil;
      eye.hood.y = squint * eye.r * 0.32 * U;
      eye.lower.y = -squint * eye.r * 0.12 * U;
    });
  }

  // Holds `node` in its jaws - over the lower jaw and the mouth, under the
  // upper teeth and lip, so they bite into it - its origin halfway between
  // the jaws, in the middle of the mouth (see update): a torn-off tail (see
  // TornTail, PredationScenario.chompTail).
  hold(node) {
    this.held = node;
    this.view.addChildAt(node, this.view.getChildIndex(this.upperTeeth));
  }

  destroy() {
    this.view.destroy({ children: true });
    // Pixi's batches keep every texture they've drawn with bound for good
    // (see getTextureBatchBindGroup) and warn when one is destroyed:
    // nothing draws with these again, so the batches aren't told ("change"
    // - its GPU memory is freed all the same, on "destroy").
    this.gradients.forEach((gradient) => {
      const source = gradient.texture?.source;
      source?.style?.removeAllListeners("change");
      source?.removeAllListeners("change");
      gradient.destroy();
    });
    this.gradients = [];
  }

  // --- Fills ---

  // The gradients its parts are filled with - each over the part's own
  // box ("local"), so one gradient serves any number of shapes.
  makeFills() {
    const { look } = this;
    const { light, middle, dark, belly, eye } = look;
    const keep = (gradient) => {
      this.gradients.push(gradient);
      return gradient;
    };
    const stops = (list) =>
      list.map(([offset, color, alpha = 1]) => ({
        offset,
        color: rgba(color, alpha),
      }));
    const radial = (list, center = { x: 0.5, y: 0.5 }, radius = 0.5) =>
      keep(
        new FillGradient({
          type: "radial",
          center,
          innerRadius: 0,
          outerCenter: center,
          outerRadius: radius,
          colorStops: stops(list),
          textureSpace: "local",
        }),
      );
    const vertical = (list) =>
      keep(
        new FillGradient({
          type: "linear",
          start: { x: 0, y: 0 },
          end: { x: 0, y: 1 },
          colorStops: stops(list),
          textureSpace: "local",
        }),
      );
    const irisDark = mixColors(eye, 0x000000, look.sharp ? 0.5 : 0.4);
    this.irisDark = irisDark;
    this.fills = {
      // Soft round shadows and glows, fading out to their edges.
      dark: radial([
        [0, 0x000000, 1],
        [0.5, 0x000000, 0.55],
        [1, 0x000000, 0],
      ]),
      glow: radial([
        [0, 0xffffff, 1],
        [0.5, 0xffffff, 0.5],
        [1, 0xffffff, 0],
      ]),
      // The light on anything rounded: off its upper left.
      sheen: radial(
        [
          [0, 0xffffff, 0.9],
          [0.4, 0xffffff, 0.35],
          [1, 0xffffff, 0],
        ],
        { x: 0.34, y: 0.3 },
        0.72,
      ),
      // Its skin: dark on top shading pale down to the lips (as its back
      // and belly are); its lower jaw pale, lit from the upper left.
      upper: vertical([
        [0, mixColors(dark, 0x000000, 0.15)],
        [0.45, middle],
        [1, mixColors(light, belly, 0.4)],
      ]),
      jaw: radial(
        [
          [0, mixColors(belly, 0xffffff, 0.15)],
          [0.55, belly],
          [1, mixColors(light, dark, 0.4)],
        ],
        { x: 0.42, y: 0.25 },
        0.8,
      ),
      // A raised dome (a crocodile's eye bumps, its nostril knob).
      dome: radial(
        [
          [0, mixColors(middle, light, 0.55)],
          [0.6, mixColors(middle, light, 0.15)],
          [1, mixColors(middle, dark, 0.4)],
        ],
        { x: 0.36, y: 0.3 },
        0.75,
      ),
      // The brow over the eye: lit on top, dark where it overhangs.
      hood: vertical([
        [0, mixColors(middle, light, 0.25)],
        [0.6, mixColors(middle, dark, 0.35)],
        [1, mixColors(middle, dark, 0.65)],
      ]),
      // The iris: lit from inside at the lower right, opposite the light,
      // dark round its rim.
      iris: radial(
        [
          [0, mixColors(eye, 0xffffff, 0.5)],
          [0.35, mixColors(eye, 0xffffff, 0.15)],
          [0.7, eye],
          [0.9, mixColors(eye, 0x000000, 0.35)],
          [1, mixColors(eye, 0x000000, 0.6)],
        ],
        { x: 0.56, y: 0.64 },
        0.56,
      ),
      // The mouth: red at its rim, going dark down the throat.
      throat: radial(
        [
          [0, MOUTH_COLORS[2]],
          [0.45, MOUTH_COLORS[1]],
          [0.8, MOUTH_COLORS[0]],
          [1, mixColors(MOUTH_COLORS[0], 0x000000, 0.35)],
        ],
        { x: 0.5, y: 0.42 },
        0.55,
      ),
      gum: vertical([
        [0, mixColors(GUM_COLOR, 0xffffff, 0.15)],
        [1, mixColors(GUM_COLOR, 0x000000, 0.25)],
      ]),
      flesh: radial(
        [
          [0, mixColors(FLESH_COLOR, 0xffffff, 0.25)],
          [0.6, FLESH_COLOR],
          [1, mixColors(FLESH_COLOR, 0x000000, 0.45)],
        ],
        { x: 0.42, y: 0.3 },
        0.7,
      ),
      // Teeth: yellowed and shadowed at the root, ivory at the tip - one
      // hanging (root on top), one rising.
      toothDown: vertical([
        [0, TOOTH_COLORS[2]],
        [0.35, TOOTH_COLORS[1]],
        [1, TOOTH_COLORS[0]],
      ]),
      toothUp: vertical([
        [0, TOOTH_COLORS[0]],
        [0.65, TOOTH_COLORS[1]],
        [1, TOOTH_COLORS[2]],
      ]),
    };
  }

  // --- Shapes, in units ---

  // Heights over the lip squashed to its kind's crown (see FRONT_SHAPES) -
  // drawn for a crown at -0.46.
  sy(y) {
    return y < 0 ? (y * this.look.shape.crown) / -0.46 : y;
  }

  // The upper lip's line, at x across the head - waving, a crocodile's.
  lipAt(x) {
    const { half } = this;
    return (
      LIP_Y -
      0.02 +
      0.045 * (1 - (x / half) ** 2) +
      this.look.shape.lipWave * Math.sin((x / half) * Math.PI * 2.5)
    );
  }

  // The upper head: a domed brow over wide cheeks down to the upper lip.
  upperPath(g) {
    const { half } = this;
    const { cheek } = this.look.shape;
    const sy = (y) => this.sy(y);
    return g
      .moveTo(-half * 0.97, LIP_Y - 0.02)
      .bezierCurveTo(
        -half * cheek,
        sy(-0.06),
        -half * 0.86,
        sy(-0.4),
        -half * 0.36,
        sy(-0.455),
      )
      .quadraticCurveTo(0, sy(-0.49), half * 0.36, sy(-0.455))
      .bezierCurveTo(
        half * 0.86,
        sy(-0.4),
        half * cheek,
        sy(-0.06),
        half * 0.97,
        LIP_Y - 0.02,
      )
      .quadraticCurveTo(0, LIP_Y + 0.07, -half * 0.97, LIP_Y - 0.02)
      .closePath();
  }

  // The upper head's edge away from the light: up its right cheek and over
  // the crown - for its rim light.
  upperRimPath(g) {
    const { half } = this;
    const { cheek } = this.look.shape;
    const sy = (y) => this.sy(y);
    return g
      .moveTo(half * 0.97, LIP_Y - 0.06)
      .bezierCurveTo(
        half * cheek,
        sy(-0.06),
        half * 0.86,
        sy(-0.4),
        half * 0.36,
        sy(-0.455),
      )
      .quadraticCurveTo(half * 0.1, sy(-0.48), -half * 0.1, sy(-0.475));
  }

  // The lower jaw, its top at `top`: a rounded chin.
  jawPath(g, top) {
    const { half } = this;
    const { jaw, jawWidth, chin } = this.look.shape;
    return g
      .moveTo(-half * jawWidth, top)
      .quadraticCurveTo(0, top + 0.05, half * jawWidth, top)
      .bezierCurveTo(
        half * jawWidth * 0.98,
        top + jaw * 0.72,
        half * chin,
        top + jaw,
        0,
        top + jaw,
      )
      .bezierCurveTo(
        -half * chin,
        top + jaw,
        -half * jawWidth * 0.98,
        top + jaw * 0.72,
        -half * jawWidth,
        top,
      )
      .closePath();
  }

  jawRimPath(g, top) {
    const { half } = this;
    const { jaw, jawWidth, chin } = this.look.shape;
    return g
      .moveTo(half * jawWidth, top + 0.01)
      .bezierCurveTo(
        half * jawWidth * 0.98,
        top + jaw * 0.72,
        half * chin,
        top + jaw,
        0,
        top + jaw,
      );
  }

  fine(alpha = 0.5) {
    return {
      width: 0.0064,
      color: this.look.outline,
      alpha,
      join: "round",
    };
  }

  // A part raised off the skin (`path(g)` draws it): a soft dark gap round
  // it, its fill, the light on it, a fine edge (`edge` - how dark).
  raised(g, path, color, { sheen = 0.45, gap = 0.22, edge = 0.5 } = {}) {
    path(g).stroke({ width: 0.012, color: 0x000000, alpha: gap, join: "round" });
    path(g).fill({ color });
    path(g).fill({ fill: this.fills.sheen, alpha: sheen });
    path(g).stroke(this.fine(edge));
  }

  // `count` soft patches into `g`, each where `at(i)` says, darker and
  // lighter in turn, `strength` as strong as on the upper head.
  mottle(g, at, count = 16, strength = 1) {
    for (let i = 0; i < count; i += 1) {
      const { x, y } = at(i);
      const rx = 0.05 + 0.09 * hash(i, 41);
      const ry = rx * (0.5 + 0.5 * hash(41, i));
      g.ellipse(x, y, rx, ry).fill({
        fill: i % 2 === 0 ? this.fills.dark : this.fills.glow,
        alpha: (i % 2 === 0 ? 0.22 : 0.12) * strength,
      });
    }
  }

  // A shade of `base` for the part numbered (i, j) - a little darker or
  // lighter than the next.
  shade(base, i, j, amount = 0.18) {
    const { look } = this;
    return mixColors(
      base,
      hash(i, j) < 0.5 ? look.dark : look.light,
      amount * hash(j, i),
    );
  }

  // The skin of its kind (getSkinTextures) over the shape `path(g)` draws,
  // into `parent`: the scales multiplied over what's there (`shadeAlpha`),
  // their shine screened on (`glossAlpha`), `size` times as big as on the
  // upper head - all cut to the shape by a mask. Returns the masked layer,
  // for more to be added cut to the shape too (its light and shadows).
  addSkin(parent, path, size, shadeAlpha, glossAlpha) {
    const { look } = this;
    const spec = SKINS[look.kind];
    const textures = getSkinTextures(look.kind);
    const mask = new Graphics();
    path(scaledUp(mask)).fill({ color: 0xffffff });
    const bounds = mask.getLocalBounds();
    const layer = new Container();
    [
      [textures.shade, "multiply", shadeAlpha],
      [textures.gloss, "screen", glossAlpha],
    ].forEach(([texture, blendMode, alpha]) => {
      const tiles = new TilingSprite({
        texture,
        width: bounds.width,
        height: bounds.height,
      });
      tiles.position.set(bounds.x, bounds.y);
      tiles.tileScale.set(spec.tile * size);
      tiles.tilePosition.set(
        look.seed * SKIN_SIZE * 3,
        hash(look.seed, 4) * SKIN_SIZE * 3,
      );
      tiles.blendMode = blendMode;
      tiles.alpha = alpha;
      layer.addChild(tiles);
    });
    layer.mask = mask;
    parent.addChild(mask, layer);
    return layer;
  }

  // Light and shadow over a part, into its masked skin `layer`: its
  // outline (`path`) stroked soft and shifted away from the light - darker
  // toward its far edges, its form shadow - and its edge away from the
  // light (`rimPath`) stroked soft and shifted toward it - a rim of light.
  addForm(layer, path, rimPath, { shadow = 0.5, rim = 0.5, reach = 0.2 }) {
    const form = new Graphics();
    softStroke(scaledUp(form), path, {
      width: reach,
      color: 0x000000,
      alpha: shadow,
      steps: 8,
    });
    form.position.set(-LIGHT.x * 0.06 * U, -LIGHT.y * 0.06 * U);
    const edge = new Graphics();
    softStroke(scaledUp(edge), rimPath, {
      width: 0.034,
      color: mixColors(this.look.light, 0xffffff, 0.55),
      alpha: rim,
      steps: 4,
    });
    edge.position.set(LIGHT.x * 0.014 * U, LIGHT.y * 0.014 * U);
    layer.addChild(form, edge);
  }

  // --- The parts drawn once ---

  // A soft shadow under the chin (it drops with the jaw).
  buildShadow() {
    const { half } = this;
    scaledUp(this.shadow)
      .ellipse(0.02, LIP_Y + this.look.shape.jaw + 0.1, half * 0.78, 0.065)
      .fill({ fill: this.fills.dark, alpha: 0.6 });
  }

  // The lower jaw, shut (update drops it): pale, lit from the upper left,
  // its skin of smaller scales, a form shadow and a rim of light, folds of
  // skin across a monitor's throat, its lip scales along the top and two
  // long chin shields down the middle, each raised off the skin.
  buildJaw() {
    const { look, half } = this;
    const { shape, breadth } = look;
    const top = LIP_Y + 0.02;
    const base = new Graphics();
    this.jawPath(scaledUp(base), top).fill({ fill: this.fills.jaw });
    this.jaw.addChild(base);
    const skin = this.addSkin(
      this.jaw,
      (g) => this.jawPath(g, top),
      0.75,
      0.5,
      0.35,
    );
    this.addForm(
      skin,
      (g) => this.jawPath(g, top),
      (g) => this.jawRimPath(g, top),
      { shadow: 0.45, rim: 0.4, reach: 0.16 },
    );

    const mottling = new Graphics();
    this.mottle(scaledUp(mottling), (i) => ({
      x: (hash(i, look.seed + 2) - 0.5) * half * 1.6,
      y: top + hash(look.seed + 2, i) * shape.jaw,
    }), 8, 0.6);
    skin.addChild(mottling);

    // Folds of loose skin across the throat: each a shadow line with the
    // light catching the fold's edge below it.
    const folds = new Graphics();
    const f = scaledUp(folds);
    for (let i = 0; i < shape.folds; i += 1) {
      const y = top + shape.jaw * (0.5 + i * 0.16);
      const span = half * shape.jawWidth * (0.82 - i * 0.14);
      const fold = (g, dy) =>
        g
          .moveTo(-span, y + dy - 0.02)
          .quadraticCurveTo(0, y + dy + 0.035, span, y + dy - 0.02);
      fold(f, 0).stroke({ width: 0.008, color: 0x000000, alpha: 0.3, cap: "round" });
      fold(f, 0.008).stroke({
        width: 0.005,
        color: 0xffffff,
        alpha: 0.22,
        cap: "round",
      });
    }
    // The skin creased at the corners of the mouth.
    [-1, 1].forEach((side) => {
      const x = side * half * shape.jawWidth * 0.92;
      f.moveTo(x, top + 0.01)
        .quadraticCurveTo(x - side * 0.012, top + 0.05, x - side * 0.04, top + 0.075)
        .stroke({ width: 0.006, color: 0x000000, alpha: 0.3, cap: "round" });
    });
    skin.addChild(folds);

    const details = new Graphics();
    const g = scaledUp(details);
    [-1, 1].forEach((side) => {
      for (let i = 0; i < 4; i += 1) {
        const x0 = side * (0.04 + i * 0.095) * breadth;
        const x1 = side * (0.13 + i * 0.095) * breadth;
        const y0 = top + 0.025 * (1 - (x0 / half) ** 2);
        const y1 = top + 0.025 * (1 - (x1 / half) ** 2);
        this.raised(
          g,
          (gg) =>
            gg.poly([x0, y0 + 0.005, x1, y1 + 0.005, x1, y1 + 0.055, x0, y0 + 0.06]),
          this.shade(look.belly, i, side + 5, 0.12),
          { sheen: 0.4, gap: 0.18 },
        );
      }
      this.raised(
        g,
        (gg) =>
          gg.poly([
            side * 0.01,
            top + 0.11,
            side * 0.06 * breadth,
            top + 0.1,
            side * 0.045 * breadth,
            top + 0.21,
            side * 0.01,
            top + 0.225,
          ]),
        mixColors(look.belly, look.light, 0.12),
        { sheen: 0.3, gap: 0.12 },
      );
    });
    this.jawPath(g, top).stroke({
      width: 0.016,
      color: look.outline,
      join: "round",
    });
    this.jaw.addChild(details);
  }

  // The upper lip's shadow: soft, over the top of the lower jaw when it's
  // shut, down into the mouth and over the teeth's roots when it's open.
  buildLipShadow() {
    scaledUp(this.lipShadow)
      .ellipse(
        0.02 * this.look.breadth,
        LIP_Y + 0.045,
        this.half * this.look.shape.jawWidth * 0.92,
        0.065,
      )
      .fill({ fill: this.fills.dark, alpha: 0.6 });
  }

  // The upper head: its skin's colors shading dark to pale, its scales,
  // lit from the upper left - a glow there, a form shadow to the lower
  // right, a rim of light down its right cheek, the sockets of its eyes
  // sunk in shadow; a snake's dark stripe back from each eye, creases at
  // the corners of its mouth and under its eyes; then, raised off it, the
  // big plates of a snake's head, the lip scales, its venom spots, a
  // crocodile's nostril knob, the nostrils, a snake's heat pits, a
  // monitor's ears - and its outline.
  buildUpper() {
    const { look, half } = this;
    const { shape, breadth } = look;
    const sy = (y) => this.sy(y);
    const eyeX = half * shape.eyeX;
    const r = look.eyeR;
    const upperPath = (g) => this.upperPath(g);

    const base = new Graphics();
    upperPath(scaledUp(base)).fill({ fill: this.fills.upper });
    this.upper.addChild(base);
    const skin = this.addSkin(this.upper, upperPath, 1, 0.65, 0.42);

    const shading = new Graphics();
    const s = scaledUp(shading);
    // The light: a broad glow over the upper left of the crown, a brighter
    // spot in it.
    s.ellipse(-0.14 * breadth, sy(-0.3), half * 0.78, 0.2).fill({
      fill: this.fills.glow,
      alpha: 0.32,
    });
    s.ellipse(-0.2 * breadth, sy(-0.37), 0.13, 0.05).fill({
      fill: this.fills.glow,
      alpha: 0.25,
    });
    // Mottling: big soft patches a little darker or lighter, so the skin
    // isn't all of a piece.
    this.mottle(s, (i) => ({
      x: (hash(i, look.seed) - 0.5) * breadth * 0.95,
      y: sy(-0.44 + hash(look.seed, i) * 0.52),
    }));
    // The eyes sunk in their sockets.
    [-1, 1].forEach((side) => {
      s.ellipse(side * eyeX + 0.008, look.eyeY + 0.014, r * 2.3, r * 2).fill({
        fill: this.fills.dark,
        alpha: 0.5,
      });
    });
    // A snake's dark stripe back from each eye, soft-edged.
    if (look.marks === "stripes") {
      [-1, 1].forEach((side) => {
        const x = side * eyeX;
        const y = look.eyeY;
        const stripe = (g) =>
          g.poly([
            x,
            y - r * 0.5,
            side * half * 0.97,
            LIP_Y - 0.12,
            side * half * 0.95,
            LIP_Y - 0.02,
            x,
            y + r * 0.6,
          ]);
        softStroke(s, stripe, {
          width: 0.03,
          color: look.dark,
          alpha: 0.35,
          steps: 4,
        });
        stripe(s).fill({ color: look.dark, alpha: 0.55 });
      });
    }
    // Creases: at the corners of the mouth and under each eye - a shadow
    // line, the light catching the skin's edge just above it.
    // `points` - [x0, y0, cx, cy, x1, y1], a curve.
    const crease = ([x0, y0, cx, cy, x1, y1]) => {
      [
        [0, 0, 0.007, 0x000000, 0.32],
        [-0.003, -0.006, 0.004, 0xffffff, 0.2],
      ].forEach(([dx, dy, width, color, alpha]) => {
        s.moveTo(x0 + dx, y0 + dy)
          .quadraticCurveTo(cx + dx, cy + dy, x1 + dx, y1 + dy)
          .stroke({ width, color, alpha, cap: "round" });
      });
    };
    [-1, 1].forEach((side) => {
      const x = side * half * 0.9;
      crease([
        x,
        LIP_Y - 0.035,
        x - side * 0.03,
        LIP_Y - 0.08,
        x - side * 0.035,
        LIP_Y - 0.13,
      ]);
      [1.75, 2.1].forEach((at, i) => {
        const ex = side * eyeX;
        const reach = r * (1.1 - i * 0.2);
        crease([
          ex - reach,
          look.eyeY + r * at * 0.72,
          ex,
          look.eyeY + r * at,
          ex + reach,
          look.eyeY + r * at * 0.72,
        ]);
      });
    });
    skin.addChild(shading);
    this.addForm(skin, upperPath, (g) => this.upperRimPath(g), {
      shadow: 0.55,
      rim: 0.55,
      reach: 0.22,
    });

    const details = new Graphics();
    const g = scaledUp(details);
    // The big plates down the middle of a snake's head: parietals at the
    // crown, the frontal, the supraoculars over the eyes, prefrontals,
    // internasals and the rostral at the tip of the snout - each raised.
    const plate = (points, i) => {
      if (!shape.plates) return;
      this.raised(
        g,
        (gg) =>
          gg.poly(points.map((value, k) => (k % 2 === 0 ? value * breadth : sy(value)))),
        this.shade(mixColors(look.middle, look.light, 0.12), i, 11, 0.14),
        { sheen: 0.5, gap: 0.3 },
      );
    };
    [-1, 1].forEach((side) => {
      plate([side * 0.15, -0.43, side * 0.012, -0.405, side * 0.018, -0.34, side * 0.13, -0.335], side + 10);
      plate([side * 0.1, -0.33, side * 0.29, -0.3, side * 0.35, -0.225, side * 0.12, -0.2], side + 20);
      plate(
        [side * 0.012, -0.075, side * 0.09, -0.155, side * 0.2, -0.12, side * 0.18, -0.035, side * 0.03, -0.022],
        side + 30,
      );
      plate([side * 0.012, -0.012, side * 0.13, -0.022, side * 0.12, 0.032, side * 0.015, 0.042], side + 40);
    });
    plate([-0.075, -0.33, 0.075, -0.33, 0.085, -0.165, 0, -0.085, -0.085, -0.165], 50);
    plate([-0.052, 0.05, 0.052, 0.05, 0.048, LIP_Y + 0.022, 0, LIP_Y + 0.042, -0.048, LIP_Y + 0.022], 60);

    // Lip scales all along the upper lip.
    [-1, 1].forEach((side) => {
      for (let i = 0; i < 5; i += 1) {
        const x0 = side * (0.06 + i * 0.083) * breadth;
        const x1 = side * (0.14 + i * 0.083) * breadth;
        this.raised(
          g,
          (gg) =>
            gg.poly([
              x0,
              this.lipAt(x0) - 0.055,
              x1,
              this.lipAt(x1) - 0.052,
              x1,
              this.lipAt(x1) - 0.004,
              x0,
              this.lipAt(x0) - 0.004,
            ]),
          this.shade(mixColors(look.light, look.belly, 0.4), i, side),
          { sheen: 0.45, gap: 0.2 },
        );
      }
    });

    // Its own venom spots, over scales and plates alike - pale in the
    // middle, as on its back, and glossy.
    if (look.venom) {
      const pale = mixColors(look.venom, 0xffffff, 0.3);
      look.spots.forEach(({ x, y, rx, ry }) => {
        const spot = (gg) => gg.ellipse(x * breadth, sy(y), rx, ry);
        spot(g)
          .fill({ color: look.venom })
          .stroke({ width: 0.004, color: 0x0a0a0c, alpha: 0.8 });
        g.ellipse(x * breadth, sy(y), rx * 0.5, ry * 0.5).fill({
          color: pale,
          alpha: 0.55,
        });
        spot(g).fill({ fill: this.fills.sheen, alpha: 0.4 });
      });
    }

    // Nostrils, rimmed and raised - a crocodile's up on a knob at the top
    // of its snout; a snake's heat pits below its eyes.
    const nostrilY = shape.nostrilY;
    if (shape.knob) {
      g.ellipse(0.01, nostrilY + 0.014, 0.15 * breadth, 0.06).fill({
        fill: this.fills.dark,
        alpha: 0.45,
      });
      g.ellipse(0, nostrilY, 0.14 * breadth, 0.055)
        .fill({ fill: this.fills.dome })
        .stroke(this.fine(0.6));
    }
    [-1, 1].forEach((side) => {
      const x = side * 0.085 * breadth;
      this.raised(
        g,
        (gg) => gg.ellipse(x, nostrilY, 0.03, 0.022),
        mixColors(look.light, look.belly, 0.3),
        { sheen: 0.55, gap: 0.25 },
      );
      g.ellipse(x + side * 0.005, nostrilY + 0.002, 0.016, 0.011).fill({
        color: PUPIL_COLOR,
        alpha: 0.9,
      });
      g.moveTo(x + side * 0.005 - 0.012, nostrilY + 0.006)
        .quadraticCurveTo(x + side * 0.005, nostrilY + 0.014, x + side * 0.005 + 0.012, nostrilY + 0.006)
        .stroke({ width: 0.003, color: 0xffffff, alpha: 0.35, cap: "round" });
      if (look.pits) {
        g.ellipse(side * 0.25 * breadth, 0.0, 0.026, 0.02).fill({
          fill: this.fills.dark,
          alpha: 0.5,
        });
        g.ellipse(side * 0.25 * breadth, 0.0, 0.02, 0.014).fill({
          color: PUPIL_COLOR,
          alpha: 0.8,
        });
      }
    });

    // Its ears, a monitor's: deep openings low at the back of each cheek,
    // the light catching their far rim.
    if (look.ears) {
      [-1, 1].forEach((side) => {
        const x = side * half * 0.9;
        const y = LIP_Y - 0.11;
        g.ellipse(x, y, 0.026, 0.044)
          .fill({ color: look.dark })
          .stroke(this.fine(0.6));
        g.ellipse(x - 0.004, y - 0.006, 0.018, 0.032).fill({
          fill: this.fills.dark,
          alpha: 0.9,
        });
        g.moveTo(x + 0.02, y - 0.02)
          .quadraticCurveTo(x + 0.026, y + 0.02, x + 0.004, y + 0.04)
          .stroke({ width: 0.004, color: look.light, alpha: 0.45, cap: "round" });
      });
    }

    upperPath(g).stroke({ width: 0.016, color: look.outline, join: "round" });
    this.upper.addChild(details);
  }

  // One eye (`side` -1 left, 1 right), its own: its own layers in a view
  // centered on it - a crocodile's raised bump with its little bony
  // knobs; the eyeball - a dark rim (a sharp-sighted one's big eyes, a
  // wide rim of their own color), the iris lit from within and darker round
  // its edge, fibers and flecks in it; the slit pupil (squeezed narrow as
  // it bites, see update); the cornea - the lid's shadow over its top, its
  // gloss and glints, cut to the eyeball; the lower lid, beaded with
  // scales, wet along its edge (a snake has none: a clear scale over the
  // eye instead); the brow's hood over it (a monitor's heavier, a snake's
  // slight) - it narrows the eye as it bites; a burrower's pale shield.
  buildEye(side) {
    const { look, half } = this;
    const r = look.eyeR;
    const k = r / 0.078;
    const view = new Container();
    view.position.set(side * half * look.shape.eyeX * U, look.eyeY * U);

    const ball = new Graphics();
    const b = scaledUp(ball);
    if (look.marks === "bumps") {
      b.ellipse(0.014, 0.02, r * 1.8, r * 1.7).fill({
        fill: this.fills.dark,
        alpha: 0.55,
      });
      b.circle(0, 0, r * 1.6)
        .fill({ fill: this.fills.dome })
        .stroke(this.fine(0.6));
      for (let n = 0; n < 9; n += 1) {
        const angle = (n / 9) * Math.PI * 2 + (hash(n, side) - 0.5) * 0.3;
        const x = Math.cos(angle) * r * 1.4;
        const y = Math.sin(angle) * r * 1.4;
        const size = r * (0.15 + 0.07 * hash(side, n));
        this.raised(
          b,
          (gg) => gg.ellipse(x, y, size, size * 0.85),
          this.shade(mixColors(look.middle, look.light, 0.2), n, side + 2),
          { sheen: 0.4, gap: 0.12, edge: 0.25 },
        );
      }
    }
    b.ellipse(0.004, 0.008, r * 1.75, r * 1.6).fill({
      fill: this.fills.dark,
      alpha: 0.7,
    });
    b.circle(0, 0, r * (look.sharp ? 1.22 : 1.12)).fill({
      color: look.sharp ? mixColors(look.eye, 0x000000, 0.3) : look.outline,
    });
    b.circle(0, 0, r * 1.08).fill({ color: this.irisDark });
    b.circle(0, 0, r).fill({ fill: this.fills.iris });
    const rays = look.sharp ? 22 : 16;
    for (let n = 0; n < rays; n += 1) {
      const angle = (n / rays) * Math.PI * 2 + hash(n, side) * 0.3;
      const reach = r * (0.77 + hash(side, n) * 0.2);
      b.moveTo(Math.cos(angle) * r * 0.42, Math.sin(angle) * r * 0.42)
        .lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach)
        .stroke({
          width: 0.004 * k,
          color: this.irisDark,
          alpha: look.sharp ? 0.6 : 0.42,
        });
    }
    for (let n = 0; n < 26; n += 1) {
      const angle = hash(n, side + 3) * Math.PI * 2;
      const at = r * (0.3 + 0.6 * hash(side + 3, n));
      b.circle(Math.cos(angle) * at, Math.sin(angle) * at, r * (0.025 + 0.03 * hash(n, 8))).fill({
        color: n % 3 === 0 ? mixColors(look.eye, 0xffffff, 0.5) : this.irisDark,
        alpha: 0.45,
      });
    }
    b.circle(0, 0, r * 0.5).stroke({
      width: 0.004 * k,
      color: this.irisDark,
      alpha: 0.3,
    });

    const pupil = new Graphics();
    scaledUp(pupil)
      .ellipse(0, 0, 0.024 * k * 1.6, r * 0.96)
      .fill({ color: this.irisDark, alpha: 0.5 })
      .ellipse(0, 0, 0.024 * k, r * 0.9)
      .fill({ color: PUPIL_COLOR });

    const corneaMask = new Graphics();
    scaledUp(corneaMask).circle(0, 0, r * 1.08).fill({ color: 0xffffff });
    const cornea = new Graphics();
    scaledUp(cornea)
      .ellipse(0, -r * 0.9, r * 1.25, r * 0.65)
      .fill({ fill: this.fills.dark, alpha: 0.75 })
      .circle(0, 0, r * 1.05)
      .fill({ fill: this.fills.sheen, alpha: 0.4 })
      .ellipse(-r * 0.41, -r * 0.46, r * 0.28, r * 0.19)
      .fill({ color: 0xffffff, alpha: 0.85 })
      .ellipse(-r * 0.12, -r * 0.62, r * 0.1, r * 0.06)
      .fill({ color: 0xffffff, alpha: 0.5 })
      .ellipse(r * 0.36, r * 0.44, r * 0.26, r * 0.14)
      .fill({ fill: this.fills.glow, alpha: 0.35 })
      .circle(r * 0.38, r * 0.41, r * 0.08)
      .fill({ color: 0xffffff, alpha: 0.45 });
    cornea.mask = corneaMask;

    // The lower lid - or a snake's clear scale.
    const lower = new Graphics();
    const l = scaledUp(lower);
    if (look.shape.snake) {
      l.circle(0, 0, r * 1.14).stroke({
        width: 0.006,
        color: mixColors(look.light, 0xffffff, 0.4),
        alpha: 0.5,
      });
    } else {
      const lid = (g) =>
        g
          .moveTo(-r * 1.2, r * 0.5)
          .quadraticCurveTo(0, r * 1.62, r * 1.2, r * 0.5)
          .quadraticCurveTo(0, r * 1.22, -r * 1.2, r * 0.5)
          .closePath();
      this.raised(l, lid, mixColors(look.light, look.belly, 0.3), {
        sheen: 0.4,
        gap: 0.25,
      });
      for (let n = 0; n < 7; n += 1) {
        const t = (n + 0.5) / 7;
        const x = -r * 1.2 + r * 2.4 * t;
        const y = r * 0.5 * ((1 - t) ** 2 + t ** 2) + 2 * (1 - t) * t * r * 1.42;
        this.raised(
          l,
          (gg) => gg.circle(x, y, r * 0.075),
          this.shade(mixColors(look.light, look.belly, 0.3), n, side),
          { sheen: 0.4, gap: 0.06, edge: 0.18 },
        );
      }
      l.moveTo(-r * 1.05, r * 0.56)
        .quadraticCurveTo(0, r * 1.2, r * 1.05, r * 0.56)
        .stroke({ width: 0.004, color: 0xffffff, alpha: 0.5, cap: "round" });
    }

    // The brow's hood over the top of the eye: lit along its top, the
    // thickness of the lid dark along its edge - beaded with scales on a
    // monitor's heavy brow.
    const brow = look.marks === "brow" ? 1.25 : look.shape.snake ? 0.85 : 1;
    const hood = new Graphics();
    const h = scaledUp(hood);
    h.moveTo(-r * 1.44, -r * 0.15)
      .bezierCurveTo(-r * 1.15, -r * 1.54 * brow, r * 1.15, -r * 1.54 * brow, r * 1.44, -r * 0.15)
      .bezierCurveTo(r * 0.9, -r * 0.77 * brow, -r * 0.9, -r * 0.77 * brow, -r * 1.44, -r * 0.15)
      .closePath()
      .fill({ fill: this.fills.hood })
      .stroke(this.fine(0.7));
    h.moveTo(r * 1.3, -r * 0.24)
      .bezierCurveTo(r * 0.86, -r * 0.83 * brow, -r * 0.86, -r * 0.83 * brow, -r * 1.3, -r * 0.24)
      .stroke({ width: 0.01, color: 0x000000, alpha: 0.4, cap: "round" });
    h.moveTo(-r * 1.3, -r * 0.4)
      .bezierCurveTo(-r * 1.05, -r * 1.42 * brow, r * 0.3, -r * 1.48 * brow, r * 0.9, -r * 1.1 * brow)
      .stroke({
        width: 0.006,
        color: mixColors(look.light, 0xffffff, 0.4),
        alpha: 0.4,
        cap: "round",
      });
    if (look.marks === "brow") {
      for (let n = 0; n < 6; n += 1) {
        const t = (n + 0.5) / 6;
        const x = -r * 1.1 + r * 2.2 * t;
        const y = -r * (0.62 + 0.6 * Math.sin(Math.PI * t)) * brow;
        this.raised(
          h,
          (gg) => gg.circle(x, y, r * 0.1),
          this.shade(mixColors(look.middle, look.light, 0.1), n, side + 9),
          { sheen: 0.4, gap: 0.08, edge: 0.2 },
        );
      }
    }

    view.addChild(ball, pupil, corneaMask, cornea, lower, hood);

    // A burrower's shield: a pale, half-clear scale over the eye.
    if (look.shield) {
      const shield = new Graphics();
      const sh = scaledUp(shield);
      sh.ellipse(0, 0, r * 1.3, r * 1.4)
        .fill({ color: mixColors(look.light, 0xffffff, 0.5), alpha: 0.5 })
        .stroke(this.fine(0.5));
      sh.ellipse(0, 0, r * 1.3, r * 1.4).fill({
        fill: this.fills.sheen,
        alpha: 0.5,
      });
      view.addChild(shield);
    }
    return { view, pupil, hood, lower, r };
  }

  // --- The parts redrawn as it bites ---

  // A tooth from `root` to `tip` (down for an upper one, up for a lower),
  // `width` wide at the root, bent `bend` at the tip: ivory to its tip,
  // yellowed at the root - some older, more yellowed - the half away from
  // the light in shade, a shine down the half toward it.
  drawTooth(g, x, root, tip, width, bend, i, up) {
    const mid = root + (tip - root) * 0.55;
    const tooth = (gg) =>
      gg
        .moveTo(x - width / 2, root)
        .quadraticCurveTo(x - width * 0.48, mid, x + bend, tip)
        .quadraticCurveTo(x + width * 0.48, mid, x + width / 2, root)
        .closePath();
    tooth(g).fill({ fill: up ? this.fills.toothUp : this.fills.toothDown });
    const age = hash(i, up ? 17 : 13);
    if (age > 0.45) tooth(g).fill({ color: 0xc9a86a, alpha: (age - 0.45) * 0.4 });
    g.moveTo(x + width * 0.06, root)
      .quadraticCurveTo(x + width * 0.1, mid, x + bend, tip)
      .quadraticCurveTo(x + width * 0.48, mid, x + width / 2, root)
      .closePath()
      .fill({ color: TOOTH_SHADE, alpha: 0.28 });
    tooth(g).stroke({ width: 0.0035, color: 0x3a2a1a, alpha: 0.6, join: "round" });
    g.moveTo(x - width * 0.22, root + (tip - root) * 0.15)
      .quadraticCurveTo(x - width * 0.26, mid, x + bend * 0.6, tip - (tip - root) * 0.14)
      .stroke({
        width: Math.max(0.003, width * 0.16),
        color: 0xffffff,
        alpha: 0.75,
        cap: "round",
      });
  }

  // The lower teeth into `g`, rising from the lower jaw's lip as it opens
  // (its top at `jawTop`) - a crocodile's always out, up over its upper
  // lip - their roots in shadow in the gum.
  drawLowerTeeth(g, open, jawTop) {
    const { look } = this;
    const { grin } = look.shape;
    look.lowerTeeth.forEach(({ x, length, width }, i) => {
      const tx = x * look.breadth;
      const root = jawTop + 0.012;
      const tip = jawTop - length * (grin ? 1.6 : Math.min(1, open * 2));
      g.ellipse(tx, root - 0.004, width * 0.75, 0.01).fill({
        fill: this.fills.dark,
        alpha: 0.4,
      });
      this.drawTooth(g, tx, root, tip, width, (hash(i, 23) - 0.5) * width * 0.5, i, true);
    });
  }

  // The mouth, open between the jaws: red at its rim going dark down the
  // throat, the ridges of its palate, shadowed at its corners; on its floor
  // a snake's glottis, or a fleshy tongue (a sniffer's forked one is out -
  // see drawTongue); gums along both jaws, the lower teeth rising, strands
  // of saliva stretching between them.
  // All of it cut to the opening (mouthMask), the jaw's lip and the lower
  // teeth on it let through below.
  drawMouth(open) {
    this.mouth.clear();
    this.mouthMask.clear();
    const drop = JAW_DROP * open;
    if (drop <= 0.01) return;
    const g = scaledUp(this.mouth);
    const { look, half } = this;
    const jawTop = LIP_Y + 0.02 + drop;
    const w = half * 0.76;
    const sideY = LIP_Y + 0.02 + drop * 0.5;
    const cavity = (gg, below = 0) =>
      gg
        .moveTo(-w, LIP_Y + 0.01)
        .quadraticCurveTo(0, LIP_Y + 0.08, w, LIP_Y + 0.01)
        .bezierCurveTo(w * 1.04, sideY, w * 0.98, jawTop, w * 0.86, jawTop + 0.012 + below)
        .quadraticCurveTo(0, jawTop + 0.05 + below, -w * 0.86, jawTop + 0.012 + below)
        .bezierCurveTo(-w * 0.98, jawTop, -w * 1.04, sideY, -w, LIP_Y + 0.01)
        .closePath();
    cavity(scaledUp(this.mouthMask), 0.03).fill({ color: 0xffffff });
    cavity(g).fill({ fill: this.fills.throat });
    const reveal = Math.min(1, drop / 0.15);
    for (let i = 0; i < 4; i += 1) {
      const y = LIP_Y + 0.07 + i * 0.024 * reveal;
      const span = w * (0.62 - i * 0.1);
      g.moveTo(-span, y - 0.012)
        .quadraticCurveTo(0, y + 0.014, span, y - 0.012)
        .stroke({ width: 0.007, color: 0xd9858a, alpha: 0.28 * reveal, cap: "round" });
    }
    g.moveTo(0, LIP_Y + 0.06)
      .lineTo(0, LIP_Y + 0.06 + 0.08 * reveal)
      .stroke({ width: 0.004, color: 0x2a080b, alpha: 0.4 * reveal });
    g.ellipse(0, LIP_Y + drop * 0.5 + 0.045, half * 0.3, drop * 0.3 + 0.01).fill({
      fill: this.fills.dark,
      alpha: 0.85,
    });
    [-1, 1].forEach((side) => {
      g.ellipse(side * w * 0.95, sideY, 0.08, drop * 0.55 + 0.03).fill({
        fill: this.fills.dark,
        alpha: 0.8,
      });
    });

    // On the floor of the mouth.
    const floor = jawTop - 0.004;
    const rise = Math.min(drop * 0.35, 0.06);
    if (look.shape.snake) {
      const y = floor - rise * 0.9;
      g.ellipse(0, y, 0.032, 0.05 * reveal + 0.01)
        .fill({ fill: this.fills.flesh })
        .stroke({ width: 0.003, color: 0x2a080b, alpha: 0.5 });
      g.moveTo(0, y - 0.03 * reveal)
        .lineTo(0, y + 0.02 * reveal)
        .stroke({ width: 0.006, color: 0x14030a, alpha: 0.8, cap: "round" });
    } else if (!look.tongue) {
      const tongue = (gg) =>
        gg
          .moveTo(-w * 0.5, floor)
          .bezierCurveTo(-w * 0.48, floor - rise * 1.3, w * 0.48, floor - rise * 1.3, w * 0.5, floor)
          .quadraticCurveTo(0, floor + 0.02, -w * 0.5, floor)
          .closePath();
      tongue(g).fill({ fill: this.fills.flesh });
      g.moveTo(0, floor - rise * 0.85)
        .lineTo(0, floor)
        .stroke({ width: 0.004, color: 0x4a1218, alpha: 0.5, cap: "round" });
      g.ellipse(-w * 0.15, floor - rise * 0.7, w * 0.18, rise * 0.25).fill({
        fill: this.fills.glow,
        alpha: 0.3,
      });
    }

    // Gums along the upper lip and along the lower jaw.
    g.moveTo(-w * 0.95, LIP_Y + 0.01)
      .quadraticCurveTo(0, LIP_Y + 0.1, w * 0.95, LIP_Y + 0.01)
      .quadraticCurveTo(0, LIP_Y + 0.06, -w * 0.95, LIP_Y + 0.01)
      .closePath()
      .fill({ fill: this.fills.gum });
    g.moveTo(-w * 0.9, jawTop + 0.012)
      .quadraticCurveTo(0, jawTop - 0.03, w * 0.9, jawTop + 0.012)
      .quadraticCurveTo(0, jawTop + 0.03, -w * 0.9, jawTop + 0.012)
      .closePath()
      .fill({ fill: this.fills.gum });
    g.moveTo(-w * 0.9, jawTop + 0.012)
      .quadraticCurveTo(0, jawTop - 0.03, w * 0.9, jawTop + 0.012)
      .stroke({ width: 0.004, color: 0x4a1218, alpha: 0.45 });

    if (!look.shape.grin) this.drawLowerTeeth(g, open, jawTop);

    if (drop > 0.06) {
      [-0.2, 0.06, 0.24].forEach((at, i) => {
        const x = at * look.breadth;
        const top = this.lipAt(x) + 0.03;
        const bottom = jawTop - 0.004;
        const sag = (bottom - top) * (0.55 + 0.15 * hash(i, 3));
        g.moveTo(x, top)
          .quadraticCurveTo(x + 0.02 * (hash(i, 7) - 0.5), top + sag, x + 0.006, bottom)
          .stroke({ width: 0.004, color: 0xffffff, alpha: 0.4 });
        g.circle(x + 0.004, top + sag * 0.6, 0.007).fill({
          color: 0xffffff,
          alpha: 0.3,
        });
        g.circle(x + 0.002, top + sag * 0.6 - 0.002, 0.0025).fill({
          color: 0xffffff,
          alpha: 0.8,
        });
      });
    }
  }

  // A sniffer's tongue: out through the notch in the upper lip, over the
  // lower lip, forked, flicking - darker along its edges, a sheen down its
  // middle.
  drawTongue(open, elapsed) {
    this.tongue.clear();
    const { look } = this;
    if (!look.tongue) return;
    const g = scaledUp(this.tongue);
    const drop = JAW_DROP * open;
    const flick = Math.sin(elapsed / 70);
    const reach = TONGUE_REACH * (0.75 + 0.25 * Math.abs(flick));
    const baseY = LIP_Y + 0.03;
    const fork = baseY + reach * 0.72 + drop * 0.6;
    const tip = baseY + reach + drop * 0.6;
    const sway = 0.015 * flick;
    g.moveTo(-0.022, baseY)
      .quadraticCurveTo(-0.02 + sway, (baseY + fork) / 2, -0.016 + sway, fork)
      .quadraticCurveTo(-0.04 + sway, fork + 0.04, -0.055 + sway * 2, tip)
      .lineTo(-0.006 + sway, fork + 0.025)
      .lineTo(0.006 + sway, fork + 0.025)
      .lineTo(0.055 + sway * 2, tip)
      .quadraticCurveTo(0.04 + sway, fork + 0.04, 0.016 + sway, fork)
      .quadraticCurveTo(0.02 + sway, (baseY + fork) / 2, 0.022, baseY)
      .closePath()
      .fill({ color: look.tongueColor })
      .stroke({
        width: 0.006,
        color: mixColors(look.tongueColor, 0x000000, 0.45),
        alpha: 0.8,
        join: "round",
      });
    g.moveTo(-0.006, baseY + 0.01)
      .lineTo(sway - 0.004, fork - 0.01)
      .stroke({ width: 0.008, color: 0xffffff, alpha: 0.28, cap: "round" });
  }

  // The upper teeth, hanging from the upper lip - their roots under it -
  // coming out more as the jaw drops; fangs curving in; a venomous one's
  // dripping.
  drawUpperTeeth(open, elapsed) {
    this.upperTeeth.clear();
    const g = scaledUp(this.upperTeeth);
    const { look } = this;
    const { grin } = look.shape;
    look.teeth.forEach(({ x, length, width, fang }, i) => {
      const tx = x * look.breadth;
      const root = this.lipAt(tx) - 0.02;
      const shown = grin ? length : length * (0.45 + 0.55 * Math.min(1, open * 2));
      const tip = this.lipAt(tx) + shown;
      const bend = fang ? -Math.sign(tx) * 0.014 : (hash(i, 29) - 0.5) * width * 0.5;
      this.drawTooth(g, tx, root, tip, width, bend, i, false);
      if (look.venom && (fang || i % 4 === 1)) {
        const drip = (elapsed / 1100 + hash(i, 2)) % 1;
        const y = tip + 0.01 + drip * 0.14;
        const r = 0.011 * (1 - drip * 0.3);
        g.moveTo(tx + bend, y - r * 2.4)
          .quadraticCurveTo(tx + bend + r * 1.1, y - r * 0.4, tx + bend, y + r)
          .quadraticCurveTo(tx + bend - r * 1.1, y - r * 0.4, tx + bend, y - r * 2.4)
          .closePath()
          .fill({ color: look.venom, alpha: 1 - drip * 0.8 });
        g.circle(tx + bend - r * 0.3, y - r * 0.3, r * 0.3).fill({
          color: 0xffffff,
          alpha: 0.6 * (1 - drip),
        });
      }
    });
  }

  // A crocodile's lower teeth, out over its upper lip even with its mouth
  // shut.
  drawGrin(open) {
    this.grin.clear();
    if (!this.look.shape.grin) return;
    this.drawLowerTeeth(scaledUp(this.grin), open, LIP_Y + 0.02 + JAW_DROP * open);
  }
}
