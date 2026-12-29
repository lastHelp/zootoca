import { destroyTree } from "../helpers/destroyTree.js";
import { BodySpine } from "./bodySpine.js";
import { LegGait } from "./legGait.js";
import { getMovementStyle } from "./movementStyles.js";
import { dropCachedLook } from "./lizardCache.js";
import { createSmoothPath, solveTwoBoneIK } from "../helpers/geometry.js";
import { Terrain } from "../helpers/terrain.js";
import { moverWith } from "../helpers/features.js";
import { TURNS_PER_PHASE } from "../helpers/turns.js";
import { TICK_HUNGER } from "../helpers/ticks.js";
import { drawTick } from "../helpers/icons.js";
import {
  DEFAULT_HUNGER,
  FEATURES,
  TAIL_REGROW_PHASES,
  SHED_EVERY_PHASES,
} from "../settings.js";
import { getAnimator } from "../helpers/animator.js";
export { FEATURES, SHED_EVERY_PHASES };

const OUTLINE_COLORS = [0x214b35, 0x263d2a, 0x173d31, 0x4c3326];
const BODY_PALETTES = [
  [0xb8d86a, 0x5d9b4a, 0x214b35],
  [0xa4d18a, 0x4b936b, 0x183f3c],
  [0xd0d96c, 0x719d42, 0x315c32],
  [0x9bd0a4, 0x4f9b7a, 0x1d4d49],
];
// A lizard takes after the tile it is born on: it gets one of that
// terrain's 3 palettes at random, [light, middle, dark] like BODY_PALETTES -
// blending in with the ground. A mountain has none: a lizard born there
// climbs, and a climber's skin is its own (see CLIMBER_SKIN_TINT). A tile
// without terrain gets BODY_PALETTES.
const TERRAIN_BODY_PALETTES = {
  [Terrain.SEA]: [
    [0x8fd3e8, 0x3f8fb8, 0x1b4a6e],
    [0x9be0d6, 0x3aa5a0, 0x1a5560],
    [0xa9c8f0, 0x5b82c8, 0x2a3f7a],
  ],
  [Terrain.STEPPE]: [
    [0xe3d98a, 0xa8a04a, 0x5c5a26],
    [0xcfd88a, 0x93a850, 0x4a5c2a],
    [0xe8c97a, 0xb58f45, 0x6b4f24],
  ],
  [Terrain.FOREST]: [
    [0x8fcf7a, 0x3f8f4a, 0x1a4a2a],
    [0x6fb87a, 0x2f7a52, 0x15402f],
    [0xa6c46a, 0x5a8a3a, 0x2a4a20],
  ],
  [Terrain.DESERT]: [
    [0xf0d08a, 0xd49a4a, 0x8a5a28],
    [0xf2c27a, 0xc7743c, 0x7a3f22],
    [0xe8d9a0, 0xc2a35c, 0x7a6234],
  ],
};
// What a camouflaged lizard blends into: the colors of each terrain's
// painted tiles (see helpers/tileArt.js) - sea blue, steppe's yellow-green
// grass, the forest's deep green, the desert's sand, the mountain's gray
// rock - each [light, middle, dark], three variants of each, the lizard
// keeping to its own pick (see Lizard.paletteIndex). Kept well apart, so a
// change of ground always shows.
const CAMOUFLAGE_PALETTES = {
  [Terrain.SEA]: [
    [0x8fd3ee, 0x4a9fcb, 0x24628f],
    [0x7fc4e6, 0x3a8cbf, 0x1f5580],
    [0xa0dcf0, 0x5cb0d8, 0x2b6f9e],
  ],
  [Terrain.STEPPE]: [
    [0xd2c874, 0x93b050, 0x4e7330],
    [0xc2b864, 0x86a84a, 0x46682e],
    [0xdacf80, 0x9bb858, 0x5a7d34],
  ],
  [Terrain.FOREST]: [
    [0x5a9a42, 0x2f6b2a, 0x1f3a1d],
    [0x4a8a35, 0x285c2b, 0x1a3319],
    [0x66a04a, 0x3b7a2e, 0x24441f],
  ],
  [Terrain.DESERT]: [
    [0xf6e2b0, 0xe6c47e, 0xb98f4c],
    [0xf3dca4, 0xdcb56c, 0xa87f3e],
    [0xfae8bc, 0xefcf8a, 0xc59a55],
  ],
  [Terrain.MOUNTAIN]: [
    [0xcdc8c0, 0x9c968c, 0x5a544c],
    [0xbcb7af, 0x8a847a, 0x4a4540],
    [0xd8d4cc, 0xa8a298, 0x65605a],
  ],
};
// Blending into a new ground takes CAMO_MS. Getting camouflage takes
// CAMO_GROW_DROP off the body's opacity (1 - fully there) - once: it stays
// that see-through from then on, whatever ground it goes over.
const CAMO_MS = 900;
const CAMO_GROW_DROP = 0.35;

// A predator (FEATURES.predator) shows as hunter's jaws, from above. Its
// head takes the shape of an alligator's or an anaconda's (HEAD_TYPES - one
// picked at random each time a lizard gets it): the head's outline blends
// over to that profile in HEAD_MORPH_MS (see morphHead). Along each side of
// its snout a row of teeth, between PRED_TEETH_MIN and PRED_TEETH_MAX of
// them a side - their number, places, sizes (PRED_TOOTH_LENGTH of this.scale
// times 0.5 or so to 1.6, a few much bigger and a few stubs), widths
// (PRED_TOOTH_WIDTH), hooks and slants all picked at random, so no two rows
// are alike (see getTeethPlan) - set between PRED_TEETH_FROM and
// PRED_TEETH_TO of the way along the head's outline (see getHeadSideAt),
// bone pale
// (PRED_TOOTH_COLOR); a jaw line (between points PRED_JAW_LINE of the
// outline, PRED_JAW_INSET inside it); and jaw muscles - the head's cheek
// swelling out past its outline between points PRED_MUSCLE_FROM and
// PRED_MUSCLE_TO of it (or as the head type says), PRED_MUSCLE_BULGE at
// the most, darkened PRED_MUSCLE_SHADE like the scales over the head.
// An anaconda has no row of teeth, though: only its fangs - see
// PRED_FANGS.
// Getting them takes PRED_GROW_MS, then PRED_BITES snaps over PRED_BITE_MS,
// the head lunging PRED_LUNGE.
const PRED_TEETH_MIN = 5;
const PRED_TEETH_MAX = 12;
const PRED_TEETH_FROM = 0.12;
const PRED_TEETH_TO = 0.95;
const PRED_TOOTH_LENGTH = 0.045;
// A monitor's teeth (see getRowTeeth): PRED_ROW_TEETH [fewest, most] a side,
// in a regular row, all much of a size - conical, blunter than a snake's.
const PRED_ROW_TEETH = [8, 11];
// A snake's fangs (see getSnakeFangs): PRED_FANGS [fewest, most] a side,
// the first PRED_FANG_AT of the way along the jaw, the next ones further
// back, the first PRED_FANG_SIZE (times PRED_TOOTH_LENGTH) long.
const PRED_FANGS = [1, 2];
const PRED_FANG_AT = 0.8;
const PRED_FANG_SIZE = 3.3;
const PRED_TOOTH_WIDTH = 0.034;
const PRED_TOOTH_COLOR = 0xf1e9cf;
const PRED_JAW_LINE = [4, 36];
const PRED_JAW_INSET = 0.035;
const PRED_MUSCLE_FROM = 2;
const PRED_MUSCLE_TO = 24;
const PRED_MUSCLE_BULGE = 0.055;
const PRED_MUSCLE_SHADE = 0.2;
// The heads: `length` (of this.scale) from the jaw to the snout's tip, how
// far back from the tip the eyes sit (`eyeAt`, 0 at the tip .. 1 at the
// jaw), and the head's half-width (of this.scale) - `knots` [how far along
// it, 0 jaw .. 1 tip, half-width] smoothed between, then a rounded end from
// `capFrom` on, `cap` wide where it starts - and its jaw muscles'
// [from, to, bulge scale], teeth's [count scale, size scale] (for chaotic
// ones), `teethStyle` - "chaos" (see getTeethPlan), "fangs" (a snake's, see
// getSnakeFangs) or "row" (a regular row, see getRowTeeth) - `tube` - how
// wide (half, of this.scale) the even tube of a body that goes with it is, 0
// for the lizard's own - `eyeMarks`, what's drawn at its eyes: "bumps",
// "stripes" or "brow" - `nostrilAt`, how far along the jaw its nostrils are
// (0 jaw .. 1 tip) and, a monitor's, `ears` (an eardrum at the back of each
// side of its head) and `neckFolds` (how many folds of loose skin across its
// neck) - see drawHeadMarks. The kinds are the keys of this list, picked
// from it at random (see pickHeadType). An alligator's is long, its snout
// broad and its end square and rounded, its eyes far back on bumps; an
// anaconda's a snake's, on a body that's a tube like a snake's, evenly thick
// from its tail to its jaw - ANACONDA_TUBE_WIDTH - its neck as wide, its
// head starting at that width and swelling only a little from there, widest
// at the eyes; a varanus's (a monitor's, a Komodo's) a long wedge as wide
// as its thick neck at the back, a little wider at the jaws, tapering gently
// to a blunt rounded snout, its nostrils well back from the tip, heavy brows
// over its eyes.
const ANACONDA_TUBE_WIDTH = 0.21;
const HEAD_TYPES = {
  alligator: {
    length: 0.5,
    eyeAt: 0.8,
    knots: [
      [0, 0.22],
      [0.14, 0.31],
      [0.5, 0.2],
      [0.82, 0.235],
    ],
    capFrom: 0.9,
    cap: 0.245,
    muscle: [1, 13, 1.1],
    teeth: [1.6, 1.25],
    teethStyle: "chaos",
    tube: 0,
    eyeMarks: "bumps",
    nostrilAt: 0.94,
  },
  anaconda: {
    length: 0.38,
    eyeAt: 0.55,
    knots: [
      [0, ANACONDA_TUBE_WIDTH],
      [0.3, 0.245],
      [0.52, 0.255],
      [0.72, 0.22],
    ],
    capFrom: 0.88,
    cap: 0.15,
    muscle: [2, 20, 0.4],
    teeth: [1, 1],
    // Fangs only, no row of teeth - see getSnakeFangs.
    teethStyle: "fangs",
    tube: ANACONDA_TUBE_WIDTH,
    eyeMarks: "stripes",
    nostrilAt: 0.94,
  },
  varanus: {
    length: 0.52,
    eyeAt: 0.6,
    knots: [
      [0, 0.22],
      [0.22, 0.255],
      [0.5, 0.21],
      [0.78, 0.155],
    ],
    capFrom: 0.9,
    cap: 0.115,
    muscle: [2, 15, 0.85],
    teeth: [1, 1],
    teethStyle: "row",
    tube: 0,
    eyeMarks: "brow",
    nostrilAt: 0.8,
    ears: true,
    neckFolds: 3,
  },
  // A scavenger's (see FEATURES.scavenger): a massive, broad skull - wide
  // at the jaws, blunt and short, its jaw muscles swollen out behind the
  // eyes. Not one a predator picks (`pick: false`, see pickHeadType).
  scavenger: {
    length: 0.44,
    eyeAt: 0.62,
    knots: [
      [0, 0.28],
      [0.25, 0.35],
      [0.55, 0.31],
      [0.8, 0.22],
    ],
    capFrom: 0.9,
    cap: 0.15,
    muscle: [1, 16, 1.15],
    teeth: [1, 1],
    teethStyle: "row",
    tube: 0,
    eyeMarks: "brow",
    nostrilAt: 0.86,
    pick: false,
  },
};
// A scavenger's body is this much wider than a plain one's (see
// getBodySides, heft).
const HEFT_WIDEN = 0.32;
// A lizard living on its fat reserve (see FEATURES.fatReserve) with more
// than PAUNCH_FROM of fat put by has a belly this much wider at its
// widest, PAUNCH_AT of the way down the body, PAUNCH_SPREAD long either
// way; it swells or slims over PAUNCH_MS (see fitPaunch).
const PAUNCH_FROM = 1;
const PAUNCH_WIDEN = 0.38;
const PAUNCH_AT = 0.56;
const PAUNCH_SPREAD = 0.24;
const PAUNCH_MS = 700;
const HEAD_MORPH_MS = 800;
// The scales (see buildScales) start this far (of this.scale) above the
// neck's base, so a head that grows long still has them to its tip.
const HEAD_ROOM = 0.62;
const PRED_GROW_MS = 1300;
const PRED_BITES = 2;
const PRED_BITE_MS = 700;
const PRED_LUNGE = 0.09;
// Venom (FEATURES.venom) is a warning coat: its skin goes VENOM_PALETTES'
// coal black ([light, middle, dark], the lizard keeping to its own pick of
// them - see paletteIndex) with a pattern of VENOM_COLORS' bright pink,
// orange or yellow - one for each lizard: dots all over it, head to rear -
// VENOM_DOTS of them at most, of every size (VENOM_DOT_SIZES, of this.scale)
// and a bit squashed or stretched, scattered at random (see getVenomDots,
// drawVenomPattern). Its tail is
// cut to VENOM_TAIL_SHARE of the length it'd have and stays thick almost to
// its tip (a taper of VENOM_TAIL_TAPER, see getTailTaper), ringed with
// bands of the bright color (see drawTailScales); its shell's blotches and
// seams (see drawShell) and the fin of a deep-sea swimmer (see drawFin) -
// VENOM_FIN_COLOR, violet - follow. Getting it takes VENOM_GROW_MS.
const VENOM_PALETTES = [
  [0x3b3b42, 0x1a1a1f, 0x0a0a0c],
  [0x36363f, 0x17171d, 0x08080b],
  [0x403b3b, 0x1c1919, 0x0b0909],
];
const VENOM_COLORS = [0xf2928e, 0xf59a3e, 0xf2d24c];
const VENOM_FIN_COLOR = 0x8d4fd8;
const VENOM_DOTS = 85;
// Dots on a venomous lizard's legs: how many on the upper arm or leg, the
// lower one and the hand or foot - and how big (radius, of this.scale) - and
// how far (of this.scale) the hand's dots reach out from the wrist.
// How likely the legs feature is to give just a lizard's arms - the front
// pair - and no hind legs.
const ARMS_ONLY_ODDS = 0.15;
// How many other lizards a predator may kill a turn (see PredationScenario) -
// never more: it's set back to this each turn, not added to.
export const BITES_PER_TURN = 1;
// Where the hind legs are rooted, down the body (of this.scale) - see
// getLimbRest.
const HIP_Y = 0.28;
const LEG_DOTS = [3, 3, 3];
// Dots on a venomous tail: how likely a ring of scales between the bands is to
// have one, and how big (radius, of this.scale, at the tail's base).
const TAIL_DOT_ODDS = 0.55;
const TAIL_DOT_SIZE = 0.03;
const LEG_DOT_SIZES = [0.024, 0.017, 0.012];
const LEG_HAND_REACH = 0.11;
// A dot's radius: [smallest, biggest, how much the biggest are rarer - the
// bigger the power, the rarer], of this.scale.
const VENOM_DOT_SIZES = [0.022, 0.085, 2.2];
const VENOM_TAIL_SHARE = 0.55;
const VENOM_TAIL_TAPER = 0.32;
const VENOM_GROW_MS = 1700;
const EYE_COLORS = [0xf4d35e, 0xd96c4f, 0x78c091, 0x8ecae6];
// Where the eyes sit along the head, from the snout's tip (0) back to the
// neck (1) - with a snout ahead of them, as on a real lizard, rather than
// right at the tip. See getEyeLayout.
const EYE_POSITION = 0.4;
// Sharp-sighted eyes: bigger, narrowed to a pointed almond slanting in
// toward the snout, an iris darkening toward its rim and streaked with fine
// rays, a slit pupil with glints, and a heavy scaly lid along the side
// facing the middle of the head - a hunter's look. The iris keeps the
// lizard's own eye color (see drawSharpEyes); its rim and rays are that
// color darkened by these amounts, its center lightened.
const SHARP_EYE_RIM_DARKEN = 0.3;
const SHARP_EYE_RAY_DARKEN = 0.5;
const SHARP_EYE_CENTER_LIGHTEN = 0.45;
const SHARP_EYE_GLINT_COLOR = 0xffffff;
const SHARP_EYE_SCALE = 1.8;
// The smallest sharp-sighted eyes may shrink to on a small head (see
// getSharpEyeLayout) - still clearly bigger than the plain ones.
const SHARP_EYE_MIN_SCALE = 1.2;

// The tail (see buildTail): a cone carrying on from the rear of the body,
// tapering to a fine tip. How far it starts inside the body (of
// this.scale, hidden under it), its half-width where it leaves the body -
// the body's own at its rear end (see computeBodyProfile), so the two meet
// edge to edge - and at the tip, how many steps along it it's built from,
// and how far its color pales toward the body's lightest by the tip.
const TAIL_OVERLAP = 0.2;
const TAIL_BASE_WIDTH = 0.1;
const TAIL_TIP_WIDTH = 0.012;
const TAIL_SAMPLES = 36;
const TAIL_TIP_PALING = 0.3;
// How long it is - its share of the whole lizard's length, snout to tail
// tip: anything from a stub up to half of it.
const TAIL_SHARE_MIN = 0.1;
const TAIL_SHARE_MAX = 0.5;
// The body's scales carry on along the tail (see drawTailScales), shrinking
// as it thins - down to this much of their size on the body.
const TAIL_SCALE_MIN = 0.35;
// Resting on a tile, a tail too long for it curls round inside it, along
// its edge, to the left or to the right (see fitTail): how far off the
// edge it keeps (of this.scale, past its own half-width and outline), how
// far ahead along it it heads for, and how tight it may curl - its turning
// radius never under this many of its half-widths, plus a little (of
// this.scale).
const TAIL_EDGE_MARGIN = 0.02;
const TAIL_LOOKAHEAD = 0.35;
const TAIL_MIN_TURN = 1.2;
const TAIL_MIN_RADIUS = 0.05;
// How long it takes to straighten out before a crawl (the body is bent as a
// snapshot that has to have the tail lying along the spine - see
// crawlAlong) and to curl up again on arrival.
const TAIL_STRAIGHTEN_MS = 220;
const TAIL_CURL_MS = 450;
// Growing one (addTail): how long it takes to grow out from under the rear
// end to its full length, how thick (of its full width) it starts out,
// and how it wags meanwhile - how far it swings to each side (radians,
// all along it) and how many times, dying down as it's done.
const TAIL_GROW_MS = 1200;
const TAIL_GROW_START_WIDTH = 0.45;
const TAIL_GROW_WAG = 0.7;
const TAIL_GROW_WAGS = 2.5;
// Torn off by a predator (see loseTail): the stub left of it - its share of
// the tail's length out from under the body - and growing back (regrowTail):
// how long that takes and how far it wags meanwhile (radians, as above).
const TAIL_STUB = 0.25;
const TAIL_REGROW_MS = 1600;
const TAIL_REGROW_TURNS = TAIL_REGROW_PHASES * TURNS_PER_PHASE;
const TAIL_REGROW_WAG = 0.35;

// Swimming (see FEATURES.swimming) shows in one of two ways.
// On legs - webbed feet (see drawLimb), big enough to read on the field:
// paddles, the toes this much longer and fanned this much wider (radians)
// than a walker's; skin between them from this far along (just off the
// palm) all the way to the pads, its free edge dipping in toward the palm
// by this much (of the way) between each two. The skin is paler than the
// leg - its color blended toward white by this much - and a little
// see-through, a thin membrane.
const WEB_TOE_GROWTH = 0.35;
const WEB_SPREAD = 0.4;
const WEB_FROM = 0.3;
const WEB_REACH = 1;
const WEB_DIP = 0.18;
const WEB_PALE = 0.35;
const WEB_ALPHA = 0.9;
// Taking up swimming (addSwimming): how long the webs take to spread out
// from the palms, or a tail it has already to grow its paddle's fin.
const WEB_GROW_MS = 900;
const PADDLE_GROW_MS = 900;
// Without legs - a paddle tail, as a sea snake's (see getTailFin): from
// this far along it (0 base .. 1 tip), its sides broaden into a fin, up to
// this much (of this.scale) wider each side, and back in to a point at the
// tip - a leaf - ribbed by this many rays each side. It's always this long
// (its share of the lizard, see getTailShare) - an ordinary length, long
// enough for the paddle to show; a swimmer with a tail of its own (the
// feature) has the longest a tail can be, TAIL_SHARE_MAX.
const PADDLE_START = 0.35;
const PADDLE_WIDTH = 0.09;
const PADDLE_RAYS = 7;
const PADDLE_SHARE = 0.3;

// crawlAlong() tuning. The turn: how long it takes per radian, and how far
// behind the head the tail starts turning (0 - all at once, like a rigid
// stick; toward 1 - the head swings round first and the body curls after
// it). The dash: how long a one-tile one takes (longer routes take
// sqrt(tiles) times as long - a bit faster per tile once it's going), how
// much of each tile-to-tile segment a corner on the way is rounded off over
// (kept small so the lizard sets off and arrives on a straight bit, as long
// as the body itself - see createSmoothPath), and the wave length (of the
// body's own length) of the S-shaped track a flight sways along.
const TURN_MS_PER_RADIAN = 200;
const TURN_TAIL_LAG = 0.45;
const CORNER_ROUNDING = 0.3;
const TRACK_WAVELENGTH = 0.65;

// How each kind of lizard moves along its route - slithering, walking,
// swimming, a slug's glide - is in movementStyles.js (see crawlAlong).

// A sea swimmer's sail along its back (see drawFin), as on a sailfin
// lizard's tail or a basilisk's back: skin stretched over a row of rays,
// its edge scalloped between their tips. It runs the whole body - from
// FIN_HEAD of the way back from the snout's tip to the neck (behind the
// eyes) all down the trunk to the rear end - tallest mid-back, up to its
// height (of this.scale, picked per lizard). Seen from right above, an
// upright fin is just a line, so it's drawn leaning over to one side:
// FIN_LEAN at rest; swimming, it flops from side to side by up to FIN_SWAY
// with the body's wave. Its rays rake back by FIN_RAKE (of their height).
// Growing one (addSeaSwimming) takes FIN_GROW_MS.
const FIN_HEAD = 0.55;
const FIN_LEAN = 0.75;
const FIN_SWAY = 0.9;
const FIN_RAKE = 0.25;
const FIN_GROW_MS = 700;
// In the water its back dips under at both ends, so the waterline cuts the
// fin off in an arc: how much of the fin's height is under water at its
// middle (FIN_WATER_MIDDLE) and how much more toward its ends - enough that
// only the hump over the trunk sticks out. Under water it shows dim and
// blue (FIN_WATER_TINT, FIN_WATER_ALPHA); along the waterline, a line of
// foam.
const FIN_WATER_MIDDLE = 0.22;
const FIN_WATER_ENDS = 1;
const FIN_WATER_TINT = 0x1f4e70;
const FIN_WATER_ALPHA = 0.5;
const FIN_FOAM_COLOR = 0xeaf7ff;
// Taking it up on legs, the lizard loses them first (see loseLegs): they
// draw back into the body and fade, over this long.
const LEGS_LOSE_MS = 450;

// Flying (FEATURES.fly), as a Draco lizard glides: wings of skin (a
// patagium) stretched over a fan of long ribs out of its flanks, between
// the fore and hind legs (see drawWings) - folded back along its sides at
// rest, spread into a round "D" each side in the air. They run along the
// flank from just behind the forelegs' shoulders (WING_FROM, local y of
// this.scale) to just ahead of the hind legs' hips (WING_TO) - see
// getLimbRest - and lie under the legs, which show over them; they reach
// out up to their span (of this.scale, picked per lizard), and their ribs
// turn from WING_FOLDED (radians back from straight out) folded to between
// WING_OPEN_FRONT and WING_OPEN_BACK spread. Bright: the lizard's eye
// color, a little toward its lightest body color by WING_PALE, with a dark
// band across on some lizards. Growing them (addFly) takes WING_GROW_MS.
// A shell (FEATURES.shell) - a tortoise's carapace over the trunk (see
// drawShell): an oval dome from SHELL_FRONT to SHELL_BACK (local y, of
// this.scale - just ahead of the forelegs' shoulders to just behind the
// hips), SHELL_WIDTH times as wide as the trunk is at its widest there,
// so the legs' roots tuck under it. Horny scutes over the bone, laid out
// as on most turtles: 5 down the middle (vertebral), 4 each side of them
// (costal), and a rim of 12 each side (marginal) - its rim SHELL_RIM of
// the way in, toothed at the back. Colored like a dome - the body's
// lightest at its crown to its darkest at the rim - mottled dark as a
// hawksbill's "tortoiseshell", SHELL_BLOTCHES blotches.
const SHELL_FRONT = -0.52;
const SHELL_BACK = 0.64;
const SHELL_WIDTH = 1.42;
// Ticks sit along its back - at most this much of a spot's `v` (see
// pickTickSpot) out toward the flanks - where a swimmer's back stays out of
// the water drawn over its flanks (see PropertyScenario.createWaterCover).
const TICK_SPREAD = 0.4;
// The shell's half-width is at most this much of its half-length - an
// oval along the spine, never a wide one.
const SHELL_MAX_ASPECT = 0.78;
const SHELL_RIM = 0.82;
const SHELL_BLOTCHES = 16;
const SHELL_GROW_MS = 1100;
// A lizard's avatar (see getHeadBounds) shows the head - and the dome's
// front rising behind its neck from the bottom edge, SHELL_ON_AVATAR of the
// avatar's height of it (see addPortraitShell).
const SHELL_ON_AVATAR = 0.3;
// Hiding in it (see setInShell): the head, legs and tail drawn in under
// it - the rest of the lizard shrunk toward the shell's middle to
// SHELL_HIDE_SCALE of its size - over SHELL_HIDE_MS, the shell bobbing a
// little as they go in or come out. A shell weighs the lizard down: one
// tile less a move, on land and in water - never none (see landRange).
const SHELL_HIDE_MS = 500;
const SHELL_HIDE_SCALE = 0.5;

// Sniffing (FEATURES.sniffing): a forked tongue flicked out of the snout's
// tip (see drawTongue) to pick up scents, as lizards and snakes do - each
// tine samples one side, so they can tell which way a smell comes from.
// It reaches about half a head-to-neck out (picked per lizard - see
// buildTongue) and forks
// for the last TONGUE_FORK of it, the tines TONGUE_SPREAD (radians) apart
// either way. A sniff (see sniff): out over TONGUE_OUT_MS, a few up-and-
// down flicks (each TONGUE_FLICK_MS), back in over TONGUE_IN_MS, then
// SCENT_WAVES waves of scent closing in on the snout over SCENT_WAVES_MS,
// in SCENT_COLOR.
const TONGUE_FORK = 0.4;
const TONGUE_SPREAD = 0.32;
const TONGUE_OUT_MS = 180;
const TONGUE_FLICK_MS = 170;
const TONGUE_IN_MS = 170;
const SCENT_WAVES = 3;
const SCENT_WAVES_MS = 900;
const SCENT_COLOR = 0xc8f5a8;

// Burrowing (FEATURES.burrowing) shows as a fossorial lizard's marks:
// a tube of a body, no neck - every width along it TUBE_WIDTH (of
// this.scale), its front as wide as its jaw (see getBodySides); eyes
// under see-through scales (EYE_SHIELD times an eye's size,
// EYE_SHIELD_ALPHA opaque - dimmed, shielded from grit); and on legs,
// thick digging claws on its forefeet - DIG_CLAW_REACH (of a toe's
// length) longer, DIG_CLAW_THICK times as thick, straight, pale. They grow
// in BURROWER_GROW_MS (see addBurrowing) and are tried out with a short
// dig (DIG_TRY_MS, DIG_TRY_STROKES strokes).
//
// Digging (see dig) - anticipation, action, follow-through: it braces
// over the first DIG_BRACE of a dig and settles over the last DIG_SETTLE.
// DIG_STROKES strokes in DIG_MS for food - the forefeet scratching in
// turn, reaching DIG_REACH (of this.scale) ahead on an arc and raking back
// from DIG_RAKE_AT of each stroke, the body rocking DIG_ROCK radians
// toward the raking foot; without legs, wriggling DIG_WRIGGLE radians
// side to side, snout first, as a sand-swimming skink does. Every rake or
// swing throws a burst of dirt: a dust puff (DIG_PUFF_MS), DIG_CLUMPS
// clumps and DIG_GRAINS grains tossed up to DIG_TOSS (of this.scale) high
// over DIG_FLIGHT_MS, lying DIG_LIE_MS where they land. A pit DIG_PIT of
// the burrow's size, a step deeper at each burst, filled back in over
// PIT_FILL_MS. A burrow (digBurrow): BURROW_STROKES more in
// BURROW_DIG_MS, in its tile's middle - it backs off to dig there
// (BURROW_STEP_MS, and as long to step up again). The hole fits the
// lizard: BURROW_FIT times as wide as it is thick, a little random, never
// over BURROW_HOLE_MAX (of this.scale); a squashed, wobbly oval traced
// through BURROW_RIM_POINTS points (see getBurrowShape); its black mouth
// (HOLE_COLOR) BURROW_MOUTH of it, in a ring of BURROW_LUMPS lumps of
// spoil. In it goes over BURROW_CLIMB_MS - fading into the dark down it
// (BURROW_SHADE_RINGS rings of shade, faded in and out over
// BURROW_SHADE_FADE of the way), worming on with BURROW_SURGES harder
// pushes, swaying BURROW_WRIGGLE radians BURROW_WAVES times round the
// hole's mouth - and out again over BURROW_LEAVE_MS. Its eyes glint down
// there (BURROW_EYES_MS to show or hide).
const TUBE_WIDTH = 0.18;
const BURROWER_GROW_MS = 900;
const EYE_SHIELD = 1.3;
const EYE_SHIELD_ALPHA = 0.55;
const DIG_CLAW_REACH = 0.4;
const DIG_CLAW_THICK = 3.2;
const DIG_TRY_MS = 900;
const DIG_TRY_STROKES = 3;
const DIG_MS = 1800;
const DIG_STROKES = 6;
const DIG_REACH = 0.16;
const DIG_ROCK = 0.05;
const DIG_WRIGGLE = 0.12;
const DIG_BRACE = 0.12;
const DIG_SETTLE = 0.12;
const DIG_RAKE_AT = 0.5;
const DIG_PUFF_MS = 450;
const DIG_CLUMPS = 2;
const DIG_GRAINS = 3;
const DIG_TOSS = 0.3;
const DIG_FLIGHT_MS = 420;
const DIG_LIE_MS = 350;
const DIG_PIT = 0.6;
const PIT_FILL_MS = 600;
const BURROW_DIG_MS = 1300;
const BURROW_STROKES = 5;
const BURROW_FIT = 1.6;
const BURROW_HOLE_MAX = 0.7;
const BURROW_MOUTH = 0.75;
const BURROW_RIM_POINTS = 36;
const BURROW_SHADE_RINGS = 8;
const BURROW_SHADE_FADE = 0.12;
const BURROW_WAVES = 3;
const BURROW_LUMPS = 11;
const BURROW_WRIGGLE = 0.1;
const BURROW_CLIMB_MS = 2600;
const BURROW_LEAVE_MS = 2400;
const BURROW_SURGES = 4;
const BURROW_STEP_MS = 450;
const BURROW_EYES_MS = 350;
const HOLE_COLOR = 0x21170e;

// How a burrower goes to ground once it's full (see digBurrow):
// - "hole" (option A): digs a burrow in its tile's middle and crawls down
//   it, out of sight (see climbIn);
// - "shimmy" (option B): shimmies down into the loose ground where it is,
//   the way a horned lizard buries itself in sand - shaking side to side
//   SHIMMY_SHAKES times over SHIMMY_MS (SHIMMY_SHAKE radians, SHIMMY_JITTER
//   of this.scale across), SHIMMY_RIPPLES ripples running out round it -
//   till the sand covers all but its head (see shimmyIn) - thin sand,
//   SAND_ALPHA opaque, the body's shape showing through. Its last step
//   (from SAND_PIT_FROM of the way): it sinks (SAND_SINK) into a pit
//   sized to it (SAND_PIT_FIT - see getSandPitShape), which stays while
//   it's buried and after it's out, filling in over SAND_PIT_FILL_MS.
//   Out again,
//   shaking it off, over EMERGE_MS.
// - "shimmyHole" (option C): all of option B, then it digs on down under
//   its snout - DIG_DOWN_THRUSTS thrusts over DIG_DOWN_MS, the burrow (at
//   most DIG_DOWN_HOLE of this.scale across) with its middle
//   DIG_DOWN_UNDER (of its radius) behind its snout's tip - and
//   slides on into the burrow as option A ends (see sandBurrowIn).
export const BURROW_STYLE = "shimmyHole";
const DIG_DOWN_MS = 1100;
const DIG_DOWN_THRUSTS = 3;
const DIG_DOWN_UNDER = 0.8;
const DIG_DOWN_HOLE = 0.45;
const SHIMMY_MS = 2400;
const SHIMMY_SHAKES = 14;
const SHIMMY_SHAKE = 0.06;
const SHIMMY_JITTER = 0.03;
const SHIMMY_RIPPLES = 3;
const EMERGE_MS = 1400;
const SAND_ALPHA = 0.9;
const SAND_PIT_FIT = 1.05;
const SAND_PIT_FROM = 0.6;
const SAND_PIT_LAYERS = 5;
const SAND_PIT_FILL_MS = 1600;
const SAND_SINK = 0.05;

// Climbing (FEATURES.climbing) - up mountains - shows as one of two
// grips. On legs, sharp claws (see drawToe), as on agamas and rock
// lizards: long, curved hooks catching on every crack in the rock, like
// a mountaineer's pitons - CLAW_LENGTH (of a toe's length) out past the
// pad, hooking CLAW_HOOK (of that) round at the tip, pale-cored (see
// CLAW_PALE) so they stand out at the field's size. Without legs,
// gripping belly scales (see drawBellyScales), as on a climbing snake: a
// row of plates along each flank - all a belly shows from above - their
// sharp edges pointing back, like a studded tire's tread, every
// BELLY_SCALE_SPACING (of this.scale), sticking out BELLY_SCALE_REACH -
// bold and pale (the body's lightest color, BELLY_SCALE_PALE toward
// white), and the skin of such a climber darkened (its colors multiplied by
// CLIMBER_SKIN_TINT - see applySkinTint), so they stand out against it.
// Growing either (addClimbing) takes CLIMB_GROW_MS.
const CLAW_LENGTH = 0.75;
const CLAW_HOOK = 0.45;
// Drawn to be seen: a dark hook with a pale core of horn down its middle -
// the body's lightest color, CLAW_PALE of the way to white.
const CLAW_PALE = 0.75;
const BELLY_SCALE_SPACING = 0.09;
const BELLY_SCALE_REACH = 0.085;
const BELLY_SCALE_PALE = 0.6;
const CLIMBER_SKIN_TINT = 0x666666;
const CLIMB_GROW_MS = 800;

const WING_FROM = -0.17;
const WING_TO = 0.24;
const WING_FOLDED = 0.85;
const WING_OPEN_FRONT = -0.2;
const WING_OPEN_BACK = 0.8;
const WING_PALE = 0.2;
const WING_GROW_MS = 1100;
// A flight (see flyAlong): the takeoff - turning to where it's going while
// the wings spread and it rises (at least FLY_TAKEOFF_MS) - the glide (a
// one-tile one takes FLY_GLIDE_MS, longer ones sqrt(tiles) times as long)
// and the landing (FLY_LANDING_MS) - or, over water, where it can't land,
// staying up. Up in the air the lizard is drawn FLY_LIFT times as big - it's
// nearer the camera - and its shadow falls away from it on the ground, up
// to FLY_SHADOW_OFFSET (of this.scale, down and to the right - the light
// comes from the top left), FLY_SHADOW_ALPHA dark. Gliding, it sways
// gently - FLY_SWAY (of this.scale) - and the wings flex a little.
// Staying up over water it hovers calmly (see startHover): rising and
// falling by FLY_HOVER_BOB (of its size) every FLY_HOVER_MS, swaying by
// up to FLY_HOVER_SWAY (radians), its wings flexing.
const FLY_TAKEOFF_MS = 550;
const FLY_GLIDE_MS = 900;
const FLY_LANDING_MS = 600;
const FLY_LIFT = 1.25;
const FLY_SHADOW_OFFSET = 0.45;
const FLY_SHADOW_ALPHA = 0.18;
const FLY_SWAY = 0;
export const FLY_HOVER_BOB = 0.035;
export const FLY_HOVER_MS = 2600;
export const FLY_HOVER_SWAY = 0.06;

// Walking on legs (the walk style, see movementStyles.js) - the footwork
// (see walkLegs). The steps: how long one swing of
// a diagonal pair takes, how far (of this.scale) a planted foot may fall
// behind before its pair steps, how far ahead of its resting spot a foot
// lands, and how far out to the side a foot swings mid-step (from above,
// that's what lifting it looks like). The trunk: how far (of this.scale) it
// sways side to side with the steps, and how quickly that sway follows
// each new step (per second - see the smoothing in walkLegs).
// Tuned so a planted foot never falls further behind than the leg can
// reach (about 0.26 of this.scale at the walk's top speed).
const STEP_DURATION_MS = 90;
const STEP_DISTANCE = 0.12;
const STEP_LEAD = 0.08;
const STEP_LIFT = 0.06;
// The trunk's bending with the steps (of this.scale, at the middle of the
// trunk; 0 - none) and how quickly it follows them (per second - just
// enough smoothing that it never jerks; see walkLegs). Of that swing, the
// head gets WALK_HEAD_SWAY (a walking lizard holds its head steady) and
// the tail, swinging the other way, up to WALK_TAIL_SWAY at its tip - see
// girdleWave.
const WALK_SWAY = 0.09;
const WALK_SWAY_RATE = 30;
const WALK_HEAD_SWAY = 0.25;
const WALK_TAIL_SWAY = 1.2;
// Bringing the feet home after arriving normally takes a step or two; this
// caps it, so a lizard can never be left stepping on the spot (it snaps
// to rest after this long, at the latest).
const SETTLE_TIMEOUT_MS = STEP_DURATION_MS * 6;

// Half under water (see setSubmerged): the waterline mask keeps the head
// and neck whole, and of the trunk just a strip along the spine - WATERLINE
// _HALF_WIDTH (of this.scale) wide either side, fading out from
// WATERLINE_CORE of the way to its edge and down to WATERLINE_REACH of
// the way from the neck to the rear end. The mask is a picture
// WATERLINE_TEXTURE_SIZE pixels across - it's all soft gradients anyway.
const WATERLINE_HALF_WIDTH = 0.3;
const WATERLINE_CORE = 0.5;
const WATERLINE_REACH = 0.8;
const WATERLINE_HEAD_MARGIN = 1.3;
const WATERLINE_TEXTURE_SIZE = 128;
// Hatched in the water, it sinks in slowly (see sinkIn): the waterline
// rising over SINK_MS, the body dipping SINK_DIP smaller on the way down
// and coming back up as it settles.
const SINK_MS = 900;
// How long a flyer takes to come up out of the water before taking off from
// it (see riseOut).
const RISE_MS = 450;
const SINK_DIP = 0.06;

// Shedding (see shedSkin): how long in all, ms; how much of it the old
// skin takes to go dull before it starts to peel, and how much the peel
// takes, from the snout back; the old skin's dull color; flakes of it
// coming off along the peel, one every SHED_FLAKE_MS, each living
// SHED_FLAKE_LIFE_MS.
const SHED_MS = 2000;
const SHED_DULL = 0.22;
const SHED_PEEL = 0.55;
const SHED_SKIN_TINT = 0xd6cdb8;
// How much paler (added light) the old skin goes before it peels.
const SHED_CLOUD = 0.45;
const SHED_FLAKE_COLOR = 0xeae3d0;
const SHED_FLAKE_MS = 45;
const SHED_FLAKE_LIFE_MS = 700;

// addSharpSight() blink: the eyes squeeze shut, stay shut for a moment
// (just a lid line showing) and open again as the new ones.
// A dead lizard's drawing goes (see dispose) once it's done moving and
// digging - after DISPOSE_WAIT_MS at most - and DISPOSE_GRACE_MS more.
const DISPOSE_WAIT_MS = 15000;
const DISPOSE_GRACE_MS = 3000;

const BLINK_CLOSE_MS = 220;
const BLINK_SHUT_MS = 300;
const BLINK_OPEN_MS = 260;

// `from` blended toward `to` by t (0..1), channel by channel.
const mixColors = (from, to, t) => {
  const mixChannel = (shift) => {
    const a = (from >> shift) & 0xff;
    const b = (to >> shift) & 0xff;
    return Math.round(a + (b - a) * t) << shift;
  };
  return mixChannel(16) | mixChannel(8) | mixChannel(0);
};

const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
// Out, a little past 1, and back - a swell that overshoots.
const easeOutBack = (t) =>
  1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);
// Calls `onFrame(t)` every frame for `duration` ms, t running from 0 to 1
// (the last call gets 1 exactly); resolves after that one.
const tween = (app, duration, onFrame) =>
  getAnimator(app).tween(duration, onFrame);
const clamp01 = (t) => Math.min(Math.max(t, 0), 1);
// A steady pseudo-random 0..1 for a pair of numbers - the same every time
// it's asked, for patterns redrawn many times over (see drawTailScales).
const noise = (a, b) => {
  const value = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return value - Math.floor(value);
};
// 0..1 over t (0..1): setting off slowly, then worming on - steady, but
// pushing a little harder BURROW_SURGES times - and slowing at the end
// (see climbIn).
const crawlInto = (t) => {
  const count = BURROW_SURGES;
  const done = Math.min(Math.floor(t * count), count - 1);
  const pushes = (done + easeInOutSine(t * count - done)) / count;
  return 0.65 * easeInOutSine(t) + 0.35 * pushes;
};
// 0xrrggbb as a CSS color string - for a canvas gradient.
const toCssColor = (color) => `#${color.toString(16).padStart(6, "0")}`;
// How wide (half, of this.scale) a head of `type` (see HEAD_TYPES) is
// `along` (0 at the jaw .. 1 at the snout's tip) it: smooth between its
// knots, then a rounded end - half an ellipse - from capFrom on.
const headHalfWidthAt = (type, along) => {
  const { knots, capFrom, cap } = HEAD_TYPES[type];
  if (along >= capFrom) {
    const k = (along - capFrom) / (1 - capFrom);
    return cap * Math.sqrt(Math.max(0, 1 - k * k));
  }
  const points = [...knots, [capFrom, cap]];
  const next = points.findIndex(([at]) => at >= along);
  if (next <= 0) return points[0][1];
  const [from, widthFrom] = points[next - 1];
  const [to, widthTo] = points[next];
  const k = (along - from) / (to - from);
  return widthFrom + (widthTo - widthFrom) * ((1 - Math.cos(Math.PI * k)) / 2);
};
// One of VENOM_COLORS, at random.
const pickVenomColor = () =>
  VENOM_COLORS[Math.floor(Math.random() * VENOM_COLORS.length)];
// One of the kinds of head (the keys of HEAD_TYPES), at random.
const pickHeadType = () => {
  const types = Object.keys(HEAD_TYPES).filter(
    (type) => HEAD_TYPES[type].pick !== false,
  );
  return types[Math.floor(Math.random() * types.length)];
};
// Wraps an angle into (-PI, PI] - the shortest way round to turn by.
const normalizeAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

// The tongue `elapsed` ms into a flick (see sniff) - out, `flicks`
// wiggles, back in - as { reach, wiggle, spread } for drawTongue. Also for
// playing it on a copy of the lizard (the property screen); the whole
// flick takes getTongueFlickMs(flicks).
export const getTongueFlickMs = (flicks = 1) =>
  TONGUE_OUT_MS + TONGUE_FLICK_MS * flicks + TONGUE_IN_MS;
export const getTongueFlick = (elapsed, flicks = 1) => {
  if (elapsed < TONGUE_OUT_MS) {
    const out = easeOutCubic(elapsed / TONGUE_OUT_MS);
    return { reach: out, wiggle: 0, spread: out };
  }
  const flickMs = TONGUE_FLICK_MS * flicks;
  const sinceOut = elapsed - TONGUE_OUT_MS;
  if (sinceOut < flickMs) {
    const t = sinceOut / flickMs;
    return {
      reach: 1 - 0.15 * Math.abs(Math.sin(Math.PI * flicks * t)),
      wiggle: Math.sin(Math.PI * 2 * flicks * t),
      spread: 1,
    };
  }
  const t = clamp01((sinceOut - flickMs) / TONGUE_IN_MS);
  return { reach: 1 - easeInOutSine(t), wiggle: 0, spread: 1 - t };
};

export class Lizard {
  constructor(
    GraphicsCtor,
    Container,
    FillGradient,
    MeshRope,
    Rectangle,
    Sprite,
    Texture,
    scale,
    features = [],
    x = 0,
    y = 0,
    tileRadius = scale * 1.2,
    terrain = null,
    // For camouflage's flat see-through body (see setCamouflageAlpha) -
    // without it, alpha on the body's parts one by one.
    AlphaFilter = null,
  ) {
    this.GraphicsCtor = GraphicsCtor;
    this.AlphaFilter = AlphaFilter;
    this.Container = Container;
    this.FillGradient = FillGradient;
    this.Sprite = Sprite;
    this.Texture = Texture;
    this.scale = scale;
    // The (circum)radius of the tile it sits on, in the same units - a
    // long tail curls up inside it (see fitTail).
    this.tileRadius = tileRadius;
    // `figure` is what gets placed, scaled and turned on the field; `body`
    // inside it holds every drawn part. Mid-crawl `body` is hidden and a
    // bendable snapshot of it is shown instead - see crawlAlong().
    this.figure = new this.Container();
    this.spine = new BodySpine(MeshRope, Rectangle, Container);
    // Ticks it has picked up (see addTick) - their places on it, and the
    // Graphics they're drawn on (over its outline), made with the first one.
    this.ticks = [];
    this.tickLayer = null;
    this.build(features, terrain);
    this.figure.position.set(x, y);

    // Wander animation state, started via startWandering(app).
    this.direction = Math.random() * Math.PI * 2;
    this.speed = 0.025 + Math.random() * 0.035;
    this.phase = Math.random() * Math.PI * 2;
    this.tickHandler = null;

    // True while crawlAlong() owns position/rotation/scale - SceneCamera leaves
    // the lizard alone until it's back to sitting on a tile.
    this.isMoving = false;
    // The route tile a crawling lizard has got to, as far as what it sees
    // goes (see MovementScenario.followSight); null when it's sitting still
    // and sees from the tile it's on.
    this.visionTile = null;

    // Food (see helpers/food.js) the lizard has had so far, out of the
    // `hunger` it needs to be full - see eat().
    this.eaten = 0;
    // Food put by as fat once it was full (a fat reserve, see eat) - at
    // most `hunger` of it.
    this.fat = 0;
    // Fat put by since the last "lizard:ate" was shown (see
    // FoodPopupScenario).
    this.fatGained = 0;
    // Phases left until it sheds its skin (a shedder, see ShedScenario) - 0:
    // it sheds as it next sets off.
    this.shedIn = SHED_EVERY_PHASES;

    // Its own phase (see TURNS_PER_PHASE): how many "Next" clicks have
    // gone by in the phase it's in (0 - TURNS_PER_PHASE - 1), and how many
    // of its phases are over. When it has lived out one it goes hungry
    // (or starves if it isn't full) and the turn count starts over - see
    // StarvationScenario.
    this.phaseTurn = 0;
    this.phaseCount = 0;

    // Steps used up this turn, out of maxSteps - see stepsLeft.
    this.stepsSpent = 0;
    // A predator's kills it has left this turn (see PredationScenario) -
    // back to BITES_PER_TURN with its steps (refillSteps).
    this.bitesLeft = BITES_PER_TURN;
  }

  // Draws the lizard with `features` into `figure` - a new `body` in it.
  // What makes it this lizard and no other (its outline, length, bend,
  // head, body profile, legs, eyes, tail...) is picked only the first time
  // (??=) and kept, so drawn again without a feature (see loseFeature) it
  // looks the same but for that. `colors` - its body's three colors, light
  // to dark, kept from before; without them a palette is picked for
  // `terrain` (or its coat, if it's venomous).
  build(features, terrain, colors = null) {
    const { scale } = this;
    this.body = new this.Container();
    this.figure.addChild(this.body);
    // Every drawn part goes in `parts`, so the waterline (see setSubmerged)
    // masks them all at once - a container can't be masked by its own child.
    this.parts = new this.Container();
    this.body.addChild(this.parts);
    // Half under water (see setSubmerged) - and the mask showing it.
    this.isSubmerged = false;
    this.waterline = null;
    this.features = [...features];
    // Webs between its toes - only if it had legs when it took up swimming
    // (born with both, or see addSwimming). Legs grown later, on a swimmer
    // that already has its paddle tail, stay plain.
    this.webbedFeet = this.hasLegs && this.canSwim;

    this.outline ??= {
      width: scale * 0.035,
      color: OUTLINE_COLORS[Math.floor(Math.random() * OUTLINE_COLORS.length)],
    };
    this.bodyLength ??= 0.88 + Math.random() * 0.24;
    this.bodyBend ??= (Math.random() - 0.5) * 0.18;

    // A camouflaged lizard takes after its ground from the start - mountain
    // included (see CAMOUFLAGE_PALETTES).
    // A venomous lizard is coal black, with a bright pattern (venomK how far
    // it's got in the other changes - the tail, the fin, the shell - and
    // venomGrowth how much of the pattern has come up; 1 and 1 when born
    // with it).
    this.venomK = this.isVenomous ? 1 : 0;
    this.venomGrowth = this.venomK;
    this.venomColor = this.isVenomous
      ? (this.venomColor ?? pickVenomColor())
      : null;
    this.venomPattern = null;
    const palettes = this.isVenomous
      ? VENOM_PALETTES
      : ((this.canCamouflage ? CAMOUFLAGE_PALETTES[terrain] : null) ??
        TERRAIN_BODY_PALETTES[terrain] ??
        BODY_PALETTES);
    // Kept: its pick among any terrain's palettes, if it camouflages later
    // (see getCamouflageColors).
    this.paletteIndex ??= Math.floor(Math.random() * palettes.length);
    const [lightColor, middleColor, darkColor] =
      colors ?? palettes[this.paletteIndex % palettes.length];
    // What it looks like now: the terrain its colors are those of (see
    // camouflageTo), how opaque it is - 1 fully - and how opaque it is
    // heading to be (camoLevel); camoToken tells a change that's been taken
    // over.
    this.camoTerrain = this.canCamouflage ? terrain : null;
    this.camoAlpha = 1;
    this.camoLevel = 1;
    this.camoToken = 0;
    // Born with camouflage: already that much more see-through.
    if (this.canCamouflage) {
      this.camoLevel = 1 - CAMO_GROW_DROP;
      this.setCamouflageAlpha(this.camoLevel);
    }
    // Kept as plain numbers too, for sampling it - see getBodyColorAt.
    this.bodyGradient = {
      start: { x: -scale * 0.5, y: -scale * 1.1 },
      end: { x: scale * 0.5, y: scale * 0.9 },
      colorStops: [
        { offset: 0, color: lightColor },
        { offset: 0.45, color: middleColor },
        { offset: 1, color: darkColor },
      ],
    };
    this.bodyFill = new this.FillGradient({
      type: "linear",
      // "global" coordinates, in the same local units every part of the
      // lizard (body, legs) is drawn in - not "local", which normalizes
      // 0..1 to *each shape's own* bounding box. With "local" the body and
      // each separate leg shape would each restart the gradient across
      // their own (very different-sized) bounds, so the same creature would
      // show visibly different-looking gradients on its body vs its legs.
      // "global" instead samples one continuous gradient field at each
      // shape's actual position, so body and legs read as one uniformly
      // colored animal.
      ...this.bodyGradient,
      colorStops: this.bodyGradient.colorStops.map((stop) => ({ ...stop })),
      textureSpace: "global",
    });

    this.neckLength ??= scale * (0.12 + Math.random() * 0.2);
    this.headWidth ??= 0.7 + Math.random() * 0.75;
    this.headHeight ??= 0.55 + Math.random() * 0.9;
    this.headShape ??= {
      jawWidth: 0.14 + Math.random() * 0.14,
      cheekWidth: 0.25 + Math.random() * 0.2,
      topWidth: 0.03 + Math.random() * 0.13,
      topOffset: (Math.random() - 0.5) * 0.16,
      topDepth: 0.025 + Math.random() * 0.08,
    };
    // A predator's head has the shape of an alligator's or an anaconda's -
    // headMorph (0..1) how far it's got toward it (see getHeadPolygon). A
    // predator drawn again keeps the head it had.
    const hadHead = this.headType;
    const predatorHead =
      hadHead && HEAD_TYPES[hadHead].pick !== false ? hadHead : null;
    this.headType = null;
    this.headMorph = 0;
    if (this.isPredator || this.isScavenger) {
      this.headType = this.isPredator
        ? (predatorHead ?? pickHeadType())
        : "scavenger";
      this.headMorph = 1;
    }
    // Everything worked out from its head's outline - worked out anew.
    this.setHeadMorph(this.headMorph);
    if (this.headType !== hadHead) this.teethPlan = null;
    // A scavenger's heavy body - 0 none, 1 all of it (see getBodySides).
    this.heft = this.isScavenger ? 1 : 0;
    // A fat belly - 0 none, 1 all of it (see fitPaunch).
    this.paunch = 0;

    // A climber on legs climbs on sharp claws (see drawToe); one that took
    // up climbing without legs keeps to its belly scales, legs grown later
    // or not (see addLegs).
    this.hasClaws = this.canClimb && this.hasLegs;
    const legs = this.hasLegs ? this.buildLegs() : null;
    // A burrower's body is a tube (see getBodySides) - 0 none, 1 all
    // tube; in between only while it grows into one (see addBurrowing).
    this.tubeness =
      this.canBurrow || (this.headType && HEAD_TYPES[this.headType].tube)
        ? 1
        : 0;
    // Its profile picked once - drawn again, the same sides.
    const { leftSide, rightSide } = this.bodyProfile
      ? this.getBodySides()
      : this.computeBodyProfile();
    // The body's rear end, where its outline closes (the profile's last
    // point, on the midline - see computeBodyProfile) - the tail grows
    // from there (see buildTail), now or later (addTail).
    this.rearY = leftSide[leftSide.length - 1].y;
    // The body's right side, for how wide it is where (see getFlankX).
    this.rightSide = rightSide;
    const bodyTop = -scale * 0.72 * this.bodyLength;
    const headBase = bodyTop - this.neckLength;
    const headTop = headBase - scale * 0.2 * this.headHeight;

    // Kept for getHeadBounds() - the panel avatar is a snapshot of just this
    // region.
    this.bodyTop = bodyTop;
    this.headTop = headTop;
    // After headTop - its length is the body's share (see getTailLength).
    // A legless swimmer gets one too - its paddle (see buildTail).
    const tail =
      this.hasTail || (this.canSwim && !this.hasLegs) ? this.buildTail() : null;

    const { eyeWhites, eyePupils } = this.buildEyes(
      headTop,
      this.hasSharpSight,
    );
    // A flyer's wings, under the body - see buildWings. After the eyes: they
    // take its eye color. Up in the air or not (see setAirborne): on the
    // ground at first.
    this.isAirborne = false;
    this.flightLift = 1;
    this.wingSpread = 0;
    const wings = this.canFly ? this.buildWings() : null;
    // A legless climber's belly scales, under the body like the wings.
    const bellyScales =
      this.canClimb && !this.hasLegs ? this.buildBellyScales() : null;
    // A shell over the back - see buildShell.
    const shell = this.hasFeature(FEATURES.shell) ? this.buildShell() : null;
    // A sniffer's tongue, under the head it comes out of - see buildTongue.
    const tongue = this.canSniff ? this.buildTongue() : null;
    // A predator's jaw muscles, under the head, and its teeth, over it - see
    // buildJawMuscles, buildTeeth.
    this.jawMuscles = null;
    this.teeth = null;
    const jawMuscles = this.hasJawMuscles ? this.buildJawMuscles() : null;
    const teeth = this.isPredator ? this.buildTeeth() : null;
    const { contour, silhouette, bodyMask, bodyOutlineLength } =
      this.buildSilhouette();
    const scales = this.buildScales(
      headBase - scale * HEAD_ROOM,
      scale * 0.84 * this.bodyLength,
      this.bodyBend,
      this.outline,
    );
    scales.mask = bodyMask;
    // A venomous lizard's pattern, over the scales - clipped to its outline.
    const venomPattern = this.isVenomous ? this.buildVenomPattern() : null;
    if (venomPattern) venomPattern.mask = bodyMask;

    // The tail under the body, its base hidden beneath the rear end - and
    // the top of it over the contour (see buildTail).
    this.parts.addChild(
      ...(wings ? [wings] : []),
      ...(bellyScales ? [bellyScales] : []),
      ...(legs ? [legs] : []),
      ...(tail ? [tail.tail] : []),
      ...(tongue ? [tongue] : []),
      ...(jawMuscles ? [jawMuscles] : []),
      bodyMask,
      silhouette,
      scales,
      ...(venomPattern ? [venomPattern] : []),
      contour,
      ...(tail ? [tail.tailTop] : []),
      ...(teeth ? [teeth] : []),
      eyeWhites,
      eyePupils,
    );
    // A sea swimmer's sail - over the parts, so the waterline (see
    // setSubmerged) never hides it: a fin sticks out of the water.
    this.fin = this.hasFeature(FEATURES.seaSwimming) ? this.buildFin() : null;
    if (this.fin) this.body.addChild(this.fin);
    // The shell over all the parts - they pull in under it (see
    // setInShell) - and, like the fin, never under the waterline.
    if (shell) this.body.addChild(shell);
    this.inShell = false;
    // A burrower's eye shields - see drawEyeShields.
    this.eyeShields = this.canBurrow
      ? this.buildEyeShields(this.parts, { eyePupils })
      : null;
    // Down its burrow (see climbIn), digging (see dig) - and the ground it
    // dug, made on its first dig (see buildBurrowGround).
    this.inBurrow = false;
    this.isDigging = false;
    this.burrowGround = null;
    // How it went to ground (see BURROW_STYLE) - "shimmy" if it's buried
    // in the sand (see shimmyIn) - and the sand over it.
    this.buriedIn = null;
    this.sandCover = null;
    // Where its burrow is, down its own y (see getBurrowSpot).
    this.burrowSpotY = 0;
    // How far back it stands while digging (see getDigStance).
    this.digStance = 0;
    this.placeFin();

    // Kept for animateDrawStages() - see getDrawStages() below. bodyMask is
    // NOT part of any stage: it's meant to stay committed (invisible, alpha 0)
    // from frame one, purely so scales has something valid to mask against.
    this.contour = contour;
    this.silhouette = silhouette;
    this.bodyOutlineLength = bodyOutlineLength;
    this.eyeWhites = eyeWhites;
    this.eyePupils = eyePupils;
    this.scales = scales;
    this.bodyMask = bodyMask; // for createPortrait()
    this.legs = legs; // hidden while walking - see walkLegs
    this.legShape = legs ? legs.children[0] : null;
    // legs.children[1] is legMask - not stored, never referenced outside
    // buildLegs() (it's not part of any animation stage, see buildLegs()).
    this.legScales = legs ? legs.children[2] : null;
    this.legMarks = legs?.children[3] ?? null; // a venomous lizard's dots
    this.legDots = null;
    // A legless climber's skin is dark (see CLIMBER_SKIN_TINT) - after
    // everything it's on is kept.
    this.skinDarkness = this.bellyScales ? 1 : 0;
    this.applySkinTint();
    // tailShape, tailCover, tailScales (and tailMask) are set by buildTail.
  }

  // How much food the lizard needs to be full: DEFAULT_HUNGER plus what
  // each of its features adds. A new feature makes a full lizard hungry
  // again - what it has eaten stays.
  get hunger() {
    return this.features.reduce(
      (total, feature) => total + (feature.hunger ?? 0),
      DEFAULT_HUNGER + this.ticks.length * TICK_HUNGER,
    );
  }

  get isFull() {
    return this.eaten >= this.hunger;
  }

  // How likely a tick about to jump on it is to bounce off - its features'
  // best (FEATURES' shakesTicks); 0 if none of them shakes ticks off.
  get tickShakeChance() {
    return this.bestOf("shakesTicks");
  }

  // How likely it is to kill one of the ticks on it as a phase ends - its
  // features' best (FEATURES' killsTicks).
  get tickKillChance() {
    return this.bestOf("killsTicks");
  }

  // The highest `key` of its features - 0 if none has one.
  bestOf(key) {
    return this.features.reduce(
      (best, feature) => Math.max(best, feature[key] ?? 0),
      0,
    );
  }

  get canShed() {
    return this.hasTrait("sheds");
  }

  get hasFatReserve() {
    return this.hasTrait("storesFat");
  }

  // How much more fat it can put by - none without a fat reserve.
  get fatRoom() {
    return this.hasFatReserve ? Math.max(0, this.hunger - this.fat) : 0;
  }

  // Whether it would still eat: hungry, or full with room for fat.
  get wantsFood() {
    return !this.isFull || this.fatRoom > 0;
  }

  // Eats up to `available` food, only as much as it still needs - and,
  // with a fat reserve, what's left over as fat, as much as there's room
  // for. Returns how much it took in all, for the tile to lose.
  eat(available) {
    const taken = Math.max(0, Math.min(available, this.hunger - this.eaten));
    this.eaten += taken;
    const stored = Math.min(Math.max(0, available - taken), this.fatRoom);
    this.fat += stored;
    this.fatGained += stored;
    return taken + stored;
  }

  // Its food is gone (its phase is over): the fat it put by becomes food
  // again - as much as it needs, the rest stays fat.
  burnFat() {
    const burned = Math.min(this.fat, this.hunger - this.eaten);
    this.eaten += burned;
    this.fat -= burned;
    return burned;
  }

  hasFeature(feature) {
    return this.features.includes(feature);
  }

  // Whether any of its features gives it `trait` (a flag on its FEATURES
  // entry, e.g. "shell", "hunts").
  hasTrait(trait) {
    return this.features.some((feature) => feature[trait]);
  }

  // Whether it may take up `feature` on a tile of `terrain` (a token's, or a
  // bot growing it): not one it has, nor one its features exclude (the
  // entry's excludes), nor a land one once it has given up the land
  // (landLife), and only on the ground the feature grows on (growsOn) -
  // see FEATURES.
  canTakeUp(feature, terrain) {
    if (this.hasFeature(feature)) return false;
    const ids = this.features.map(({ id }) => id);
    if ((feature.excludes ?? []).some((id) => ids.includes(id))) return false;
    if (feature.landLife && this.isSeaBound) return false;
    const onSea = terrain === Terrain.SEA;
    if (feature.growsOn === "sea" && !onSea) return false;
    if (feature.growsOn === "land" && onSea) return false;
    return true;
  }

  // Whether it may give up `feature` (a reduction token, see
  // ReductionScenario) where it is, on `tile`: one it has, not in use right
  // now (the entry's inUseWhile - one of its own states, e.g. "inShell"),
  // and not one it stands on `tile` by - without it, it must still be able
  // to be there (no swimming taken off it out in the water, no climbing up
  // a mountain) and, down on it rather than up in the air over it, to stay
  // down there (no swimming off a flyer floating on the water).
  canLose(feature, tile) {
    if (!this.hasFeature(feature)) return false;
    if (feature.inUseWhile && this[feature.inUseWhile]) return false;
    const mover = moverWith(this.features.filter((other) => other !== feature));
    return tile.canEnter(mover) && (this.isAirborne || tile.canLand(mover));
  }

  // Gives up `feature`: drawn again without it, on the spot - everything
  // else about it as it was (see build): its look, its colors (unless it's
  // its coat that goes - venom's or camouflage's: then the ground's, of
  // `terrain`), what it has eaten, its steps, ticks, a torn-off tail, its
  // place in or over the water, in its shell. What it has eaten and its fat
  // are cut down to what it can hold now. Its avatar's picture is made
  // anew by whoever shows it (see createPortrait).
  loseFeature(app, feature, terrain) {
    if (!this.hasFeature(feature)) return;
    const rest = this.features.filter((other) => other !== feature);
    const coat =
      feature.venomous || feature.camouflages
        ? null
        : this.bodyGradient.colorStops.map(({ color }) => color);
    const was = {
      ticks: this.ticks,
      tailLost: this.tailLost && rest.some((other) => other.tail),
      tailTurnsLeft: this.tailTurnsLeft,
      airborne: this.isAirborne,
      submerged: this.isSubmerged,
      inShell: this.inShell,
      zIndex: this.groundZIndex ?? this.figure.zIndex,
    };
    this.stopHover(app);
    this.tailRegrowth?.stop();
    if (this.tailTween) {
      getAnimator(app).remove(this.tailTween.onTick);
      this.tailTween.resolve();
    }
    this.dropPortrait();
    // The old drawing goes - out of the look cache first (see LizardCache).
    const old = this.body;
    dropCachedLook(old);
    if (old.renderGroup) old.disableRenderGroup();
    old.removeFromParent();
    const forgetLogs = (node) => {
      if (Array.isArray(node.drawLog)) node.drawLog = [];
      node.children?.forEach(forgetLogs);
    };
    forgetLogs(old);
    this.waterline?.destroy({ texture: true, textureSource: true });
    destroyTree(old);
    // Whatever else it had drawn round its body (its walking legs, its
    // wings and shadow in flight, a dig's ground, scent waves...) goes too -
    // not the spine's rope, the next snapshot of it goes on (see BodySpine).
    // Taken out by the figure itself: a recording Graphics is a Proxy (see
    // drawRecorder), and its own removeFromParent() looks for the object
    // under it, not the Proxy the figure holds.
    this.figure.children
      .filter((child) => child !== this.spine.rope)
      .forEach((child) => {
        forgetLogs(child);
        this.figure.removeChild(child);
        destroyTree(child);
      });
    // Its parts, all made anew by build - none left over from the feature
    // that's gone.
    Object.assign(this, {
      legs: null,
      legShape: null,
      legScales: null,
      legMarks: null,
      legDots: null,
      limbs: null,
      gait: null,
      walkingLegs: null,
      walkingLegShape: null,
      walkingLegScales: null,
      tailShape: null,
      tailCover: null,
      tailScales: null,
      tailMask: null,
      tailNodes: null,
      tailFit: null,
      tailTween: null,
      // Its new tail (if it keeps one) is drawn whole, off screen or not.
      tailRedrawPending: false,
      tailLost: false,
      tailTurnsLeft: 0,
      tailWag: 0,
      wings: null,
      restShadow: null,
      bellyScales: null,
      shell: null,
      tongue: null,
      scentWaves: null,
      swimFin: null,
      flightWingLayer: null,
      flightWings: null,
      flightWingShadow: null,
      flightShadow: null,
      shadowRope: null,
      burrowGround: null,
      burrowShade: null,
      dirtClumps: null,
      jawMuscles: null,
      teeth: null,
      biteMarks: null,
      venomPattern: null,
      venomDots: null,
      fin: null,
      eyeShields: null,
      waterline: null,
      paintWaterline: null,
      camoFilter: null,
      tickLayer: null,
      ticks: [],
      paunch: 0,
    });
    this.build(rest, terrain, coat);
    this.figure.zIndex = was.zIndex;
    this.groundZIndex = was.zIndex;
    was.ticks.forEach((spot) => this.addTick(spot));
    // Cut down to what it holds now - its ticks counted in (see hunger).
    this.eaten = Math.min(this.eaten, this.hunger);
    this.fat = this.hasFatReserve ? Math.min(this.fat, this.hunger) : 0;
    if (was.tailLost) {
      this.loseTail();
      this.tailTurnsLeft = was.tailTurnsLeft;
    }
    if (this.hasFatReserve && this.fat > PAUNCH_FROM) this.fitPaunch(app);
    if (was.submerged) this.setSubmerged(app, true);
    if (was.airborne && this.canFly) this.setAirborne(app, true);
    if (was.inShell) this.setInShell(app, true);
  }

  get hasLegs() {
    return this.hasTrait("legs");
  }

  get hasSharpSight() {
    return this.hasTrait("sharpEyes");
  }

  // A paddle tail counts too (see buildTail), feature or not.
  get hasTail() {
    return this.hasTrait("tail") || Boolean(this.tailShape);
  }

  // Whether a predator's kill would only cost it its tail (see
  // PredationScenario) - it has one of its own (the feature), whole, not
  // torn off already this turn (see loseTail).
  get canDropTail() {
    return this.hasTrait("tail") && !this.tailLost && !!this.tailShape;
  }

  // Whether it may go into the sea / up mountains - see canEnter in
  // helpers/terrain.js.
  get canSwim() {
    return this.features.some((feature) => feature.swims);
  }

  get canClimb() {
    return this.features.some((feature) => feature.climbs);
  }

  // Whether it may go out into the deep sea / must stay in the water - see
  // helpers/terrain.js.
  get canDive() {
    return this.features.some((feature) => feature.dives);
  }

  get isSeaBound() {
    return this.features.some((feature) => feature.seaBound);
  }

  // Whether it flies (see flyAlong), and how many tiles - of anything - it
  // glides over in one move.
  get canFly() {
    return this.features.some((feature) => feature.flies);
  }

  get flyRange() {
    return Math.max(
      1,
      ...this.features.map((feature) => feature.flyRange ?? 1),
    );
  }

  // How many rings of tiles around its own one the lizard sees - 1 is
  // just the tiles touching it. Tiles that drop out of every lizard's
  // view are disabled (see VisionScenario).
  get visionRange() {
    return Math.max(
      1,
      ...this.features.map((feature) => feature.visionRange ?? 1),
    );
  }

  // How many tiles of land / of water the lizard gets across in one move -
  // the farthest any of its features allows, 1 without any (it can't go
  // into water at all without swimming, see canSwim). Each terrain says
  // which one counts on it (see moveRange in helpers/terrain.js).
  get landRange() {
    return this.weighedByShell(
      Math.max(1, ...this.features.map((feature) => feature.landRange ?? 1)),
    );
  }

  get waterRange() {
    return this.weighedByShell(
      Math.max(1, ...this.features.map((feature) => feature.waterRange ?? 1)),
    );
  }

  // A shell makes `range` one tile less (see SHELL_HIDE_MS) - but never
  // none.
  weighedByShell(range) {
    return this.hasShell ? Math.max(1, range - 1) : range;
  }

  get canSniff() {
    return this.hasTrait("sniffs");
  }

  // A sea swimmer swims wherever it goes (see movementStyles.js).
  get isSeaSwimmer() {
    return this.hasTrait("dives");
  }

  // Where its shell runs along the body - local y of its front and back
  // rim (see SHELL_FRONT) - or null without one. For the slug's glide (see
  // movementStyles.js), which stretches only what isn't under it.
  getShellSpan() {
    if (!this.hasShell) return null;
    const length = this.shellProportions?.length ?? 1;
    return {
      front: this.scale * SHELL_FRONT * length,
      back: this.scale * SHELL_BACK * length,
    };
  }

  // How long bringing the feet home may take after a walk - see
  // SETTLE_TIMEOUT_MS.
  get walkSettleTimeoutMs() {
    return SETTLE_TIMEOUT_MS;
  }

  get hasShell() {
    return this.hasTrait("shell");
  }

  get canBurrow() {
    return this.hasTrait("burrows");
  }

  get canCamouflage() {
    return this.hasTrait("camouflages");
  }

  get isPredator() {
    return this.hasTrait("hunts");
  }

  get isScavenger() {
    return this.hasTrait("eatsRemains");
  }

  // Swollen jaw muscles come with a predator's jaws and a scavenger's.
  get hasJawMuscles() {
    return this.isPredator || this.isScavenger;
  }

  get isVenomous() {
    return this.hasTrait("venomous");
  }

  // --- Steps: how far it may still go this turn ---
  //
  // A turn's worth of moving is maxSteps steps - the farthest any of its
  // ranges takes it (1 for a plain lizard, 2 on legs, 3 flying...). Entering
  // a tile costs stepCost of them, so the steps cover exactly one old
  // "move": a lizard on legs spends 1 per land tile, a plain one 1 per
  // tile, a swimmer without legs 1 per water tile but both its steps for a
  // land one. Spent ones come back each turn (refillSteps - the "Next"
  // button, see TurnScenario). Kept as what's been spent rather than
  // what's left, so a feature grown mid-turn adds its steps right away.

  get maxSteps() {
    return Math.max(this.landRange, this.waterRange, this.flyRange);
  }

  get stepsLeft() {
    // Full, down its burrow: it stays there (see BurrowScenario).
    if (this.inBurrow && this.isFull) return 0;
    return Math.max(0, this.maxSteps - this.stepsSpent);
  }

  // How many steps entering `tile` takes - see Figure.moveRange.
  stepCost(tile) {
    return this.maxSteps / tile.moveRange(this);
  }

  // Its steps left counted in tiles like `tile` (the one it's on - what the
  // steps badge shows): how many of them it can still get across. Not the
  // same as stepsLeft when its ranges differ - a swimmer without legs has 2
  // steps, which take it 2 tiles through water but only 1 over land.
  stepsLeftOn(tile) {
    return this.stepsLeft / this.stepCost(tile);
  }

  spendSteps(steps) {
    this.stepsSpent += steps;
  }

  refillSteps() {
    this.stepsSpent = 0;
    this.bitesLeft = BITES_PER_TURN;
  }

  // A fresh, standalone copy of the lizard's body, head and eyes (no legs),
  // rebuilt from each part's drawLog - for showing elsewhere (the panel
  // avatar, cropped to getHeadBounds()) without touching this.figure.
  // Static: it doesn't follow the lizard's later moves.
  //
  // Returns { view, parts }: `view` is the container to display, `parts`
  // goes to getDrawStages(parts) so the copy can be drawn stroke by stroke
  // just like the lizard itself - see there.
  createPortrait() {
    // Once animateDrawStages() has run, each drawLog also holds its replays
    // (each starting with a clear(), possibly with faded styles) - the
    // part's own construction is just what comes before the first clear(),
    // so this works whether it's called before the animation or after.
    const replay = (source) => {
      const copy = new this.GraphicsCtor();
      for (const { method, args } of source.drawLog) {
        if (method === "clear") break;
        copy[method](...args);
      }
      return copy;
    };
    const view = new this.Container();
    const bodyMask = replay(this.bodyMask);
    const parts = {
      contour: replay(this.contour),
      silhouette: replay(this.silhouette),
      eyeWhites: replay(this.eyeWhites),
      eyePupils: replay(this.eyePupils),
      scales: replay(this.scales),
      // Same logs, so the body/head boundary sits at the same index.
      bodyOutlineLength: this.bodyOutlineLength,
      legShape: null,
      legScales: null,
      tailShape: null,
      tailCover: null,
      tailScales: null,
      shell: null,
      eyeShields: null,
      jawMuscles: null,
      teeth: null,
      venomPattern: null,
    };
    parts.scales.mask = bodyMask;
    view.addChild(
      bodyMask,
      parts.silhouette,
      parts.scales,
      parts.contour,
      parts.eyeWhites,
      parts.eyePupils,
    );
    const portrait = { view, parts };
    if (this.fin) this.addPortraitFin(portrait);
    if (this.tongue) this.addPortraitTongue(portrait);
    if (this.shell) this.addPortraitShell(portrait);
    if (this.eyeShields) this.addPortraitEyeShields(portrait);
    if (this.jawMuscles) this.addPortraitPredator(portrait);
    if (this.venomPattern) this.addPortraitVenom(portrait);
    if (this.tickLayer) this.addPortraitTicks(portrait);
    // Kept, so a change of skin (see applySkinTint) shows on it too.
    this.portrait = portrait;
    this.applySkinTint();
    return portrait;
  }

  // Its avatar is gone (see AvatarScenario.removeAvatar - it died): lets go
  // of the avatar's parts, so an animation still running on it (a tongue
  // flick, the shell) doesn't draw on destroyed ones.
  dropPortrait() {
    this.portrait = null;
    this.portraitTongue = null;
    this.portraitShell = null;
    this.portraitFin = null;
    this.portraitEyeShields = null;
    this.portraitJawMuscles = null;
    this.portraitTeeth = null;
    this.portraitVenom = null;
    this.portraitTicks = null;
  }

  // Square region around the head (neck up), in the lizard's own local units
  // - the same units createPortrait() is drawn in. A plain object rather than
  // a Rectangle: like everything else here, the Pixi classes come from the
  // caller.
  getHeadBounds() {
    const top = this.getSnoutTipY();
    const bottom = this.bodyTop;
    const halfWidth = this.getHeadHalfWidth();
    const size = Math.max(halfWidth * 2, bottom - top) * 1.2;
    const centerY = (top + bottom) / 2;
    return { x: -size / 2, y: centerY - size / 2, width: size, height: size };
  }

  // A still picture of the whole lizard as it looks now, in its own local
  // units (the ones getFeatureAnchor answers in) - for the property screen,
  // which bends it along a BodySpine of its own. Taken the way
  // BodySpine.capture takes it: turned head-left, the midline along the
  // texture's horizontal middle. Whole even half under water: the
  // waterline is off and the legs show for it (see setSubmerged);
  // everything is put back afterwards. `resolution` - texture pixels per
  // local unit. Returns { texture, headY, tailY, halfWidth } - the local
  // y the texture runs from (head) and to (tail), and how far it reaches
  // either side of the midline.
  snapshotBody(
    renderer,
    Rectangle,
    resolution,
    { withoutLegs = false, withoutWings = false } = {},
  ) {
    const { body } = this;
    // Drawn as it is now, legs or wings left out or not - not as a picture
    // cached of it while it stood still (see LizardCache).
    dropCachedLook(body);
    const parent = body.parent;
    const index = parent ? parent.getChildIndex(body) : -1;
    const saved = {
      visible: body.visible,
      scale: body.scale.x,
      rotation: body.rotation,
      mask: this.parts.mask,
      legsAlpha: this.legs?.alpha,
      tongueVisible: this.tongue?.visible,
      // Hidden in its shell (see setInShell): drawn back out for it.
      shrunk: this.inShellNodes().map((node) => ({
        node,
        scale: node.scale.x,
        x: node.position.x,
        y: node.position.y,
      })),
      shellScale: this.shell?.scale.x,
    };
    saved.shrunk.forEach(({ node }) => {
      node.scale.set(1);
      node.position.set(0, 0);
    });
    if (this.shell) this.shell.scale.set(1);
    body.visible = true;
    body.scale.set(1);
    body.rotation = 0;
    if (this.waterline) {
      this.parts.mask = null;
      this.waterline.visible = false;
    }
    if (this.legs) this.legs.alpha = 1;
    // A tongue caught mid-flick (see sniff) would stay out for good.
    if (this.tongue) this.tongue.visible = false;
    if (this.fin && this.isSubmerged) this.drawRestingFin(this.fin, false);

    // From a bare wrapper (as BodySpine.capture does): untouched by where
    // the lizard is, how it's turned or how the camera scales it.
    const wrapper = new this.Container();
    wrapper.addChild(body);
    const local = wrapper.getLocalBounds();
    const padding = this.scale * 0.1;
    // Whole numbers - generateTexture() truncates the frame to them.
    const headY = Math.floor(local.minY - padding);
    const tailY = Math.ceil(local.maxY + padding);
    const halfWidth = Math.ceil(Math.max(-local.minX, local.maxX) + padding);
    // Room for them kept all the same (the bounds above) - legs drawn
    // apart from it go there (see createWalkInPlace).
    if (withoutLegs && this.legs) this.legs.alpha = 0;
    // The same for its folded wings (see createFlyInPlace).
    const wingsVisible = this.wings?.visible;
    if (withoutWings && this.wings) this.wings.visible = false;
    body.rotation = -Math.PI / 2;
    const texture = renderer.generateTexture({
      target: wrapper,
      frame: new Rectangle(headY, -halfWidth, tailY - headY, halfWidth * 2),
      resolution,
      antialias: true,
    });

    wrapper.removeChild(body);
    wrapper.destroy();
    if (parent) parent.addChildAt(body, index);
    body.visible = saved.visible;
    body.scale.set(saved.scale);
    body.rotation = saved.rotation;
    if (this.waterline) {
      this.waterline.visible = true;
      this.parts.mask = saved.mask;
    }
    if (this.legs) this.legs.alpha = saved.legsAlpha;
    if (this.wings) this.wings.visible = wingsVisible;
    if (this.tongue) this.tongue.visible = saved.tongueVisible;
    saved.shrunk.forEach(({ node, scale, x, y }) => {
      node.scale.set(scale);
      node.position.set(x, y);
    });
    if (this.shell) this.shell.scale.set(saved.shellScale);
    if (this.fin && this.isSubmerged) this.drawRestingFin(this.fin, true);
    return { texture, headY, tailY, halfWidth };
  }

  // The spot on the body (local units, see snapshotBody) that shows
  // `feature` - what the property screen points its arrow at - or null for
  // a feature with nothing of its own to see on the body.
  getFeatureAnchor(feature) {
    const { scale } = this;
    const headBase = this.bodyTop - this.neckLength;
    const snoutY = this.getSnoutTipY();
    const middleY = (this.bodyTop + this.rearY) / 2;
    const limb = (front, side) => {
      const found = this.limbs?.find(
        (candidate) =>
          candidate.pair.front === front && candidate.side === side,
      );
      return found ? { ...found.rest.wrist } : null;
    };
    const eye = (side) => {
      const { eyeY, eyeXs } = this.hasSharpSight
        ? this.getSharpEyeLayout()
        : this.getEyeLayout();
      return { x: eyeXs[side], y: eyeY };
    };
    const tail = (along) =>
      this.tailShape ? { x: 0, y: this.rearY + scale * along } : null;
    const flank = (y, out, side = 1) => ({
      x: side * this.getFlankX(y) * out,
      y,
    });

    switch (feature.id) {
      case "legs":
        return limb(true, 1);
      case "sharpSight":
        return eye(1);
      case "tail":
        return tail(0.12);
      case "swimming":
        return this.webbedFeet ? (limb(false, 1) ?? limb(true, 1)) : tail(0.25);
      case "seaSwimming":
        return this.fin ? this.localCenterOf(this.fin) : null;
      case "fly":
        return this.wings ? flank(middleY, 1.6, -1) : null;
      case "climbing":
        return this.hasClaws ? limb(true, -1) : flank(middleY, 0.85, -1);
      case "shell":
        return this.shell
          ? this.localCenterOf(this.shell)
          : { x: 0, y: middleY };
      case "sniffing":
        return { x: 0, y: snoutY };
      case "burrowing":
        return eye(-1);
      case "camouflage":
        return flank(this.bodyTop + (this.rearY - this.bodyTop) * 0.7, 0.5);
      case "predator":
        return {
          x: this.getHeadHalfWidth() * 0.6,
          y: snoutY + (headBase - snoutY) * 0.3,
        };
      case "venom":
        return flank(this.bodyTop + (this.rearY - this.bodyTop) * 0.3, -0.4);
      case "scavenger":
        return { x: -this.getHeadHalfWidth() * 0.6, y: headBase };
      default:
        return null;
    }
  }

  // The middle of `node` (anything drawn on the body), in the body's own
  // local units.
  localCenterOf(node) {
    const bounds = node.getBounds();
    return this.body.toLocal({
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
    });
  }

  setPosition(x, y) {
    this.figure.position.set(x, y);
    return this;
  }

  // Crawls along a route of tiles - from the first one, through each in
  // turn, to the last - with a bending body (see BodySpine):
  // 1. The turn - on the spot, around its middle: the head swings round
  //    toward the next tile first and the rest of the body follows it down
  //    to the tail (TURN_TAIL_LAG), curling into a C mid-turn and
  //    straightening out once it faces that way.
  // 2. The move - through the center of every tile on the route (corners
  //    rounded off), never cutting across a tile that isn't on it, the
  //    way its movement style says (see movementStyles.js): how long it
  //    takes, how its speed rises and falls, and how the body bends -
  //    a slither's S-curves, a walk's steps, a slug's stretching, a
  //    swim's wave.
  //
  // `nodes` are the tiles' display objects (siblings of this.figure in the
  // same container), read every frame rather than once: the camera's globe
  // effect keeps shifting/scaling tiles as the view pans, and the lizard
  // has to follow wherever they're actually rendered right now. Resolves
  // once the lizard is sitting at the last one's center, rigid again.
  //
  // A tail curled up on the tile (see fitTail) straightens out first and
  // curls up anew - another way, maybe - once it's there; the promise
  // doesn't wait for that.
  //
  // A flyer flies instead (see flyAlong) - landing at the end if `land`
  // (see Figure.canLand), staying up in the air if not.
  async crawlAlong(app, nodes, { land = true } = {}) {
    // Still digging (coming out of its burrow, say): it sets off only once
    // that's over - already counted as moving meanwhile, so nothing else
    // takes it up.
    this.isMoving = true;
    await this.waitWhileDigging(app);
    // How it moves - see movementStyles.js. A flyer flies its own way.
    const style = getMovementStyle(this);
    if (style.run) return style.run(this, app, nodes, { land });
    this.isMoving = true;
    if (this.hasTail) {
      if (this.tailCurled) {
        await this.bendTail(app, 0, TAIL_STRAIGHTEN_MS);
      } else {
        this.tailBend = 0;
      }
    }
    await new Promise((resolve) => {
      const facingFrom = (from, to) =>
        Math.atan2(
          to.position.y - from.position.y,
          to.position.x - from.position.x,
        );
      const firstNode = nodes[0];
      const lastNode = nodes[nodes.length - 1];
      // Head is drawn pointing up (-y), so rotation 0 faces angle -PI/2.
      const startFacing = this.figure.rotation - Math.PI / 2;
      const facing = facingFrom(firstNode, nodes[1]);
      const endFacing = facingFrom(nodes[nodes.length - 2], lastNode);
      const turn = normalizeAngle(facing - startFacing);
      const turnDuration = Math.abs(turn) * TURN_MS_PER_RADIAN;
      const dashDuration = style.durationMs * Math.sqrt(nodes.length - 1);
      // Rebuilt every frame from where the tiles are rendered right now
      // (see above) - in the field's units, like the tiles themselves.
      const buildPath = () =>
        createSmoothPath(
          nodes.map((node) => node.position),
          CORNER_ROUNDING,
        );

      // From here the joints carry the facing, so the figure itself stays
      // unrotated until the lizard is rigid again - see BodySpine. Whatever
      // the style draws on its own (legs, a fin) is taken out of the
      // snapshot first.
      style.beforeCapture?.(this);
      this.catchUpRedraws();
      this.spine.capture(app.renderer, this.body);
      this.figure.rotation = 0;
      this.spine.bend(() => startFacing);
      const state =
        style.start?.(this, { nodes, pathLength: buildPath().length }) ?? {};
      let elapsed = 0;

      const onTick = (ticker) => {
        elapsed += ticker.deltaMS;
        const frame = {
          deltaMS: ticker.deltaMS,
          elapsed,
          sinceTurn: elapsed - turnDuration,
          nodes,
          turnDuration,
          dashDuration,
        };

        if (elapsed < turnDuration) {
          const t = elapsed / turnDuration;
          this.figure.position.copyFrom(firstNode.position);
          this.figure.scale.copyFrom(firstNode.scale);
          // Each segment runs the same eased turn, the farther back the
          // later - the tail starts once the head is TURN_TAIL_LAG through.
          this.spine.bend(
            (position) =>
              startFacing +
              turn *
                easeInOutSine(
                  clamp01((t - TURN_TAIL_LAG * position) / (1 - TURN_TAIL_LAG)),
                ),
          );
          style.turn?.(this, frame, state);
          return;
        }

        const t = Math.min((elapsed - turnDuration) / dashDuration, 1);
        const progress = style.ease(t, state);
        const path = buildPath();
        const travel = progress * path.length;
        // The camera's scale between the two tiles the lizard is between.
        const leg = Math.min(
          Math.max(Math.floor(progress * (nodes.length - 1)), 0),
          nodes.length - 2,
        );
        const legProgress = clamp01(progress * (nodes.length - 1) - leg);
        const scale =
          nodes[leg].scale.x +
          (nodes[leg + 1].scale.x - nodes[leg].scale.x) * legProgress;
        const origin = path.at(travel);
        this.figure.position.set(origin.x, origin.y);
        this.figure.scale.set(scale);

        // The spine works in the body's own (unscaled) units, relative to
        // the figure - the path is in the field's, so convert both ways.
        const track = (u) => {
          const spot = path.at(travel + u * scale);
          return {
            x: (spot.x - origin.x) / scale,
            y: (spot.y - origin.y) / scale,
            dirX: spot.dirX,
            dirY: spot.dirY,
          };
        };
        Object.assign(frame, { t, progress, travel, origin, scale, track });
        style.pose(this, frame, state);

        if (t >= 1 && (style.isSettled?.(this, frame, state) ?? true)) {
          getAnimator(app).remove(onTick);
          this.figure.position.copyFrom(lastNode.position);
          this.figure.scale.copyFrom(lastNode.scale);
          this.figure.rotation = normalizeAngle(endFacing + Math.PI / 2);
          style.finish?.(this, state);
          this.spine.release();
          this.isMoving = false;
          resolve();
        }
      };

      getAnimator(app).add(onTick);
    });
    if (this.hasTail) {
      this.fitTail();
      this.bendTail(app, 1, TAIL_CURL_MS);
    }
  }

  // Gets to the end of `nodes` at once, with no animation - for a move
  // nobody sees (a bot in the fog, see MovementScenario). Ends the way
  // crawlAlong / flyAlong would: on the last tile, facing the way it came
  // in - a flyer up in the air unless it can `land` there.
  jumpAlong(app, nodes, { land = true } = {}) {
    const lastNode = nodes[nodes.length - 1];
    const before = nodes[nodes.length - 2] ?? lastNode;
    const endFacing = Math.atan2(
      lastNode.position.y - before.position.y,
      lastNode.position.x - before.position.x,
    );
    if (this.canFly) {
      // Floating on the water: out of it at once (see riseOut).
      if (this.isSubmerged) {
        this.finishSinking();
        this.setSubmerged(app, false);
      }
      this.setAirborne(app, !land);
    }
    this.figure.position.copyFrom(lastNode.position);
    this.figure.scale.copyFrom(lastNode.scale);
    this.figure.rotation = normalizeAngle(endFacing + Math.PI / 2);
  }

  // The fin mid-swim: drawn apart from the bent body (it's hidden in the
  // snapshot - see crawlAlong) onto the spine as posed now, flopping from
  // side to side with the wave at its middle (`wave`, see the swim style in
  // movementStyles.js) -
  // from leaning at rest as the swim starts, back to it as it ends
  // (`envelope`).
  drawSwimmingFin(wave, envelope) {
    if (!this.fin) return;
    // Off screen (see setOnScreen): Pixi wouldn't draw it anyway.
    if (!this.figure.renderable) return;
    if (!this.swimFin) {
      // Redrawn every frame - its drawLog is emptied each time (as the
      // walking legs' are), not kept.
      this.swimFin = new this.GraphicsCtor();
      this.figure.addChild(this.swimFin);
    }
    this.swimFin.visible = true;
    const { bases } = this.getFinRays();
    const { phase } = wave(-bases[Math.floor(bases.length / 2)].y);
    const lean =
      this.finSide * FIN_LEAN * (1 - envelope) +
      FIN_SWAY * Math.cos(phase) * envelope;
    this.swimFin.clear();
    this.drawFin(
      this.swimFin,
      lean,
      (point) => this.spine.toPosed(point),
      this.isSubmerged,
    );
    this.swimFin.drawLog.length = 0;
  }

  // Half under water, or out of it again (see SwimScenario): just the head
  // and a strip of its back along the spine stick out, fading into the
  // water - the rest of the trunk, the tail and the legs are under it. Mid-
  // crawl the bent body is a snapshot (see BodySpine.capture), so it's
  // taken anew to show the change.
  setSubmerged(app, isSubmerged) {
    if (isSubmerged === this.isSubmerged) return;
    this.isSubmerged = isSubmerged;
    // A sinkIn() still going on is over - all the way in, or out again.
    this.isSinking = false;
    if (this.waterline) {
      this.parts.mask = null;
      this.waterline.destroy({ texture: true, textureSource: true });
      this.waterline = null;
      this.paintWaterline = null;
    }
    if (isSubmerged) {
      this.waterline = this.buildWaterline();
      this.body.addChild(this.waterline);
      this.parts.mask = this.waterline;
    }
    const legAlpha = isSubmerged ? 0 : 1;
    if (this.legs) this.legs.alpha = legAlpha;
    if (this.walkingLegs) this.walkingLegs.alpha = legAlpha * this.camoAlpha;
    // The fin cut by the waterline, or whole (see drawFin).
    if (this.fin) this.drawRestingFin(this.fin, isSubmerged);
    if (this.isMoving && this.spine.rope?.visible) {
      this.catchUpRedraws();
      this.spine.capture(app.renderer, this.body);
    }
  }

  // Sinks into the water it was hatched in (see SwimScenario) instead of
  // dropping in at once like setSubmerged: the waterline rises over its
  // body, the legs fade away under it and the body dips a little and comes
  // back up. Resolves once it's all the way in - or once finishSinking()
  // cut it short.
  async sinkIn(app) {
    if (this.isSubmerged) return;
    this.setSubmerged(app, true);
    this.isSinking = true;
    this.showSinking(0);
    await tween(app, SINK_MS, (t) => {
      if (this.isSinking) this.showSinking(easeInOutSine(t));
    });
    this.finishSinking();
  }

  // Comes up out of the water it's floating in, the other way round from
  // sinkIn: the waterline sinks off its body and the legs come back - for a
  // flyer taking off from the water (see flyAlong). Resolves once it's out.
  async riseOut(app) {
    if (!this.isSubmerged) return;
    this.finishSinking();
    await tween(app, RISE_MS, (t) => this.showSinking(1 - easeInOutSine(t)));
    this.setSubmerged(app, false);
    this.body.scale.set(1);
  }

  // Jumps a sinkIn() still going on to its end - e.g. it's off swimming.
  finishSinking() {
    if (!this.isSinking) return;
    this.isSinking = false;
    this.showSinking(1);
  }

  // `sink` (0..1) of the way into the water - see sinkIn. The waterline may
  // be gone already (out of the water for good - setSubmerged) while a
  // riseOut() is still easing it off: then there's none left to paint.
  showSinking(sink) {
    this.paintWaterline?.(sink);
    const legAlpha = 1 - sink;
    if (this.legs) this.legs.alpha = legAlpha;
    if (this.walkingLegs) this.walkingLegs.alpha = legAlpha * this.camoAlpha;
    this.body.scale.set(1 - SINK_DIP * Math.sin(Math.PI * sink));
  }

  // The soft mask for setSubmerged - white where the lizard shows. It spans
  // the whole tile and the parts' bounds, so it never trims the bounds
  // themselves (a mask does) - the snapshot taken mid-crawl stays the same
  // size and the bent body doesn't jump.
  buildWaterline() {
    const bounds = this.parts.getLocalBounds();
    const reach = this.tileRadius * 1.2;
    const minX = Math.min(bounds.minX, -reach);
    const minY = Math.min(bounds.minY, -reach);
    const width = Math.max(bounds.maxX, reach) - minX;
    const height = Math.max(bounds.maxY, reach) - minY;
    const pixels = WATERLINE_TEXTURE_SIZE / Math.max(width, height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(width * pixels);
    canvas.height = Math.ceil(height * pixels);
    const context = canvas.getContext("2d");
    const waterline = new this.Sprite(this.Texture.from(canvas));
    waterline.position.set(minX, minY);
    waterline.width = width;
    waterline.height = height;
    // Repaints it `sink` (0..1) of the way under - at 0 the whole lizard
    // still shows, the rest of it fading out from there (see sinkIn).
    this.paintWaterline = (sink) => {
      this.drawWaterline(context, canvas, sink, {
        minX,
        minY,
        width,
        height,
        pixels,
      });
      waterline.texture.source.update();
    };
    this.paintWaterline(1);
    return waterline;
  }

  // Paints the waterline mask (see buildWaterline) onto `canvas`, `sink`
  // of the way under; `area` is the lizard's region it covers.
  drawWaterline(context, canvas, sink, { minX, minY, width, height, pixels }) {
    const { scale } = this;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    // In the lizard's own units from here on.
    context.scale(pixels, pixels);
    context.translate(-minX, -minY);
    // What's still above the water, everywhere, while it sinks.
    if (sink < 1) {
      context.fillStyle = `rgba(255, 255, 255, ${1 - sink})`;
      context.fillRect(minX, minY, width, height);
    }
    context.fillStyle = "#fff";

    // The head and neck, whole - everything above the trunk, as wide as the
    // head is (and a bit).
    const headHalfWidth = this.getHeadHalfWidth() * WATERLINE_HEAD_MARGIN;
    context.fillRect(
      -headHalfWidth,
      minY,
      headHalfWidth * 2,
      this.bodyTop - minY,
    );

    // The back: the lower half of an ellipse from the neck down, opaque
    // around the spine and fading out to its edge.
    const halfWidth = scale * WATERLINE_HALF_WIDTH;
    const depth = (this.rearY - this.bodyTop) * WATERLINE_REACH;
    context.save();
    context.beginPath();
    context.rect(minX, this.bodyTop, width, height);
    context.clip();
    context.translate(0, this.bodyTop);
    context.scale(halfWidth, depth);
    const gradient = context.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, "rgba(255, 255, 255, 1)");
    gradient.addColorStop(WATERLINE_CORE, "rgba(255, 255, 255, 1)");
    gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
    context.fillStyle = gradient;
    context.beginPath();
    context.arc(0, 0, 1, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  // --- Walking on legs (crawlAlong with legs) ---
  //
  // Lizards walk in a trot: diagonal pairs of legs (a foreleg with the
  // opposite hind leg) take turns stepping, and the trunk bends side to
  // side in step with them - a standing wave, with its still points at the
  // shoulders and the hips and the middle of the trunk swinging opposite
  // to the neck and the tail. Here, LegGait decides when and where each
  // foot steps; the legs are bent to reach their feet by two-bone IK (see
  // solveTwoBoneIK) and drawn every frame - the rigid legs are hidden.

  // Feet down on their resting spots, the walking legs shown in place of
  // the rigid ones (crawlAlong has already hidden those). Call with the
  // spine captured and posed as the lizard stands.
  startWalking() {
    if (!this.walkingLegs) {
      const view = this.buildWalkingLegsView();
      this.walkingLegs = view.container;
      this.walkingLegShape = view.shape;
      this.walkingLegScales = view.scales;
      this.figure.addChildAt(this.walkingLegs, 0); // under the body
    }
    this.walkingLegs.visible = true;
    this.applySkinTint();
    this.walkingLegs.alpha = (this.isSubmerged ? 0 : 1) * this.camoAlpha;
    // The tile the feet last stood on and where it was - see followGround.
    this.groundRef = null;
    this.gait ??= new LegGait(this.getGaitGroups(), STEP_DURATION_MS);
    this.gait.plant(this.getFootHomes());
    // Which way (-1 left, 1 right) and how far (of this.scale) the trunk
    // is swaying right now - see walkLegs.
    this.walkSway = 0;
    this.drawWalkingLegs();
  }

  // A drawing for legs drawn apart from the body, every frame (see
  // drawLegPoses): { container, shape, scales }. Not part of any reveal
  // animation, so its drawLogs are emptied after each redraw rather than
  // growing for ever. The legs' scales, as on the resting legs - one copy
  // per leg, moved with it and masked to that leg alone, so a leg never
  // shows another one's scales where they overlap. Each copy shares the
  // resting scales' own geometry (their GraphicsContext) rather than
  // redrawing the pattern.
  buildWalkingLegsView() {
    const container = new this.Container();
    const shape = new this.GraphicsCtor();
    container.addChild(shape);
    const scales = this.limbs.map(() => {
      const mask = new this.GraphicsCtor();
      const copy = new this.GraphicsCtor(this.legScales.context);
      copy.mask = mask;
      container.addChild(mask, copy);
      return { mask, scales: copy, marks: null };
    });
    return { container, shape, scales };
  }

  // Legs stepping on the spot - for showing a walker walk without moving it
  // (the property screen, see the walk style's inPlace in
  // movementStyles.js). A drawing of their own (`view`, in the body's local
  // units, to go under a picture of the body taken without its legs - see
  // snapshotBody), and footwork of their own on ground sliding back under
  // them at `speed` (local units per ms): update(spine, deltaMS) steps
  // them on and draws them on `spine` (fitted to that picture).
  createWalkInPlace(speed) {
    const view = this.buildWalkingLegsView();
    const tint = mixColors(0xffffff, CLIMBER_SKIN_TINT, this.skinDarkness ?? 0);
    [view.shape, ...view.scales.map(({ scales }) => scales)].forEach((part) => {
      part.tint = tint;
    });
    const gait = new LegGait(this.getGaitGroups(), STEP_DURATION_MS);
    let isPlanted = false;
    let sway = 0;
    const lead = { x: 0, y: -STEP_LEAD * this.scale };
    return {
      view: view.container,
      // How far the body's midline at `u` (ahead of its origin, as
      // BodySpine.followTrack takes it) bends aside now - the trunk bending
      // with the steps, as on the field (see walkLegs, girdleWave).
      sway: (u) => sway * this.girdleWave(-u),
      update: (spine, deltaMS) => {
        const homes = this.limbs.map((limb) => spine.toPosed(limb.rest.wrist));
        if (!isPlanted) {
          gait.plant(homes);
          isPlanted = true;
        }
        // The ground slides back (local +y) under the planted feet.
        gait.shift((point) => ({ x: point.x, y: point.y + speed * deltaMS }));
        gait.update(deltaMS, homes, lead, STEP_DISTANCE * this.scale);
        const swing = gait.getSwing();
        const target = swing
          ? [-1, 1][swing.group] * Math.sin(Math.PI * swing.t)
          : 0;
        const follow = 1 - Math.exp((-WALK_SWAY_RATE * deltaMS) / 1000);
        sway += (target * WALK_SWAY * this.scale - sway) * follow;
        this.drawLegPoses(this.getStepPoses(spine, gait.feet), view);
      },
      destroy: () => view.container.destroy({ children: true }),
    };
  }

  // A glide on the spot, as a flyer rides the air mid-flight (see
  // flyAlong): its wings spread, drawn apart from the body - for a
  // picture of the body taken without them (see snapshotBody) - along
  // `spine`, flexing a little; the body rising and falling a little
  // (`scale`, of its size at rest). update(spine, deltaMS) moves it on.
  createFlyInPlace() {
    const view = new this.Container();
    const wings = new this.GraphicsCtor();
    view.addChild(wings);
    let elapsed = 0;
    const flight = {
      view,
      scale: 1,
      update: (spine, deltaMS) => {
        elapsed += deltaMS;
        // As in flyAlong: the lift's rise and fall (of FLY_LIFT), the
        // wings flexing.
        flight.scale = 1 + (0.03 * Math.sin(elapsed / 180)) / FLY_LIFT;
        wings.clear();
        this.drawWings(
          wings,
          1 - 0.06 * (1 + Math.sin(elapsed / 110)),
          (point) => spine.toPosed(point),
        );
        wings.drawLog.length = 0;
      },
      destroy: () => view.destroy({ children: true }),
    };
    return flight;
  }

  // The diagonal pairs of legs that step together (see LegGait): a foreleg
  // with the hind leg on the other side, the way a lizard trots.
  getGaitGroups() {
    return [0, 1].map((group) =>
      this.limbs.flatMap((limb, index) =>
        limb.group === group ? [index] : [],
      ),
    );
  }

  stopWalking() {
    this.walkingLegs.visible = false;
    this.groundRef = null;
    this.legs.visible = true;
  }

  // Where every foot would rest with the body posed as it is now - its
  // home for LegGait - in the field's units, like the tiles.
  getFootHomes() {
    const { position, scale } = this.figure;
    return this.limbs.map((limb) => {
      const home = this.spine.toPosed(limb.rest.wrist);
      return {
        x: position.x + home.x * scale.x,
        y: position.y + home.y * scale.x,
      };
    });
  }

  // One frame of footwork, after the spine has been posed for it.
  // `groundNode` - the tile (its display object) under the lizard now,
  // see followGround. `leadFrom` - the path spot the body is at
  // ({ dirX, dirY } = the way it's heading), for the feet to land a
  // little ahead along; null while there's no heading (turning on the
  // spot, stopping). `isStopping` - the lizard has arrived: every foot is
  // brought back to rest.
  walkLegs(deltaMS, groundNode, leadFrom, isStopping) {
    this.followGround(groundNode);
    const scale = this.figure.scale.x * this.scale;
    const lead = leadFrom
      ? {
          x: leadFrom.dirX * STEP_LEAD * scale,
          y: leadFrom.dirY * STEP_LEAD * scale,
        }
      : { x: 0, y: 0 };
    this.gait.update(
      deltaMS,
      this.getFootHomes(),
      lead,
      (isStopping ? 0.002 : STEP_DISTANCE) * scale,
    );

    // The trunk bends with the steps, the way a walking lizard's does - a
    // standing wave (see girdleWave): one bend and back to straight for
    // every diagonal pair's swing, toward the side whose foreleg is
    // reaching forward (the left foreleg forward and the left hind leg
    // back, the other pair down: the left flank is stretched out). So it
    // rocks from side to side in time with the feet, as smoothly as they
    // swing. Smoothed a little more (frame-rate independently,
    // 1 - e^(-rate * dt)), so a step starting or stopping never jerks it.
    const swing = this.gait.getSwing();
    const target = swing
      ? [-1, 1][swing.group] * Math.sin(Math.PI * swing.t)
      : 0;
    const follow = 1 - Math.exp((-WALK_SWAY_RATE * deltaMS) / 1000);
    this.walkSway += (target * WALK_SWAY * this.scale - this.walkSway) * follow;

    this.drawWalkingLegs();
  }

  // Keeps the planted feet stuck to the ground. The ground isn't still:
  // the camera's globe effect shifts and scales the tiles on screen as the
  // view pans, and the endless field moves them across when they wrap -
  // the lizard follows its tiles (see crawlAlong), so feet left at their
  // old spot would slide off under it, and its homes would never stop
  // moving away from them (stopping could step for ever). So each frame
  // the feet move the same way the tile under them did since the last
  // frame - shifted along with its center, scaled about it.
  followGround(node) {
    const { x, y } = node.position;
    const scale = node.scale.x;
    const last = this.groundRef;
    if (last && last.node === node) {
      const ratio = scale / last.scale;
      this.gait.shift((point) => ({
        x: x + (point.x - last.x) * ratio,
        y: y + (point.y - last.y) * ratio,
      }));
    }
    this.groundRef = { node, x, y, scale };
  }

  // How much of the trunk's sway the body's midline at local `y` gets: 0
  // at the shoulders and the hips (where the legs are rooted), the most
  // (1) halfway between them, and the other way round past them - the neck
  // and head, and the tail, swing opposite to the middle of the trunk.
  girdleWave(y) {
    const [front, hind] = [true, false].map(
      (isFront) => this.limbs.find((limb) => limb.pair.front === isFront)?.rest,
    );
    const shoulderY = front.root.y;
    // Hips where they'd be, on a lizard with just arms.
    const hipY = hind ? hind.root.y : this.scale * HIP_Y;
    // Along the body in spans between the girdles: 0 at the shoulders, 1
    // at the hips. One sine wave all along - still at both girdles, the
    // most halfway between - its swing past them eased (with no kink at
    // either girdle, or the body's picture would shear there, see
    // BodySpine) over half a span: down to WALK_HEAD_SWAY toward the head,
    // which a walking lizard holds steady, and up to WALK_TAIL_SWAY toward
    // the tail, which swings wide; on from there, held.
    const x = (y - shoulderY) / (hipY - shoulderY);
    const ease = (t) => t * t * (3 - 2 * t);
    if (x < 0) {
      const out = Math.min(-x / 0.5, 1);
      const reach = 1 + (WALK_HEAD_SWAY - 1) * ease(out);
      return Math.sin(Math.PI * Math.max(x, -0.5)) * reach;
    }
    if (x <= 1) return Math.sin(Math.PI * x);
    const out = Math.min((x - 1) / 0.5, 1);
    const reach = 1 + (WALK_TAIL_SWAY - 1) * ease(out);
    return Math.sin(Math.PI * Math.min(x, 1.5)) * reach;
  }

  // The walking legs as they are this frame: each rooted where the bent
  // body has its shoulder or hip, reaching (by IK) for its foot from
  // LegGait, the hand turned with the body, colored as at rest (see
  // getStepPaint).
  // `foot` - { x, y, lift } in the body's local units; `spine` - the one
  // the body is bent along (its own by default).
  getStepPose(limb, foot, spine = this.spine) {
    const { rest } = limb;
    const root = spine.toPosed(rest.root);
    const outward = spine.turnAt(rest.outward, rest.root.y);
    // A raised foot swings out a little - from above, that's what lifting
    // it off the ground looks like.
    const swingOut = foot.lift * STEP_LIFT * this.scale;
    const target = {
      x: foot.x + outward.x * swingOut,
      y: foot.y + outward.y * swingOut,
    };
    const { joint, end } = solveTwoBoneIK(
      root,
      target,
      limb.upper,
      limb.lower,
      limb.bendSign,
    );
    const move = this.getStepMove(rest, root, end);
    return {
      root,
      joint,
      wrist: end,
      handDir: spine.turnAt(rest.handDir, rest.root.y),
      outward,
      move,
      paint: this.getStepPaint(move),
    };
  }

  // How a walking leg is placed compared to the same leg at rest: the
  // turn, stretch and shift that carry the resting leg's root and wrist
  // onto `root` and `wrist` (where they are now). Anything drawn on the
  // resting leg - its colors, its scales - follows the leg by this. As a
  // matrix: x' = a x + c y + tx, y' = b x + d y + ty.
  getStepMove(rest, root, wrist) {
    const restX = rest.wrist.x - rest.root.x;
    const restY = rest.wrist.y - rest.root.y;
    const nowX = wrist.x - root.x;
    const nowY = wrist.y - root.y;
    // The turn and stretch as one complex-number ratio now / rest: the
    // similarity that maps one root->wrist arrow onto the other.
    const restLengthSq = restX * restX + restY * restY || 1;
    const cos = (nowX * restX + nowY * restY) / restLengthSq;
    const sin = (nowY * restX - nowX * restY) / restLengthSq;
    // p -> root + R(p - rest.root).
    return {
      a: cos,
      b: sin,
      c: -sin,
      d: cos,
      tx: root.x - (cos * rest.root.x - sin * rest.root.y),
      ty: root.y - (sin * rest.root.x + cos * rest.root.y),
    };
  }

  // The body gradient laid over a walking leg so that the leg keeps the
  // colors it has at rest. The gradient is fixed to the drawing's own
  // coordinates, so a leg drawn somewhere else - the body bent, the foot
  // planted behind, the knee bent - would otherwise slide through it and
  // pick up the colors of whatever part of the body is there now. Instead
  // the gradient is moved with the leg, by its `move` (getStepMove), so
  // every point along the leg gets the color its resting spot has.
  //
  // A fill style with the gradient's own texture and a matrix of its own -
  // no new gradient (and so no new texture) per frame.
  getStepPaint(move) {
    const { bodyFill } = this;
    bodyFill.buildGradient(); // its texture and matrix, built on first use
    // The gradient's matrix maps its texture onto the drawing; moved, it
    // maps it onto the drawing and then on with the leg (move after it).
    const base = bodyFill.transform;
    const matrix = base.clone();
    matrix.a = move.a * base.a + move.c * base.b;
    matrix.b = move.b * base.a + move.d * base.b;
    matrix.c = move.a * base.c + move.c * base.d;
    matrix.d = move.b * base.c + move.d * base.d;
    matrix.tx = move.a * base.tx + move.c * base.ty + move.tx;
    matrix.ty = move.b * base.tx + move.d * base.ty + move.ty;
    return {
      texture: bodyFill.texture,
      matrix,
      textureSpace: bodyFill.textureSpace,
    };
  }

  // The walking legs this frame: all four into one drawing (outlines of
  // all of them first, then all fills - as at rest, see drawLimbs), each
  // also filled into its own scales' mask; then each leg's scales moved
  // with it, the way getStepMove carries its resting pose onto this one.
  drawWalkingLegs() {
    // Off screen (see setOnScreen): Pixi wouldn't draw them anyway - the
    // feet still step (see walkLegs), and the legs are drawn where they
    // are the moment the lizard is back in view.
    if (!this.figure.renderable) return;
    // The feet are in the field's units (see LegGait) - into the body's.
    const { position, scale } = this.figure;
    const feet = this.gait.feet.map((foot) => ({
      x: (foot.x - position.x) / scale.x,
      y: (foot.y - position.y) / scale.x,
      lift: foot.lift,
    }));
    this.drawLegPoses(this.getStepPoses(this.spine, feet), {
      container: this.walkingLegs,
      shape: this.walkingLegShape,
      scales: this.walkingLegScales,
    });
  }

  // Every leg's pose (see getStepPose) for `feet` (the body's local units)
  // with the body bent along `spine`.
  getStepPoses(spine, feet) {
    return this.limbs.map((limb, index) => ({
      ...this.getStepPose(limb, feet[index], spine),
      pair: limb.pair,
      side: limb.side,
    }));
  }

  // Draws `poses` (see getStepPoses) into `view` (see
  // buildWalkingLegsView).
  drawLegPoses(poses, view) {
    const { shape } = view;
    const masks = view.scales.map(({ mask }) => mask);
    [shape, ...masks].forEach((graphics) => graphics.clear());
    for (const pass of ["outline", "fill"]) {
      poses.forEach((pose, index) =>
        this.drawLimb({ shape, mask: masks[index] }, pose, pass),
      );
    }
    poses.forEach(({ move }, index) => {
      const entry = view.scales[index];
      // A venomous lizard's dots go along too - made the first time they're
      // wanted, for the dots may come after the walking legs (see addVenom).
      if (this.legMarks && !entry.marks) {
        entry.marks = new this.GraphicsCtor(this.legMarks.context);
        entry.marks.mask = entry.mask;
        view.container.addChild(entry.marks);
      }
      [entry.scales, entry.marks].forEach((node) => {
        if (!node) return;
        node.position.set(move.tx, move.ty);
        node.rotation = Math.atan2(move.b, move.a);
        node.scale.set(Math.hypot(move.a, move.b));
      });
    });
    [shape, ...masks].forEach((graphics) => {
      graphics.drawLog.length = 0;
    });
  }

  // Grows legs on a lizard hatched without them. They go underneath the
  // body, same as when built in the constructor. Returns the stages to
  // animate them in with animateDrawStages() - they're hidden right away
  // by it, so call that straight after.
  addLegs() {
    if (this.hasLegs) return [];
    const legs = this.buildLegs();
    // Over a flyer's wings (see buildWings) and a climber's belly scales,
    // under everything else. A climber that took up climbing without legs
    // keeps its belly scales and dark skin; its new legs are plain ones -
    // no climbing claws (see hasClaws).
    this.parts.addChildAt(
      legs,
      (this.wings ? 1 : 0) + (this.bellyScales ? 1 : 0),
    );
    legs.alpha = this.isSubmerged ? 0 : 1;
    this.legs = legs;
    this.legShape = legs.children[0];
    this.legScales = legs.children[2];
    this.legMarks = legs.children[3] ?? null;
    this.features.push(FEATURES.legs);
    // In the body's own skin - a dark climber's dark (see applySkinTint).
    this.applySkinTint();
    return [
      [
        { node: this.legShape, upTo: "full" },
        { node: this.legScales, upTo: "full" },
        ...(this.legMarks ? [{ node: this.legMarks, upTo: "full" }] : []),
      ],
    ];
  }

  // Grows a tail out of the body: it pushes out from under the rear end
  // and grows along the way it's going to lie - curled up on the tile, if
  // it's long (see fitTail) - to its full length, thickening as it goes,
  // a fine tip leading all the way (see tailGrowth), wagging side to side
  // and settling down (tailWag). Placed as when the lizard is born with
  // one: under the body (right below bodyMask, so above the legs), the top
  // of it right over the contour. Resolves once it's fully grown.
  //
  // A legless swimmer has a paddle tail already, without the feature: that
  // one grows on to the longest a tail can be instead (see getTailShare).
  addTail(app) {
    if (this.hasFeature(FEATURES.tail)) return Promise.resolve();
    const before = this.tailShape ? this.getTailLength().visible : 0;
    this.features.push(FEATURES.tail);
    if (this.tailShape) return this.lengthenTail(app, before);
    return this.growTailOut(app);
  }

  // Grows the tail on from `before` (how long it was out from under the
  // body) to how long it is now (see getTailShare) - along the way it'll
  // lie at that length, fitted to the tile anew (fitTail), its color paling
  // out over the new length. Resolves once it's there.
  lengthenTail(app, before) {
    const { visible } = this.getTailLength();
    if (visible <= before) return Promise.resolve();
    const oldFill = this.tailFill;
    this.tailFill = this.createTailFill();
    this.fitTail();
    const from = before / visible;
    this.tailGrowth = from;
    this.redrawTail();
    // Off screen too: the old fill is about to go, and a picture may be
    // taken of it before it's back in view.
    this.catchUpRedraws();
    return tween(app, TAIL_GROW_MS, (t) => {
      this.tailGrowth = from + (1 - from) * easeOutCubic(t);
      this.redrawTail();
    }).then(() => {
      // Nothing draws with it any more.
      oldFill.destroy?.();
    });
  }

  // Builds the tail, puts it in place and grows it out - see addTail.
  growTailOut(app) {
    const { tail, tailTop } = this.buildTail();
    this.applySkinTint();
    this.parts.addChildAt(tail, this.parts.getChildIndex(this.bodyMask));
    this.parts.addChildAt(tailTop, this.parts.getChildIndex(this.eyeWhites));
    this.tailGrowth = 0;
    this.tailSprouting = true;
    this.redrawTail();
    return tween(app, TAIL_GROW_MS, (t) => {
      // Quick at first, easing into its full length.
      this.tailGrowth = easeOutCubic(t);
      this.tailWag =
        TAIL_GROW_WAG * Math.sin(Math.PI * 2 * TAIL_GROW_WAGS * t) * (1 - t);
      this.redrawTail();
      if (t >= 1) this.tailSprouting = false;
    });
  }

  // The tail drawn torn off (`lost` - just its stump, TAIL_STUB of it, left)
  // or whole, at once - nothing else changes (not tailLost): for taking a
  // picture of it either way (see PredationScenario.snapshotFighter), as
  // poseInShell.
  poseTail(lost) {
    if (!this.tailShape) return;
    this.tailKept = lost ? TAIL_STUB : 1;
    this.redrawTail();
  }

  // A predator has bitten its tail off (see PredationScenario.tearTail):
  // only the stump is left, at once, and it can't drop it again (see
  // canDropTail) until it has grown back (regrowTail). Stops any regrowing
  // that's still going on.
  loseTail() {
    if (!this.canDropTail) return;
    this.tailLost = true;
    this.tailTurnsLeft = TAIL_REGROW_TURNS;
    this.tailRegrowth?.stop();
    this.tailWag = 0;
    this.poseTail(true);
  }

  // A turn has gone by (see TailScenario): one less before a torn-off tail
  // grows back - and once none are left it does (see regrowTail). Resolves
  // once that's done - at once, if it isn't growing yet.
  tickTail(app) {
    if (!this.tailLost) return Promise.resolve();
    this.tailTurnsLeft -= 1;
    return this.tailTurnsLeft > 0 ? Promise.resolve() : this.regrowTail(app);
  }

  // Grows a torn-off tail back (see loseTail): on from the stump to its
  // full length along the way it lies, its tip coming to a point again,
  // wagging a little and settling down. It can drop it again straight away.
  // Resolves once it's whole (or torn off again meanwhile).
  regrowTail(app) {
    if (!this.tailLost) return Promise.resolve();
    this.tailLost = false;
    let stopped = false;
    const regrowth = { stop: () => (stopped = true) };
    this.tailRegrowth = regrowth;
    return tween(app, TAIL_REGROW_MS, (t) => {
      if (stopped) return;
      this.tailKept = TAIL_STUB + (1 - TAIL_STUB) * easeOutCubic(t);
      this.tailWag =
        TAIL_REGROW_WAG * Math.sin(Math.PI * 2 * TAIL_GROW_WAGS * t) * (1 - t);
      this.redrawTail();
      if (t >= 1) this.tailRegrowth = null;
    });
  }

  // Takes up swimming (FEATURES.swimming - into the sea, see canSwim), and
  // shows it: on legs, webs spread out from its palms between the toes
  // (see webGrowth); without legs, a paddle tail - grown out of the body
  // as any new tail is (see addTail), or, on a tail it has already, its
  // fin opening out along it (finGrowth). A tail of its own (the feature)
  // grows on, meanwhile, to the longest a tail can be (see getTailShare).
  // Resolves once all that's done.
  addSwimming(app) {
    if (this.canSwim) return Promise.resolve();
    const before = this.tailShape ? this.getTailLength().visible : 0;
    this.features.push(FEATURES.swimming);
    if (!this.hasLegs && !this.tailShape) return this.growTailOut(app);

    const growing = [];
    if (this.hasLegs) {
      this.webbedFeet = true;
      this.webGrowth = 0;
      this.redrawLegs();
      growing.push(
        tween(app, WEB_GROW_MS, (t) => {
          this.webGrowth = easeOutCubic(t);
          this.redrawLegs();
        }),
      );
    } else {
      this.tailProportions.paddle = true;
      this.finGrowth = 0;
      growing.push(
        tween(app, PADDLE_GROW_MS, (t) => {
          this.finGrowth = easeOutCubic(t);
          this.redrawTail();
        }),
      );
    }
    if (this.tailShape) growing.push(this.lengthenTail(app, before));
    return Promise.all(growing);
  }

  // Redraws the resting legs in place (clear() and draw, like the tail -
  // see redrawTail), e.g. while their webs spread (addSwimming), with each
  // drawLog left holding just this drawing.
  redrawLegs() {
    const legMask = this.legs.children[1];
    [this.legShape, legMask].forEach((graphics) => {
      graphics.clear();
      graphics.drawLog.length = 0;
    });
    this.drawLimbs(
      { shape: this.legShape, mask: legMask },
      (limb) => limb.rest,
    );
  }

  // Bends the tail toward `to` (see tailBend: 0 - lying naturally, 1 - as
  // fitTail fits it to the tile) over `duration` ms (for a whole 0 to 1),
  // redrawing it every frame. Any bend still going on stops where it is
  // and this one carries on from there. Resolves once it's there (or once
  // another bend has taken over).
  bendTail(app, to, duration) {
    if (this.tailTween) {
      getAnimator(app).remove(this.tailTween.onTick);
      this.tailTween.resolve();
      this.tailTween = null;
    }
    const from = this.tailBend;
    const time = duration * Math.abs(to - from);
    if (time <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      let elapsed = 0;
      const onTick = (ticker) => {
        elapsed += ticker.deltaMS;
        const t = Math.min(elapsed / time, 1);
        this.tailBend = from + (to - from) * easeInOutSine(t);
        this.redrawTail();
        if (t >= 1) {
          getAnimator(app).remove(onTick);
          this.tailTween = null;
          resolve();
        }
      };
      this.tailTween = { onTick, resolve };
      getAnimator(app).add(onTick);
    });
  }

  // Gives the lizard sharp sight, with a blink: its eyes close, are
  // redrawn as sharp-sighted ones while shut, and open as those. Happens
  // on the lizard itself and on `portrait` (its createPortrait() result, if
  // any) at the same time, so the panel avatar keeps up. Resolves once the
  // eyes are open again - only then does the lizard have the feature (and
  // see farther), so nothing reveals more tiles while it's still blinking.
  //
  // The eye nodes are redrawn in place (clear() + draw), never swapped for
  // new ones: destroying a Graphics mid-frame, while the renderer still
  // holds it, crashes the render ("reading '_gpuData'" of null).
  addSharpSight(app, portrait = null) {
    if (this.hasSharpSight) return Promise.resolve();
    // It sees farther at once (see visionRange) - the blink below is just
    // how it looks.
    this.features.push(FEATURES.sharpSight);

    const eyeParts = [this];
    if (portrait) eyeParts.push(portrait.parts);
    // The plain eyes sit on this line - they squeeze shut toward it, and
    // the closed lids are drawn along it. The sharp-sighted eyes sit on
    // their own line (see getSharpEyeLayout) and open from that one.
    const { eyeY } = this.getEyeLayout();
    const sharpEyeY = this.getSharpEyeLayout().eyeY;
    const setOpenness = (openness, lineY = eyeY) =>
      eyeParts.forEach(({ eyeWhites, eyePupils }) => {
        for (const node of [eyeWhites, eyePupils]) {
          node.pivot.set(0, lineY);
          node.position.set(0, lineY);
          node.scale.y = openness;
        }
      });
    // Shut: only the lid lines show, drawn into the whites' node.
    const shutEyes = () =>
      eyeParts.forEach(({ eyeWhites, eyePupils }) => {
        eyeWhites.clear();
        eyePupils.clear();
        this.drawClosedLids(eyeWhites, eyeY);
      });
    const redrawEyes = () =>
      eyeParts.forEach(({ eyeWhites, eyePupils }) => {
        eyeWhites.clear();
        eyePupils.clear();
        this.drawEyes(eyeWhites, eyePupils, this.headTop, true);
      });

    return new Promise((resolve) => {
      let elapsed = 0;
      let isShut = false;
      let isRedrawn = false;
      const onTick = (ticker) => {
        elapsed += ticker.deltaMS;
        if (elapsed < BLINK_CLOSE_MS) {
          setOpenness(1 - easeInOutSine(elapsed / BLINK_CLOSE_MS));
          return;
        }
        if (elapsed < BLINK_CLOSE_MS + BLINK_SHUT_MS) {
          if (!isShut) {
            isShut = true;
            shutEyes();
            setOpenness(1);
          }
          return;
        }
        if (!isRedrawn) {
          isRedrawn = true;
          redrawEyes();
        }
        const t = Math.min(
          (elapsed - BLINK_CLOSE_MS - BLINK_SHUT_MS) / BLINK_OPEN_MS,
          1,
        );
        setOpenness(easeInOutSine(t), sharpEyeY);
        if (t < 1) return;
        getAnimator(app).remove(onTick);
        // A burrower's eye shields onto the new eyes.
        if (this.eyeShields) {
          this.eyeShields.clear();
          this.eyeShields.drawLog.length = 0;
          this.drawEyeShields(this.eyeShields);
        }
        resolve();
      };
      getAnimator(app).add(onTick);
    });
  }

  // The lines of both eyes shut - a slight downward curve across where
  // each eye was, in the outline color - drawn into `graphics`.
  drawClosedLids(graphics, eyeY) {
    const { outline } = this;
    const { eyeSize, eyeXs } = this.getEyeLayout();
    for (const side of [-1, 1]) {
      const eyeX = eyeXs[side];
      graphics
        .moveTo(eyeX - eyeSize * 1.1, eyeY)
        .quadraticCurveTo(
          eyeX,
          eyeY + eyeSize * 0.6,
          eyeX + eyeSize * 1.1,
          eyeY,
        );
    }
    graphics.stroke({
      width: outline.width,
      color: outline.color,
      cap: "round",
    });
  }

  // Ordered reveal stages for animateDrawStages(): body contour -> neck/head
  // -> eyes (shapes only) -> body details (scales, already colored) -> color
  // (body + eyes fill in last). Each inner array is one stage; stages run
  // strictly one after another.
  //
  // `parts` defaults to this lizard's own; pass createPortrait().parts to get
  // the same stages for the portrait copy instead (stage i of one lines up
  // with stage i of the other, so the two can be merged and drawn in sync).
  getDrawStages(parts = this) {
    const {
      contour,
      silhouette,
      eyeWhites,
      eyePupils,
      scales,
      legShape,
      legScales,
      legMarks,
      tailShape,
      tailCover,
      tailScales,
      shell,
      eyeShields,
      jawMuscles,
      teeth,
      venomPattern,
      bodyOutlineLength,
    } = parts;
    const eyeWhitesShapeEnd = eyeWhites.drawLog.length - 1; // stop right before its own fill
    const eyePupilsShapeEnd = eyePupils.drawLog.length - 1;

    return [
      [{ node: contour, upTo: bodyOutlineLength }], // 1. body contour
      [{ node: contour, upTo: "full" }], // 2. neck + head (finishes the contour line for real)
      [
        { node: eyeWhites, upTo: eyeWhitesShapeEnd },
        { node: eyePupils, upTo: eyePupilsShapeEnd },
      ], // 3. eyes, as bare shapes
      [
        { node: scales, upTo: "full" },
        ...(legShape ? [{ node: legShape, upTo: "full" }] : []),
        ...(legScales ? [{ node: legScales, upTo: "full" }] : []),
        ...(legMarks ? [{ node: legMarks, upTo: "full" }] : []),
        ...(tailShape ? [{ node: tailShape, upTo: "full" }] : []),
        ...(tailCover ? [{ node: tailCover, upTo: "full" }] : []),
        ...(tailScales ? [{ node: tailScales, upTo: "full" }] : []),
        ...(shell ? [{ node: shell, upTo: "full" }] : []),
        ...(venomPattern ? [{ node: venomPattern, upTo: "full" }] : []),
        ...(jawMuscles ? [{ node: jawMuscles, upTo: "full" }] : []),
        ...(teeth ? [{ node: teeth, upTo: "full" }] : []),
      ], // 4. body details, already colored
      [
        // skipOutline: silhouette shares contour's exact path, already fully
        // traced in stages 1-2 - no need to re-animate that same line again.
        { node: silhouette, upTo: "full", fade: true, skipOutline: true },
        { node: eyeWhites, upTo: "full", fade: true },
        { node: eyePupils, upTo: "full", fade: true },
        ...(eyeShields ? [{ node: eyeShields, upTo: "full", fade: true }] : []),
      ], // 5. color: body + eyes fade in, instead of popping in at once
    ];
  }

  // Randomized left/right body outline points the lizard's silhouette is
  // built from - a spine of random expansions/constrictions, shuffled.
  computeBodyProfile() {
    const { scale, bodyLength, bodyBend } = this;
    const expansionCount = 1 + Math.floor(Math.random() * 4);
    const constrictionCount = Math.floor(Math.random() * 5);
    const profiles = [0.2];

    for (let index = 0; index < expansionCount; index += 1) {
      profiles.push(0.3 + Math.random() * 0.13);
    }
    for (let index = 0; index < constrictionCount; index += 1) {
      profiles.push(0.14 + Math.random() * 0.07);
    }
    profiles.push(0.1);

    for (let index = profiles.length - 2; index > 1; index -= 1) {
      const swapIndex = 1 + Math.floor(Math.random() * index);
      [profiles[index], profiles[swapIndex]] = [
        profiles[swapIndex],
        profiles[index],
      ];
    }
    // Kept - a burrower's tube is made from it (see getBodySides).
    this.bodyProfile = profiles;
    return this.getBodySides();
  }

  // The body's left and right sides from its profile (see
  // computeBodyProfile), each width blended `tubeness` of the way (see
  // TUBE_WIDTH) toward a burrower's tube: even all along, its front as
  // wide as the jaw - no neck to speak of (see getNeckWidth) - its rear
  // end rounded off.
  getBodySides() {
    const { scale, bodyLength, bodyBend, tubeness } = this;
    const profiles = this.bodyProfile;
    const last = profiles.length - 1;
    const leftSide = [];
    const rightSide = [];
    profiles.forEach((profile, index) => {
      let tube = this.tubeWidth;
      if (index === 0) tube = this.getNeckWidth(1);
      // Its rear end rounded off, still covering the tail's base.
      else if (index === last) tube = this.tubeWidth * 0.75;
      const progress = index / last;
      const belly =
        1 +
        PAUNCH_WIDEN *
          this.paunch *
          Math.exp(-(((progress - PAUNCH_AT) / PAUNCH_SPREAD) ** 2));
      const width =
        (profile + (tube - profile) * tubeness) *
        (1 + HEFT_WIDEN * this.heft) *
        belly;
      const y = (-0.72 + progress * 1.56) * scale * bodyLength;
      const bend = Math.sin(progress * Math.PI) * bodyBend * scale;
      leftSide.push({ x: bend - width * scale, y });
      rightSide.push({ x: bend + width * scale, y });
    });
    return { leftSide, rightSide };
  }

  // How wide (half, of this.scale) the body is where the neck sets off
  // from it, `tubeness` (0..1) a tube: 0.2 on a plain lizard; a burrower's
  // as wide as its jaw, or its tube if that's wider.
  getNeckWidth(tubeness = this.tubeness) {
    return (
      (0.2 +
        (Math.max(this.tubeWidth, this.getJawHalfWidth()) - 0.2) * tubeness) *
      (1 + HEFT_WIDEN * this.heft)
    );
  }

  // How wide (half, of this.scale) its tube of a body is: a burrower's thin
  // one (TUBE_WIDTH) or an anaconda's, a little thicker - the thicker if
  // it's both.
  get tubeWidth() {
    return Math.max(
      this.canBurrow ? TUBE_WIDTH : 0,
      this.headType ? HEAD_TYPES[this.headType].tube : 0,
    );
  }

  // How wide (half, of this.scale) the head is at its jaw, where the neck
  // meets it - its own, blended headMorph of the way to its predator type's
  // (the same as its polygon's first point - see getHeadPolygon - but with
  // no need of where the body is yet: the body's outline asks it first).
  getJawHalfWidth() {
    const own = this.headShape.jawWidth * this.headWidth;
    if (!(this.headMorph > 0)) return own;
    return own + (headHalfWidthAt(this.headType, 0) - own) * this.headMorph;
  }

  // Body + head outline as one closed path, drawn once and shared by a
  // stroked contour and a filled silhouette. A third copy (bodyMask) gets the
  // same path committed with alpha 0 immediately - scales are masked to
  // *that*, not to silhouette, because silhouette's own fill is deliberately
  // deferred to the last animation stage; masking scales to it would leave
  // scales invisible (masked to nothing) until silhouette finally gets a
  // fill, at which point they'd all pop into view at once.
  buildSilhouette() {
    const contour = new this.GraphicsCtor();
    const silhouette = new this.GraphicsCtor();
    const bodyMask = new this.GraphicsCtor();
    const bodyOutlineLength = this.traceBody([contour, silhouette, bodyMask]);
    return { contour, silhouette, bodyMask, bodyOutlineLength };
  }

  // The outline into `targets` - [contour, silhouette, bodyMask], see
  // buildSilhouette - as the body is now (see getBodySides: a burrower's
  // a tube, its neck as wide as its jaw - see getNeckWidth). Returns how
  // long the body's part of each drawLog is (see bodyOutlineLength).
  traceBody(targets) {
    const { scale, headWidth, headShape, bodyFill, outline, tubeness } = this;
    const { bodyTop, headTop } = this;
    const headBase = bodyTop - this.neckLength;
    const { leftSide, rightSide } = this.getBodySides();
    const [contour, silhouette, bodyMask] = targets;
    targets.forEach((target) => target.moveTo(leftSide[0].x, leftSide[0].y));

    const drawSide = (points) => {
      for (let index = 1; index < points.length; index += 1) {
        const previous = points[index - 1];
        const current = points[index];
        const middle = {
          x: (previous.x + current.x) / 2,
          y: (previous.y + current.y) / 2,
        };
        targets.forEach((target) =>
          target.quadraticCurveTo(previous.x, previous.y, middle.x, middle.y),
        );
      }
      const last = points[points.length - 1];
      targets.forEach((target) => target.lineTo(last.x, last.y));
    };

    drawSide(leftSide);
    drawSide([...rightSide].reverse());
    // Snapshot right where the body loop ends and the neck/head chain begins -
    // all three share this path, so the boundary is the same instruction
    // index for each. Used to stage "body" vs "neck+head" reveals.
    const bodyOutlineLength = contour.drawLog.length;

    // The neck: narrowing from the body to the jaw - or, on a burrower,
    // running straight on from one into the other.
    const neck = this.getNeckWidth();
    // A predator's head follows its polygon (see getHeadPolygon) - jaw up
    // to the snout's tip down to the other jaw.
    const polygon = this.headMorph > 0 ? this.getHeadPolygon() : null;
    const jaw = polygon ? polygon[0].x / scale : headShape.jawWidth * headWidth;
    const plainBend = polygon
      ? jaw + 0.03
      : headShape.jawWidth + 0.03 * headWidth;
    const neckBend = plainBend + ((neck + jaw) / 2 - plainBend) * tubeness;
    const drawHead = (target) => {
      target
        .lineTo(scale * neck, bodyTop + scale * 0.02)
        .quadraticCurveTo(
          scale * neckBend,
          bodyTop - (bodyTop - headBase) * 0.5,
          scale * jaw,
          headBase,
        );
      if (polygon) {
        polygon.slice(1).forEach((point) => target.lineTo(point.x, point.y));
      } else {
        target
          .quadraticCurveTo(
            scale * headShape.cheekWidth * headWidth,
            headTop + scale * headShape.topDepth,
            scale * (headShape.topOffset + headShape.topWidth),
            headTop - scale * headShape.topDepth,
          )
          .quadraticCurveTo(
            -scale * headShape.cheekWidth * headWidth,
            headTop + scale * headShape.topDepth,
            -scale * jaw,
            headBase,
          );
      }
      target
        .quadraticCurveTo(
          -scale * neckBend,
          bodyTop - (bodyTop - headBase) * 0.5,
          -scale * neck,
          bodyTop + scale * 0.02,
        )
        .closePath();
    };

    drawHead(contour);
    drawHead(silhouette);
    drawHead(bodyMask);
    contour.stroke(outline);
    silhouette.fill({ fill: bodyFill });
    // alpha: 0, not renderable = false - Pixi's stencil mask pass disables
    // color writes entirely (only geometry/coverage matters for the stencil
    // test), but it skips the object outright if renderable/visible is off
    // (same collectRenderables() used for both normal rendering and mask
    // geometry collection checks that first). alpha 0 stays invisible if
    // ever rendered normally, without breaking its use as a mask.
    bodyMask.fill({ fill: bodyFill, alpha: 0 });

    return bodyOutlineLength;
  }

  // Split into two nodes (not one) on purpose: Pixi's fill() commits whatever
  // path is pending right then, in that color, so getting "both eye shapes
  // visible, still uncolored" requires each eventual color to own its own
  // node - one shared node couldn't hold two shapes past their own fill.
  //
  // Size and color are picked once per lizard, so redrawing its eyes (see
  // addSharpSight) changes only what `sharp` changes.
  buildEyes(headTop, sharp = false) {
    const eyeWhites = new this.GraphicsCtor();
    const eyePupils = new this.GraphicsCtor();
    this.drawEyes(eyeWhites, eyePupils, headTop, sharp);
    return { eyeWhites, eyePupils };
  }

  drawEyes(eyeWhites, eyePupils, headTop, sharp) {
    const { scale, outline } = this;
    this.eyeSize ??= scale * (0.022 + Math.random() * 0.023);
    this.eyeColor ??= EYE_COLORS[Math.floor(Math.random() * EYE_COLORS.length)];

    if (sharp) {
      this.drawSharpEyes(eyeWhites, eyePupils);
      return;
    }

    const { eyeColor } = this;
    const { eyeY, eyeSize, eyeXs } = this.getEyeLayout();
    for (const side of [-1, 1]) {
      const eyeX = eyeXs[side];
      eyeWhites.ellipse(eyeX, eyeY, eyeSize, eyeSize * 1.15);
      // Set a little toward the outer side - looking out sideways, the way
      // eyes on the sides of a head do.
      eyePupils.ellipse(
        eyeX + side * eyeSize * 0.2,
        eyeY,
        eyeSize * 0.3,
        eyeSize * 0.7,
      );
    }
    eyeWhites.fill({ color: eyeColor });
    eyePupils.fill({ color: outline.color });
  }

  // The head's own outline as a polygon - its two sides sampled from the
  // curves buildSilhouette draws them with (jaw up to the snout's tip on
  // each side; the tip isn't centered, so the two sides differ), closed
  // across where the head meets the neck.
  getHeadPolygon() {
    if (this.headPolygon) return this.headPolygon;
    const { scale, headWidth, headShape, headTop } = this;
    const headBase = this.bodyTop - this.neckLength;
    const tip = {
      x: scale * (headShape.topOffset + headShape.topWidth),
      y: headTop - scale * headShape.topDepth,
    };
    const cheekY = headTop + scale * headShape.topDepth;
    const sideCurve = (side) => [
      { x: side * scale * headShape.jawWidth * headWidth, y: headBase },
      { x: side * scale * headShape.cheekWidth * headWidth, y: cheekY },
      tip,
    ];
    const sample = ([p0, c, p1], fromTip) => {
      const points = [];
      for (let i = 0; i <= 40; i += 1) {
        const t = fromTip ? 1 - i / 40 : i / 40;
        const s = 1 - t;
        points.push({
          x: s * s * p0.x + 2 * s * t * c.x + t * t * p1.x,
          y: s * s * p0.y + 2 * s * t * c.y + t * t * p1.y,
        });
      }
      return points;
    };
    // Right side jaw -> tip, then left side tip -> jaw.
    const own = [
      ...sample(sideCurve(1), false),
      ...sample(sideCurve(-1), true),
    ];
    // A predator's: blended headMorph of the way over to its type's.
    if (this.headMorph > 0) {
      const target = this.getHeadTargetPolygon();
      const k = this.headMorph;
      this.headPolygon = own.map((point, i) => ({
        x: point.x + (target[i].x - point.x) * k,
        y: point.y + (target[i].y - point.y) * k,
      }));
    } else {
      this.headPolygon = own;
    }
    return this.headPolygon;
  }

  // The head of its type (see HEAD_TYPES) as a polygon, point for point
  // like getHeadPolygon's own (41 a side, the samples bunched toward the
  // tip, where it curves most).
  getHeadTargetPolygon() {
    const { scale } = this;
    const headBase = this.bodyTop - this.neckLength;
    const { length } = HEAD_TYPES[this.headType];
    const right = [];
    const left = [];
    for (let i = 0; i <= 40; i += 1) {
      const along = 1 - Math.pow(1 - i / 40, 1.7);
      const half = scale * headHalfWidthAt(this.headType, along);
      const y = headBase - scale * length * along;
      right.push({ x: half, y });
      left.push({ x: -half, y });
    }
    return [...right, ...left.reverse()];
  }

  // Where the snout's tip is, down its own y: the head's polygon's - see
  // getHeadPolygon.
  getSnoutTipY() {
    return this.getHeadPolygon()[40].y;
  }

  // How wide (half) the head is across: its polygon's widest - plus its
  // jaw muscles' bulge, a predator's - or, for a plain head, what its
  // cheek says.
  getHeadHalfWidth() {
    const bulge = this.hasJawMuscles ? this.scale * PRED_MUSCLE_BULGE * 1.2 : 0;
    if (this.headMorph > 0) {
      return (
        Math.max(...this.getHeadPolygon().map((point) => Math.abs(point.x))) +
        bulge
      );
    }
    return (
      this.scale * this.headWidth * Math.max(this.headShape.cheekWidth, 0.2) +
      bulge
    );
  }

  // How far from the snout's tip toward the jaw (0..1) the eyes sit: 0.4
  // on a plain head, its type's on a predator's, as far as it's got.
  getEyePosition() {
    if (!this.headType) return EYE_POSITION;
    return (
      EYE_POSITION +
      (HEAD_TYPES[this.headType].eyeAt - EYE_POSITION) * this.headMorph
    );
  }

  // Places a pair of eyes on the head. `extent` is how far an eye reaches
  // from its center, in eyeSize: { front, back, out, in } (toward the
  // snout, the neck, the head's side, its middle). Each eye must lie wholly
  // inside the head, clear of its contour line, and as far out toward its
  // own side as it fits - eyes sit on the sides of a lizard's head - with
  // both on one line as close to `targetY` as possible and a gap between
  // them. Tries `size` first and shrinks toward `minSize` until a pair
  // fits. Returns { eyeY, eyeSize, eyeXs: { [-1]: left x, [1]: right x } }.
  fitEyes(size, minSize, extent, targetY) {
    const polygon = this.getHeadPolygon();
    const inside = ({ x, y }) => {
      let isInside = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i];
        const b = polygon[j];
        if (
          a.y > y !== b.y > y &&
          x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x
        ) {
          isInside = !isInside;
        }
      }
      return isInside;
    };
    const margin = this.outline.width * 0.6;
    // Points round the eye's edge (plus the margin), for one side.
    const fitsAt = (x, y, eyeSize, side) => {
      for (let i = 0; i < 16; i += 1) {
        const angle = (i / 16) * Math.PI * 2;
        const u = Math.cos(angle);
        const v = Math.sin(angle);
        const reachU = (u * side >= 0 ? extent.out : extent.in) * eyeSize;
        const reachV = (v < 0 ? extent.front : extent.back) * eyeSize;
        const point = {
          x: x + u * (Math.abs(reachU) + margin),
          y: y + v * (Math.abs(reachV) + margin),
        };
        if (!inside(point)) return false;
      }
      return true;
    };

    const xs = polygon.map((point) => point.x);
    const ys = polygon.map((point) => point.y);
    const [minX, maxX] = [Math.min(...xs), Math.max(...xs)];
    const [minY, maxY] = [Math.min(...ys), Math.max(...ys)];
    const STEPS = 32;
    for (let eyeSize = size; eyeSize >= minSize * 0.999; eyeSize *= 0.92) {
      let best = null;
      for (let row = 0; row <= STEPS; row += 1) {
        const y = minY + ((maxY - minY) * row) / STEPS;
        // The outermost spot that fits on each side, on this line.
        const outermost = (side) => {
          for (let col = 0; col <= STEPS; col += 1) {
            // From this side's edge in toward the middle.
            const edge = side > 0 ? maxX : minX;
            const x = edge + (((minX + maxX) / 2 - edge) * col) / STEPS;
            if (fitsAt(x, y, eyeSize, side)) return x;
          }
          return null;
        };
        const right = outermost(1);
        const left = outermost(-1);
        if (right === null || left === null) continue;
        const gap = right - left - extent.in * eyeSize * 2;
        if (gap < eyeSize * 0.25) continue;
        // Wide apart first; drifting off the target line costs.
        const score = right - left - Math.abs(y - targetY) * 1.5;
        if (!best || score > best.score) best = { score, y, left, right };
      }
      if (best) {
        return {
          eyeY: best.y,
          eyeSize,
          eyeXs: { [-1]: best.left, [1]: best.right },
        };
      }
    }
    // Nothing fits even at minSize (a tiny head): middle of the head.
    const y = (minY + maxY) / 2;
    return {
      eyeY: y,
      eyeSize: minSize,
      eyeXs: {
        [-1]: (minX + maxX) / 2 - minSize * extent.in * 1.2,
        [1]: (minX + maxX) / 2 + minSize * extent.in * 1.2,
      },
    };
  }

  // Where the plain eyes go, and how big they are - see fitEyes. From
  // above, a lizard's eyes sit on the sides of its head, a good way back
  // from the snout's tip (EYE_POSITION), not at the tip itself. Worked out
  // once - the head never changes shape.
  getEyeLayout() {
    if (this.eyeLayout) return this.eyeLayout;
    const headBase = this.bodyTop - this.neckLength;
    const snoutTip = this.getSnoutTipY();
    this.eyeLayout = this.fitEyes(
      this.eyeSize,
      this.eyeSize * 0.6,
      { front: 1.15, back: 1.15, out: 1, in: 1 },
      snoutTip + (headBase - snoutTip) * this.getEyePosition(),
    );
    return this.eyeLayout;
  }

  // Where the sharp-sighted eyes go, and how big they are - see fitEyes.
  // They grow out of the plain eyes: on the plain eyes' line where they
  // fit, SHARP_EYE_SCALE times their size, shrinking on a small head but
  // never below SHARP_EYE_MIN_SCALE - so they always read as the same
  // eyes, only bigger.
  getSharpEyeLayout() {
    if (this.sharpEyeLayout) return this.sharpEyeLayout;
    const plain = this.getEyeLayout();
    this.sharpEyeLayout = this.fitEyes(
      plain.eyeSize * SHARP_EYE_SCALE,
      plain.eyeSize * SHARP_EYE_MIN_SCALE,
      // The almond's tips, its rim, its lid scales.
      { front: 1.25, back: 1.2, out: 0.8, in: 0.95 },
      plain.eyeY,
    );
    return this.sharpEyeLayout;
  }

  // The sharp-sighted look (see SHARP_EYE_*). Same two nodes as plain eyes:
  // the eye itself (rim, iris with its rays and light center) goes into
  // eyeWhites, the dark and bright details on top (pupil, glints, lids and
  // their scales) into eyePupils.
  //
  // Each eye is laid out in its own units of eyeSize: `u` points away from
  // the middle of the head (mirrored per side), `v` along the head, negative
  // toward the snout - so both eyes slant the same way, in toward the snout.
  drawSharpEyes(eyeWhites, eyePupils) {
    const { outline, eyeColor } = this;
    const { eyeY, eyeSize, eyeXs } = this.getSharpEyeLayout();
    // All shades of the lizard's own plain eye color.
    const rimColor = mixColors(eyeColor, 0x000000, SHARP_EYE_RIM_DARKEN);
    const rayColor = mixColors(eyeColor, 0x000000, SHARP_EYE_RAY_DARKEN);
    const centerColor = mixColors(eyeColor, 0xffffff, SHARP_EYE_CENTER_LIGHTEN);
    const iris = { u: 0.05, v: 0, radius: 0.58 };

    for (const side of [-1, 1]) {
      const eyeX = eyeXs[side];
      const point = (u, v) => [eyeX + side * u * eyeSize, eyeY + v * eyeSize];
      // Point `t` (0..1) along a quadratic curve - for laying details out
      // along the lids.
      const alongCurve = ([x0, y0], [cx, cy], [x1, y1], t) => {
        const s = 1 - t;
        return [
          s * s * x0 + 2 * s * t * cx + t * t * x1,
          s * s * y0 + 2 * s * t * cy + t * t * y1,
        ];
      };
      const front = point(-0.35, -1.25);
      const back = point(0.25, 1.2);
      const outerBulge = point(1.6, 0);
      const innerBulge = point(-1.3, 0.1);
      const almond = (graphics) =>
        graphics
          .moveTo(...front)
          .quadraticCurveTo(...outerBulge, ...back)
          .quadraticCurveTo(...innerBulge, ...front)
          .closePath();

      // The eye: dark rim, iris, rays from the pupil out, a darker ring
      // round the iris's edge, its light center.
      almond(eyeWhites).fill({ color: rimColor });
      const irisCenter = point(iris.u, iris.v);
      eyeWhites
        .circle(...irisCenter, eyeSize * iris.radius)
        .fill({ color: eyeColor });
      eyeWhites
        .circle(...irisCenter, eyeSize * 0.28)
        .fill({ color: centerColor });
      const RAY_COUNT = 14;
      for (let i = 0; i < RAY_COUNT; i += 1) {
        const angle = (i / RAY_COUNT) * Math.PI * 2;
        const from = 0.2 + (i % 2) * 0.08; // alternate lengths
        eyeWhites
          .moveTo(
            irisCenter[0] + Math.cos(angle) * eyeSize * from,
            irisCenter[1] + Math.sin(angle) * eyeSize * from,
          )
          .lineTo(
            irisCenter[0] + Math.cos(angle) * eyeSize * iris.radius * 0.92,
            irisCenter[1] + Math.sin(angle) * eyeSize * iris.radius * 0.92,
          );
      }
      eyeWhites.stroke({
        width: eyeSize * 0.05,
        color: rayColor,
        alpha: 0.55,
      });
      eyeWhites
        .circle(...irisCenter, eyeSize * iris.radius)
        .stroke({ width: eyeSize * 0.07, color: rayColor });

      // A slit with pointed ends, nearly as long as the eye, and two
      // glints - a big one toward the snout, a small one behind it.
      eyePupils
        .moveTo(...point(0.05, -0.9))
        .quadraticCurveTo(...point(0.2, 0), ...point(0.05, 0.9))
        .quadraticCurveTo(...point(-0.1, 0), ...point(0.05, -0.9))
        .closePath()
        .fill({ color: outline.color });
      eyePupils
        .circle(...point(-0.22, -0.38), eyeSize * 0.13)
        .fill({ color: SHARP_EYE_GLINT_COLOR, alpha: 0.9 });
      eyePupils
        .circle(...point(0.3, 0.3), eyeSize * 0.06)
        .fill({ color: SHARP_EYE_GLINT_COLOR, alpha: 0.7 });

      // A thin rim all round, the heavy lid over the inner edge with a row
      // of small scales along it, and a fold under the outer edge.
      almond(eyePupils).stroke({
        width: outline.width * 0.2,
        color: outline.color,
      });
      eyePupils
        .moveTo(...front)
        .quadraticCurveTo(...innerBulge, ...back)
        .stroke({
          width: outline.width * 0.5,
          color: outline.color,
          cap: "round",
        });
      const lidScaleBulge = point(-1.55, 0.1);
      const LID_SCALE_COUNT = 5;
      for (let i = 1; i <= LID_SCALE_COUNT; i += 1) {
        const t = i / (LID_SCALE_COUNT + 1);
        // Biggest mid-lid, smaller toward the corners.
        const size = eyeSize * (0.1 + 0.08 * Math.sin(t * Math.PI));
        eyePupils.circle(...alongCurve(front, lidScaleBulge, back, t), size);
      }
      eyePupils.fill({ color: outline.color });
      eyePupils
        .moveTo(...point(0, -1.15))
        .quadraticCurveTo(...point(1.8, 0.05), ...point(0.45, 1.2))
        .stroke({
          width: outline.width * 0.15,
          color: outline.color,
          alpha: 0.6,
          cap: "round",
        });
    }
  }

  // Hexagon scale pattern clipped to the silhouette; bend/outline are passed
  // in rather than read from `this` because legs reuse this with bend=0 and
  // a thinner outline.
  buildScales(top, bottom, bend, outline) {
    const { scale } = this;
    const scales = new this.GraphicsCtor();
    const scaleColor = outline.color;
    const spacingX = scale * 0.085;
    const spacingY = scale * 0.07;

    const addHexagon = (x, y, radius, alpha) => {
      for (let side = 0; side < 6; side += 1) {
        const angle = Math.PI / 6 + (side * Math.PI) / 3;
        const pointX = x + Math.cos(angle) * radius;
        const pointY = y + Math.sin(angle) * radius;
        if (side === 0) scales.moveTo(pointX, pointY);
        else scales.lineTo(pointX, pointY);
      }
      scales
        .closePath()
        .fill({ color: scaleColor, alpha })
        .stroke({ width: scale * 0.007, color: scaleColor, alpha: 0.35 });
    };

    const rows = Math.ceil((bottom - top) / spacingY);
    const columns = Math.ceil((scale * 0.9) / spacingX);
    for (let row = 0; row <= rows; row += 1) {
      const progress = row / rows;
      const y = top + progress * (bottom - top);
      const rowOffset = row % 2 === 0 ? 0 : spacingX * 0.5;
      for (let column = -columns; column <= columns; column += 1) {
        const x =
          column * spacingX +
          rowOffset +
          Math.sin(progress * Math.PI) * bend * scale;
        addHexagon(
          x,
          y,
          scale * (0.038 + Math.random() * 0.01),
          0.24 + Math.random() * 0.16,
        );
      }
    }

    return scales;
  }

  // A flight along a route of tiles (see crawlAlong - same `nodes`): the
  // takeoff (turning toward the next tile while the wings spread and it
  // rises - just the turn if it's up already), the glide (along the route,
  // its body straight but for a gentle sway) and the landing if `land`
  // (sinking back down, then folding the wings) - or, over water it can't
  // swim in, staying up there, gliding (see setAirborne). One floating on
  // the water comes up out of it first (see riseOut). The bent body is the spine's
  // snapshot (see BodySpine), its wings and shadow drawn apart from it
  // every frame (see drawFlight); up in the air, all but the shadow are
  // drawn bigger - nearer the camera. Resolves once it's down, or settled
  // up there.
  async flyAlong(app, nodes, land) {
    this.isMoving = true;
    // Floating on the water (see SwimScenario.landOnWater): up out of it
    // first.
    await this.riseOut(app);
    if (this.hasTail) {
      if (this.tailCurled) {
        await this.bendTail(app, 0, TAIL_STRAIGHTEN_MS);
      } else {
        this.tailBend = 0;
      }
    }
    await new Promise((resolve) => {
      const facingFrom = (from, to) =>
        Math.atan2(
          to.position.y - from.position.y,
          to.position.x - from.position.x,
        );
      const firstNode = nodes[0];
      const lastNode = nodes[nodes.length - 1];
      const startFacing = this.figure.rotation - Math.PI / 2;
      const facing = facingFrom(firstNode, nodes[1]);
      const endFacing = facingFrom(nodes[nodes.length - 2], lastNode);
      const turn = normalizeAngle(facing - startFacing);
      const takeoffDuration = Math.max(
        Math.abs(turn) * TURN_MS_PER_RADIAN,
        FLY_TAKEOFF_MS,
      );
      const glideDuration = FLY_GLIDE_MS * Math.sqrt(nodes.length - 1);
      const fromLift = this.flightLift;
      const fromSpread = this.wingSpread;

      // From here the body is the spine's snapshot - taken at its own
      // size, the rope drawn bigger instead (see drawFlight) - and its
      // wings are drawn on their own.
      this.stopHover(app);
      if (this.restShadow) {
        this.restShadow.removeFromParent();
        this.restShadow = null;
      }
      // Up in the air, over every lizard on the ground - it may pass right
      // over one (see SelectionScenario.findRoutes).
      this.raiseIntoAir(true);
      if (this.wings) this.wings.visible = false;
      this.body.scale.set(1);
      this.body.rotation = 0;
      this.catchUpRedraws();
      this.spine.capture(app.renderer, this.body);
      this.figure.rotation = 0;
      this.spine.bend(() => startFacing);
      this.drawFlight(fromLift, fromSpread);
      const sway = this.scale * FLY_SWAY;
      const wavelength = this.spine.length * TRACK_WAVELENGTH;
      const wavePhase = Math.random() * Math.PI * 2;
      let elapsed = 0;

      const onTick = (ticker) => {
        elapsed += ticker.deltaMS;

        if (elapsed < takeoffDuration) {
          const t = elapsed / takeoffDuration;
          this.figure.position.copyFrom(firstNode.position);
          this.figure.scale.copyFrom(firstNode.scale);
          this.spine.bend(
            (position) =>
              startFacing +
              turn *
                easeInOutSine(
                  clamp01((t - TURN_TAIL_LAG * position) / (1 - TURN_TAIL_LAG)),
                ),
          );
          this.drawFlight(
            fromLift + (FLY_LIFT - fromLift) * easeOutCubic(t),
            fromSpread + (1 - fromSpread) * easeInOutSine(t),
          );
          return;
        }

        const glided = elapsed - takeoffDuration;
        const t = Math.min(glided / glideDuration, 1);
        const progress = easeInOutSine(t);
        const path = createSmoothPath(
          nodes.map((node) => node.position),
          CORNER_ROUNDING,
        );
        const travel = progress * path.length;
        const leg = Math.min(
          Math.floor(progress * (nodes.length - 1)),
          nodes.length - 2,
        );
        const legProgress = progress * (nodes.length - 1) - leg;
        const scale =
          nodes[leg].scale.x +
          (nodes[leg + 1].scale.x - nodes[leg].scale.x) * legProgress;
        const origin = path.at(travel);
        this.figure.position.set(origin.x, origin.y);
        this.figure.scale.set(scale);
        const envelope = Math.sin(Math.PI * t);
        this.spine.followTrack(
          (u) => {
            const spot = path.at(travel + u * scale);
            return {
              x: (spot.x - origin.x) / scale,
              y: (spot.y - origin.y) / scale,
              dirX: spot.dirX,
              dirY: spot.dirY,
            };
          },
          (u) =>
            sway *
            envelope *
            Math.sin(
              ((travel / scale + u) / wavelength) * Math.PI * 2 + wavePhase,
            ),
        );

        if (t < 1) {
          // Riding the air: a slight rise and fall, the wings flexing.
          this.drawFlight(
            FLY_LIFT + 0.03 * Math.sin(elapsed / 180),
            1 - 0.06 * (1 + Math.sin(elapsed / 110)),
          );
          return;
        }

        // There: down onto the tile - level first, then sinking, and the
        // wings folded once it's down - or, over water, staying up.
        const landed = Math.min((glided - glideDuration) / FLY_LANDING_MS, 1);
        if (land) {
          this.drawFlight(
            FLY_LIFT + (1 - FLY_LIFT) * easeInOutSine(landed),
            1 - easeInOutSine(clamp01((landed - 0.35) / 0.65)),
          );
        } else {
          this.drawFlight(FLY_LIFT, 1);
        }
        if (landed < 1) return;

        getAnimator(app).remove(onTick);
        this.figure.position.copyFrom(lastNode.position);
        this.figure.scale.copyFrom(lastNode.scale);
        this.figure.rotation = normalizeAngle(endFacing + Math.PI / 2);
        this.spine.rope.scale.set(1);
        this.flightWingLayer.visible = false;
        this.flightShadow.visible = false;
        if (this.wings) this.wings.visible = true;
        this.spine.release();
        this.setAirborne(app, !land);
        this.isMoving = false;
        resolve();
      };

      getAnimator(app).add(onTick);
    });
    if (this.hasTail) {
      this.fitTail();
      this.bendTail(app, 1, TAIL_CURL_MS);
    }
  }

  // Mid-flight (see flyAlong): the bent body (the spine's rope), up `lift`
  // times its size, its wings spread `spread` (0..1) on it as posed now,
  // and its shadow on the ground under it - its very shape (a second,
  // dark rope on the same snapshot and joints - see BodySpine), at ground
  // size, fallen away from it the higher it is. Made the first time.
  drawFlight(lift, spread) {
    const { rope } = this.spine;
    if (!this.flightShadow) {
      // Redrawn every frame - their drawLogs are emptied each time (as the
      // walking legs' are), not kept. Under the body, the shadow lowest.
      this.flightShadow = new this.Container();
      this.flightWingShadow = new this.GraphicsCtor();
      this.flightShadow.addChild(this.flightWingShadow);
      this.flightWingLayer = new this.Container();
      this.flightWings = new this.GraphicsCtor();
      this.flightWingLayer.addChild(this.flightWings);
      this.figure.addChildAt(this.flightWingLayer, 0);
      this.figure.addChildAt(this.flightShadow, 0);
    }
    if (!this.shadowRope) {
      this.shadowRope = new this.spine.MeshRope({
        texture: rope.texture,
        points: this.spine.joints,
      });
      this.shadowRope.tint = 0x000000;
      this.flightShadow.addChildAt(this.shadowRope, 0);
    }
    // Taken anew each flight (see BodySpine.capture).
    if (this.shadowRope.texture !== rope.texture) {
      this.shadowRope.texture = rope.texture;
    }
    this.flightLift = lift;
    this.wingSpread = spread;
    rope.scale.set(lift);
    this.flightWingLayer.scale.set(lift);
    this.flightWingLayer.visible = Boolean(this.wings);
    const posed = (point) => this.spine.toPosed(point);
    if (this.wings) {
      this.flightWings.clear();
      this.drawWings(this.flightWings, spread, posed);
      this.flightWings.drawLog.length = 0;
    }
    // Mid-flight the figure isn't turned - the joints are (see BodySpine)
    // - so the light's way is the figure's own.
    const offset = this.getShadowOffset(lift, 0);
    const showing = Math.hypot(offset.x, offset.y) > 0.01;
    this.flightShadow.visible = showing;
    this.flightShadow.position.set(offset.x, offset.y);
    this.flightShadow.alpha = FLY_SHADOW_ALPHA;
    this.flightWingShadow.clear();
    if (this.wings && showing) {
      this.drawWings(this.flightWingShadow, spread, posed, true);
    }
    this.flightWingShadow.drawLog.length = 0;
  }

  // How far the shadow falls from a lizard `lift` times its size (see
  // FLY_SHADOW_OFFSET), in the figure's own units with it turned by
  // `rotation` - so it always falls the same way on screen.
  getShadowOffset(lift, rotation) {
    const away = (this.scale * FLY_SHADOW_OFFSET * (lift - 1)) / (FLY_LIFT - 1);
    const x = away * 0.6;
    const y = away * 0.8;
    return {
      x: x * Math.cos(-rotation) - y * Math.sin(-rotation),
      y: x * Math.sin(-rotation) + y * Math.cos(-rotation),
    };
  }

  // The shadow of the lizard as it sits up in the air on its tile (see
  // setAirborne): its body, legs, tail and wings as they're drawn, dark -
  // each shape sharing its part's GraphicsContext, so it keeps up with
  // them (wings flexing, a tail curling) - at ground size.
  buildRestShadow() {
    const shadow = new this.Container();
    [
      this.wings,
      this.legShape,
      this.tailShape,
      this.silhouette,
      this.tailCover,
    ].forEach((part) => {
      if (!part) return;
      const copy = new this.GraphicsCtor(part.context);
      copy.tint = 0x000000;
      shadow.addChild(copy);
    });
    shadow.alpha = FLY_SHADOW_ALPHA;
    return shadow;
  }

  // Down on the ground, or up in the air (over water, where it can't land
  // - see flyAlong) - as it sits on its tile: up there, it's FLY_LIFT
  // times as big with its wings spread, its shadow on the water below, and
  // it hovers calmly there (see startHover) until it flies on.
  setAirborne(app, airborne) {
    this.stopHover(app);
    this.raiseIntoAir(airborne);
    this.isAirborne = airborne;
    this.flightLift = airborne ? FLY_LIFT : 1;
    this.wingSpread = airborne ? 1 : 0;
    this.body.scale.set(this.flightLift);
    this.body.rotation = 0;
    this.redrawWings();
    if (this.restShadow) {
      this.restShadow.removeFromParent();
      this.restShadow = null;
    }
    if (!airborne) return;
    this.restShadow = this.buildRestShadow();
    this.figure.addChildAt(this.restShadow, 0);
    this.placeRestShadow();
    this.startHover(app);
  }

  // Drawn over the lizards on the ground while up in the air (`up`) - one
  // layer above its own (zIndex) on the ground - or back down among them.
  raiseIntoAir(up) {
    this.groundZIndex ??= this.figure.zIndex;
    this.figure.zIndex = this.groundZIndex + (up ? 1 : 0);
  }

  // The resting wings redrawn in place, spread as they are now.
  redrawWings() {
    if (!this.wings) return;
    this.wings.clear();
    this.wings.drawLog.length = 0;
    this.drawWings(this.wings, this.wingSpread);
  }

  // The shadow up in the air at rest, fallen away from the body as high as
  // it is, turned as the body is.
  placeRestShadow() {
    const offset = this.getShadowOffset(this.flightLift, this.figure.rotation);
    this.restShadow.position.set(offset.x, offset.y);
    this.restShadow.rotation = this.body.rotation;
  }

  // Hovering over water (see setAirborne): rising and falling slowly,
  // swaying a little this way and that, the wings flexing on the air - a
  // calm glide on the spot - its shadow keeping up below.
  startHover(app) {
    let elapsed = Math.random() * FLY_HOVER_MS;
    this.hoverTick = (ticker) => {
      elapsed += ticker.deltaMS;
      const wave = (elapsed / FLY_HOVER_MS) * Math.PI * 2;
      this.flightLift = FLY_LIFT * (1 + FLY_HOVER_BOB * Math.sin(wave));
      this.wingSpread = 0.94 + 0.06 * Math.sin(wave * 1.7 + 1);
      this.body.scale.set(this.flightLift);
      this.body.rotation = FLY_HOVER_SWAY * Math.sin(wave * 0.6);
      this.redrawWings();
      this.placeRestShadow();
    };
    getAnimator(app).add(this.hoverTick);
  }

  stopHover(app) {
    if (!this.hoverTick) return;
    getAnimator(app).remove(this.hoverTick);
    this.hoverTick = null;
  }

  // A flyer's wings (see WING_FROM): their proportions picked once (??=,
  // like eyeSize) - span, how many ribs, banded or not - drawn folded
  // along its sides. Returns the Graphics.
  buildWings() {
    this.wingProportions ??= {
      span: this.scale * (0.44 + Math.random() * 0.12),
      ribs: 5 + Math.floor(Math.random() * 2),
      banded: Math.random() < 0.6,
    };
    // How far they've grown (see addFly) - fully, unless growing.
    this.wingGrowth ??= 1;
    this.wings = new this.GraphicsCtor();
    this.drawWings(this.wings, this.wingSpread);
    return this.wings;
  }

  // How far out from the midline the body's side is at local y - straight
  // between the body's outline points (see computeBodyProfile), less the
  // bend (the same either side).
  getFlankX(y) {
    const side = this.rightSide;
    const i = Math.min(
      Math.max(
        1,
        side.findIndex((point) => point.y >= y),
      ),
      side.length - 1,
    );
    const a = side[i - 1];
    const b = side[i];
    const t = clamp01((y - a.y) / (b.y - a.y || 1));
    const progress = (y / (this.scale * this.bodyLength) + 0.72) / 1.56;
    const bend =
      Math.sin(clamp01(progress) * Math.PI) * this.bodyBend * this.scale;
    return a.x + (b.x - a.x) * t - bend;
  }

  // Each wing's ribs (see WING_FROM) on `side` (-1 left, 1 right), spread
  // `spread` (0 folded back along the flank .. 1 open): { root, tip, at(t) -
  // the point t of the way out along it }.
  getWingRibs(side, spread) {
    const { scale } = this;
    const { span, ribs } = this.wingProportions;
    const from = scale * WING_FROM;
    const to = scale * WING_TO;
    return Array.from({ length: ribs }, (_, i) => {
      const u = i / (ribs - 1);
      // Rooted just inside the flank - the body covers where they join it,
      // and even folded they stick out beside it, however wide it is.
      const y = from + (to - from) * u;
      const root = { x: side * this.getFlankX(y) * 0.85, y };
      const open = WING_OPEN_FRONT + (WING_OPEN_BACK - WING_OPEN_FRONT) * u;
      const folded = WING_FOLDED + 0.05 * u;
      const angle = folded + (open - folded) * spread;
      // The middle ribs longest - a rounded wing; folded, tucked shorter
      // but still sticking out along the flank, a bright fringe.
      const reach =
        span *
        this.wingGrowth *
        (0.72 + 0.28 * Math.sin(Math.PI * (0.2 + 0.7 * u))) *
        (0.7 + 0.3 * spread);
      const dir = { x: side * Math.cos(angle), y: Math.sin(angle) };
      const at = (t) => ({
        x: root.x + dir.x * reach * t,
        y: root.y + dir.y * reach * t,
      });
      return { root, tip: at(1), at };
    });
  }

  // Both wings onto `graphics`, spread `spread` (see getWingRibs), each
  // point where `place(point)` puts it (as drawn by default - or, mid-
  // flight, onto the posed spine). Skin from rib to rib, its free edge
  // scalloped in between their tips; outline, skin, a dark band across on
  // some lizards, then the ribs. As a `shadow`, just the skin, dark.
  drawWings(graphics, spread, place = (point) => point, shadow = false) {
    const { scale, outline } = this;
    const p = (point) => {
      const placed = place(point);
      return [placed.x, placed.y];
    };
    const skin = mixColors(
      this.eyeColor,
      this.bodyGradient.colorStops[0].color,
      WING_PALE,
    );
    [-1, 1].forEach((side) => {
      const ribs = this.getWingRibs(side, spread);
      const membrane = (target) => {
        target.moveTo(...p(ribs[0].root));
        ribs.forEach(({ tip, root }, i) => {
          if (i === 0) {
            target.lineTo(...p(tip));
            return;
          }
          const previous = ribs[i - 1];
          // Scalloped in toward the flank between two rib tips.
          const dip = {
            x:
              (previous.tip.x + tip.x) / 2 +
              ((previous.root.x + root.x) / 2 - (previous.tip.x + tip.x) / 2) *
                0.12,
            y:
              (previous.tip.y + tip.y) / 2 +
              ((previous.root.y + root.y) / 2 - (previous.tip.y + tip.y) / 2) *
                0.12,
          };
          target.quadraticCurveTo(...p(dip), ...p(tip));
        });
        target.lineTo(...p(ribs[ribs.length - 1].root));
        return target.closePath();
      };
      if (shadow) {
        membrane(graphics).fill({ color: 0x000000, alpha: FLY_SHADOW_ALPHA });
        return;
      }
      // Lines thinner and fainter folded - the strip of skin showing along
      // the flank is narrow, and its color would drown in them.
      const lines = 0.3 + 0.7 * spread;
      membrane(graphics).stroke({
        width: outline.width * 0.8 * lines,
        color: outline.color,
        join: "round",
      });
      membrane(graphics).fill({ color: skin });
      if (this.wingProportions.banded && spread > 0.3) {
        graphics.moveTo(...p(ribs[0].at(0.62)));
        ribs.forEach(({ at }) => graphics.lineTo(...p(at(0.62))));
        graphics.stroke({
          width: scale * 0.05,
          color: outline.color,
          alpha: 0.35 * clamp01((spread - 0.3) / 0.4),
          join: "round",
        });
      }
      ribs.forEach(({ root, tip }) =>
        graphics
          .moveTo(...p(root))
          .lineTo(...p(tip))
          .stroke({
            width: scale * 0.012,
            color: outline.color,
            alpha: 0.6 * lines,
            cap: "round",
          }),
      );
    });
  }

  // A tortoise's shell (see SHELL_FRONT): its proportions picked once
  // (??=, like eyeSize) - how long and wide, mottled where - and drawn.
  // Returns the Graphics.
  buildShell() {
    this.shellProportions ??= {
      length: 0.95 + Math.random() * 0.15,
      width: 0.95 + Math.random() * 0.15,
      seed: Math.random() * 1000,
    };
    this.shell = new this.GraphicsCtor();
    this.drawShell(this.shell);
    return this.shell;
  }

  // The color stops of the dome's gradient: the body's colors, now (see
  // bodyGradient) - paler at the crown, darker at the rim.
  getShellStops() {
    const [light, middle, dark] = this.bodyGradient.colorStops.map(
      (stop) => stop.color,
    );
    return [
      { offset: 0, color: mixColors(light, middle, 0.35) },
      { offset: 0.6, color: middle },
      { offset: 1, color: mixColors(middle, dark, 0.75) },
    ];
  }

  // The shell onto `graphics` (see SHELL_FRONT): the dome, outline then
  // fill; the tortoiseshell mottling; the seams between its scutes - the
  // rim's (marginals, toothed at the back), the vertebrals' down the middle
  // (hexagonal) and the costals' between them and the rim - and faint
  // growth rings in the vertebrals. All in an oval frame: (u, v) - -1..1
  // across and along it - to the lizard's own units.
  drawShell(graphics) {
    const { scale, outline } = this;
    const { length, width, seed } = this.shellProportions;
    const front = scale * SHELL_FRONT * length;
    const back = scale * SHELL_BACK * length;
    const centerY = (front + back) / 2;
    // Growing (see addShell): the dome swells out from its middle, and its
    // scutes and mottling show up on it once it's most of the way.
    const size = this.shellSize ?? 1;
    const detail = this.shellDetail ?? 1;
    const fullLength = (back - front) / 2;
    const halfLength = fullLength * size;
    let widest = 0;
    for (let i = 0; i <= 8; i += 1) {
      widest = Math.max(
        widest,
        this.getFlankX(front + ((back - front) * i) / 8),
      );
    }
    // Always longer along the spine than across it.
    const fullWidth = Math.min(
      Math.max(widest, scale * 0.28) * SHELL_WIDTH * width,
      fullLength * SHELL_MAX_ASPECT,
    );
    const halfWidth = fullWidth * size;
    // The spine's x at local y - see computeBodyProfile.
    const spineX = (y) => {
      const progress = clamp01((y / (scale * this.bodyLength) + 0.72) / 1.56);
      return Math.sin(progress * Math.PI) * this.bodyBend * scale;
    };
    const centerX = spineX(centerY);
    // Where the head, legs and tail pull in toward - see setInShell.
    this.shellCenter = { x: centerX, y: centerY };
    const at = (u, v) => ({
      x: centerX + u * halfWidth,
      y: centerY + v * halfLength,
    });
    const p = (u, v) => {
      const { x, y } = at(u, v);
      return [x, y];
    };
    // Round the oval at `k` of the way out, `angle` round from the front.
    const rimAt = (angle, k) => [Math.sin(angle) * k, -Math.cos(angle) * k];

    // The dome: its edge toothed at the back - a point at each marginal
    // seam behind the widest part.
    const seams = 24;
    const edge = (target) => {
      for (let i = 0; i <= seams * 4; i += 1) {
        const angle = (i / (seams * 4)) * Math.PI * 2;
        const behind = Math.max(0, -Math.cos(angle));
        const tooth = i % 4 === 0 ? 0.05 * behind : 0;
        const [u, v] = rimAt(angle, 1 + tooth);
        if (i === 0) target.moveTo(...p(u, v));
        else target.lineTo(...p(u, v));
      }
      return target.closePath();
    };
    edge(graphics).stroke({
      width: outline.width * 1.2,
      color: outline.color,
      join: "round",
    });
    // The dome's coloring, made once at the shell's full size - not on
    // every redraw while it grows (a new gradient texture each frame), nor
    // at its starting size of nothing (a radius of 0 breaks the canvas
    // gradient it's drawn from).
    if (!this.shellFill) {
      const crown = {
        x: centerX - 0.15 * fullWidth,
        y: centerY - 0.2 * fullLength,
      };
      this.shellFill = new this.FillGradient({
        type: "radial",
        center: crown,
        innerRadius: 0,
        outerCenter: crown,
        outerRadius: Math.max(fullWidth, fullLength) * 1.15,
        colorStops: this.getShellStops(),
        textureSpace: "global",
      });
    }
    edge(graphics).fill({ fill: this.shellFill });

    // Tortoiseshell: dark blotches, streaked out from the crown, kept
    // inside the rim - a venomous shell's, its pattern's bright color, and
    // its seams that color too, so they show on the black.
    const blotch = this.venomColor
      ? mixColors(outline.color, this.venomColor, this.venomK)
      : outline.color;
    const blotchAlpha = 0.3 + 0.62 * this.venomK;
    const seamColor = this.venomColor
      ? mixColors(outline.color, this.venomColor, 0.55 * this.venomK)
      : outline.color;
    for (let i = 0; i < SHELL_BLOTCHES; i += 1) {
      const angle = noise(seed, i) * Math.PI * 2;
      const out = 0.15 + noise(i, seed) * 0.6;
      const [u, v] = rimAt(angle, out);
      const along = (0.1 + noise(seed + i, 3) * 0.12) * (1 + 0.5 * this.venomK);
      const across = along * (0.4 + noise(seed - i, 7) * 0.4);
      const points = [];
      for (let j = 0; j < 10; j += 1) {
        const a = (j / 10) * Math.PI * 2;
        const ru = Math.cos(a) * across;
        const rv = Math.sin(a) * along;
        points.push(
          ...p(
            u + ru * Math.cos(angle) + rv * Math.sin(angle),
            v + ru * Math.sin(angle) - rv * Math.cos(angle),
          ),
        );
      }
      graphics
        .poly(points)
        .fill({ color: blotch, alpha: blotchAlpha * detail });
    }

    const seam = {
      width: scale * 0.016,
      color: seamColor,
      alpha: 0.75 * detail,
    };
    // The rim: its inner edge, and a seam across it every marginal.
    for (let i = 0; i <= 48; i += 1) {
      const [u, v] = rimAt((i / 48) * Math.PI * 2, SHELL_RIM);
      if (i === 0) graphics.moveTo(...p(u, v));
      else graphics.lineTo(...p(u, v));
    }
    graphics.closePath().stroke({ ...seam, join: "round" });
    for (let i = 0; i < seams; i += 1) {
      const angle = (i / seams) * Math.PI * 2;
      graphics
        .moveTo(...p(...rimAt(angle, SHELL_RIM)))
        .lineTo(...p(...rimAt(angle, 1)))
        .stroke(seam);
    }

    // The vertebrals down the middle: a column of 5, its sides zigzagging
    // out at each boundary - hexagonal scutes.
    const rows = 5;
    const top = -SHELL_RIM;
    const bottom = SHELL_RIM;
    const columnWidth = 0.3;
    const boundaryV = (k) => top + ((bottom - top) * k) / rows;
    const sideAt = (k, side) => {
      // Narrower at the ends, where the rim closes in.
      const room = Math.sqrt(
        Math.max(0, 1 - boundaryV(k) ** 2 / SHELL_RIM ** 2),
      );
      return side * columnWidth * (0.55 + 0.45 * room);
    };
    [-1, 1].forEach((side) => {
      graphics.moveTo(...p(0, top));
      for (let k = 1; k <= rows; k += 1) {
        const middleV = (boundaryV(k - 1) + boundaryV(k)) / 2;
        graphics.lineTo(...p(sideAt(k - 0.5, side) * 0.85, middleV));
        if (k < rows) graphics.lineTo(...p(sideAt(k, side), boundaryV(k)));
      }
      graphics.lineTo(...p(0, bottom)).stroke({ ...seam, join: "round" });
    });
    for (let k = 1; k < rows; k += 1) {
      graphics
        .moveTo(...p(sideAt(k, -1), boundaryV(k)))
        .lineTo(...p(sideAt(k, 1), boundaryV(k)))
        .stroke(seam);
    }
    // The costals: a seam from the column out to the rim at three heights
    // - 4 costals a side.
    [-0.45, 0, 0.45].forEach((v) => {
      [-1, 1].forEach((side) => {
        const k = ((v - top) / (bottom - top)) * rows;
        const inner = sideAt(k, side);
        const reach = Math.sqrt(Math.max(0, SHELL_RIM ** 2 - v ** 2));
        graphics
          .moveTo(...p(inner, v))
          .quadraticCurveTo(
            ...p((inner + side * reach) / 2, v + 0.04),
            ...p(side * reach, v + 0.06),
          )
          .stroke(seam);
      });
    });
    // Growth rings: a smaller copy inside each vertebral, faint.
    for (let k = 0; k < rows; k += 1) {
      const v = (boundaryV(k) + boundaryV(k + 1)) / 2;
      const w = Math.abs(sideAt(k + 0.5, 1)) * 0.5;
      const h = ((bottom - top) / rows) * 0.28;
      graphics
        .moveTo(...p(-w, v))
        .lineTo(...p(-w * 0.6, v - h))
        .lineTo(...p(w * 0.6, v - h))
        .lineTo(...p(w, v))
        .lineTo(...p(w * 0.6, v + h))
        .lineTo(...p(-w * 0.6, v + h))
        .closePath()
        .stroke({
          width: scale * 0.01,
          color: outline.color,
          alpha: 0.35 * detail,
        });
    }
    // A sheen on the dome, up front and to the left.
    graphics
      .ellipse(...p(-0.3, -0.4), halfWidth * 0.22, halfLength * 0.14)
      .fill({ color: 0xffffff, alpha: 0.12 });
  }

  // Grows a shell over its back (FEATURES.shell - see there): the dome
  // swells out from the middle of the back, overshooting a little and
  // settling, then its scutes and tortoiseshell mottling come up on it.
  // Over the body and under the eyes, as when it's born with one.
  // Resolves once it's grown.
  async addShell(app) {
    if (this.hasFeature(FEATURES.shell)) return;
    this.features.push(FEATURES.shell);
    this.shellSize = 0;
    this.shellDetail = 0;
    const shell = this.buildShell();
    // Over all the parts, as when born with one (see the constructor).
    this.body.addChildAt(shell, this.body.getChildIndex(this.parts) + 1);
    // On its avatar too, growing along with it.
    if (this.portrait) this.addPortraitShell(this.portrait);
    await tween(app, SHELL_GROW_MS, (t) => {
      const swell = clamp01(t / 0.65);
      // Out, a little past its size, and back.
      this.shellSize =
        1 + 2.7 * Math.pow(swell - 1, 3) + 1.7 * Math.pow(swell - 1, 2);
      this.shellDetail = easeInOutSine(clamp01((t - 0.45) / 0.55));
      [shell, this.portraitShell].filter(Boolean).forEach((graphics) => {
        graphics.clear();
        graphics.drawLog.length = 0;
        this.drawShell(graphics);
      });
    });
    // A sea swimmer's fin can't stay on its back now - it goes on the
    // tail, grown first if it hasn't one (see finOnTail).
    if (this.fin) {
      if (!this.tailShape) await this.growTailOut(app);
      this.placeFin();
    }
  }

  // The sniffing tongue (see TONGUE_FORK): its length picked once
  // (??=, like eyeSize), and a Graphics for it - empty while it's in.
  buildTongue() {
    this.tongueLength ??= this.scale * (0.42 + Math.random() * 0.12);
    this.tongue = new this.GraphicsCtor();
    return this.tongue;
  }

  // The tongue onto `graphics`, `reach` (0 in .. 1 all the way out) out of
  // the snout's tip, straight ahead, its forked end swinging `wiggle`
  // (-1..1) to the side and its tines spread `spread` (0..1) - a thin stem
  // forking into two long tines, as on a monitor lizard. Its root is
  // inside the snout, under the head (see buildTongue). Outline, then the
  // tongue's own color: the eyes' color, darkened a little.
  // `fit` shortens it (see addPortraitTongue).
  drawTongue(graphics, reach, wiggle = 0, spread = 1, fit = 1) {
    if (reach <= 0) return;
    const { scale, outline } = this;
    const [tip] = this.getHeadPolygon().reduce(
      ([best], point) => [!best || point.y < best.y ? point : best],
      [null],
    );
    const root = { x: tip.x, y: tip.y + scale * 0.08 };
    const length = this.tongueLength * fit * reach + scale * 0.08;
    const fork = {
      x: root.x + wiggle * length * 0.12,
      y: root.y - length * (1 - TONGUE_FORK),
    };
    const forward = -Math.PI / 2 + wiggle * 0.35;
    const tines = [-1, 1].map((side) => {
      const angle = forward + side * TONGUE_SPREAD * spread;
      const tine = length * TONGUE_FORK;
      return {
        x: fork.x + Math.cos(angle) * tine,
        y: fork.y + Math.sin(angle) * tine,
      };
    });
    const color = mixColors(this.eyeColor, outline.color, 0.3);
    const stroke = (width, strokeColor) => {
      graphics
        .moveTo(root.x, root.y)
        .quadraticCurveTo(root.x, (root.y + fork.y) / 2, fork.x, fork.y)
        .stroke({ width, color: strokeColor, cap: "round" });
      tines.forEach((end) =>
        graphics
          .moveTo(fork.x, fork.y)
          .lineTo(end.x, end.y)
          .stroke({ width: width * 0.7, color: strokeColor, cap: "round" }),
      );
    };
    stroke(scale * 0.04 + outline.width * 0.6, outline.color);
    stroke(scale * 0.04, color);
  }

  // Sniffs the air: the tongue flicks out, wiggles up and down (seen from
  // above, swinging side to side), and comes back in. Unless `short` - a
  // calm lizard's flick now and then (see SniffScenario) - scent waves then
  // close in on its snout: what it's picked up. Resolves once it's done; a
  // sniff while one is going is skipped.
  async sniff(app, short = false) {
    if (!this.tongue || this.isSniffing) return;
    this.isSniffing = true;
    // On the lizard and on its avatar alike (see addPortraitTongue).
    const redraw = (reach, wiggle, spread) => {
      [
        [this.tongue, 1],
        [this.portraitTongue, this.portraitTongueFit],
      ].forEach(([tongue, fit]) => {
        // Gone mid-flick: the avatar goes with the lizard's death (see
        // AvatarScenario.removeAvatar) - drawing on it would throw every
        // frame and stop the whole game's ticker.
        if (!tongue || tongue.destroyed) return;
        tongue.clear();
        tongue.drawLog.length = 0;
        this.drawTongue(tongue, reach, wiggle, spread, fit);
      });
    };
    const flicks = short ? 1 : 3;
    const duration = getTongueFlickMs(flicks);
    await tween(app, duration, (t) => {
      const { reach, wiggle, spread } = getTongueFlick(t * duration, flicks);
      redraw(reach, wiggle, spread);
    });
    redraw(0);
    // The game may have been left meanwhile, the lizard's drawing gone.
    if (!short && !this.figure.destroyed) await this.showScentWaves(app);
    this.isSniffing = false;
  }

  // Scent waves (see sniff): SCENT_WAVES arcs from out ahead of the head,
  // one after another, closing in on the snout's tip and fading as they
  // reach it - drawn on the lizard's figure, over everything.
  async showScentWaves(app) {
    const { scale } = this;
    if (!this.scentWaves) {
      this.scentWaves = new this.GraphicsCtor();
      this.figure.addChild(this.scentWaves);
    }
    const waves = this.scentWaves;
    const [tip] = this.getHeadPolygon().reduce(
      ([best], point) => [!best || point.y < best.y ? point : best],
      [null],
    );
    await tween(app, SCENT_WAVES_MS, (t) => {
      if (waves.destroyed) return;
      waves.clear();
      waves.drawLog.length = 0;
      for (let k = 0; k < SCENT_WAVES; k += 1) {
        // Each wave's own 0..1, starting a little after the one before.
        const own = clamp01((t - k * 0.22) / 0.56);
        if (own <= 0 || own >= 1) continue;
        const radius = scale * (0.15 + 0.85 * (1 - easeInOutSine(own)));
        const from = -Math.PI / 2 - 0.9;
        const to = -Math.PI / 2 + 0.9;
        waves
          .moveTo(
            tip.x + Math.cos(from) * radius,
            tip.y + Math.sin(from) * radius,
          )
          .arc(tip.x, tip.y, radius, from, to)
          .stroke({
            width: scale * 0.03,
            color: SCENT_COLOR,
            alpha: Math.sin(Math.PI * own) * 0.9,
            cap: "round",
          });
      }
    });
    if (waves.destroyed) return;
    waves.clear();
    waves.drawLog.length = 0;
  }

  // Takes up sniffing (FEATURES.sniffing): the tongue flicks out for the
  // first time. Resolves once it's back in.
  async addSniffing(app) {
    if (this.canSniff) return;
    this.features.push(FEATURES.sniffing);
    this.parts.addChildAt(
      this.buildTongue(),
      this.parts.getChildIndex(this.bodyMask),
    );
    if (this.portrait) this.addPortraitTongue(this.portrait);
    await this.sniff(app, true);
  }

  // The tongue on a portrait (see createPortrait) - under its head, as on
  // the lizard, flicking along with the lizard's (see sniff). Kept as
  // portraitTongue.
  //
  // Shortened as much as it takes to fit in the avatar (see
  // getHeadBounds - the square of it the avatar shows), forked tip and all.
  addPortraitTongue(portrait) {
    const { view, parts } = portrait;
    this.fitPortraitTongue();
    this.portraitTongue = new this.GraphicsCtor();
    view.addChildAt(this.portraitTongue, view.getChildIndex(parts.silhouette));
  }

  // How much of its tongue (portraitTongueFit) fits in the avatar, from the
  // snout's tip to the avatar's top edge - less the bit of tongue drawn
  // inside the snout (see drawTongue) and a margin.
  fitPortraitTongue() {
    const [tip] = this.getHeadPolygon().reduce(
      ([best], point) => [!best || point.y < best.y ? point : best],
      [null],
    );
    const room = tip.y - this.getHeadBounds().y - this.scale * 0.06;
    this.portraitTongueFit = Math.min(
      1,
      Math.max(0.1, room / this.tongueLength),
    );
  }

  // The front of its shell on a portrait (see createPortrait): the dome
  // rising behind the neck from the avatar's bottom edge, SHELL_ON_AVATAR
  // of the avatar's height of it showing - over the body, under the eyes,
  // as on the lizard. Moved up from where it really is (below what the
  // avatar shows - see getHeadBounds), and centered on the avatar. Kept
  // as portraitShell, and as the portrait's `shell` part to draw in with
  // the rest (see getDrawStages).
  addPortraitShell(portrait) {
    const { view, parts } = portrait;
    const shell = new this.GraphicsCtor();
    this.drawShell(shell);
    view.addChildAt(shell, view.getChildIndex(parts.eyeWhites));
    parts.shell = shell;
    this.portraitShell = shell;
    this.placePortraitShell();
  }

  // Where the shell on the avatar goes (see addPortraitShell) - again
  // when the avatar's crop changes (see getHeadBounds).
  placePortraitShell() {
    const shell = this.portraitShell;
    const bounds = this.getHeadBounds();
    const front = this.scale * SHELL_FRONT * this.shellProportions.length;
    shell.position.set(
      -this.shellCenter.x,
      bounds.y + bounds.height * (1 - SHELL_ON_AVATAR) - front,
    );
  }

  // What pulls in under the shell (see setInShell): every part - and a
  // tail lifted above the water (see placeFin) with the rest.
  inShellNodes() {
    return [
      this.parts,
      ...(this.finOnTail ? [this.tailNodes.tail, this.tailNodes.tailTop] : []),
    ];
  }

  // The lizard drawn as it is hiding in its shell (`inShell`) or out of it,
  // at once - no animation, nothing else changes (not `inShell` itself): for
  // taking a picture of it either way (see PredationScenario.snapshotFighter).
  poseInShell(inShell) {
    if (!this.shell) return;
    const { x, y } = this.shellCenter;
    const k = inShell ? SHELL_HIDE_SCALE : 1;
    this.inShellNodes().forEach((node) => {
      node.scale.set(k);
      node.position.set(x * (1 - k), y * (1 - k));
    });
  }

  // Hides in its shell (`inShell`) or comes out of it: the head, legs and
  // tail - the whole of `parts` - drawn in under the shell toward its
  // middle, or back out, the shell bobbing up as they go (see
  // SHELL_HIDE_MS). Resolves once they're in or out.
  setInShell(app, inShell) {
    if (!this.shell || this.inShell === inShell) return Promise.resolve();
    this.inShell = inShell;
    const { x, y } = this.shellCenter;
    // Bob around its own middle.
    this.shell.pivot.set(x, y);
    this.shell.position.set(x, y);
    const from = this.parts.scale.x;
    const to = inShell ? SHELL_HIDE_SCALE : 1;
    return tween(app, SHELL_HIDE_MS, (t) => {
      const k = from + (to - from) * easeInOutSine(t);
      // Shrunk toward the shell's middle, not the body's origin.
      this.inShellNodes().forEach((node) => {
        node.scale.set(k);
        node.position.set(x * (1 - k), y * (1 - k));
      });
      this.shell.scale.set(1 + 0.06 * Math.sin(Math.PI * t));
    });
  }

  // --- Venom (FEATURES.venom) ---

  // The spine's x at local y - see computeBodyProfile.
  getSpineX(y) {
    const { scale } = this;
    const progress = clamp01((y / (scale * this.bodyLength) + 0.72) / 1.56);
    return Math.sin(progress * Math.PI) * this.bodyBend * scale;
  }

  // How wide (half) the lizard is at local y: its body's, its neck's, or
  // its head's, down its own y from the snout - nothing past the tip.
  getHalfWidthAt(y) {
    const { scale, bodyTop } = this;
    const headBase = bodyTop - this.neckLength;
    if (y >= bodyTop) return this.getFlankX(Math.min(y, this.rearY));
    if (y >= headBase) return this.getNeckWidth() * scale;
    const polygon = this.getHeadPolygon();
    for (let i = 0; i < 40; i += 1) {
      const a = polygon[i];
      const b = polygon[i + 1];
      if (y <= a.y && y >= b.y) {
        const k = (a.y - y) / (a.y - b.y || 1);
        return Math.abs(a.x + (b.x - a.x) * k);
      }
    }
    return 0;
  }

  // The venom pattern's dots, worked out once: for each a place - `u` how far
  // down the lizard it is (0 the snout's tip .. 1 the rear end) and `v` how
  // far out across it (-1 .. 1, of the body's half-width there) - its radius
  // `r` (of this.scale) and how squashed or stretched it is (`stretch`, of
  // the radius across). Scattered at random, up to VENOM_DOTS of them, none on
  // top of another - sizes from VENOM_DOT_SIZES, the small ones many and the
  // big ones few. Kept as places on the lizard, not on the screen, so they
  // stay where they are when its body changes shape.
  getVenomDots() {
    if (this.venomDots) return this.venomDots;
    const { scale } = this;
    const [smallest, biggest, rarity] = VENOM_DOT_SIZES;
    const length = Math.max(this.rearY - this.getSnoutTipY(), 1);
    // The body's half-width, roughly, to tell how close two dots are.
    const across = scale * 0.3;
    const dots = [];
    for (
      let attempt = 0;
      attempt < VENOM_DOTS * 12 && dots.length < VENOM_DOTS;
      attempt += 1
    ) {
      const r = smallest + (biggest - smallest) * Math.random() ** rarity;
      const dot = {
        u: 0.02 + Math.random() * 0.96,
        v: (Math.random() * 2 - 1) * 0.95,
        r,
        stretch: 0.75 + Math.random() * 0.6,
      };
      const clear = dots.every((other) => {
        const dx = ((dot.v - other.v) * across) / scale;
        const dy = ((dot.u - other.u) * length) / scale;
        return Math.hypot(dx, dy) > (dot.r + other.r) * 1.15;
      });
      if (clear) dots.push(dot);
    }
    this.venomDots = dots;
    return dots;
  }

  // The warning pattern (see VENOM_COLORS) onto `graphics`, `growth` (0..1)
  // come up: dots all over it (see getVenomDots), each as bright as its
  // color with a paler middle, a thin dark rim, and the big ones with black
  // specks in them, as a gila monster's. They come up one after another from
  // the head, each swelling out past its size and settling. Clipped to its
  // outline by whoever uses it (a mask), so the edges needn't be careful.
  // Drawn at its size now - see redrawVenomPattern.
  drawVenomPattern(graphics, growth = 1) {
    if (growth <= 0 || !this.venomColor) return;
    const { scale } = this;
    const bright = this.venomColor;
    const pale = mixColors(bright, 0xffffff, 0.3);
    const top = this.getSnoutTipY();
    const length = this.rearY - top;
    const outline = { width: scale * 0.01, color: 0x0a0a0c, alpha: 0.75 };
    const seed = (this.venomSeed ??= Math.random() * 1000);
    this.getVenomDots().forEach(({ u, v, r, stretch }, i) => {
      // How big it is now - they come up from the head down.
      const own = easeOutBack(clamp01((growth - u * 0.7) / 0.3));
      if (own <= 0) return;
      const y = top + u * length;
      const x = this.getSpineX(y) + v * this.getHalfWidthAt(y);
      const radius = scale * r * own;
      graphics
        .ellipse(x, y, radius * stretch, radius / stretch)
        .fill({ color: bright })
        .stroke(outline);
      graphics
        .ellipse(x, y, radius * stretch * 0.5, (radius / stretch) * 0.5)
        .fill({ color: pale, alpha: 0.55 });
      // Black specks in the big ones.
      if (r > VENOM_DOT_SIZES[1] * 0.6) {
        for (let b = 0; b < 2; b += 1) {
          graphics
            .circle(
              x + (noise(i, b + seed) - 0.5) * radius * 0.9,
              y + (noise(b, i + seed) - 0.5) * radius * 0.9,
              scale * 0.008 * own,
            )
            .fill({ color: 0x0a0a0c, alpha: 0.85 });
        }
      }
    });
  }

  // The pattern's Graphics, over the body's scales (see the constructor) -
  // kept as venomPattern - and the avatar's copy of it, clipped to the
  // avatar's own outline (see addPortraitVenom).
  buildVenomPattern(growth = 1) {
    this.venomPattern = new this.GraphicsCtor();
    this.drawVenomPattern(this.venomPattern, growth);
    return this.venomPattern;
  }

  addPortraitVenom(portrait, growth = 1) {
    const { view, parts } = portrait;
    const pattern = new this.GraphicsCtor();
    this.drawVenomPattern(pattern, growth);
    pattern.mask = parts.scales.mask;
    view.addChildAt(pattern, view.getChildIndex(parts.contour));
    parts.venomPattern = pattern;
    this.portraitVenom = pattern;
  }

  // The pattern drawn anew, `growth` come up, on the lizard and on its
  // avatar - after its body changes shape, say (see redrawBody).
  redrawVenomPattern(growth = this.venomGrowth) {
    [this.venomPattern, this.portraitVenom].forEach((graphics) => {
      if (!graphics) return;
      graphics.clear();
      graphics.drawLog.length = 0;
      this.drawVenomPattern(graphics, growth);
    });
  }

  // Where a tick at `spot` (see pickTickSpot) sits on it, in its own local
  // units - worked out from its body as it is now, so ticks stay put when
  // it changes shape.
  getTickPoint({ u, v }) {
    const top = this.getSnoutTipY();
    const y = top + u * (this.rearY - top);
    return {
      x: this.getSpineX(y) + v * TICK_SPREAD * this.getHalfWidthAt(y),
      y,
    };
  }

  // A tick's size on it, as drawTick's radius.
  get tickRadius() {
    return this.scale * 0.2;
  }

  // One tick off it (the `index`-th) - and what it cost it (see hunger).
  removeTick(index) {
    this.ticks.splice(index, 1);
    this.redrawTicks();
  }

  // Every tick off it - and with them what they cost it (see hunger).
  clearTicks() {
    this.ticks = [];
    this.redrawTicks();
  }

  // Its ticks onto `graphics`, each at its place, facing its own way.
  drawTicks(graphics) {
    this.ticks.forEach((spot) => {
      const { x, y } = this.getTickPoint(spot);
      graphics.translateTransform(x, y);
      graphics.rotateTransform(spot.angle);
      drawTick(graphics, this.tickRadius, { halo: false });
      graphics.resetTransform();
    });
  }

  // A tick for good at `spot` (see pickTickSpot): drawn on it and on its
  // avatar - over its outline, under the waterline like the rest of it.
  // It needs TICK_HUNGER more food from now on (see hunger).
  addTick(spot) {
    this.ticks.push(spot);
    if (!this.tickLayer) {
      this.tickLayer = new this.GraphicsCtor();
      this.parts.addChildAt(
        this.tickLayer,
        this.parts.getChildIndex(this.contour) + 1,
      );
      if (this.portrait) this.addPortraitTicks(this.portrait);
    }
    this.redrawTicks();
  }

  addPortraitTicks(portrait) {
    const { view, parts } = portrait;
    const layer = new this.GraphicsCtor();
    this.drawTicks(layer);
    view.addChildAt(layer, view.getChildIndex(parts.contour) + 1);
    this.portraitTicks = layer;
  }

  redrawTicks() {
    [this.tickLayer, this.portraitTicks].forEach((graphics) => {
      if (!graphics) return;
      graphics.clear();
      if (graphics.drawLog) graphics.drawLog.length = 0;
      this.drawTicks(graphics);
    });
  }

  // Its shell and its fin drawn anew where they're venom-colored (see
  // drawShell, drawFin), on the lizard and on its avatar.
  redrawVenomParts() {
    [this.shell, this.portraitShell].forEach((graphics) => {
      if (!graphics) return;
      graphics.clear();
      graphics.drawLog.length = 0;
      this.drawShell(graphics);
    });
    if (this.fin) this.drawRestingFin(this.fin, this.isSubmerged);
    if (this.portraitFin) this.drawRestingFin(this.portraitFin, false);
  }

  // Takes up venom (FEATURES.venom): over VENOM_GROW_MS its skin darkens to
  // coal black (and its shell with it), its tail shortens and goes blunt, a
  // deep-sea swimmer's fin turns violet, and the bright pattern comes up
  // all over it, a dot after another from the head - on its avatar too. Resolves once it's done.
  async addVenom(app) {
    if (this.isVenomous) return;
    this.features.push(FEATURES.venom);
    this.venomColor = pickVenomColor();
    this.venomGrowth = 0;
    this.parts.addChildAt(
      this.buildVenomPattern(0),
      this.parts.getChildIndex(this.contour),
    );
    this.venomPattern.mask = this.bodyMask;
    if (this.portrait) this.addPortraitVenom(this.portrait, 0);
    // Its legs get dots too, over their scales.
    if (this.legs) {
      this.legMarks = new this.GraphicsCtor();
      this.legMarks.mask = this.legs.children[1];
      this.legs.addChild(this.legMarks);
    }
    const from = this.bodyGradient.colorStops.map(({ color }) => color);
    const to = VENOM_PALETTES[this.paletteIndex % VENOM_PALETTES.length];
    await tween(app, VENOM_GROW_MS, (t) => {
      const skin = easeInOutSine(clamp01(t / 0.45));
      this.setBodyColors(from.map((color, i) => mixColors(color, to[i], skin)));
      this.venomK = easeInOutSine(clamp01((t - 0.15) / 0.55));
      this.venomGrowth = clamp01((t - 0.4) / 0.6);
      if (this.tailShape) this.redrawTail();
      this.redrawVenomParts();
      this.redrawVenomPattern();
      this.redrawLegMarks();
    });
    this.venomK = 1;
    this.venomGrowth = 1;
  }

  // --- Predator (FEATURES.predator) ---

  // Both sides of the head's outline, each from the jaw up to the snout's
  // tip (see getHeadPolygon): { [-1]: left, [1]: right } - each point
  // { x, y, tx, ty (the way along it toward the tip, unit length), nx, ny
  // (out of the head, unit length) }.
  getHeadSides() {
    if (this.headSides) return this.headSides;
    const polygon = this.getHeadPolygon();
    const half = polygon.length / 2;
    // The polygon runs up the right side to the tip and down the left.
    const right = polygon.slice(0, half);
    const left = polygon.slice(half).reverse();
    const describe = (points, side) =>
      points.map((point, i) => {
        const before = points[Math.max(i - 1, 0)];
        const after = points[Math.min(i + 1, points.length - 1)];
        const dx = after.x - before.x;
        const dy = after.y - before.y;
        const length = Math.hypot(dx, dy) || 1;
        const tx = dx / length;
        const ty = dy / length;
        return {
          x: point.x,
          y: point.y,
          tx,
          ty,
          nx: -ty * side,
          ny: tx * side,
        };
      });
    this.headSides = { [-1]: describe(left, -1), [1]: describe(right, 1) };
    // How far along each side every point is, 0 at the jaw .. 1 at the tip,
    // by the distance along it (the points themselves bunch toward the tip).
    this.headSides.along = {};
    [-1, 1].forEach((side) => {
      const points = this.headSides[side];
      const along = [0];
      for (let i = 1; i < points.length; i += 1) {
        along.push(
          along[i - 1] +
            Math.hypot(
              points[i].x - points[i - 1].x,
              points[i].y - points[i - 1].y,
            ),
        );
      }
      this.headSides.along[side] = along.map(
        (distance) => distance / along[along.length - 1],
      );
    });
    return this.headSides;
  }

  // The point of `side`'s outline `at` of the way along it (0 at the jaw ..
  // 1 at the snout's tip, by distance), as getHeadSides has them.
  getHeadSideAt(side, at) {
    const sides = this.getHeadSides();
    const points = sides[side];
    const along = sides.along[side];
    let i = along.findIndex((distance) => distance >= at) - 1;
    i = Math.min(Math.max(i, 0), points.length - 2);
    const k = clamp01((at - along[i]) / (along[i + 1] - along[i] || 1));
    const a = points[i];
    const b = points[i + 1];
    const mix = (from, to) => from + (to - from) * k;
    const unit = (x, y) => {
      const length = Math.hypot(x, y) || 1;
      return [x / length, y / length];
    };
    const [tx, ty] = unit(mix(a.tx, b.tx), mix(a.ty, b.ty));
    const [nx, ny] = unit(mix(a.nx, b.nx), mix(a.ny, b.ny));
    return { x: mix(a.x, b.x), y: mix(a.y, b.y), tx, ty, nx, ny };
  }

  // The jaw muscles (see PRED_MUSCLE_FROM, HEAD_TYPES), `growth` (0..1, a
  // little over while they swell) grown: on each side the head's cheek
  // swells out past its outline - a smooth bulge, nothing at its ends, most
  // behind the eyes - in the body's own colors, darkened a little like the
  // scales over the rest of the head, outlined along its outer edge. Drawn
  // under the head, so only the bulge shows out past it.
  drawJawMuscles(graphics, growth = 1) {
    if (growth <= 0) return;
    const { scale, outline } = this;
    const [from, to, bulgeScale] = this.headType
      ? HEAD_TYPES[this.headType].muscle
      : [PRED_MUSCLE_FROM, PRED_MUSCLE_TO, 1];
    const sides = this.getHeadSides();
    [-1, 1].forEach((side) => {
      const span = sides[side].slice(from, to + 1);
      const outer = span.map((point, i) => {
        const bump =
          scale *
          PRED_MUSCLE_BULGE *
          bulgeScale *
          growth *
          Math.pow(
            Math.max(0, Math.sin((Math.PI * i) / (span.length - 1))),
            0.9,
          );
        return { x: point.x + point.nx * bump, y: point.y + point.ny * bump };
      });
      const trace = () => {
        graphics.moveTo(outer[0].x, outer[0].y);
        outer.slice(1).forEach((point) => graphics.lineTo(point.x, point.y));
        [...span]
          .reverse()
          .forEach((point) => graphics.lineTo(point.x, point.y));
        return graphics.closePath();
      };
      trace().fill({ fill: this.bodyFill });
      trace().fill({ color: outline.color, alpha: PRED_MUSCLE_SHADE });
      graphics.moveTo(outer[0].x, outer[0].y);
      outer.slice(1).forEach((point) => graphics.lineTo(point.x, point.y));
      graphics.stroke({
        width: outline.width,
        color: outline.color,
        cap: "round",
        join: "round",
      });
    });
  }

  // Its teeth, worked out once: for each side a random number of them (PRED_
  // TEETH_MIN to PRED_TEETH_MAX) - each { at (a place along the side's
  // outline, see getHeadSideAt), size (times PRED_TOOTH_LENGTH: mostly
  // smallish, a few big fangs, a few stubs), width, lean (how far it hooks
  // back), tilt (radians - how far it slants off straight out) } - set
  // along the jaw at random places, a little bunched here, a gap there. The
  // two sides differ.
  getTeethPlan() {
    if (this.teethPlan) return this.teethPlan;
    this.teethPlan = {};
    const style = this.headType
      ? HEAD_TYPES[this.headType].teethStyle
      : "chaos";
    if (style === "fangs") return this.getSnakeFangs();
    if (style === "row") return this.getRowTeeth();
    [-1, 1].forEach((side) => {
      const [countScale, sizeScale] = this.headType
        ? HEAD_TYPES[this.headType].teeth
        : [1, 1];
      const count = Math.round(
        (PRED_TEETH_MIN +
          Math.floor(Math.random() * (PRED_TEETH_MAX - PRED_TEETH_MIN + 1))) *
          countScale,
      );
      this.teethPlan[side] = Array.from({ length: count }, (_, k) => {
        const roll = Math.random();
        const special = roll < 0.14 ? 1.7 : roll > 0.9 ? 0.45 : 1;
        return {
          at:
            PRED_TEETH_FROM +
            (PRED_TEETH_TO - PRED_TEETH_FROM) * ((k + Math.random()) / count),
          size:
            (0.5 + Math.pow(Math.random(), 1.7) * 1.1) * special * sizeScale,
          width: 0.7 + Math.random() * 0.9,
          lean: 0.2 + Math.random() * 0.9,
          tilt: (Math.random() - 0.5) * 0.9,
        };
      });
    });
    return this.teethPlan;
  }

  // A monitor's teeth, the same kind of plan (see getTeethPlan) for each
  // side: PRED_ROW_TEETH [fewest, most] of them in a regular row all along the
  // jaw, evenly set, each conical and hooked back, all much of a size - a
  // little bigger toward the front - only a little random in where they are
  // and how big. The two sides differ in how many.
  getRowTeeth() {
    [-1, 1].forEach((side) => {
      const count =
        PRED_ROW_TEETH[0] +
        Math.floor(Math.random() * (PRED_ROW_TEETH[1] - PRED_ROW_TEETH[0] + 1));
      this.teethPlan[side] = Array.from({ length: count }, (_, k) => {
        const u = (k + 0.5) / count;
        return {
          at:
            PRED_TEETH_FROM +
            (PRED_TEETH_TO - PRED_TEETH_FROM) *
              ((k + 0.5 + (Math.random() - 0.5) * 0.3) / count),
          size: (0.85 + 0.2 * u) * (0.9 + Math.random() * 0.2),
          width: 0.75 + Math.random() * 0.15,
          lean: 0.5 + Math.random() * 0.25,
          tilt: (Math.random() - 0.5) * 0.2,
        };
      });
    });
    return this.teethPlan;
  }

  // A snake's fangs - an anaconda's (a tree boa's, with its great front
  // teeth), and nothing else: PRED_FANGS [fewest, most] on each side of the
  // jaw, near its front, several times the length of an ordinary tooth,
  // slender, standing out from the side of the jaw and hooking far back at
  // the tip like sabers - the first the biggest, the next further back and
  // shorter. The same on both sides, one the mirror of the other, so the pair
  // is even; how many, where, how long and how curved is random from lizard
  // to lizard.
  getSnakeFangs() {
    const count =
      PRED_FANGS[0] +
      Math.floor(Math.random() * (PRED_FANGS[1] - PRED_FANGS[0] + 1));
    const fangs = Array.from({ length: count }, (_, f) => ({
      at: PRED_FANG_AT - f * 0.13 + (Math.random() - 0.5) * 0.05,
      size: PRED_FANG_SIZE * (1 - 0.3 * f) * (0.9 + Math.random() * 0.2),
      width: 0.9 + Math.random() * 0.3,
      lean: 0.85 + Math.random() * 0.35,
      tilt: (Math.random() - 0.5) * 0.3,
    }));
    this.teethPlan[1] = fangs;
    this.teethPlan[-1] = fangs.map((fang) => ({ ...fang, tilt: -fang.tilt }));
    return this.teethPlan;
  }

  // The marks of its head type (see HEAD_TYPES), `growth` (0..1) shown:
  // nostrils (near the snout's tip - a monitor's well back from it, bigger,
  // and rimmed); on an alligator, bony bumps under its eyes (the eyes sit on
  // them); on an anaconda, a dark stripe from each eye back toward the
  // corner of its jaw, and dark blotches on top of its head; on a monitor,
  // a heavy brow ridge curving round the inner side of each eye, an
  // eardrum - a dark oval - at the back of each side of its head, and folds
  // of loose skin across its neck. Drawn under the teeth.
  drawHeadMarks(graphics, growth = 1) {
    if (!this.headType || growth <= 0) return;
    const { scale, outline } = this;
    const alpha = clamp01(growth * 2);
    const sides = this.getHeadSides();
    const type = HEAD_TYPES[this.headType];
    // Nostrils.
    [-1, 1].forEach((side) => {
      const at = this.getHeadSideAt(side, type.nostrilAt);
      const nostril = () =>
        graphics.ellipse(
          at.x - at.nx * scale * 0.045,
          at.y + scale * 0.015,
          scale * (type.ears ? 0.018 : 0.013),
          scale * (type.ears ? 0.03 : 0.022),
        );
      // A monitor's: bigger, in a paler rim.
      if (type.ears) {
        nostril().stroke({
          width: outline.width * 0.8,
          color: outline.color,
          alpha: 0.6 * alpha,
        });
      }
      nostril().fill({ color: outline.color, alpha: 0.8 * alpha });
    });
    const { eyeY, eyeSize, eyeXs } = this.hasSharpSight
      ? this.getSharpEyeLayout()
      : this.getEyeLayout();
    if (type.eyeMarks === "brow") {
      // A heavy brow ridge: round the inner side of each eye, front to back,
      // thick and dark - the eye under it.
      [-1, 1].forEach((side) => {
        const x = eyeXs[side];
        graphics
          .moveTo(x * 0.8, eyeY - eyeSize * 2.3)
          .quadraticCurveTo(x * 0.58, eyeY, x * 0.8, eyeY + eyeSize * 2.3)
          .stroke({
            width: eyeSize * 0.9,
            color: outline.color,
            alpha: 0.55 * alpha,
            cap: "round",
          });
      });
    } else if (type.eyeMarks === "bumps") {
      [-1, 1].forEach((side) => {
        const bump = () =>
          graphics.ellipse(eyeXs[side], eyeY, eyeSize * 1.9, eyeSize * 2.1);
        bump().fill({ fill: this.bodyFill, alpha });
        bump().fill({ color: outline.color, alpha: PRED_MUSCLE_SHADE * alpha });
        bump().stroke({
          width: outline.width * 0.8,
          color: outline.color,
          alpha,
        });
      });
    } else {
      [-1, 1].forEach((side) => {
        const corner = sides[side][3];
        graphics
          .moveTo(eyeXs[side], eyeY + eyeSize * 0.8)
          .quadraticCurveTo(
            eyeXs[side] * 1.05,
            (eyeY + corner.y) / 2,
            corner.x * 0.8,
            corner.y,
          )
          .stroke({
            width: scale * 0.035,
            color: outline.color,
            alpha: 0.45 * alpha,
            cap: "round",
          });
      });
      [0.4, 0.62].forEach((k, i) => {
        const point = this.getHeadSideAt(1, k);
        graphics
          .ellipse(
            point.x * (i ? -0.1 : 0.12),
            point.y,
            scale * (0.045 - i * 0.012),
            scale * 0.03,
          )
          .fill({ color: outline.color, alpha: 0.3 * alpha });
      });
    }
    if (type.ears) {
      // The eardrums, at the back of each side of the head.
      [-1, 1].forEach((side) => {
        const at = this.getHeadSideAt(side, 0.07);
        graphics
          .ellipse(
            at.x - at.nx * scale * 0.035,
            at.y + scale * 0.01,
            scale * 0.022,
            scale * 0.04,
          )
          .fill({ color: outline.color, alpha: 0.7 * alpha });
      });
    }
    if (type.neckFolds) {
      // Folds of loose skin across the neck, between the head and the body.
      const headBase = this.bodyTop - this.neckLength;
      const half = this.getNeckWidth() * scale;
      for (let k = 0; k < type.neckFolds; k += 1) {
        const y =
          headBase + (this.neckLength * (k + 0.7)) / (type.neckFolds + 0.4);
        graphics
          .moveTo(-half * 0.8, y)
          .quadraticCurveTo(0, y + scale * 0.05, half * 0.8, y)
          .stroke({
            width: outline.width * 0.6,
            color: outline.color,
            alpha: 0.5 * alpha,
            cap: "round",
          });
      }
    }
  }

  // The teeth and the jaw lines, `growth` (0..1) grown: along each side of
  // the snout its teeth (see getTeethPlan), each out of the head's outline
  // and hooked back toward the neck (recurved) - sprouting one after another
  // from the back as it grows, bigger ones drawn over smaller. Over the
  // head, a dark jaw line inside its outline on each side, where the lips
  // close; under the teeth, its head's marks (see drawHeadMarks). Teeth:
  // bone pale (PRED_TOOTH_COLOR), outlined, an outline pass first.
  drawTeeth(graphics, growth = 1) {
    if (growth <= 0) return;
    const { scale, outline } = this;
    const sides = this.getHeadSides();
    this.drawHeadMarks(graphics, growth);
    // The jaw lines.
    [-1, 1].forEach((side) => {
      const line = sides[side].slice(PRED_JAW_LINE[0], PRED_JAW_LINE[1]);
      line.forEach((point, i) => {
        const x = point.x - point.nx * scale * PRED_JAW_INSET;
        const y = point.y - point.ny * scale * PRED_JAW_INSET;
        if (i === 0) graphics.moveTo(x, y);
        else graphics.lineTo(x, y);
      });
      graphics.stroke({
        width: outline.width * 0.7,
        color: outline.color,
        alpha: 0.55 * growth,
        cap: "round",
        join: "round",
      });
    });
    // Each tooth's three corners and the control points of its two curved
    // edges: the front edge bulging forward, the back one near straight,
    // meeting in a tip hooked back.
    const teeth = [];
    const plan = this.getTeethPlan();
    [-1, 1].forEach((side) =>
      plan[side].forEach((tooth) => {
        const u =
          (tooth.at - PRED_TEETH_FROM) / (PRED_TEETH_TO - PRED_TEETH_FROM);
        const own = easeOutBack(clamp01((growth - u * 0.55) / 0.45));
        if (own <= 0) return;
        const at = this.getHeadSideAt(side, tooth.at);
        const length = scale * PRED_TOOTH_LENGTH * tooth.size * own;
        const width = scale * PRED_TOOTH_WIDTH * tooth.width * own;
        // Straight out of the head, then slanted by its tilt.
        const cos = Math.cos(tooth.tilt);
        const sin = Math.sin(tooth.tilt);
        const ox = at.nx * cos - at.ny * sin;
        const oy = at.nx * sin + at.ny * cos;
        const point = (along, out) => ({
          x: at.x + at.tx * along + ox * out,
          y: at.y + at.ty * along + oy * out,
        });
        const sunk = -scale * 0.012;
        teeth.push({
          size: tooth.size,
          back: point(-width / 2, sunk),
          front: point(width / 2, sunk),
          tip: point(-length * tooth.lean, length),
          backControl: point(-width / 2 - length * 0.05, length * 0.5),
          frontControl: point(width * 0.55, length * 0.8),
        });
      }),
    );
    // The big ones over the small.
    teeth.sort((a, b) => a.size - b.size);
    ["outline", "fill"].forEach((pass) =>
      teeth.forEach((tooth) => {
        graphics
          .moveTo(tooth.back.x, tooth.back.y)
          .quadraticCurveTo(
            tooth.backControl.x,
            tooth.backControl.y,
            tooth.tip.x,
            tooth.tip.y,
          )
          .quadraticCurveTo(
            tooth.frontControl.x,
            tooth.frontControl.y,
            tooth.front.x,
            tooth.front.y,
          )
          .closePath();
        if (pass === "outline") {
          graphics.stroke({
            width: outline.width * 0.7,
            color: outline.color,
            join: "round",
          });
        } else {
          graphics.fill({ color: PRED_TOOTH_COLOR });
        }
      }),
    );
  }

  // The jaw muscles' Graphics, under the head (see the constructor) -
  // kept as jawMuscles - and the teeth's, over it (kept as teeth).
  buildJawMuscles(growth = 1) {
    this.jawMuscles = new this.GraphicsCtor();
    this.drawJawMuscles(this.jawMuscles, growth);
    return this.jawMuscles;
  }

  buildTeeth(growth = 1) {
    this.teeth = new this.GraphicsCtor();
    this.drawTeeth(this.teeth, growth);
    return this.teeth;
  }

  // Redraws the muscles and the teeth - on the lizard and on its avatar -
  // swollen to `muscles` and grown to `teeth` (see drawJawMuscles,
  // drawTeeth).
  redrawPredator(muscles, teeth) {
    [
      [this.jawMuscles, (graphics) => this.drawJawMuscles(graphics, muscles)],
      [
        this.portraitJawMuscles,
        (graphics) => this.drawJawMuscles(graphics, muscles),
      ],
      [this.teeth, (graphics) => this.drawTeeth(graphics, teeth)],
      [this.portraitTeeth, (graphics) => this.drawTeeth(graphics, teeth)],
    ].forEach(([graphics, draw]) => {
      if (!graphics) return;
      graphics.clear();
      graphics.drawLog.length = 0;
      draw(graphics);
    });
  }

  // The muscles and teeth on a portrait (see createPortrait): the muscles
  // under the head, the teeth over it and under the eyes, as on the lizard
  // - kept as portraitJawMuscles and portraitTeeth, and as the portrait's
  // own `jawMuscles` and `teeth` parts to draw in with the rest (see
  // getDrawStages).
  addPortraitPredator(portrait, muscles = 1, teeth = 1) {
    this.addPortraitJawMuscles(portrait, muscles);
    if (this.teeth) this.addPortraitTeeth(portrait, teeth);
  }

  addPortraitJawMuscles(portrait, growth = 1) {
    const { view, parts } = portrait;
    parts.jawMuscles = new this.GraphicsCtor();
    this.drawJawMuscles(parts.jawMuscles, growth);
    view.addChildAt(parts.jawMuscles, view.getChildIndex(parts.silhouette));
    this.portraitJawMuscles = parts.jawMuscles;
  }

  addPortraitTeeth(portrait, growth = 1) {
    const { view, parts } = portrait;
    parts.teeth = new this.GraphicsCtor();
    this.drawTeeth(parts.teeth, growth);
    view.addChildAt(parts.teeth, view.getChildIndex(parts.eyeWhites));
    this.portraitTeeth = parts.teeth;
  }

  // Its eyes drawn anew where its head puts them now (see getEyeLayout) -
  // on the lizard and on its avatar - and their shields, if any.
  redrawEyes() {
    [
      [this.eyeWhites, this.eyePupils],
      [this.portrait?.parts.eyeWhites, this.portrait?.parts.eyePupils],
    ].forEach(([whites, pupils]) => {
      if (!whites) return;
      [whites, pupils].forEach((graphics) => {
        graphics.clear();
        graphics.drawLog.length = 0;
      });
      this.drawEyes(whites, pupils, this.headTop, this.hasSharpSight);
    });
    [this.eyeShields, this.portraitEyeShields].forEach((graphics) => {
      if (!graphics) return;
      graphics.clear();
      graphics.drawLog.length = 0;
      this.drawEyeShields(graphics);
    });
  }

  // Everything on its avatar that depends on how big the head is (see
  // getHeadBounds) - its tongue's fit, its shell's place - set anew.
  refitPortrait() {
    if (this.portraitTongue) this.fitPortraitTongue();
    if (this.portraitShell) this.placePortraitShell();
  }

  // The head takes the shape of `type`'s (see HEAD_TYPES) over HEAD_MORPH_MS:
  // the outline and the eyes drawn anew every frame, on the lizard and on
  // its avatar, `onFrame` told at each (the avatar's crop - see
  // getHeadBounds - changes as the head does). Resolves once it's done.
  async morphHead(app, type, onFrame = null, heftTo = this.heft) {
    if (type) this.headType = type;
    // An anaconda's whole body goes to an even tube along with its head.
    const tubeFrom = this.tubeness;
    const tubeTo = type && HEAD_TYPES[type].tube ? 1 : tubeFrom;
    // A scavenger's body fills out along with it (`heftTo`).
    const heftFrom = this.heft;
    await tween(app, HEAD_MORPH_MS, (t) => {
      const eased = easeInOutSine(t);
      this.tubeness = tubeFrom + (tubeTo - tubeFrom) * eased;
      this.heft = heftFrom + (heftTo - heftFrom) * eased;
      if (type) this.setHeadMorph(eased);
      this.redrawBody();
      this.redrawEyes();
      // The muscles it has already follow the head's new shape.
      if (this.jawMuscles) this.redrawPredator(1, 1);
      if (this.legs) this.redrawLegs();
      this.refitPortrait();
      if (onFrame) onFrame();
    });
  }

  // A fat belly while it has more than PAUNCH_FROM of fat put by, none
  // otherwise: the body swells or slims to it over PAUNCH_MS, on its avatar
  // too. Resolves once it's done - at once if there's nothing to change or
  // it's mid-crawl (its body is a snapshot then; the next call catches up).
  async fitPaunch(app) {
    const to = this.fat > PAUNCH_FROM ? 1 : 0;
    if (this.paunch === to || this.isMoving || this.paunchGrowing) return;
    this.paunchGrowing = true;
    const from = this.paunch;
    await tween(app, PAUNCH_MS, (t) => {
      this.paunch = from + (to - from) * easeInOutSine(t);
      this.redrawBody();
      if (this.legs) this.redrawLegs();
      this.refitPortrait();
    });
    this.paunchGrowing = false;
    // The fat may have changed again meanwhile.
    if ((this.fat > PAUNCH_FROM ? 1 : 0) !== this.paunch) this.fitPaunch(app);
  }

  // The head `morph` (0..1) of the way over to its type's - everything
  // worked out from its outline thrown away to be worked out again.
  setHeadMorph(morph) {
    this.headMorph = morph;
    this.headPolygon = null;
    this.headSides = null;
    this.eyeLayout = null;
    this.sharpEyeLayout = null;
  }

  // Takes up the predator's jaws (FEATURES.predator): its head turns into an
  // alligator's or an anaconda's (picked at random - see morphHead), then
  // the jaw muscles swell out behind its eyes (PRED_GROW_MS in all), its
  // teeth come through its gums one after another from the back, and it
  // snaps its jaws (see bite) to try them. Muscles and teeth on its avatar
  // too. `onShape`, if given, is told as its head changes shape (see
  // morphHead). Resolves once it's done.
  async addPredator(app, onShape = null) {
    if (this.isPredator) return;
    this.features.push(FEATURES.predator);
    this.teethPlan = null;
    await this.morphHead(app, pickHeadType(), onShape);
    // A scavenger has its muscles swollen already.
    const hadMuscles = Boolean(this.jawMuscles);
    if (!hadMuscles) {
      this.parts.addChildAt(
        this.buildJawMuscles(0),
        this.parts.getChildIndex(this.bodyMask),
      );
      if (this.portrait) this.addPortraitJawMuscles(this.portrait, 0);
    }
    this.parts.addChildAt(
      this.buildTeeth(0),
      this.parts.getChildIndex(this.eyeWhites),
    );
    if (this.portrait) this.addPortraitTeeth(this.portrait, 0);
    await tween(app, PRED_GROW_MS, (t) =>
      this.redrawPredator(
        hadMuscles ? 1 : easeOutBack(clamp01(t / 0.5)),
        clamp01((t - 0.2) / 0.8),
      ),
    );
    await this.bite(app);
  }

  // Snaps its jaws PRED_BITES times (PRED_BITE_MS in all): each time its
  // head lunges forward - the whole of it, PRED_LUNGE of this.scale -
  // and back, and a pair of curved marks close in on its snout, fading as
  // they meet - the jaws shutting on something. Resolves once it's done.
  async bite(app) {
    const { scale } = this;
    const [tip] = this.getHeadPolygon().reduce(
      ([best], point) => [!best || point.y < best.y ? point : best],
      [null],
    );
    if (!this.biteMarks) {
      this.biteMarks = new this.GraphicsCtor();
      this.body.addChild(this.biteMarks);
    }
    const marks = this.biteMarks;
    const rest = this.body.position.y;
    await tween(app, PRED_BITE_MS, (t) => {
      const phase = (t * PRED_BITES) % 1;
      const lunge = Math.sin(Math.PI * Math.min(phase * 1.4, 1));
      this.body.position.set(0, rest - scale * PRED_LUNGE * lunge);
      marks.clear();
      marks.drawLog.length = 0;
      const gap = scale * (0.04 + 0.2 * (1 - phase));
      const alpha = Math.sin(Math.PI * phase);
      [-1, 1].forEach((side) => {
        marks
          .moveTo(tip.x + side * gap, tip.y - scale * 0.06)
          .quadraticCurveTo(
            tip.x + side * gap * 1.5,
            tip.y - scale * 0.18,
            tip.x + side * gap,
            tip.y - scale * 0.3,
          )
          .stroke({
            width: scale * 0.03,
            color: 0xffffff,
            alpha: 0.85 * alpha,
            cap: "round",
          });
      });
    });
    marks.clear();
    marks.drawLog.length = 0;
    this.body.position.set(0, rest);
  }

  // Takes up the scavenger's build (FEATURES.scavenger): its body fills
  // out (HEFT_WIDEN), its head broadens into a massive skull - unless a
  // predator's head is on it already - and its jaw muscles swell out
  // behind its eyes, on its avatar too. `onShape`, if given, is told as its
  // head changes shape (see morphHead). Resolves once it's done.
  async addScavenger(app, onShape = null) {
    if (this.isScavenger) return;
    this.features.push(FEATURES.scavenger);
    await this.morphHead(app, this.headType ? null : "scavenger", onShape, 1);
    // A predator has its muscles swollen already.
    if (this.jawMuscles) return;
    this.parts.addChildAt(
      this.buildJawMuscles(0),
      this.parts.getChildIndex(this.bodyMask),
    );
    if (this.portrait) this.addPortraitJawMuscles(this.portrait, 0);
    await tween(app, PRED_GROW_MS * 0.7, (t) =>
      this.redrawPredator(easeOutBack(t), 0),
    );
  }

  // --- Camouflage (FEATURES.camouflage) ---

  // The body's [light, middle, dark] colors for `terrain` (see
  // CAMOUFLAGE_PALETTES), the lizard's own pick of that terrain's palettes
  // (paletteIndex) - or null for a tile without terrain.
  getCamouflageColors(terrain) {
    const palettes = CAMOUFLAGE_PALETTES[terrain];
    return palettes ? palettes[this.paletteIndex % palettes.length] : null;
  }

  // Repaints the body in `colors` ([light, middle, dark], see
  // bodyGradient) - on the gradient's own little canvas, so everything
  // painted with it (body, legs, tail - and the avatar's copy of the body)
  // changes at once, without redrawing a thing.
  setBodyColors(colors) {
    const stops = this.bodyGradient.colorStops;
    stops.forEach((stop, i) => {
      stop.color = colors[i];
    });
    const { bodyFill } = this;
    bodyFill.buildGradient(); // its texture, built on first use
    this.repaintGradient(bodyFill, (context, width) => {
      const gradient = context.createLinearGradient(0, 0, width, 0);
      stops.forEach(({ offset, color }) =>
        gradient.addColorStop(offset, toCssColor(color)),
      );
      context.fillStyle = gradient;
      context.fillRect(0, 0, width, 1);
    });
    this.repaintTailFill();
  }

  // The tail's own gradient (see createTailFill) follows the body's colors
  // - and the shell's (see getShellStops) - each a fresh one, made from
  // them, copied onto the old one's canvas.
  repaintTailFill() {
    if (this.tailFill && this.tailShape) {
      this.copyGradientImage(this.tailFill, this.createTailFill());
    }
    if (this.shellFill) {
      this.copyGradientImage(
        this.shellFill,
        new this.FillGradient({
          type: "radial",
          center: { x: 0, y: 0 },
          innerRadius: 0,
          outerCenter: { x: 0, y: 0 },
          outerRadius: 1,
          colorStops: this.getShellStops(),
          textureSpace: "global",
        }),
      );
    }
  }

  // Paints `target`'s canvas (a built gradient) with `next`'s picture, and
  // lets `next` go. For radial gradients of the same texture size the
  // picture is the same whatever their geometry - that's in the matrix
  // they're drawn with, not in the canvas.
  copyGradientImage(target, next) {
    next.buildGradient();
    target.buildGradient();
    const copy = next.texture?.source?.resource;
    this.repaintGradient(target, (context) => {
      context.clearRect(0, 0, copy.width, copy.height);
      context.drawImage(copy, 0, 0);
    });
    next.destroy();
  }

  // Paints `gradient`'s canvas anew with `paint(context, width)` and has
  // the renderer take it up (see FillGradient.buildGradient).
  repaintGradient(gradient, paint) {
    const source = gradient.texture?.source;
    const canvas = source?.resource;
    const context = canvas?.getContext?.("2d");
    if (!context) return;
    paint(context, canvas.width);
    source.update();
  }

  // How see-through the whole body is (1 not at all): one flat layer - a
  // filter on the body, not alpha on each part, so overlapping parts (legs
  // under the body, the tail's base) don't show through each other. Legs
  // walking apart from the body (see startWalking) keep up with it.
  setCamouflageAlpha(alpha) {
    this.camoAlpha = alpha;
    if (!this.AlphaFilter) {
      this.body.alpha = alpha;
      return;
    }
    // At the screen's own resolution, or the body comes out blocky (see
    // Lighting's shadow filter).
    this.camoFilter ??= new this.AlphaFilter({ alpha, resolution: "inherit" });
    this.camoFilter.alpha = alpha;
    this.body.filters = alpha < 1 ? [this.camoFilter] : null;
  }

  // Takes on the look of `terrain` (see getCamouflageColors): over CAMO_MS
  // its colors blend over to that terrain's - and its opacity to camoLevel,
  // which only getting camouflage changes (see addCamouflage). Nothing if it
  // already looks like it. Another change arriving first takes over from
  // where this one has got to; resolves once it's done (or taken over).
  async camouflageTo(app, terrain) {
    const to = this.getCamouflageColors(terrain);
    if (!to) {
      this.setCamouflageAlpha(this.camoLevel);
      return;
    }
    if (terrain === this.camoTerrain) return;
    this.camoTerrain = terrain;
    const token = (this.camoToken += 1);
    const from = this.bodyGradient.colorStops.map(({ color }) => color);
    const fromAlpha = this.camoAlpha;
    const toAlpha = this.camoLevel;
    await tween(app, CAMO_MS, (t) => {
      if (token !== this.camoToken) return;
      const k = easeInOutSine(t);
      this.setBodyColors(from.map((color, i) => mixColors(color, to[i], k)));
      this.setCamouflageAlpha(fromAlpha + (toAlpha - fromAlpha) * k);
    });
    if (token !== this.camoToken) return;
    // What was drawn in the old colors: the tail's scales, the legs' webs.
    if (this.tailShape) this.redrawTail();
    if (this.legs && !this.isMoving && !this.isDigging) this.redrawLegs();
  }

  // --- Shedding (FEATURES.shedding) ---

  // Takes up shedding: nothing to see till it first sheds, SHED_EVERY_PHASES
  // of its phases on (see ShedScenario).
  addShedding() {
    if (this.canShed) return;
    this.features.push(FEATURES.shedding);
    this.shedIn = SHED_EVERY_PHASES;
  }

  // Takes up a fat reserve: nothing to see - it just starts putting fat by
  // (see eat).
  addFatReserve() {
    if (!this.hasFatReserve) this.features.push(FEATURES.fatReserve);
  }

  // The colors of the skin it grows shedding on `terrain`: one of that
  // terrain's palettes for a lizard born there (or, where there are none -
  // up a mountain - its camouflage ones), not the one it has now. Null for a
  // venomous lizard (its warning coat stays) and a camouflaged one (it takes
  // on the ground's colors anyway).
  pickShedColors(terrain) {
    if (this.isVenomous || this.canCamouflage) return null;
    const palettes =
      TERRAIN_BODY_PALETTES[terrain] ??
      CAMOUFLAGE_PALETTES[terrain] ??
      BODY_PALETTES;
    const now = this.bodyGradient.colorStops.map(({ color }) => color);
    const others = palettes.filter(
      (palette) => !palette.every((color, i) => color === now[i]),
    );
    const pool = others.length > 0 ? others : palettes;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  // Sheds its skin on `terrain`, as lizards do - in patches, from the snout
  // back: its old skin goes dull, then peels off it from the head to the
  // tail's tip while it wriggles, flakes of it falling away, and under it
  // is a new one in the colors of that ground (see pickShedColors) - its
  // ticks gone with the old one (see clearTicks). Over SHED_MS; at once with
  // `instant` (nobody sees it). Resolves once it's done.
  async shedSkin(app, terrain, { instant = false } = {}) {
    const colors = this.pickShedColors(terrain);
    const renewSkin = () => {
      this.clearTicks();
      if (!colors) return;
      this.setBodyColors(colors);
      // What was drawn in the old colors: the tail's scales, the legs' webs.
      if (this.tailShape) this.redrawTail();
      if (this.legs && !this.isMoving && !this.isDigging) this.redrawLegs();
    };
    if (instant || !app?.renderer) {
      renewSkin();
      return;
    }
    // The old skin as a picture over it - ticks and all - and the new one
    // under it straight away, showing as the picture peels.
    const bounds = this.body.getLocalBounds();
    const texture = app.renderer.generateTexture({
      target: this.body,
      resolution: 2,
    });
    // The old skin: its picture, dulled, and the same again added on top
    // of it, more and more, so it goes pale and cloudy as it gets ready.
    const skin = new this.Container();
    const picture = new this.Sprite(texture);
    const cloud = new this.Sprite(texture);
    cloud.blendMode = "add";
    cloud.alpha = 0;
    skin.addChild(picture, cloud);
    skin.position.set(bounds.x, bounds.y);
    const peel = new this.GraphicsCtor();
    skin.mask = peel;
    this.body.addChild(skin, peel);
    renewSkin();

    // The flakes, in a layer of their own over it.
    const flakeLayer = new this.Container();
    this.figure.addChild(flakeLayer);
    const flakes = [];
    let flakeDebt = 0;
    let last = 0;
    const rotation = this.body.rotation;
    const top = bounds.y;
    const bottom = bounds.y + bounds.height;
    await tween(app, SHED_MS, (t) => {
      const dt = (t - last) * SHED_MS;
      last = t;
      // Dull first, then peeling from the snout back.
      const dull = clamp01(t / SHED_DULL);
      picture.tint = mixColors(0xffffff, SHED_SKIN_TINT, dull);
      cloud.alpha = SHED_CLOUD * dull;
      const peeled = easeInOutSine(clamp01((t - SHED_DULL) / SHED_PEEL));
      const edge = top + (bottom - top) * peeled;
      peel.clear();
      if (peel.drawLog) peel.drawLog.length = 0;
      if (peeled < 1) {
        peel
          .rect(bounds.x - 4, edge, bounds.width + 8, bottom - edge + 4)
          .fill(0xffffff);
      }
      skin.visible = peeled < 1;
      // Wriggling out of it while it peels.
      const wriggling = peeled > 0 && peeled < 1 ? 1 : 0;
      this.body.rotation =
        rotation + Math.sin(t * Math.PI * 14) * 0.05 * wriggling;
      // Flakes off the peeling edge, drifting out and falling away.
      if (wriggling) {
        flakeDebt += dt;
        while (flakeDebt >= SHED_FLAKE_MS) {
          flakeDebt -= SHED_FLAKE_MS;
          const flake = new this.GraphicsCtor();
          const size = this.scale * (0.04 + Math.random() * 0.05);
          flake
            .poly([
              -size,
              -size * 0.5,
              size,
              -size * 0.3,
              size * 0.2,
              size * 0.7,
            ])
            .fill({ color: SHED_FLAKE_COLOR, alpha: 0.9 });
          const side = Math.random() < 0.5 ? -1 : 1;
          flake.position.set(
            this.getSpineX(edge) +
              side *
                (this.getHalfWidthAt(edge) || this.scale * 0.1) *
                (0.6 + Math.random() * 0.5),
            edge,
          );
          flake.rotation = Math.random() * Math.PI * 2;
          flakeLayer.addChild(flake);
          flakes.push({
            flake,
            age: 0,
            vx: side * this.scale * (0.15 + Math.random() * 0.3),
            vy: this.scale * (Math.random() * 0.2 - 0.05),
            spin: (Math.random() - 0.5) * 6,
          });
        }
      }
      flakes.forEach((piece) => {
        piece.age += dt;
        const k = piece.age / SHED_FLAKE_LIFE_MS;
        piece.flake.x += (piece.vx * dt) / 1000;
        piece.flake.y += (piece.vy * dt) / 1000;
        piece.flake.rotation += (piece.spin * dt) / 1000;
        piece.flake.alpha = Math.max(0, 1 - k);
      });
    });
    this.body.rotation = rotation;
    flakeLayer.removeFromParent();
    flakeLayer.destroy({ children: true });
    this.body.removeChild(skin, peel);
    skin.destroy({ children: true });
    peel.destroy();
    texture.destroy(true);
  }

  // Takes up camouflage (FEATURES.camouflage): its body blends over to the
  // colors of the ground it stands on (`terrain`), as it will on every
  // move from now on (see CamouflageScenario) - and it grows CAMO_GROW_DROP
  // more see-through: this once, never again. Resolves once it's blended in.
  async addCamouflage(app, terrain) {
    if (this.canCamouflage) return;
    this.features.push(FEATURES.camouflage);
    this.camoTerrain = null;
    this.camoLevel = 1 - CAMO_GROW_DROP;
    await this.camouflageTo(app, terrain);
  }

  // --- Burrowing (FEATURES.burrowing) ---

  // A burrower's see-through eye scales (see EYE_SHIELD): over each eye, a
  // pale, half-clear scale a little bigger than it, with a glint - dimming
  // and shrinking the eye. `growth` (0..1) fades them in.
  drawEyeShields(graphics, growth = 1) {
    if (growth <= 0) return;
    const { outline } = this;
    const { eyeY, eyeSize, eyeXs } = this.hasSharpSight
      ? this.getSharpEyeLayout()
      : this.getEyeLayout();
    const pale = mixColors(
      this.bodyGradient.colorStops[0].color,
      0xffffff,
      0.5,
    );
    for (const side of [-1, 1]) {
      const x = eyeXs[side];
      graphics
        .ellipse(x, eyeY, eyeSize * EYE_SHIELD, eyeSize * EYE_SHIELD * 1.15)
        .fill({ color: pale, alpha: EYE_SHIELD_ALPHA * growth })
        .stroke({
          width: outline.width * 0.4,
          color: outline.color,
          alpha: 0.7 * growth,
        });
      graphics
        .moveTo(x - eyeSize * 0.55, eyeY - eyeSize * 0.45)
        .quadraticCurveTo(
          x - eyeSize * 0.2,
          eyeY - eyeSize * 0.95,
          x + eyeSize * 0.35,
          eyeY - eyeSize * 0.75,
        )
        .stroke({
          width: outline.width * 0.45,
          color: 0xffffff,
          alpha: 0.8 * growth,
          cap: "round",
        });
    }
  }

  // Eye shields (see drawEyeShields) among `parts` (the lizard's own, or a
  // portrait's): over the eyes.
  buildEyeShields(view, parts, growth = 1) {
    const shields = new this.GraphicsCtor();
    this.drawEyeShields(shields, growth);
    view.addChildAt(shields, view.getChildIndex(parts.eyePupils) + 1);
    return shields;
  }

  // Eye shields on a portrait too (see createPortrait) - kept as
  // portraitEyeShields; drawn with the eyes' color stage (see
  // getDrawStages).
  addPortraitEyeShields(portrait, growth = 1) {
    const { view, parts } = portrait;
    parts.eyeShields = this.buildEyeShields(view, parts, growth);
    this.portraitEyeShields = parts.eyeShields;
  }

  // Its body outline redrawn as it is now (see getBodySides - a burrower's
  // tube, maybe part grown) - here and on its avatar - and whatever is
  // fitted to how wide it is (see getFlankX): wings, belly scales, a shell.
  redrawBody() {
    const { rightSide } = this.getBodySides();
    this.rightSide = rightSide;
    const outlines = [[this.contour, this.silhouette, this.bodyMask]];
    if (this.portrait) {
      const { parts } = this.portrait;
      outlines.push([parts.contour, parts.silhouette, parts.scales.mask]);
    }
    outlines.forEach((targets) => {
      targets.forEach((graphics) => {
        graphics.clear();
        graphics.drawLog.length = 0;
      });
      this.traceBody(targets);
    });
    if (this.wings) this.redrawWings();
    [
      [this.bellyScales, this.drawBellyScales],
      [this.shell, this.drawShell],
    ].forEach(([graphics, draw]) => {
      if (!graphics) return;
      graphics.clear();
      graphics.drawLog.length = 0;
      draw.call(this, graphics);
    });
    // Its pattern follows the body's new shape - and so do its ticks.
    if (this.venomPattern) this.redrawVenomPattern();
    if (this.tickLayer) this.redrawTicks();
  }

  // Takes up burrowing (FEATURES.burrowing): its body fills out into a
  // tube, neck and all (see TUBE_WIDTH), its eyes cloud over with their
  // shields - on its avatar too - and on legs, digging claws grow out of
  // its forefeet (see DIG_CLAW_REACH); then it tries it out, scratching a
  // moment at the ground (`dirtColor`) and kicking the pit back in.
  // Resolves once it's done.
  async addBurrowing(app, dirtColor) {
    if (this.canBurrow) return;
    this.features.push(FEATURES.burrowing);
    this.burrowLookGrowth = 0;
    this.eyeShields = this.buildEyeShields(this.parts, this, 0);
    if (this.portrait) this.addPortraitEyeShields(this.portrait, 0);
    const tubeFrom = this.tubeness;
    await tween(app, BURROWER_GROW_MS, (t) => {
      const growth = easeInOutSine(t);
      this.burrowLookGrowth = growth;
      // From the tube it has already, if it has one (an anaconda's).
      this.tubeness = tubeFrom + (1 - tubeFrom) * growth;
      this.redrawBody();
      [this.eyeShields, this.portraitEyeShields].forEach((graphics) => {
        if (!graphics) return;
        graphics.clear();
        graphics.drawLog.length = 0;
        this.drawEyeShields(graphics, growth);
      });
      if (this.legs) this.redrawLegs();
    });
    await this.stepToHole(app, true);
    await this.dig(app, DIG_TRY_MS, DIG_TRY_STROKES, dirtColor, {
      pit: DIG_PIT * 0.6,
    });
    await this.fillPit(app);
  }

  // The burrow's size and shape, picked afresh for each new pit (see
  // fillPit): as wide across as the lizard is thick - its body or its
  // head, whichever is wider - times BURROW_FIT, longer lizards' a little
  // bigger, and a little random (never over BURROW_HOLE_MAX); squashed
  // (`aspect`) and its rim wobbling (`wobble`, `seed` - see getRimPoint).
  getBurrowShape() {
    if (this.burrowShape) return this.burrowShape;
    const { scale } = this;
    const { leftSide, rightSide } = this.getBodySides();
    const body =
      Math.max(...rightSide.map((point, i) => point.x - leftSide[i].x)) /
      2 /
      scale;
    const head = (this.getHeadHalfWidth() / scale) * 0.8;
    const length = 0.85 + (0.3 * (this.bodyLength - 0.88)) / 0.24;
    const size =
      Math.max(body, head) * BURROW_FIT * length * (0.9 + Math.random() * 0.25);
    this.burrowShape = {
      radius: scale * Math.min(size, BURROW_HOLE_MAX),
      aspect: 0.75 + Math.random() * 0.2,
      wobble: 0.06 + Math.random() * 0.08,
      seed: Math.random() * 100,
    };
    return this.burrowShape;
  }

  // Where it digs: its tile's middle (the figure's origin) - or, digging
  // on down from under the sand (see digDown), under its snout
  // (burrowSpotY) - the hole's middle and its radius (see getBurrowShape).
  getBurrowSpot() {
    return {
      x: 0,
      y: this.burrowSpotY,
      radius: this.getBurrowShape().radius,
    };
  }

  // A point on the burrow's rim, `angle` round it, `size` (of its radius)
  // out from its middle - its wobbly, squashed outline (see
  // getBurrowShape) scaled. `stretch` widens it across.
  getRimPoint(angle, size, stretch = 1) {
    const { radius, aspect, wobble, seed } = this.getBurrowShape();
    const out =
      radius *
      size *
      (1 +
        wobble *
          (0.6 * Math.sin(3 * angle + seed) +
            0.4 * Math.sin(5 * angle + seed * 1.7)));
    return {
      x: Math.cos(angle) * out * stretch,
      y: this.burrowSpotY + Math.sin(angle) * out * aspect,
    };
  }

  // The rim (see getRimPoint), `size` of it, as a closed path on
  // `graphics`, shifted down by `shift`.
  traceRim(graphics, size, stretch = 1, shift = 0) {
    for (let i = 0; i < BURROW_RIM_POINTS; i += 1) {
      const point = this.getRimPoint(
        (i / BURROW_RIM_POINTS) * Math.PI * 2,
        size,
        stretch,
      );
      if (i === 0) graphics.moveTo(point.x, point.y + shift);
      else graphics.lineTo(point.x, point.y + shift);
    }
    return graphics.closePath();
  }

  // The ground it digs (see drawBurrowGround) under its body, the shade
  // down the hole over it (see drawBurrowShade) and the clumps of dirt it
  // throws (see drawDigDebris) over that - made on its first dig.
  // `color`: the dirt's.
  buildBurrowGround(color) {
    this.burrowSeed ??= Math.random() * 100;
    if (!this.burrowGround) {
      this.burrowGround = new this.GraphicsCtor();
      this.figure.addChildAt(this.burrowGround, 0);
      this.burrowShade = new this.GraphicsCtor();
      this.figure.addChild(this.burrowShade);
      this.dirtClumps = new this.GraphicsCtor();
      this.figure.addChild(this.dirtClumps);
      this.burrow = { pit: 0, open: 0, mound: 0, eyes: 0 };
    }
    this.burrow.color = color;
  }

  // The dug ground as this.burrow says (each 0..1), in the burrow's own
  // shape (see getRimPoint): the `pit` scraped out, darker than the dirt;
  // the burrow's black mouth `open` in it, the spoil heap - lumps of
  // dug-out dirt - piled round it (`mound`), and the lizard's `eyes`
  // glinting down there once it's in.
  drawBurrowGround() {
    const ground = this.burrowGround;
    ground.clear();
    ground.drawLog.length = 0;
    const { pit, open, mound, eyes, color } = this.burrow;
    const { sand = 0, ripple = 0 } = this.burrow;
    if (sand > 0 || ripple > 0) this.drawSandPit(ground, sand, ripple, color);
    if (pit <= 0) return;
    const { radius } = this.getBurrowSpot();
    const seed = this.burrowSeed;
    const dark = mixColors(color, HOLE_COLOR, 0.45);
    const edge = { width: this.outline.width * 0.5, color: dark };
    if (mound > 0) {
      for (let k = 0; k < BURROW_LUMPS; k += 1) {
        const angle =
          (k / BURROW_LUMPS) * Math.PI * 2 + (noise(seed, k) - 0.5) * 0.6;
        const at = this.getRimPoint(angle, pit * (1.08 + 0.3 * noise(k, seed)));
        ground
          .circle(
            at.x,
            at.y,
            radius * mound * (0.2 + 0.16 * noise(seed + k, 7)),
          )
          .fill({ color: mixColors(color, 0xffffff, 0.15 * noise(k, 3)) })
          .stroke(edge);
      }
    }
    this.traceRim(ground, pit)
      .fill({ color: dark })
      .stroke({ ...edge, color: mixColors(color, HOLE_COLOR, 0.7) });
    if (open > 0) {
      this.traceRim(
        ground,
        pit * open * BURROW_MOUTH,
        1,
        radius * pit * 0.06,
      ).fill({ color: HOLE_COLOR });
    }
    if (eyes > 0) {
      [-1, 1].forEach((side) =>
        ground
          .circle(
            side * radius * 0.17,
            this.burrowSpotY + radius * 0.1,
            radius * 0.07,
          )
          .fill({ color: this.eyeColor, alpha: eyes }),
      );
    }
  }

  // The pit a lizard sinks into, shimmying down (see shimmyIn), sized to
  // it: round all of it that's buried (see getBuryPath - its body, legs
  // folded in, its tail however it's curled) and its head, SAND_PIT_FIT
  // times that, a little random (1..1.15), never past its tile's edge -
  // an oval with a wobbly rim. Picked afresh for each burial (see
  // shimmyOut).
  getSandPitShape() {
    if (this.sandPitShape) return this.sandPitShape;
    // Round the middle of each drift of sand over it - the sand may spill
    // a little over the pit's lip - and the head's outline.
    const points = [
      ...this.getBuryPath().flatMap(({ x, y, r }) =>
        Array.from({ length: 8 }, (_, k) => ({
          x: x + Math.cos((k * Math.PI) / 4) * r * 0.5,
          y: y + Math.sin((k * Math.PI) / 4) * r * 0.5,
        })),
      ),
      ...this.getHeadPolygon(),
    ];
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
    // Across, centered on its body (a curled tail reaching out to one side
    // widens it both ways) - the lizard in the middle of its pit.
    const x = 0;
    const y = (top + bottom) / 2;
    const width = Math.max(right - x, x - left);
    const height = (bottom - top) / 2;
    // An oval as wide and as long as all that misses its corners - grown
    // till the furthest bit is in, and its rim's wobble on top.
    const furthest = Math.max(
      ...points.map((point) =>
        Math.hypot((point.x - x) / width, (point.y - y) / height),
      ),
    );
    const wobble = 0.05 + Math.random() * 0.06;
    const fit = Math.max(1, furthest) * (1 + wobble) * SAND_PIT_FIT;
    const random = () => 1 + Math.random() * 0.15;
    // Never past its own tile's edge (its apothem).
    const most = this.tileRadius * Math.cos(Math.PI / 6) * 0.9;
    this.sandPitShape = {
      x,
      y,
      rx: Math.min(width * fit * random(), most - Math.abs(x)),
      ry: Math.min(height * fit * random(), most - Math.abs(y)),
      wobble,
      seed: Math.random() * 100,
    };
    return this.sandPitShape;
  }

  // The sand pit's outline (see getSandPitShape), `size` of it, as a closed
  // path on `graphics`.
  traceSandPit(graphics, size) {
    const { x: middle, y, rx, ry, wobble, seed } = this.getSandPitShape();
    for (let i = 0; i < BURROW_RIM_POINTS; i += 1) {
      const angle = (i / BURROW_RIM_POINTS) * Math.PI * 2;
      const out =
        size *
        (1 +
          wobble *
            (0.6 * Math.sin(3 * angle + seed) +
              0.4 * Math.sin(5 * angle + seed * 1.3)));
      const x = middle + Math.cos(angle) * rx * out;
      const at = y + Math.sin(angle) * ry * out;
      if (i === 0) graphics.moveTo(x, at);
      else graphics.lineTo(x, at);
    }
    return graphics.closePath();
  }

  // A buried lizard's sand pit (see getSandPitShape), `sand` (0..1) sunk:
  // a pale lip of sand thrown up round it, then the hollow, darker the
  // deeper in (SAND_PIT_LAYERS layers, each a shade darker) - and, while
  // it's shimmying (`ripple`: 0..1 of the way, 0 when done), SHIMMY_RIPPLES
  // ripples running out over the ground from it, fading as they go.
  drawSandPit(ground, sand, ripple, color) {
    const rim = mixColors(color, HOLE_COLOR, 0.35);
    if (sand > 0) {
      this.traceSandPit(ground, 1 + 0.12 * sand).fill({
        color: mixColors(color, 0xffffff, 0.25),
        alpha: 0.7 * sand,
      });
      for (let i = 0; i < SAND_PIT_LAYERS; i += 1) {
        this.traceSandPit(ground, 1 - (0.7 * i) / SAND_PIT_LAYERS).fill({
          color: mixColors(color, HOLE_COLOR, 0.06 * (i + 1)),
          alpha: sand,
        });
      }
      this.traceSandPit(ground, 1).stroke({
        width: this.outline.width * 0.5,
        color: rim,
        alpha: 0.6 * sand,
      });
    }
    if (ripple <= 0 || ripple >= 1) return;
    for (let k = 0; k < SHIMMY_RIPPLES; k += 1) {
      const own = (ripple * SHIMMY_RIPPLES * 1.5 - k * 0.5) % 1;
      if (own <= 0) continue;
      this.traceSandPit(ground, 1 + own * 0.8).stroke({
        width: this.outline.width * 0.6,
        color: rim,
        alpha: 0.5 * (1 - own) * Math.sin(Math.PI * ripple),
      });
    }
  }

  // The dark down the hole, over the body going in or out (see
  // slideBurrow): BURROW_SHADE_RINGS rings of the mouth's shape, smaller
  // and smaller, laid on each other - darker the deeper in, so whatever
  // goes in fades into the dark bit by bit. `alpha` (0..1) fades it all.
  drawBurrowShade(alpha) {
    const shade = this.burrowShade;
    shade.clear();
    shade.drawLog.length = 0;
    if (alpha <= 0) return;
    const { radius } = this.getBurrowSpot();
    for (let i = 0; i < BURROW_SHADE_RINGS; i += 1) {
      const size = BURROW_MOUTH * (1 - (0.85 * i) / BURROW_SHADE_RINGS);
      this.traceRim(shade, size, 1.25, radius * 0.06).fill({
        color: HOLE_COLOR,
        alpha: 0.3 * alpha,
      });
    }
  }

  // Where and when dirt flies in a dig of `strokes` strokes (see dig): a
  // burst at the start of every rake - [{ at (0..1 of the dig), side,
  // from }] - off the raking forefoot, flung back past that flank; with no
  // legs, off the snout at the end of each swing of the head, out to that
  // side. Bursts while it's barely moving yet (see getDigStrength) are
  // left out.
  getDigBursts(strokes) {
    const { scale } = this;
    const tipY = this.getSnoutTipY();
    const bursts = [];
    for (let n = 0; n <= strokes; n += 1) {
      [-1, 1].forEach((side) => {
        // A right foreleg's stroke runs half a stroke behind the left's
        // (see getScratchPose); a swing to the right is the beat's peak.
        const lag = this.legs ? (side > 0 ? 0.5 : 0) : side > 0 ? 0.75 : 0.25;
        const at = (n + (this.legs ? DIG_RAKE_AT : 0) - lag) / strokes;
        if (at <= 0 || at >= 1 || this.getDigStrength(at) < 0.3) return;
        const from = this.legs
          ? this.limbs.find((limb) => limb.pair.front && limb.side === side)
              .rest.wrist
          : { x: side * scale * 0.05, y: tipY };
        bursts.push({ at, side, from: { x: from.x, y: from.y } });
      });
    }
    return bursts.sort((a, b) => a.at - b.at);
  }

  // How hard it's digging `t` (0..1) into a dig: bracing itself first
  // (the anticipation), full on, then easing off and settling at the end.
  getDigStrength(t) {
    if (t < DIG_BRACE) return easeInOutSine(t / DIG_BRACE);
    if (t > 1 - DIG_SETTLE) return easeInOutSine((1 - t) / DIG_SETTLE);
    return 1;
  }

  // The dirt `t` (0..1) into a dig `duration` ms long (see getDigBursts):
  // each burst a puff of dust swelling and fading where it starts, and
  // DIG_CLUMPS clumps and DIG_GRAINS grains flying out of it in arcs - up
  // and back down (seen from above: bigger the higher, their shadows
  // falling away from them, see getDebrisShadow), slowing as they go -
  // then lying where they landed a moment, fading. All of it shifted with
  // where it stands to dig (see getDigStance).
  drawDigDebris(t, duration, bursts, color) {
    const debris = this.dirtClumps;
    debris.clear();
    debris.drawLog.length = 0;
    const { scale } = this;
    const stance = this.digStance;
    const dark = mixColors(color, HOLE_COLOR, 0.5);
    const dust = mixColors(color, 0xffffff, 0.35);
    const flying = [];
    bursts.forEach((burst, b) => {
      const age = (t - burst.at) * duration;
      if (age < 0) return;
      const from = { x: burst.from.x, y: burst.from.y + stance };
      // The puff.
      const puff = age / DIG_PUFF_MS;
      if (puff < 1) {
        [0, 1].forEach((k) =>
          debris
            .circle(
              from.x + burst.side * scale * 0.06 * k,
              from.y + scale * 0.05 * k,
              scale * (0.05 + 0.2 * easeOutCubic(puff)) * (1 - 0.3 * k),
            )
            .fill({ color: dust, alpha: 0.4 * (1 - puff) }),
        );
      }
      for (let k = 0; k < DIG_CLUMPS + DIG_GRAINS; k += 1) {
        const big = k < DIG_CLUMPS;
        const far = noise(b * 7 + k, 1.7);
        const back = noise(b * 7 + k, 5.3);
        // Grains fly further and faster than clumps.
        const flight = DIG_FLIGHT_MS * (big ? 1 : 0.8) * (0.8 + 0.4 * back);
        const u = age / flight;
        const lying = (age - flight) / DIG_LIE_MS;
        if (u <= 0 || lying >= 1) continue;
        const reach = big ? 1 : 1.35;
        const to = this.legs
          ? {
              x: from.x + burst.side * scale * (0.12 + 0.35 * far) * reach,
              y: from.y + scale * (0.5 + 0.6 * back) * reach,
            }
          : {
              x: from.x + burst.side * scale * (0.35 + 0.45 * far) * reach,
              y: from.y + scale * (0.4 * back - 0.1) * reach,
            };
        const along = 1 - Math.pow(1 - Math.min(u, 1), 2);
        const height =
          u < 1 ? 4 * scale * DIG_TOSS * (0.6 + 0.6 * far) * u * (1 - u) : 0;
        flying.push({
          x: from.x + (to.x - from.x) * along,
          y: from.y + (to.y - from.y) * along,
          height,
          radius:
            scale * (big ? 0.035 + 0.025 * back : 0.016) * (1 + height / scale),
          alpha: lying > 0 ? 1 - lying : 1,
          big,
        });
      }
    });
    // Shadows first, under every clump.
    flying.forEach(({ x, y, height, radius, alpha }) => {
      if (height <= 0) return;
      const offset = this.getDebrisShadow(height);
      debris
        .circle(x + offset.x, y + offset.y, radius * 0.8)
        .fill({ color: HOLE_COLOR, alpha: 0.25 * alpha });
    });
    flying.forEach(({ x, y, radius, alpha, big }) => {
      debris.circle(x, y, radius).fill({ color, alpha });
      if (big) {
        debris.stroke({ width: this.outline.width * 0.4, color: dark, alpha });
      }
    });
  }

  // Where the shadow of something `height` up in the air falls, from right
  // under it: down and to the right on screen, as the flyer's (see
  // getShadowOffset) - turned into the lizard's own units.
  getDebrisShadow(height) {
    const rotation = this.figure.rotation;
    const x = height * 0.6;
    const y = height * 0.8;
    return {
      x: x * Math.cos(-rotation) - y * Math.sin(-rotation),
      y: x * Math.sin(-rotation) + y * Math.cos(-rotation),
    };
  }

  // A foreleg scratching at the ground (see dig), `phase` strokes in - the
  // two forelegs taking turns (the right half a stroke behind):
  // 1. the reach (anticipation) - the hand lifts and swings forward, out
  //    round an arc;
  // 2. the rake (DIG_RAKE_AT on) - fast, back past where it rests, in under
  //    the chest on an arc the other way;
  // 3. the follow-through - it eases back to rest.
  // `strength` (0..1, see getDigStrength) scales it all.
  getScratchPose(limb, phase, strength) {
    const { rest } = limb;
    const own = (phase + (limb.side > 0 ? 0.5 : 0)) % 1;
    let forward;
    let out;
    if (own < DIG_RAKE_AT) {
      const u = own / DIG_RAKE_AT;
      forward = easeInOutSine(u);
      out = Math.sin(Math.PI * u);
    } else if (own < DIG_RAKE_AT + 0.25) {
      const u = (own - DIG_RAKE_AT) / 0.25;
      forward = 1 - 1.5 * easeOutCubic(u);
      out = -0.5 * Math.sin(Math.PI * u);
    } else {
      const u = (own - DIG_RAKE_AT - 0.25) / (0.75 - DIG_RAKE_AT);
      forward = -0.5 * (1 - easeInOutSine(u));
      out = 0;
    }
    return this.getReachPose(limb, {
      x: rest.wrist.x + rest.outward.x * this.scale * 0.08 * out * strength,
      y:
        rest.wrist.y -
        this.scale * DIG_REACH * forward * strength +
        rest.outward.y * this.scale * 0.08 * out * strength,
    });
  }

  // A leg folded back along its flank `tuck` (0 at rest .. 1 folded) -
  // the way a sand-swimming skink presses its legs to its sides to slip
  // into the sand (see slideBurrow).
  getTuckPose(limb, tuck) {
    if (tuck <= 0) return limb.rest;
    const { rest } = limb;
    const folded = {
      x: rest.root.x + limb.side * this.scale * 0.06,
      y: rest.root.y + this.scale * 0.32,
    };
    const k = easeInOutSine(tuck);
    return this.getReachPose(limb, {
      x: rest.wrist.x + (folded.x - rest.wrist.x) * k,
      y: rest.wrist.y + (folded.y - rest.wrist.y) * k,
    });
  }

  // A leg with its wrist or ankle reaching for `target` (see
  // solveTwoBoneIK), its shoulder or hip where it rests - the pose drawLimb
  // draws, its colors carried along with it (see getStepMove).
  getReachPose(limb, target) {
    const { rest } = limb;
    const { joint, end } = solveTwoBoneIK(
      rest.root,
      target,
      limb.upper,
      limb.lower,
      limb.bendSign,
    );
    const move = this.getStepMove(rest, rest.root, end);
    return {
      root: rest.root,
      joint,
      wrist: end,
      handDir: rest.handDir,
      outward: rest.outward,
      move,
      paint: this.getStepPaint(move),
    };
  }

  // Digs at the ground (`color`) for `duration` ms, `strokes` times. It
  // braces first - drawn back a little, low - digs, and settles at the end
  // (see getDigStrength). On legs, the forefeet scratch in turn (see
  // getScratchPose), the body lurching toward each raking foot and
  // forward with it; without, the whole body wriggles side to side, snout
  // first, thrusting forward at each swing. Dirt flies at every rake or
  // swing (see drawDigDebris), and this.burrow goes over to `to` ({ pit,
  // open, mound } - any of them, see drawBurrowGround) a step at each -
  // the pit deepening stroke by stroke. Resolves once it's done, sitting
  // still again.
  async dig(app, duration, strokes, color, to) {
    this.isDigging = true;
    this.buildBurrowGround(color);
    const from = { ...this.burrow };
    const { scale } = this;
    const legMask = this.legs ? this.legs.children[1] : null;
    const bursts = this.getDigBursts(strokes);
    await tween(app, duration, (t) => {
      const strength = this.getDigStrength(t);
      // Braced: drawn back and squashed a little, low to the ground.
      const brace = t < DIG_BRACE ? Math.sin((Math.PI * t) / DIG_BRACE) : 0;
      let lunge = 0;
      if (this.legs) {
        [this.legShape, legMask].forEach((graphics) => {
          graphics.clear();
          graphics.drawLog.length = 0;
        });
        this.drawLimbs({ shape: this.legShape, mask: legMask }, (limb) =>
          limb.pair.front
            ? this.getScratchPose(limb, strokes * t, strength)
            : limb.rest,
        );
        // Toward the foot raking now, and forward with it.
        let rock = 0;
        [-1, 1].forEach((side) => {
          const own = (strokes * t + (side > 0 ? 0.5 : 0)) % 1;
          const rake = (own - DIG_RAKE_AT) / 0.25;
          if (rake > 0 && rake < 1) {
            const push = Math.sin(Math.PI * rake);
            rock += side * push;
            lunge += push;
          }
        });
        this.body.rotation = DIG_ROCK * rock * strength;
        this.body.position.set(
          0,
          this.digStance + scale * (0.04 * brace - 0.025 * lunge * strength),
        );
      } else {
        const swing = Math.sin(Math.PI * 2 * strokes * t);
        lunge = Math.abs(swing);
        this.body.rotation = DIG_WRIGGLE * swing * strength;
        this.body.position.set(
          scale * 0.04 * Math.sin(Math.PI * 2 * strokes * t - 0.6) * strength,
          this.digStance + scale * (0.04 * brace - 0.03 * lunge * strength),
        );
      }
      this.body.scale.set(1 - 0.04 * brace, 1 - 0.06 * brace);
      // The pit a step deeper at each burst.
      const dug = bursts.length
        ? bursts.reduce(
            (sum, { at }) => sum + easeOutCubic(clamp01((t - at) / 0.06)),
            0,
          ) / bursts.length
        : easeOutCubic(t);
      Object.entries(to).forEach(([key, value]) => {
        this.burrow[key] = from[key] + (value - from[key]) * dug;
      });
      this.drawBurrowGround();
      this.drawDigDebris(t, duration, bursts, color);
    });
    this.body.rotation = 0;
    this.body.scale.set(1);
    this.body.position.set(0, this.digStance);
    if (this.legs) this.redrawLegs();
    this.dirtClumps.clear();
    this.dirtClumps.drawLog.length = 0;
    this.isDigging = false;
  }

  // Digs for food: it backs off till its snout is over its tile's middle
  // (see stepToHole) and scrapes a shallow pit there (see dig) - what it
  // finds is up to BurrowScenario. The pit stays until it's filled in
  // (fillPit) or dug on into a burrow (digBurrow).
  async digForFood(app, color) {
    await this.stepToHole(app, true);
    await this.dig(app, DIG_MS, DIG_STROKES, color, { pit: DIG_PIT });
  }

  // How far back (down its own y) it stands to dig at its tile's middle:
  // its snout over the near half of the hole (see getBurrowSpot).
  getDigStance() {
    const tipY = this.getSnoutTipY();
    return -tipY + this.getBurrowSpot().radius * 0.3;
  }

  // Backs off to dig (`back` - see getDigStance) or steps up onto its
  // tile's middle again, swaying a little: digStance, the body's offset.
  async stepToHole(app, back) {
    const from = this.digStance;
    const to = back ? this.getDigStance() : 0;
    if (from === to) return;
    await tween(app, BURROW_STEP_MS, (t) => {
      this.digStance = from + (to - from) * easeInOutSine(t);
      this.body.position.set(0, this.digStance);
      this.body.rotation = DIG_ROCK * Math.sin(Math.PI * 4 * t);
    });
    this.body.rotation = 0;
  }

  // The pit dug (see dig) kicked back in: it fades away, the lizard
  // stepping back up onto its tile's middle meanwhile.
  async fillPit(app) {
    if (!this.burrowGround) return;
    const ground = this.burrowGround;
    await Promise.all([
      tween(app, PIT_FILL_MS, (t) => {
        ground.alpha = 1 - t;
      }),
      this.stepToHole(app, false),
    ]);
    Object.assign(this.burrow, { pit: 0, open: 0, mound: 0, eyes: 0 });
    this.drawBurrowGround();
    ground.alpha = 1;
    // A new pit next time - a new shape (see getBurrowShape).
    this.burrowShape = null;
  }

  // Goes to ground, as BURROW_STYLE says. Option A: digs a burrow in its
  // tile's middle and climbs into it - the pit (see digForFood) dug on,
  // deep, its black mouth opening, the spoil heaped round it - then it
  // goes in snout first (see climbIn). Option B: shimmies down into the
  // sand (see shimmyIn). Option C: B, then on down a burrow (see
  // sandBurrowIn). Resolves once it's down there.
  async digBurrow(app, color) {
    if (BURROW_STYLE === "shimmy") return this.shimmyIn(app, color);
    if (BURROW_STYLE === "shimmyHole") return this.sandBurrowIn(app, color);
    await this.stepToHole(app, true);
    await this.dig(app, BURROW_DIG_MS, BURROW_STROKES, color, {
      pit: 1,
      open: 1,
      mound: 1,
    });
    await this.climbIn(app);
  }

  // A mask of where the body still shows going down the burrow (see
  // slideBurrow): this side of the hole's middle - by there it's in the
  // dark (see drawBurrowShade) and gone. On the figure, in the same units
  // as the body.
  //
  // A plain mask, not an inverse one of the hole: under an inverse mask,
  // the masks inside the body (its scales' and its legs' scales') would
  // only let anything show over the hole.
  buildBurrowMask() {
    const far = this.tileRadius * 4;
    const mask = new this.GraphicsCtor()
      .rect(-far, this.burrowSpotY, far * 2, far)
      .fill({ color: 0xffffff, alpha: 0 });
    this.figure.addChild(mask);
    return mask;
  }

  // In it goes (`inBurrow`): its tail straightened, it worms its way
  // forward into the hole (see slideBurrow) - snout, head, body, tail
  // fading into the dark one after another. Then its eyes glint down
  // there. Resolves once it's in.
  //
  // From under the sand (see digDown), its tail stays as it lies - the sand
  // over it is heaped round it (`straighten` false) - and its head's
  // already in the dark down there (`shaded`).
  async climbIn(app, { straighten = true, shaded = false } = {}) {
    this.isDigging = true;
    if (straighten && this.hasTail && this.tailCurled) {
      await this.bendTail(app, 0, TAIL_STRAIGHTEN_MS);
    }
    await this.slideBurrow(app, BURROW_CLIMB_MS, (t) => crawlInto(t), {
      shaded,
    });
    this.body.visible = false;
    this.digStance = 0;
    this.inBurrow = true;
    await tween(app, BURROW_EYES_MS, (t) => {
      this.burrow.eyes = t;
      this.drawBurrowGround();
    });
    this.isDigging = false;
  }

  // Out of the burrow (see climbIn): its eyes gone from the dark, it comes
  // out snout first - turned round down there, so it crawls out of the
  // hole onto its tile's middle, facing away from where it went in, out of
  // the dark bit by bit - and kicks the hole in under it. Then it's turned
  // for good (figure.rotation, which crawlAlong sets off from) and curls
  // its tail up again. Resolves once it's out.
  async leaveBurrow(app) {
    if (!this.inBurrow) return;
    if (this.buriedIn === "shimmy") return this.shimmyOut(app);
    if (this.buriedIn === "shimmyHole") return this.sandBurrowOut(app);
    this.isDigging = true;
    this.inBurrow = false;
    await tween(app, BURROW_EYES_MS, (t) => {
      this.burrow.eyes = 1 - t;
      this.drawBurrowGround();
    });
    this.body.visible = true;
    await this.slideBurrow(app, BURROW_LEAVE_MS, (t) => 1 - crawlInto(t), {
      turned: true,
    });
    this.body.rotation = Math.PI;
    await this.fillPit(app);
    // The ground's empty now - the figure can turn under it.
    this.body.rotation = 0;
    this.figure.rotation = normalizeAngle(this.figure.rotation + Math.PI);
    // Its tail curling up again is part of coming out: it isn't out (and
    // can't set off anywhere - see crawlAlong) until that's done too.
    if (this.hasTail) {
      this.fitTail();
      await this.bendTail(app, 1, TAIL_CURL_MS);
    }
    this.isDigging = false;
  }

  // Resolves once it isn't digging any more - in or out of its burrow,
  // for food (see isDigging) - checked every frame.
  // Whether it's on screen - SceneCamera culls the lizards off it (Pixi
  // doesn't draw them). Parts redrawn every frame as they move - the tail
  // bending (see redrawTail), the walking legs, the swimming fin - aren't
  // redrawn while it's off screen, and catch up the moment it's back.
  setOnScreen(onScreen) {
    if (this.figure.renderable === onScreen) return;
    this.figure.renderable = onScreen;
    if (onScreen) this.catchUpRedraws();
  }

  // Draws whatever was left waiting while it was off screen (see
  // setOnScreen) - also before a picture is taken of it (its spine's
  // snapshot, its remains), drawn or not.
  catchUpRedraws() {
    if (!this.tailRedrawPending) return;
    const { renderable } = this.figure;
    this.figure.renderable = true;
    this.redrawTail();
    this.figure.renderable = renderable;
  }

  waitWhileDigging(app) {
    return getAnimator(app).until(() => !this.isDigging);
  }

  // Gone for good - dead, its remains a baked picture of it now (see
  // RemainsMarkers), its body off the field: its own drawing is destroyed
  // - every Graphics in it, their geometry, their draw logs, the snapshot
  // its spine bends (see BodySpine) and, if it died in the water, its
  // waterline (see buildWaterline) - so nothing of it is kept for good. Not mid-animation, though: only once it's done moving and
  // digging (DISPOSE_WAIT_MS at most) and DISPOSE_GRACE_MS more, for
  // whatever else is still easing out on it.
  async dispose(app) {
    if (this.isDisposed) return;
    this.isDisposed = true;
    const animator = getAnimator(app);
    await Promise.race([
      animator.until(() => !this.isMoving && !this.isDigging),
      animator.wait(DISPOSE_WAIT_MS),
    ]);
    await animator.wait(DISPOSE_GRACE_MS);
    if (this.figure.destroyed) return;
    const forgetLogs = (node) => {
      if (Array.isArray(node.drawLog)) node.drawLog = [];
      node.children?.forEach(forgetLogs);
    };
    forgetLogs(this.figure);
    const snapshot = this.spine.rope?.texture;
    const waterline = this.waterline?.texture;
    destroyTree(this.figure);
    snapshot?.destroy(true);
    waterline?.destroy(true);
  }

  // The body slid `depth(t)` (0 out .. 1 all the way in) down the burrow
  // over `duration` ms. Facing the hole, it sets off from where it dug
  // (digStance) and is all the way in once its tail's tip is past the
  // hole's middle; `turned` round (facing away from it, see leaveBurrow),
  // out is its tile's middle and all the way in is its snout past there.
  // As it goes:
  // - it fades into the dark down the hole (see drawBurrowShade) and is
  //   gone past the hole's middle (see buildBurrowMask);
  // - what's still out sways side to side round the hole's mouth, the way
  //   a snake's body follows its head down a hole (BURROW_WRIGGLE);
  // - on legs, each leg folds back along its flank as it nears the hole
  //   (see getTuckPose) - or unfolds as it comes out.
  //
  // `shaded`: the dark's already over it as it sets off - no fading in.
  async slideBurrow(
    app,
    duration,
    depth,
    { turned = false, shaded = false } = {},
  ) {
    const mask = this.buildBurrowMask();
    this.body.mask = mask;
    const { y: hole, radius } = this.getBurrowSpot();
    const tipY = this.getSnoutTipY();
    const rearmost =
      this.rearY +
      (this.tailShape ? this.getTailLength().visible : 0) +
      radius * 0.2;
    const out = turned ? 0 : this.digStance;
    const deep = turned ? hole + tipY - radius * 0.3 : hole - rearmost;
    const legMask = this.legs ? this.legs.children[1] : null;
    await tween(app, duration, (t) => {
      const offset = out + (deep - out) * depth(t);
      // Turned round the hole's middle: the body's own point that's there
      // right now.
      this.body.pivot.set(0, turned ? offset - hole : hole - offset);
      this.body.position.set(0, hole);
      this.body.rotation =
        (turned ? Math.PI : 0) +
        BURROW_WRIGGLE *
          Math.sin(Math.PI * 2 * BURROW_WAVES * t) *
          Math.sin(Math.PI * t);
      this.drawBurrowShade(
        Math.min(
          1,
          shaded ? 1 : t / BURROW_SHADE_FADE,
          (1 - t) / BURROW_SHADE_FADE,
        ),
      );
      if (this.legs) {
        [this.legShape, legMask].forEach((graphics) => {
          graphics.clear();
          graphics.drawLog.length = 0;
        });
        this.drawLimbs({ shape: this.legShape, mask: legMask }, (limb) => {
          // How far its shoulder or hip is from the hole's middle.
          const rootY =
            (turned ? offset - limb.rest.root.y : offset + limb.rest.root.y) -
            hole;
          return this.getTuckPose(limb, clamp01(1 - rootY / (radius * 1.6)));
        });
      }
    });
    this.drawBurrowShade(0);
    this.body.mask = null;
    mask.removeFromParent();
    this.body.pivot.set(0, 0);
    this.body.position.set(0, 0);
    this.body.rotation = 0;
    if (this.legs) this.redrawLegs();
  }

  // --- Option B: shimmying down into the sand (BURROW_STYLE "shimmy") ---

  // Where the sand piles over it as it goes down (see drawSandCover): from
  // its tail's tip, up the tail and the body's middle, to just short of its
  // neck - its head stays out. Each { x, y, r, above }: a spot, how big a
  // drift of sand covers it there, and how high up (if at all) the drift
  // may reach - the head's base.
  getBuryPath() {
    const { scale } = this;
    const path = [];
    if (this.tailShape) {
      const tail = this.getTailCenterline();
      for (let i = tail.length - 1; i >= 0; i -= 2) {
        const point = tail[i];
        path.push({
          x: point.x,
          y: point.y,
          r: point.halfWidth * 1.8 + scale * 0.05,
        });
      }
    }
    const { leftSide, rightSide } = this.getBodySides();
    const top = this.bodyTop + scale * 0.04;
    const headBase = this.bodyTop - this.neckLength;
    for (let i = leftSide.length - 1; i > 0; i -= 1) {
      for (const k of [0, 0.5]) {
        const left = leftSide[i];
        const right = rightSide[i];
        const nextLeft = leftSide[i - 1];
        const nextRight = rightSide[i - 1];
        const x0 = (left.x + right.x) / 2;
        const x1 = (nextLeft.x + nextRight.x) / 2;
        const half =
          ((right.x - left.x) * (1 - k) + (nextRight.x - nextLeft.x) * k) / 2;
        const y = left.y + (nextLeft.y - left.y) * k;
        if (y < top) continue;
        path.push({
          x: x0 + (x1 - x0) * k,
          y,
          // Wide enough to bury its folded legs too (see getTuckPose) -
          // but never up over its head (see drawSandCover).
          r: Math.max(half, scale * 0.08) * 1.55,
          above: headBase,
        });
      }
    }
    return path;
  }

  // The sand over it, `cover` (0..1) of the way from its tail's tip to its
  // neck (see getBuryPath): drifts of sand (`color`), each heaping up as
  // the cover reaches it - drawn in passes over all of them, so they read
  // as one mound: a soft, faint rim; the sand itself, thin enough to show
  // the body's shape through it (SAND_ALPHA); a light top to each (the
  // sun on it, up and to the left); and a sprinkle of grains.
  drawSandCover(graphics, cover, color) {
    if (cover <= 0) return;
    const path = this.getBuryPath();
    const seed = this.burrowSeed;
    const rim = mixColors(color, HOLE_COLOR, 0.25);
    const light = mixColors(color, 0xffffff, 0.3);
    const drifts = path
      .map((spot, i) => {
        const own = clamp01((cover - (i / path.length) * 0.85) / 0.15);
        const y = spot.y + (noise(seed + i, 3) - 0.5) * spot.r * 0.3;
        // Its rim (r * 1.1) too short of the head (see getBuryPath).
        const room = (y - (spot.above ?? -Infinity)) / 1.1;
        const r = Math.min(
          spot.r * (0.55 + 0.45 * own) * (0.9 + 0.25 * noise(seed, i)),
          Math.max(room, this.scale * 0.05),
        );
        return {
          x: spot.x + (noise(i, seed) - 0.5) * spot.r * 0.3,
          y,
          r,
          own,
          i,
        };
      })
      .filter(({ own }) => own > 0);
    drifts.forEach(({ x, y, r, own }) =>
      graphics.circle(x, y, r * 1.1).fill({ color: rim, alpha: 0.35 * own }),
    );
    drifts.forEach(({ x, y, r, own, i }) =>
      graphics.circle(x, y, r).fill({
        color: mixColors(color, 0xffffff, 0.1 * noise(i, 5.5)),
        alpha: SAND_ALPHA * own,
      }),
    );
    drifts.forEach(({ x, y, r, own }) =>
      graphics
        .circle(x - r * 0.25, y - r * 0.25, r * 0.5)
        .fill({ color: light, alpha: 0.3 * own }),
    );
    drifts.forEach(({ x, y, r, own, i }) =>
      [0, 1].forEach((k) =>
        graphics
          .circle(
            x + (noise(i, k + 7) - 0.5) * r * 1.2,
            y + (noise(k + 7, i) - 0.5) * r * 1.2,
            r * 0.06,
          )
          .fill({ color: rim, alpha: 0.5 * own }),
      ),
    );
  }

  // The sand over it (see drawSandCover), made on first use - over
  // everything on its body, so it shakes with it.
  buildSandCover() {
    if (!this.sandCover) {
      this.sandCover = new this.GraphicsCtor();
    }
    this.body.addChild(this.sandCover);
    return this.sandCover;
  }

  // Sand thrown up off its flanks while it shimmies (see drawDigDebris): a
  // burst each shake, side to side, somewhere along its body.
  getShimmyBursts() {
    const bursts = [];
    for (let k = 0; k < SHIMMY_SHAKES; k += 1) {
      const side = k % 2 ? 1 : -1;
      const y =
        this.bodyTop + (this.rearY - this.bodyTop) * noise(k, this.burrowSeed);
      bursts.push({
        at: 0.06 + (k / SHIMMY_SHAKES) * 0.82,
        side,
        from: { x: side * this.scale * this.tubeWidth, y },
      });
    }
    return bursts;
  }

  // A shimmy: `duration` ms of shaking side to side (SHIMMY_SHAKE radians,
  // SHIMMY_JITTER across, dying down at the ends), sand flying off its
  // flanks and ripples running out over the ground round it - and, by t
  // (0..1) into it: the sand over it `cover(t)` (see drawSandCover), the
  // pit round it `sand(t)` sunk (see drawSandPit) - the body sinking
  // with it, SAND_SINK smaller seen from above - its legs folded in
  // `tuck(t)` (see getTuckPose), paddling.
  async shimmy(app, duration, { cover, sand: mound, tuck }) {
    const { scale } = this;
    const { color } = this.burrow;
    const legMask = this.legs ? this.legs.children[1] : null;
    const bursts = this.getShimmyBursts();
    const sand = this.buildSandCover();
    await tween(app, duration, (t) => {
      const strength = this.getDigStrength(t);
      const beat = Math.sin(Math.PI * 2 * SHIMMY_SHAKES * t);
      this.body.rotation = SHIMMY_SHAKE * beat * strength;
      this.body.position.set(
        scale *
          SHIMMY_JITTER *
          Math.sin(Math.PI * 2 * SHIMMY_SHAKES * t + 1) *
          strength,
        0,
      );
      if (this.legs) {
        [this.legShape, legMask].forEach((graphics) => {
          graphics.clear();
          graphics.drawLog.length = 0;
        });
        const folded = tuck(t);
        this.drawLimbs({ shape: this.legShape, mask: legMask }, (limb) =>
          this.getTuckPose(
            limb,
            clamp01(folded * (0.85 + 0.15 * beat * limb.side)),
          ),
        );
      }
      this.burrow.ripple = t;
      this.burrow.sand = mound(t);
      this.body.scale.set(1 - SAND_SINK * this.burrow.sand);
      this.drawBurrowGround();
      sand.clear();
      sand.drawLog.length = 0;
      this.drawSandCover(sand, cover(t), color);
      this.drawDigDebris(t, duration, bursts, color);
    });
    this.body.rotation = 0;
    this.body.position.set(0, 0);
    this.burrow.ripple = 0;
    this.drawBurrowGround();
    this.dirtClumps.clear();
    this.dirtClumps.drawLog.length = 0;
  }

  // Option B of going to ground (see BURROW_STYLE): back on its tile's
  // middle, the pit kicked in, it shimmies down into the loose ground -
  // shaking side to side, legs folding in, sand flying - and the sand heaps
  // over it from its tail's tip to its neck; only its head stays out, the
  // way a horned lizard buries itself. Last, it sinks into a pit sized to
  // it (see drawSandPit). Resolves once it's buried (`inBurrow`).
  async shimmyIn(app, color) {
    this.isDigging = true;
    await this.fillPit(app);
    this.buildBurrowGround(color);
    this.buriedIn = "shimmy";
    await this.shimmy(app, SHIMMY_MS, {
      cover: (t) => easeInOutSine(clamp01((t - 0.1) / 0.85)),
      // The last step: it sinks, the pit opening round it.
      sand: (t) =>
        easeInOutSine(clamp01((t - SAND_PIT_FROM) / (1 - SAND_PIT_FROM))),
      tuck: (t) => clamp01(t * 1.3),
    });
    this.burrow.sand = 1;
    this.drawBurrowGround();
    this.inBurrow = true;
    this.isDigging = false;
  }

  // Out of the sand (see shimmyIn): it shakes it off, head first - the
  // sand sliding off it from its neck back to its tail's tip and flying -
  // legs unfolding - and it's up out of its pit, which it leaves behind to
  // fill in slowly (SAND_PIT_FILL_MS). Resolves once that's gone.
  //
  // `unfolded`: its legs are out already (see sandBurrowOut).
  async shimmyOut(app, { unfolded = false } = {}) {
    this.isDigging = true;
    this.inBurrow = false;
    await this.shimmy(app, EMERGE_MS, {
      cover: (t) => 1 - easeInOutSine(clamp01(t / 0.8)),
      // Up out of the pit - which stays, for now.
      sand: () => 1,
      tuck: (t) => (unfolded ? 0 : 1 - clamp01((t - 0.3) / 0.6)),
    });
    this.sandCover.clear();
    this.sandCover.drawLog.length = 0;
    this.sandCover.removeFromParent();
    this.body.scale.set(1);
    if (this.legs) this.redrawLegs();
    // The pit it leaves (and the burrow in it, if any - see digDown)
    // slowly fills back in - new ones next time.
    const ground = this.burrowGround;
    await tween(app, SAND_PIT_FILL_MS, (t) => {
      ground.alpha = 1 - easeInOutSine(t);
    });
    Object.assign(this.burrow, { sand: 0, pit: 0, open: 0, mound: 0 });
    this.drawBurrowGround();
    ground.alpha = 1;
    ground.rotation = 0;
    this.sandPitShape = null;
    this.burrowShape = null;
    this.burrowSpotY = 0;
    this.buriedIn = null;
    this.isDigging = false;
  }

  // --- Option C: shimmying down into the sand, then on down a burrow
  // (BURROW_STYLE "shimmyHole") ---

  // The way from one into the other (see sandBurrowIn): buried to its
  // neck in its pit (see shimmyIn), it digs on down with its snout - a few
  // short thrusts forward, sand spraying off its snout - and a burrow's
  // black mouth opens in the sand under its head (see getBurrowSpot), the
  // dark coming up over its snout (see drawBurrowShade) as it goes in.
  // Resolves with its head down there, ready to slide on in (see climbIn).
  async digDown(app) {
    const { scale } = this;
    const { color } = this.burrow;
    const tipY = this.getSnoutTipY();
    // A new burrow, under its head - smaller than one dug in the open
    // (DIG_DOWN_HOLE at most), its head near the tile's edge already.
    this.burrowShape = null;
    this.burrowSpotY = 0;
    const shape = this.getBurrowShape();
    shape.radius = Math.min(shape.radius, scale * DIG_DOWN_HOLE);
    this.burrowSpotY = tipY + shape.radius * DIG_DOWN_UNDER;
    const bursts = Array.from({ length: DIG_DOWN_THRUSTS * 2 }, (_, k) => ({
      at: 0.1 + (k / (DIG_DOWN_THRUSTS * 2)) * 0.75,
      side: k % 2 ? 1 : -1,
      from: { x: (k % 2 ? 1 : -1) * scale * 0.05, y: tipY },
    }));
    await tween(app, DIG_DOWN_MS, (t) => {
      const opened = easeInOutSine(t);
      // A thrust forward and back, DIG_DOWN_THRUSTS times, dying down.
      const thrust = Math.abs(Math.sin(Math.PI * DIG_DOWN_THRUSTS * t));
      this.body.position.set(0, -scale * 0.04 * thrust * (1 - t * 0.5));
      Object.assign(this.burrow, {
        pit: opened,
        open: opened,
        mound: opened * 0.5,
      });
      this.drawBurrowGround();
      this.drawBurrowShade(opened);
      this.drawDigDebris(t, DIG_DOWN_MS, bursts, color);
    });
    this.body.position.set(0, 0);
    this.dirtClumps.clear();
    this.dirtClumps.drawLog.length = 0;
  }

  // Option C of going to ground (see BURROW_STYLE): all of option B -
  // shimmying down into the sand till only its head is out, sinking into
  // its pit (see shimmyIn) - then it digs on down under its snout (see
  // digDown) and, as option A ends, slides on into the burrow, its sand
  // and all, fading into the dark, its eyes glinting down there after
  // (see climbIn). Resolves once it's down there.
  async sandBurrowIn(app, color) {
    await this.shimmyIn(app, color);
    this.isDigging = true;
    await this.digDown(app);
    await this.climbIn(app, { straighten: false, shaded: true });
    this.buriedIn = "shimmyHole";
  }

  // Out of it again (see sandBurrowIn), the other way round: its eyes gone
  // from the dark, it comes up the burrow snout first as option A does
  // (turned round down there - see slideBurrow), sand still on its back,
  // and once out it's turned for good - the ground it dug staying put -
  // and shakes the sand off as option B does (see shimmyOut), its pit and
  // burrow filling in after it. Resolves once it's out and they're gone.
  async sandBurrowOut(app) {
    this.isDigging = true;
    this.inBurrow = false;
    await tween(app, BURROW_EYES_MS, (t) => {
      this.burrow.eyes = 1 - t;
      this.drawBurrowGround();
    });
    this.body.visible = true;
    await this.slideBurrow(app, BURROW_LEAVE_MS, (t) => 1 - crawlInto(t), {
      turned: true,
    });
    // Turned round for good: the figure, and the ground back the other way
    // under it, so it stays where it was dug.
    this.figure.rotation = normalizeAngle(this.figure.rotation + Math.PI);
    this.burrowGround.rotation += Math.PI;
    await this.shimmyOut(app, { unfolded: true });
  }

  // A legless climber's gripping belly scales (see BELLY_SCALE_SPACING):
  // how far they've grown (see addClimbing) - fully, unless growing.
  buildBellyScales() {
    this.bellyGrowth ??= 1;
    this.bellyScales = new this.GraphicsCtor();
    this.drawBellyScales(this.bellyScales);
    return this.bellyScales;
  }

  // The belly scales onto `graphics`: down each flank from the neck to the
  // rear end (see getFlankX), a plate every BELLY_SCALE_SPACING - its sharp
  // edge sticking out from under the body and pointing back, toward the
  // tail. Pale, the belly's color; outline, then fill.
  drawBellyScales(graphics) {
    const { scale, outline } = this;
    const spacing = scale * BELLY_SCALE_SPACING;
    const reach = scale * BELLY_SCALE_REACH * this.bellyGrowth;
    const belly = mixColors(
      this.bodyGradient.colorStops[0].color,
      0xffffff,
      BELLY_SCALE_PALE,
    );
    // The spine's x at local y - see computeBodyProfile.
    const spineX = (y) => {
      const progress = clamp01((y / (scale * this.bodyLength) + 0.72) / 1.56);
      return Math.sin(progress * Math.PI) * this.bodyBend * scale;
    };
    const plates = [];
    for (
      let y = this.bodyTop + spacing;
      y < this.rearY - spacing;
      y += spacing
    ) {
      plates.push(y);
    }
    [-1, 1].forEach((side) => {
      // Tucked a little under the body - where it covers the plates' roots.
      const edge = (y) => spineX(y) + side * this.getFlankX(y) * 0.92;
      const plate = (target) => {
        plates.forEach((y) => {
          const next = y + spacing;
          target
            .moveTo(edge(y), y)
            .lineTo(edge(next) + side * reach, next)
            .lineTo(edge(next), next)
            .closePath();
        });
        return target;
      };
      plate(graphics).stroke({
        width: outline.width * 0.9,
        color: outline.color,
        join: "round",
      });
      plate(graphics).fill({ color: belly });
    });
  }

  // Takes up climbing (FEATURES.climbing - see there): on legs, its claws
  // grow long and hooked; without, its belly scales rise along its flanks.
  // Resolves once they're grown.
  addClimbing(app) {
    if (this.canClimb) return Promise.resolve();
    this.features.push(FEATURES.climbing);
    if (this.hasLegs) {
      this.hasClaws = true;
      this.clawGrowth = 0;
      return tween(app, CLIMB_GROW_MS, (t) => {
        this.clawGrowth = easeOutCubic(t);
        this.redrawLegs();
      });
    }
    this.bellyGrowth = 0;
    const bellyScales = this.buildBellyScales();
    // Under the body, like the wings - over them, if any.
    this.parts.addChildAt(bellyScales, this.wings ? 1 : 0);
    return tween(app, CLIMB_GROW_MS, (t) => {
      this.bellyGrowth = easeOutCubic(t);
      // Its skin darkening as they come up (see CLIMBER_SKIN_TINT).
      this.skinDarkness = easeInOutSine(t);
      this.applySkinTint();
      bellyScales.clear();
      bellyScales.drawLog.length = 0;
      this.drawBellyScales(bellyScales);
    });
  }

  // The skin's tint - darkened by skinDarkness (0..1) toward
  // CLIMBER_SKIN_TINT - on the body, its scales, the tail and the legs
  // (resting and walking), here and on the portrait (see createPortrait);
  // not the eyes, the belly scales or anything else drawn on it.
  applySkinTint() {
    const tint = mixColors(0xffffff, CLIMBER_SKIN_TINT, this.skinDarkness ?? 0);
    [
      this.silhouette,
      this.scales,
      this.tailShape,
      this.tailCover,
      this.tailScales,
      this.legShape,
      this.legScales,
      this.jawMuscles,
      this.portrait?.parts.jawMuscles,
      this.walkingLegShape,
      ...(this.walkingLegScales ?? []).map(({ scales }) => scales),
      this.portrait?.parts.silhouette,
      this.portrait?.parts.scales,
    ].forEach((part) => {
      if (part) part.tint = tint;
    });
  }

  // Takes up flying (FEATURES.fly - see there): wings grow out of its
  // flanks, open wide once - trying them - and fold back along its sides.
  // Only for a lizard on land, never a sea swimmer - see TokenScenario.
  // Resolves once they're folded.
  addFly(app) {
    if (this.canFly) return Promise.resolve();
    this.features.push(FEATURES.fly);
    this.wingGrowth = 0;
    const wings = this.buildWings();
    // Lowest of all - under the legs, which show over them.
    this.parts.addChildAt(wings, 0);
    return tween(app, WING_GROW_MS, (t) => {
      this.wingGrowth = easeOutCubic(clamp01(t / 0.6));
      this.wingSpread = Math.sin(Math.PI * t);
      wings.clear();
      wings.drawLog.length = 0;
      this.drawWings(wings, this.wingSpread);
    });
  }

  // A sea swimmer's sail along its back (see FIN_HEAD): its proportions
  // picked once (??=, like eyeSize) - how tall, how many rays - and the
  // side it leans to at rest. Drawn leaning that way; see drawFin.
  buildFin() {
    this.finProportions ??= {
      height: this.scale * (0.48 + Math.random() * 0.14),
      rays: 12 + Math.floor(Math.random() * 4),
    };
    this.finSide ??= Math.random() < 0.5 ? -1 : 1;
    // How far it has grown (see addSeaSwimming) - fully, unless growing.
    this.finGrowth ??= 1;
    const fin = new this.GraphicsCtor();
    this.drawRestingFin(fin, this.isSubmerged);
    return fin;
  }

  // The fin as it stands on the lizard at rest, leaning its own way - in
  // the water (cut by the waterline, see FIN_WATER_MIDDLE) or not. Redrawn
  // in place, its drawLog left holding just this drawing.
  drawRestingFin(graphics, inWater) {
    graphics.clear();
    graphics.drawLog.length = 0;
    this.drawFin(graphics, this.finSide * FIN_LEAN, undefined, inWater);
  }

  // Where the fin runs along the lizard: local y from `start` (on the head,
  // behind the eyes) to `end` (the rear end).
  getFinSpan() {
    const headBase = this.bodyTop - this.neckLength;
    return {
      start: this.headTop + (headBase - this.headTop) * FIN_HEAD,
      end: this.rearY,
    };
  }

  // Whether the fin is on its tail rather than its back: a sea swimmer with
  // a shell - the shell covers its back (see placeFin).
  get finOnTail() {
    return (
      this.hasFeature(FEATURES.seaSwimming) &&
      this.hasShell &&
      Boolean(this.tailShape)
    );
  }

  // Where the fin's rays stand (`bases`, finProportions.rays + 1 of them,
  // front to back, in the lizard's own units) and how tall it is at most:
  // along the spine (see getFinSpan), or - on a shelled sea swimmer - down
  // the tail as it lies now (see getTailCenterline), from where it comes
  // out from under the body almost to its tip, lower there.
  getFinRays() {
    const { scale, bodyLength, bodyBend } = this;
    const { height, rays } = this.finProportions;
    if (this.finOnTail) {
      const points = this.getTailCenterline();
      const { overlap } = this.getTailLength(this.tailGrowth);
      const end = points[points.length - 1].arc * 0.92;
      const bases = Array.from({ length: rays + 1 }, (_, i) => {
        const arc = overlap + ((end - overlap) * i) / rays;
        const j = Math.min(
          Math.max(
            1,
            points.findIndex((point) => point.arc >= arc),
          ),
          points.length - 1,
        );
        const a = points[j - 1];
        const b = points[j];
        const t = clamp01((arc - a.arc) / (b.arc - a.arc || 1));
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      });
      return { bases, height: height * 0.75 };
    }
    const { start, end } = this.getFinSpan();
    // The spine's x at local y - see computeBodyProfile; 0 ahead of the
    // trunk.
    const spineX = (y) => {
      const progress = Math.max(0, (y / (scale * bodyLength) + 0.72) / 1.56);
      return Math.sin(progress * Math.PI) * bodyBend * scale;
    };
    const bases = Array.from({ length: rays + 1 }, (_, i) => {
      const y = start + ((end - start) * i) / rays;
      return { x: spineX(y), y };
    });
    return { bases, height };
  }

  // Puts the fin where it goes and redraws it: on the back, or - on a
  // shelled sea swimmer (see finOnTail) - on the tail, the tail lifted out
  // of the parts the waterline masks (see setSubmerged) so it shows on the
  // water, fin and all, just under the rest of the body.
  placeFin() {
    if (!this.fin) return;
    if (this.finOnTail && this.tailNodes.tail.parent === this.parts) {
      const at = this.body.getChildIndex(this.parts);
      this.body.addChildAt(this.tailNodes.tailTop, at);
      this.body.addChildAt(this.tailNodes.tail, at);
    }
    this.drawRestingFin(this.fin, this.isSubmerged);
  }

  // The fin, onto `graphics`, leaning `lean` (-1..1, of its height - to the
  // lizard's left or right; 0 upright, a mere line from above), each point
  // put where `place(point)` says (as drawn by default - or, mid-swim, onto
  // the posed spine). Its rays stand on the spine (the midline the body
  // bends along - see computeBodyProfile; straight up the neck and head),
  // tallest mid-back, raking back; the skin between them pales the body's
  // lightest color, its free edge scalloped in toward the base between ray
  // tips. `inWater`, the waterline cuts it in an arc (see FIN_WATER_MIDDLE):
  // what's under it dim and blue, the hump above it outlined, with foam
  // along the cut.
  drawFin(graphics, lean, place = (point) => point, inWater = false) {
    const { scale, outline } = this;
    const { rays } = this.finProportions;
    const grown = this.finGrowth;
    const { bases, height } = this.getFinRays();
    // Ray i: its base (see getFinRays), its full height, how much of it is
    // under water - and the point `up` up it, leaning and raking back.
    const fin = bases.map((base, i) => {
      const u = i / rays;
      const tall =
        height *
        grown *
        Math.sin(Math.PI * u) *
        (1 - 0.25 * Math.abs(u - 0.45));
      const water = inWater
        ? height *
          grown *
          (FIN_WATER_MIDDLE + FIN_WATER_ENDS * (1 - Math.sin(Math.PI * u)))
        : 0;
      const at = (up) => ({
        x: base.x + lean * up,
        y: base.y + FIN_RAKE * up,
      });
      return {
        base,
        tip: at(tall),
        cut: at(Math.min(water, tall)),
        dry: tall > water,
      };
    });
    const p = (point) => {
      const placed = place(point);
      return [placed.x, placed.y];
    };
    // Scalloped in toward `inner` between two outer points.
    const dipBetween = (a, b, innerA, innerB) => ({
      x: (a.x + b.x) / 2 + ((innerA.x + innerB.x) / 2 - (a.x + b.x) / 2) * 0.18,
      y: (a.y + b.y) / 2 + ((innerA.y + innerB.y) / 2 - (a.y + b.y) / 2) * 0.18,
    });
    // Its skin's pale - violet, if it's venomous (see VENOM_FIN_COLOR).
    const skin = mixColors(
      mixColors(this.bodyGradient.colorStops[0].color, 0xffffff, 0.2),
      VENOM_FIN_COLOR,
      this.venomK,
    );

    // Under water: from the spine up to the waterline (all of it, at the
    // ends).
    if (inWater) {
      graphics.moveTo(...p(fin[0].base));
      fin.forEach(({ cut }) => graphics.lineTo(...p(cut)));
      for (let i = fin.length - 1; i >= 0; i -= 1) {
        graphics.lineTo(...p(fin[i].base));
      }
      graphics.closePath().fill({
        color: mixColors(skin, FIN_WATER_TINT, 0.6),
        alpha: FIN_WATER_ALPHA,
      });
    }

    // Above it: from the waterline (or the spine, out of the water) up to
    // the scalloped edge - just over the rays that stick out (and the one
    // either side, where it meets the water), not traced along the ends
    // the water covers whole.
    const firstDry = fin.findIndex(({ dry }) => dry);
    const lastDry =
      fin.length - 1 - [...fin].reverse().findIndex(({ dry }) => dry);
    const from = Math.max(firstDry - 1, 0);
    const to = Math.min(lastDry + 1, rays);
    const dryPart = (target) => {
      target.moveTo(...p(fin[from].cut));
      for (let i = from; i <= to; i += 1) {
        const { tip } = fin[i];
        if (i === from) {
          target.lineTo(...p(tip));
          continue;
        }
        const previous = fin[i - 1];
        const dip = dipBetween(previous.tip, tip, previous.cut, fin[i].cut);
        target.quadraticCurveTo(...p(dip), ...p(tip));
      }
      for (let i = to; i >= from; i -= 1) {
        target.lineTo(...p(fin[i].cut));
      }
      return target.closePath();
    };
    // All under water - nothing sticks out.
    if (firstDry === -1) return;
    dryPart(graphics).stroke({
      width: outline.width,
      color: outline.color,
      join: "round",
    });
    dryPart(graphics).fill({ color: skin, alpha: 0.9 });
    fin.forEach(({ base, tip, cut, dry }, i) => {
      if (i === 0 || i === rays) return;
      if (inWater) {
        graphics
          .moveTo(...p(base))
          .lineTo(...p(cut))
          .stroke({
            width: scale * 0.012,
            color: outline.color,
            alpha: 0.25,
            cap: "round",
          });
      }
      if (!dry) return;
      graphics
        .moveTo(...p(cut))
        .lineTo(...p(tip))
        .stroke({
          width: scale * 0.014,
          color: outline.color,
          alpha: 0.7,
          cap: "round",
        });
    });

    // Foam along the waterline, where the fin breaks the surface.
    if (inWater) {
      graphics.moveTo(...p(fin[from].cut));
      for (let i = from + 1; i <= to; i += 1) {
        graphics.lineTo(...p(fin[i].cut));
      }
      graphics.stroke({
        width: scale * 0.022,
        color: FIN_FOAM_COLOR,
        alpha: 0.85,
        cap: "round",
        join: "round",
      });
    }
  }

  // Takes up sea swimming (FEATURES.seaSwimming - see there): a lizard on
  // legs loses them first (see loseLegs), then a big fin rises along its
  // back, its rays growing up out of the spine - on `portrait` too (its
  // createPortrait() result, if any), where the fin's front shows behind
  // the head. Only for a lizard in the water - see TokenScenario. Resolves
  // once it's up.
  async addSeaSwimming(app, portrait = null) {
    if (this.hasFeature(FEATURES.seaSwimming)) return;
    await this.loseLegs(app);
    this.features.push(FEATURES.seaSwimming);
    // Its back is under its shell - the fin goes on the tail, grown first
    // if it hasn't one (see finOnTail).
    if (this.hasShell && !this.tailShape) await this.growTailOut(app);
    this.finGrowth = 0;
    this.fin = this.buildFin();
    this.body.addChild(this.fin);
    this.placeFin();
    const portraitFin = portrait ? this.addPortraitFin(portrait) : null;
    await tween(app, FIN_GROW_MS, (t) => {
      // Up quickly, overshooting a little and settling back.
      this.finGrowth = 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);
      this.drawRestingFin(this.fin, this.isSubmerged);
      if (portraitFin) this.drawRestingFin(portraitFin, false);
    });
  }

  // The fin on a portrait (see createPortrait) - out of the water, over the
  // body and under the eyes, as on the lizard. Returns it.
  addPortraitFin(portrait) {
    const fin = new this.GraphicsCtor();
    this.drawRestingFin(fin, false);
    const { view, parts } = portrait;
    view.addChildAt(fin, view.getChildIndex(parts.eyeWhites));
    this.portraitFin = fin;
    return fin;
  }

  // The legs drawn back into the body and gone (see addSeaSwimming) - the
  // feature too, so it's hungry for them no more. They shrink toward the
  // body's middle as they fade, then come off; taken off, not destroyed -
  // destroying a Graphics the renderer may still hold crashes it (see
  // addSharpSight). Resolves once they're gone.
  async loseLegs(app) {
    if (!this.hasLegs) return;
    this.features = this.features.filter(
      (feature) => feature !== FEATURES.legs,
    );
    const { legs } = this;
    const fromAlpha = legs.alpha;
    await tween(app, LEGS_LOSE_MS, (t) => {
      const left = 1 - easeInOutSine(t);
      legs.scale.set(0.4 + 0.6 * left);
      legs.alpha = fromAlpha * left;
    });
    legs.removeFromParent();
    this.walkingLegs?.removeFromParent();
    this.legs = null;
    this.legShape = null;
    this.legScales = null;
    this.legMarks = null;
    this.legDots = null;
    this.limbs = null;
    this.walkingLegs = null;
    this.walkingLegShape = null;
    this.walkingLegScales = null;
    this.gait = null;
  }

  // The tail, built from one midline (see getTailCenterline) in two parts:
  // - `tail`, under the body: tailShape, its outline and then its fill, the
  //   base hidden beneath the rear end;
  // - `tailTop`, over the body's contour: tailCover, the fill once more,
  //   from just inside the body on - so the contour's line across the rear
  //   end doesn't cut the tail off from the body - and tailScales on it,
  //   masked to tailMask (its always-committed alpha 0 twin, as bodyMask).
  // Its proportions are picked once per lizard (??=, like eyeSize); how it
  // lies is picked anew on every tile (see fitTail). Returns both
  // containers, { tail, tailTop }, for the caller to place.
  buildTail() {
    this.tailProportions ??= {
      // Its share of the whole lizard's length, unless it swims (see
      // getTailShare).
      share: TAIL_SHARE_MIN + Math.random() * (TAIL_SHARE_MAX - TAIL_SHARE_MIN),
      // How it tapers: >1 slims quickly behind the base (a whip, as on a
      // racerunner), <1 stays thick for longer (a gecko's).
      taper: 0.75 + Math.random() * 0.6,
      // The gentle S it lies in with nothing in the way: how far it turns
      // (radians, either way) and over how many half-waves.
      curl: (Math.random() < 0.5 ? -1 : 1) * (0.15 + Math.random() * 0.25),
      waves: 1 + Math.random(),
      banded: Math.random() < 0.4,
      // Shifts its scales' pattern (see drawTailScales) - no two alike.
      seed: Math.random() * 1000,
      // A legless swimmer's tail is its paddle (see getTailFin).
      paddle: this.canSwim && !this.hasLegs,
    };
    this.tailFill = this.createTailFill();

    const tail = new this.Container();
    this.tailShape = new this.GraphicsCtor();
    tail.addChild(this.tailShape);
    const tailTop = new this.Container();
    this.tailCover = new this.GraphicsCtor();
    this.tailMask = new this.GraphicsCtor();
    this.tailScales = new this.GraphicsCtor();
    this.tailScales.mask = this.tailMask;
    tailTop.addChild(this.tailCover, this.tailMask, this.tailScales);

    // How much of its length it has grown (see addTail), how far it's
    // wagging and how far a paddle's fin has opened (see addSwimming) -
    // grown, still and open, unless it's growing right now. Before
    // fitTail: it fits the tail as wide as these make it.
    this.tailGrowth = 1;
    this.tailWag = 0;
    this.finGrowth = 1;
    // How much of it is still there - all of it, unless it's been torn
    // off (see poseTail).
    this.tailKept = 1;
    // Curled the way it was, if it's drawn again (see build).
    this.fitTail(this.tailSide);
    // How far it's bent from lying naturally (0) to as it fits the tile (1)
    // - see bendTail.
    this.tailBend = 1;
    this.redrawTail();
    // Kept, so a sea swimmer's tail can be lifted above the water (see
    // placeFin).
    this.tailNodes = { tail, tailTop };
    return { tail, tailTop };
  }

  // The tail's own gradient, not the body's: the body's runs out into its
  // darkest color right at the rear end - about the outline's, so the tail
  // would read as one dark smudge. This one starts in the body's color
  // where the tail leaves it and only pales a little toward the tip, as
  // many lizards' tails do - radial, by how far from the base, so it's the
  // same however the tail lies - over the tail's length now.
  createTailFill() {
    const { visible } = this.getTailLength();
    const rearColor = this.getBodyColorAt({ x: 0, y: this.rearY });
    const base = { x: 0, y: this.rearY };
    return new this.FillGradient({
      type: "radial",
      center: base,
      innerRadius: 0,
      outerCenter: base,
      outerRadius: visible,
      colorStops: [
        { offset: 0, color: rearColor },
        { offset: 0.4, color: rearColor },
        {
          offset: 1,
          color: mixColors(
            rearColor,
            this.bodyGradient.colorStops[0].color,
            TAIL_TIP_PALING,
          ),
        },
      ],
      textureSpace: "global",
    });
  }

  // (Re)draws every part of the tail as it lies now (see tailBend), in
  // place - clear() and draw, as the eyes are (see addSharpSight) - with
  // each drawLog left holding just this drawing, so redrawing it every
  // frame (see bendTail) doesn't pile them up. Off screen it waits: drawn
  // once the lizard is back in view, or a picture is taken of it (see
  // setOnScreen, catchUpRedraws).
  redrawTail() {
    if (!this.figure.renderable) {
      this.tailRedrawPending = true;
      return;
    }
    this.tailRedrawPending = false;
    const { outline, tailShape, tailCover, tailMask, tailScales } = this;
    const points = this.getTailCenterline();
    const { overlap } = this.getTailLength();
    // From just inside the body - enough to cover the contour's line.
    const covered = points.slice(
      points.findIndex((point) => point.arc >= overlap - outline.width * 1.5),
    );
    [tailShape, tailCover, tailMask, tailScales].forEach((graphics) => {
      graphics.clear();
      graphics.drawLog.length = 0;
    });
    // Grown by the outline's whole width - as thick as the body's contour
    // looks (a stroke over the fill, see buildSilhouette).
    this.drawTailShape(tailShape, points, outline.width).fill({
      color: outline.color,
    });
    this.drawTailShape(tailShape, points, 0).fill({ fill: this.tailFill });
    this.drawTailShape(tailCover, covered, 0).fill({ fill: this.tailFill });
    this.drawTailShape(tailMask, covered, 0).fill({
      fill: this.tailFill,
      alpha: 0,
    });
    this.drawTailScales(tailScales, points, covered[0].arc);
    // A fin riding on it (see finOnTail) moves with it.
    if (this.finOnTail && this.fin?.visible) {
      this.drawRestingFin(this.fin, this.isSubmerged);
    }
  }

  // How much of the whole lizard, snout to tail tip, its tail is: a
  // swimmer with a tail of its own (the feature) has the longest a tail
  // can be; a paddle tail without one (a legless swimmer's) an ordinary
  // length (see PADDLE_SHARE); any other tail its own random share.
  getTailShare() {
    let share = this.tailProportions.share;
    if (this.canSwim && this.hasFeature(FEATURES.tail)) share = TAIL_SHARE_MAX;
    else if (this.tailProportions.paddle) share = PADDLE_SHARE;
    // Venom cuts it short (see VENOM_TAIL_SHARE).
    return share * (1 - (1 - VENOM_TAIL_SHARE) * this.venomK);
  }

  // How the tail tapers (see tailProportions): its own, or - venomous -
  // blunt: thick almost to its tip, then cut off (see VENOM_TAIL_TAPER).
  getTailTaper() {
    const { taper } = this.tailProportions;
    return taper + (VENOM_TAIL_TAPER - taper) * this.venomK;
  }

  // How long the tail is: `visible` - out from under the body, its share
  // (getTailShare) of the whole lizard, snout to tail tip, or
  // `growth` of that while it's growing (see addTail) - `overlap` - under
  // the body - and `step`, how far apart its midline's samples are (see
  // traceTail).
  getTailLength(growth = 1) {
    const { scale, headShape } = this;
    const snoutToRear =
      this.rearY - (this.headTop - scale * headShape.topDepth);
    const share = this.getTailShare();
    // Never quite nothing - its taper is spread over it (see
    // getTailHalfWidth).
    const visible =
      ((snoutToRear * share) / (1 - share)) * Math.max(growth, 0.01);
    const overlap = scale * TAIL_OVERLAP;
    return { visible, overlap, step: (overlap + visible) / TAIL_SAMPLES };
  }

  // The tail's half-width `arc` along it: its full TAIL_BASE_WIDTH until
  // it's out from under the body, then tapering to TAIL_TIP_WIDTH - over
  // the length it has grown to (`growth`, see addTail), so a growing one
  // always ends in a tip, and thinner all over the less it has grown.
  // A paddle tail's fin on top of that (see getTailFin).
  getTailHalfWidth(arc, growth = 1) {
    const { scale } = this;
    const { visible, overlap } = this.getTailLength(growth);
    const out = clamp01((arc - overlap) / visible);
    return (
      Math.max(
        scale * TAIL_TIP_WIDTH,
        scale *
          TAIL_BASE_WIDTH *
          this.getTailThickness(growth) *
          Math.pow(1 - out, this.getTailTaper()),
      ) + this.getTailFin(arc, growth)
    );
  }

  // How thick a tail `growth` of the way grown is, of its full thickness -
  // thinner while it's sprouting from nothing (see growTailOut); one only
  // growing longer (lengthenTail) stays as thick as it was.
  getTailThickness(growth) {
    if (!this.tailSprouting) return 1;
    return TAIL_GROW_START_WIDTH + (1 - TAIL_GROW_START_WIDTH) * growth;
  }

  // How far a paddle tail's fin reaches out past the tail itself, each
  // side, `arc` along it: nothing up to PADDLE_START, then out and back in
  // to the tip, a leaf broadest well past its middle - and nothing on a
  // tail that isn't a paddle. See getTailHalfWidth.
  getTailFin(arc, growth = 1) {
    if (!this.tailProportions.paddle) return 0;
    const { visible, overlap } = this.getTailLength(growth);
    const out = clamp01((arc - overlap) / visible);
    const fin = clamp01((out - PADDLE_START) / (1 - PADDLE_START));
    return (
      this.scale *
      PADDLE_WIDTH *
      this.finGrowth *
      this.getTailThickness(growth) *
      Math.pow(Math.sin(Math.PI * Math.pow(fin, 1.4)), 0.8)
    );
  }

  // Walks the tail's midline from TAIL_OVERLAP inside the body, straight
  // back (+y) at first, to the tip, turning by `curveAt(point, i)` over
  // each step i - 1/radius, positive toward the tail's right (clockwise on
  // screen). Returns its points: { x, y }, `angle` - the way it runs
  // there - the unit normal { nx, ny } to its right, the half-width, the
  // part of it that's a paddle's fin (see getTailFin) and `arc` - how far
  // along. A tail that's still growing (`growth` < 1, see
  // addTail) is traced just as far as it has grown, along the same way
  // the whole one goes: `i` is the step of the whole tail it's on. One torn
  // off (`kept` < 1, see poseTail) is traced only as far as its stump goes
  // - as thick there as the whole tail is, so it ends blunt.
  traceTail(curveAt, growth = 1, kept = 1) {
    const { overlap } = this.getTailLength(growth);
    const { step } = this.getTailLength(growth * kept);
    const wholeStep = this.getTailLength().step;
    let x = 0;
    let y = this.rearY - overlap;
    let angle = Math.PI / 2;
    const points = [];
    for (let i = 0; i <= TAIL_SAMPLES; i += 1) {
      const point = {
        x,
        y,
        angle,
        nx: -Math.sin(angle),
        ny: Math.cos(angle),
        halfWidth: this.getTailHalfWidth(i * step, growth),
        fin: this.getTailFin(i * step, growth),
        arc: i * step,
      };
      points.push(point);
      if (i === TAIL_SAMPLES) break;
      const wholeIndex = Math.min(
        TAIL_SAMPLES - 1,
        Math.floor((i * step) / wholeStep + 1e-9),
      );
      // Half the turn before the step, half after - a smoother curve.
      const turn = curveAt(point, wholeIndex) * step;
      angle += turn / 2;
      x += Math.cos(angle) * step;
      y += Math.sin(angle) * step;
      angle += turn / 2;
    }
    return points;
  }

  // How sharply the tail turns over each step along it (see traceTail)
  // lying naturally, with nothing in the way: straight under the body,
  // then its gentle S - `curl` radians over `waves` half-waves, from
  // nothing at the rear end, so it leaves the body straight.
  getNaturalTailCurve() {
    const { visible, overlap, step } = this.getTailLength();
    const { curl, waves } = this.tailProportions;
    return Array.from({ length: TAIL_SAMPLES }, (_, i) => {
      const out = (i * step - overlap) / visible;
      return out <= 0
        ? 0
        : ((curl * Math.PI * waves) / visible) *
            Math.sin(Math.PI * waves * out);
    });
  }

  // Works out how the tail lies on the tile the lizard is on, as it's
  // turned now (this.figure.rotation): naturally, if that keeps it on the
  // tile; if not, it curls round along inside the tile's edge instead,
  // toward `side` (1 - its right, clockwise; -1 - its left; at random
  // unless given). The tile is wider than the body, so going round its
  // edge also takes the tail round the body, never over it. Curling, every
  // step it turns toward a point TAIL_LOOKAHEAD further round that edge
  // (pure pursuit - the way a car is steered after a point on its road),
  // as tight as it may at most. Keeps it as tailFit - the turn for each
  // step (see traceTail) - and tailCurled, whether that's any different
  // from lying naturally.
  fitTail(side = Math.random() < 0.5 ? -1 : 1) {
    this.tailSide = side;
    const { scale, outline } = this;
    const apothem = this.tileRadius * Math.cos(Math.PI / 6);
    // The tile's edges, facing out - pointy-top, one every 60deg from +x
    // (see Hexagon) - turned into the lizard's own frame.
    const normalAngles = Array.from(
      { length: 6 },
      (_, k) => (k * Math.PI) / 3 - this.figure.rotation,
    );
    // How far from the tile's middle a tail `halfWidth` wide may go, in
    // the direction `angle`, keeping off its edge.
    const reach = (angle, halfWidth) =>
      (apothem - halfWidth - outline.width - scale * TAIL_EDGE_MARGIN) /
      Math.max(...normalAngles.map((normal) => Math.cos(angle - normal)));
    const natural = this.getNaturalTailCurve();
    const { overlap } = this.getTailLength();

    const fits = this.traceTail((_, i) => natural[i]).every(
      ({ x, y, halfWidth, arc }) =>
        arc < overlap || Math.hypot(x, y) <= reach(Math.atan2(y, x), halfWidth),
    );
    this.tailFit = natural;
    this.tailCurled = !fits;
    if (fits) return;

    const lookahead = scale * TAIL_LOOKAHEAD;
    this.tailFit = [];
    this.traceTail(({ x, y, angle, halfWidth, arc }, i) => {
      // Straight on under the body - it has to come out at the rear end.
      let curve = 0;
      if (arc >= overlap) {
        const distance = Math.max(Math.hypot(x, y), scale * 0.3);
        const targetAngle = Math.atan2(y, x) + (side * lookahead) / distance;
        const targetReach = reach(targetAngle, halfWidth);
        const dx = Math.cos(targetAngle) * targetReach - x;
        const dy = Math.sin(targetAngle) * targetReach - y;
        // Pure pursuit: the arc from here, heading as it does, through
        // the target - 2 sin(off) / distance, `off` being how far the
        // target is off its heading.
        const off = normalizeAngle(Math.atan2(dy, dx) - angle);
        const tightest =
          1 / (halfWidth * TAIL_MIN_TURN + scale * TAIL_MIN_RADIUS);
        curve = Math.max(
          -tightest,
          Math.min(tightest, (2 * Math.sin(off)) / (Math.hypot(dx, dy) || 1)),
        );
      }
      this.tailFit.push(curve);
      return curve;
    });
  }

  // The tail's midline as it lies now: `bend` of the way from lying
  // naturally (0) to as fitTail fits it to the tile (1) - the turn at each
  // step mixed between the two, so it bends from one into the other
  // smoothly, all along at once - as far as it has grown (tailGrowth),
  // swung aside by tailWag (radians, spread over the part out from under
  // the body) while growing.
  getTailCenterline(bend = this.tailBend) {
    const natural = this.getNaturalTailCurve();
    const fit = this.tailFit ?? natural;
    const { overlap, visible } = this.getTailLength(this.tailGrowth);
    const wag = this.tailWag / visible;
    return this.traceTail(
      ({ arc }, i) =>
        natural[i] + (fit[i] - natural[i]) * bend + (arc >= overlap ? wag : 0),
      this.tailGrowth,
      this.tailKept,
    );
  }

  // The body's color (see bodyGradient) at `point`, in the lizard's local
  // units - what the body gradient paints there.
  getBodyColorAt(point) {
    const { start, end, colorStops } = this.bodyGradient;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const offset = clamp01(
      ((point.x - start.x) * dx + (point.y - start.y) * dy) /
        (dx * dx + dy * dy),
    );
    const next = colorStops.findIndex((stop) => stop.offset >= offset);
    if (next <= 0) return colorStops[Math.max(next, 0)].color;
    const a = colorStops[next - 1];
    const b = colorStops[next];
    return mixColors(
      a.color,
      b.color,
      (offset - a.offset) / (b.offset - a.offset),
    );
  }

  // The tail's outline along `points` (see getTailCenterline), `grow`
  // wider all round, as one closed path: down its left side to a rounded
  // tip and back up its right one, smoothed through the midpoints like the
  // body's own outline (see buildSilhouette). Left to the caller to fill.
  drawTailShape(graphics, points, grow) {
    const side = (sign) =>
      points.map(({ x, y, nx, ny, halfWidth }) => ({
        x: x + nx * (halfWidth + grow) * sign,
        y: y + ny * (halfWidth + grow) * sign,
      }));
    const left = side(-1);
    const right = side(1).reverse();
    const tip = points[points.length - 1];
    const before = points[points.length - 2];
    // A round tip: the curve between the two sides bulges past the last
    // point, along the way the tail runs there.
    const tipLength = Math.hypot(tip.x - before.x, tip.y - before.y) || 1;
    const bulge = (tip.halfWidth + grow) * 2;
    const tipControl = {
      x: tip.x + ((tip.x - before.x) / tipLength) * bulge,
      y: tip.y + ((tip.y - before.y) / tipLength) * bulge,
    };

    const smoothThrough = (sidePoints) => {
      for (let i = 1; i < sidePoints.length - 1; i += 1) {
        const current = sidePoints[i];
        const next = sidePoints[i + 1];
        graphics.quadraticCurveTo(
          current.x,
          current.y,
          (current.x + next.x) / 2,
          (current.y + next.y) / 2,
        );
      }
      const last = sidePoints[sidePoints.length - 1];
      graphics.lineTo(last.x, last.y);
    };

    graphics.moveTo(left[0].x, left[0].y);
    smoothThrough(left);
    graphics.quadraticCurveTo(
      tipControl.x,
      tipControl.y,
      right[0].x,
      right[0].y,
    );
    smoothThrough(right);
    return graphics.closePath();
  }

  // What's on the tail, from `startArc` along it on (where tailCover
  // starts, see redrawTail): the body's own scales (see buildScales)
  // carried on along it, so body and tail read as one skin - but in rings
  // across it, as a lizard's tail scales sit (whorls), turned the way it
  // runs and shrinking as it thins (down to TAIL_SCALE_MIN). On a banded
  // tail, a dark band every few rings, as on many geckos and lacertids.
  // Steady from one redraw to the next (see noise) - it's redrawn every
  // frame while bending. Masked to tailMask, so the edges stay clean.
  drawTailScales(graphics, points, startArc) {
    const { scale, outline } = this;
    const { banded, seed } = this.tailProportions;
    const endArc = points[points.length - 1].arc;
    // The midline point, the way it runs and the half-width `arc` along.
    const atArc = (arc) => {
      const i = Math.min(
        Math.max(
          1,
          points.findIndex((point) => point.arc >= arc),
        ),
        points.length - 1,
      );
      const a = points[i - 1];
      const b = points[i];
      const t = clamp01((arc - a.arc) / (b.arc - a.arc || 1));
      const mix = (key) => a[key] + (b[key] - a[key]) * t;
      return {
        x: mix("x"),
        y: mix("y"),
        angle: mix("angle"),
        halfWidth: mix("halfWidth"),
        fin: mix("fin"),
      };
    };
    // Same as buildScales' ones, turned by `turn`.
    const addHexagon = (x, y, radius, turn, alpha) => {
      for (let side = 0; side < 6; side += 1) {
        const angle = turn + Math.PI / 6 + (side * Math.PI) / 3;
        const pointX = x + Math.cos(angle) * radius;
        const pointY = y + Math.sin(angle) * radius;
        if (side === 0) graphics.moveTo(pointX, pointY);
        else graphics.lineTo(pointX, pointY);
      }
      graphics
        .closePath()
        .fill({ color: outline.color, alpha })
        .stroke({ width: scale * 0.007, color: outline.color, alpha: 0.35 });
    };

    // Ring by ring; spaced as the body's rows are, closer as it thins.
    const rings = [];
    for (let arc = startArc; arc < endArc;) {
      const ring = atArc(arc);
      // Scales on the tail itself - a paddle's fin is bare skin.
      const core = ring.halfWidth - ring.fin;
      const size = Math.min(
        1,
        Math.max(TAIL_SCALE_MIN, core / (scale * TAIL_BASE_WIDTH)),
      );
      rings.push({ ...ring, core, size });
      arc += scale * 0.07 * size;
    }
    rings.forEach(({ x, y, angle, core, fin, size }, row) => {
      const nx = -Math.sin(angle);
      const ny = Math.cos(angle);
      const spacing = scale * 0.085 * size;
      const offset = row % 2 === 0 ? 0 : spacing * 0.5;
      const columns = Math.ceil(core / spacing) + 1;
      for (let column = -columns; column <= columns; column += 1) {
        const across = column * spacing + offset;
        // Up to the fin, not out over it (the mask trims the rest).
        if (fin > 0 && Math.abs(across) > core + spacing * 0.3) continue;
        addHexagon(
          x + nx * across,
          y + ny * across,
          scale * (0.038 + noise(seed + row, column) * 0.01) * size,
          // The body's hexagons are drawn for running straight back (+y).
          angle - Math.PI / 2,
          0.24 + noise(column, seed + row) * 0.16,
        );
      }
    });

    if (this.tailProportions.paddle) this.drawTailFin(graphics, atArc, endArc);

    // Bands across it: shadows, on a tail that's banded - on a venomous one,
    // wide bands of its bright color, ringing the black (see VENOM_COLORS).
    const venom = this.venomK > 0;
    // The rows the bright bands cover (see below), for the dots to keep off.
    const bandRows = new Set();
    if (banded || venom) {
      const span = venom ? 2 : 1;
      // A venomous tail's bands are spaced to its length - a short one still
      // gets a few.
      const first = venom ? 1 : 2;
      const step = venom
        ? Math.max(3, Math.min(5, Math.floor(rings.length / 3)))
        : 5;
      for (let row = first; row + span < rings.length; row += step) {
        for (let k = 0; k <= span; k += 1) bandRows.add(row + k);
        // Across the tail at a ring, out past its edges (the mask trims it).
        const edges = ({ x, y, angle, halfWidth }) => {
          const reach = halfWidth * 1.3;
          const nx = -Math.sin(angle) * reach;
          const ny = Math.cos(angle) * reach;
          return [x - nx, y - ny, x + nx, y + ny];
        };
        const [nearLeftX, nearLeftY, nearRightX, nearRightY] = edges(
          rings[row],
        );
        const [farLeftX, farLeftY, farRightX, farRightY] = edges(
          rings[row + span],
        );
        graphics
          .poly([
            nearLeftX,
            nearLeftY,
            nearRightX,
            nearRightY,
            farRightX,
            farRightY,
            farLeftX,
            farLeftY,
          ])
          .fill(
            venom
              ? { color: this.venomColor, alpha: 0.95 * this.venomK }
              : { color: outline.color, alpha: 0.4 },
          );
      }
    }

    // A venomous tail is dotted between its bands, as the rest of it is (see
    // drawVenomPattern): in some of the black rings, a dot at a random place
    // across - bigger near the body, smaller as it thins, as steady from one
    // redraw to the next as the scales are (see noise).
    if (venom) {
      rings.forEach(({ x, y, angle, core, size }, row) => {
        if (bandRows.has(row) || noise(row, seed + 7) > TAIL_DOT_ODDS) return;
        const across = (noise(seed + row, 11) * 2 - 1) * core * 0.75;
        const radius =
          scale *
          TAIL_DOT_SIZE *
          (0.7 + noise(row, seed + 13) * 0.8) *
          size *
          this.venomK;
        graphics
          .circle(
            x - Math.sin(angle) * across,
            y + Math.cos(angle) * across,
            radius,
          )
          .fill({ color: this.venomColor })
          .stroke({ width: scale * 0.005, color: 0x0a0a0c, alpha: 0.75 });
      });
    }
  }

  // A paddle tail's fin (see getTailFin), onto `graphics` (tailScales,
  // masked to the tail): each side a paler strip of bare skin out from the
  // tail itself, ribbed with rays sweeping back to its edge, as a fish's
  // fin is. `atArc(arc)` gives the midline there, as in drawTailScales.
  drawTailFin(graphics, atArc, endArc) {
    const { scale, outline } = this;
    const { visible, overlap } = this.getTailLength(this.tailGrowth);
    const from = overlap + visible * PADDLE_START;
    const skin = mixColors(
      this.getBodyColorAt({ x: 0, y: this.rearY }),
      0xffffff,
      0.45,
    );
    // The fin's inner and outer edges `arc` along, on `side`.
    const edgesAt = (arc, side) => {
      const { x, y, angle, halfWidth, fin } = atArc(arc);
      const nx = -Math.sin(angle) * side;
      const ny = Math.cos(angle) * side;
      const core = halfWidth - fin;
      return {
        inner: [x + nx * core, y + ny * core],
        outer: [
          x + nx * (halfWidth + scale * 0.01),
          y + ny * (halfWidth + scale * 0.01),
        ],
      };
    };
    const samples = 16;
    [-1, 1].forEach((side) => {
      const inner = [];
      const outer = [];
      for (let i = 0; i <= samples; i += 1) {
        const { inner: a, outer: b } = edgesAt(
          from + ((endArc - from) * i) / samples,
          side,
        );
        inner.push(...a);
        outer.unshift(...b);
      }
      graphics.poly([...inner, ...outer]).fill({ color: skin, alpha: 0.4 });
      // The rays: from the tail out to the fin's edge a little further
      // back, the way fin rays sweep.
      for (let ray = 1; ray <= PADDLE_RAYS; ray += 1) {
        const arc = from + ((endArc - from) * ray) / (PADDLE_RAYS + 1);
        const { inner: start } = edgesAt(arc, side);
        const { outer: end } = edgesAt(
          Math.min(arc + scale * 0.06, endArc),
          side,
        );
        graphics
          .moveTo(...start)
          .lineTo(...end)
          .stroke({
            width: scale * 0.009,
            color: outline.color,
            alpha: 0.45,
            cap: "round",
          });
      }
    });
  }

  // All four legs under the body. Proportions are picked once per pair, so
  // the left and right leg of a pair mirror each other, as on a real
  // lizard; hind legs are longer and heavier than the forelegs.
  buildLegs() {
    const { scale, outline } = this;
    const legs = new this.Container();
    const legShape = new this.GraphicsCtor();
    // A permanently-committed twin of legShape (alpha 0, so it never shows
    // up on its own) used only as legScales' mask. legShape itself is
    // animated/hidden by animateDrawStages - masking scales to a shape
    // that's still hidden/half-empty means nothing passes through until it
    // happens to catch up, then everything built so far pops in at once.
    // Same fix as bodyMask, for the same reason.
    const legMask = new this.GraphicsCtor();

    // Getting legs sometimes gets just the arms (ARMS_ONLY_ODDS) - decided
    // once for the lizard, whenever its legs are (re)built.
    this.armsOnly ??= Math.random() < ARMS_ONLY_ODDS;
    // Their proportions picked once too - legs drawn again (see build) are
    // the same legs.
    this.legPairs ??= [
      { front: true, length: 0.9 + Math.random() * 0.2 },
      { front: false, length: (0.9 + Math.random() * 0.2) * 1.15 },
    ]
      .filter(({ front }) => front || !this.armsOnly)
      .map((pair) => ({
        ...pair,
        // How far forward (forelegs) or back (hind legs) the hand or foot
        // turns, on top of pointing outward.
        turn: 0.55 + Math.random() * 0.35,
        toeLength: 0.9 + Math.random() * 0.25,
      }));
    const pairs = this.legPairs;
    // Every leg's resting pose, kept for walking (see crawlAlong), with
    // the diagonal pair it steps in: a foreleg together with the hind leg
    // on the other side, the way a lizard trots.
    this.limbs = pairs.flatMap((pair) =>
      [-1, 1].map((side) => {
        const rest = this.getLimbRest(side, pair);
        const { root, joint, wrist } = rest;
        return {
          side,
          pair,
          rest,
          group: side < 0 === pair.front ? 0 : 1,
          // For bending the leg to reach a foot planted anywhere (see
          // solveTwoBoneIK): its two bones, and which way the elbow/knee
          // bends - the way it does at rest.
          upper: Math.hypot(joint.x - root.x, joint.y - root.y),
          lower: Math.hypot(wrist.x - joint.x, wrist.y - joint.y),
          bendSign: Math.sign(
            (wrist.x - root.x) * (joint.y - root.y) -
              (wrist.y - root.y) * (joint.x - root.x),
          ),
        };
      }),
    );
    this.drawLimbs({ shape: legShape, mask: legMask }, (limb) => limb.rest);

    const legScales = this.buildScales(-scale * 0.6, scale * 0.65, 0, {
      color: outline.color,
      width: scale * 0.012,
    });
    legScales.mask = legMask;
    legs.addChild(legShape, legMask, legScales);
    // A venomous lizard's legs are dotted like the rest of it (see
    // drawLegMarks) - children[3], masked to the legs like the scales.
    if (this.isVenomous) {
      const legMarks = new this.GraphicsCtor();
      legMarks.mask = legMask;
      this.drawLegMarks(legMarks);
      legs.addChild(legMarks);
    }
    return legs;
  }

  // The venom dots on the resting legs, onto `graphics`, `growth` (0..1)
  // come up (see drawVenomPattern): a few down each arm and leg - upper,
  // lower, and out along the hand or foot - the same dots every time (see
  // getLegDots), at the legs' resting pose: the walking legs carry them along
  // (see drawWalkingLegs). Clipped to the legs by their mask, so the ones at
  // the edge needn't be careful.
  drawLegMarks(graphics, growth = 1) {
    if (growth <= 0 || !this.venomColor) return;
    const { scale } = this;
    const bright = this.venomColor;
    const outline = { width: scale * 0.006, color: 0x0a0a0c, alpha: 0.75 };
    const dots = this.getLegDots();
    this.limbs.forEach(({ rest }, index) => {
      const { root, joint, wrist, handDir } = rest;
      const normal = (from, to) => {
        const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
        return { x: -(to.y - from.y) / length, y: (to.x - from.x) / length };
      };
      // A point `t` of the way along each part, `side` (-1..1) of its
      // half-width off its middle line (half-widths as drawLimb's, halved).
      const places = [
        { from: root, to: joint, half: [0.035, 0.024] },
        { from: joint, to: wrist, half: [0.024, 0.015] },
        {
          from: wrist,
          to: {
            x: wrist.x + handDir.x * scale * LEG_HAND_REACH,
            y: wrist.y + handDir.y * scale * LEG_HAND_REACH,
          },
          half: [0.016, 0.01],
        },
      ];
      dots[index].forEach(({ part, t, side, r, order }) => {
        const { from, to, half } = places[part];
        const own = easeOutBack(clamp01((growth - order * 0.5) / 0.5));
        if (own <= 0) return;
        const n = normal(from, to);
        const width = scale * (half[0] + (half[1] - half[0]) * t);
        const x = from.x + (to.x - from.x) * t + n.x * side * width * 0.6;
        const y = from.y + (to.y - from.y) * t + n.y * side * width * 0.6;
        graphics
          .circle(x, y, scale * r * own)
          .fill({ color: bright })
          .stroke(outline);
      });
    });
  }

  // The leg dots' places, worked out once: for each leg a few for every
  // part of it (LEG_DOTS) - { part (0 upper, 1 lower, 2 hand), t, side, r,
  // order (0..1, when it comes up) }.
  getLegDots() {
    if (this.legDots) return this.legDots;
    this.legDots = this.limbs.map(() => {
      const dots = [];
      LEG_DOTS.forEach((count, part) => {
        for (let i = 0; i < count; i += 1) {
          dots.push({
            part,
            t: (i + 0.2 + Math.random() * 0.6) / count,
            side: (Math.random() * 2 - 1) * 0.9,
            r: LEG_DOT_SIZES[part] * (0.75 + Math.random() * 0.5),
            order: 0,
          });
        }
      });
      dots.forEach((dot, i) => {
        dot.order = i / dots.length;
      });
      return dots;
    });
    return this.legDots;
  }

  // The leg dots drawn anew, `growth` come up, on the resting legs - see
  // addVenom.
  redrawLegMarks(growth = this.venomGrowth) {
    if (!this.legMarks) return;
    this.legMarks.clear();
    this.legMarks.drawLog.length = 0;
    this.drawLegMarks(this.legMarks, growth);
  }

  // All four legs into `targets` ({ shape, mask }, as in drawLimb), each
  // in the pose `poseOf(limb)` gives it (see this.limbs) - outlines of all
  // four first, then all their fills, so the fills cover every seam where
  // arm, palm and toes overlap, and also where one leg's outline would
  // cross another's, leaving one clean outer outline.
  drawLimbs(targets, poseOf) {
    for (const pass of ["outline", "fill"]) {
      this.limbs.forEach((limb, index) => {
        this.drawLimb(
          targets,
          { ...poseOf(limb, index), pair: limb.pair, side: limb.side },
          pass,
        );
      });
    }
  }

  // One leg in a lizard's sprawled stance, seen from above (side: -1 left,
  // 1 right; pair from buildLegs), resting - as built in buildLegs. A
  // foreleg's upper arm goes out and a little back to the elbow, the
  // forearm forward again to the wrist, and the hand points forward and
  // out; a hind leg mirrors that - the thigh goes out and a little forward
  // to the knee, the shin back to the ankle, the foot points back and out.
  // Returns the pose drawLimb draws: { root, joint, wrist } (the shoulder or
  // hip, the elbow or knee, the wrist or ankle), handDir (which way the
  // hand/foot points, unit length) and outward (away from the body's
  // midline, unit length).
  getLimbRest(side, pair) {
    const { scale } = this;
    const { front, length, turn } = pair;
    const forward = front ? -1 : 1; // the direction (in y) the leg bends back to
    const rootY = front ? -scale * 0.22 : scale * HIP_Y;
    const handLength = Math.hypot(side, forward * turn);
    return {
      root: { x: side * scale * 0.12, y: rootY },
      joint: {
        x: side * scale * (front ? 0.34 : 0.38) * length,
        y: rootY - forward * scale * (front ? 0.07 : 0.1) * length,
      },
      wrist: {
        x: side * scale * (front ? 0.5 : 0.56) * length,
        y: rootY + forward * scale * (front ? 0.1 : 0.1) * length,
      },
      // Out, turned forward for a hand, back for a foot.
      handDir: { x: side / handLength, y: (-forward * turn) / handLength },
      outward: { x: side, y: 0 },
    };
  }

  // Which of a foot's five toes (inner to outer) are digging ones, the rest
  // climbing - for a lizard that climbs and burrows both (see drawLimb), on
  // every foot, hind ones too: a random number of each foot's toes, 1 to 4 of
  // 5, picked at random, once. `side` is -1 for the left, 1 for the right;
  // `front` for a hand, not a hind foot.
  getMixedToes(side, front) {
    this.mixedToes ??= {};
    const key = `${front ? "front" : "hind"}${side}`;
    if (!this.mixedToes[key]) {
      const order = [0, 1, 2, 3, 4].sort(() => Math.random() - 0.5);
      const diggers = new Set(
        order.slice(0, 1 + Math.floor(Math.random() * 4)),
      );
      this.mixedToes[key] = [0, 1, 2, 3, 4].map((i) => diggers.has(i));
    }
    return this.mixedToes[key];
  }

  // Draws one leg in `pose` (see getLimbRest - the resting one, or any
  // other with the same parts, e.g. mid-step) into `targets`: `shape`, and
  // `mask` if there is one. The fills are the body gradient, laid the way
  // `pose.paint` says if it has one (a fill style, see getStepPose) - as
  // drawn at rest otherwise. Each part (arm, palm, toes) is drawn in two
  // passes - "outline" (dark, a little wider than the part) and "fill" (the
  // body gradient on top) - see drawLimbs. Fills also go onto the mask
  // (alpha 0) so the scales' mask is valid from frame one regardless of
  // the shape's own reveal progress.
  drawLimb(targets, pose, pass) {
    const { scale, outline } = this;
    const { root, joint, wrist, handDir, outward, pair } = pose;
    const paint = pose.paint ?? { fill: this.bodyFill };
    const { front } = pair;
    const legShape = targets.shape;
    // Each target with the alpha its fills go in.
    const fillTargets = [
      [legShape, 1],
      ...(targets.mask ? [[targets.mask, 0]] : []),
    ];
    const rootWidth = scale * (front ? 0.07 : 0.085);
    const jointWidth = scale * (front ? 0.048 : 0.056);
    const wristWidth = scale * (front ? 0.03 : 0.034);
    const palmRadius = scale * (front ? 0.04 : 0.046);

    const normalize = (v) => {
      const len = Math.hypot(v.x, v.y) || 1;
      return { x: v.x / len, y: v.y / len };
    };
    const perpOf = (dir) => ({ x: -dir.y, y: dir.x });
    const along = (point, dir, distance) => ({
      x: point.x + dir.x * distance,
      y: point.y + dir.y * distance,
    });
    const lerp = (a, b, t) => ({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });

    // The arm as a ribbon tapering from the shoulder/hip to the wrist, its
    // sides offset perpendicular to each segment - with the elbow/knee
    // corner rounded off rather than cut sharp, and the outer side of the
    // joint bulging a little, like the joint showing under the skin.
    const upperDir = normalize({ x: joint.x - root.x, y: joint.y - root.y });
    const lowerDir = normalize({ x: wrist.x - joint.x, y: wrist.y - joint.y });
    const jointDir = normalize({
      x: upperDir.x + lowerDir.x,
      y: upperDir.y + lowerDir.y,
    });
    const ribbonSide = (sign) => {
      // The joint's outer side is the one the bend points away from.
      const bend = upperDir.x * lowerDir.y - upperDir.y * lowerDir.x;
      const isOuter = Math.sign(bend) !== sign;
      const offset = (point, dir, width) =>
        along(point, perpOf(dir), width * sign);
      return {
        root: offset(root, upperDir, rootWidth),
        beforeJoint: offset(lerp(root, joint, 0.7), upperDir, jointWidth),
        joint: offset(joint, jointDir, jointWidth * (isOuter ? 1.2 : 0.9)),
        afterJoint: offset(lerp(joint, wrist, 0.3), lowerDir, jointWidth),
        wrist: offset(wrist, lowerDir, wristWidth),
      };
    };
    const left = ribbonSide(1);
    const right = ribbonSide(-1);
    const armPath = (target) =>
      target
        .moveTo(left.root.x, left.root.y)
        .lineTo(left.beforeJoint.x, left.beforeJoint.y)
        .quadraticCurveTo(
          left.joint.x,
          left.joint.y,
          left.afterJoint.x,
          left.afterJoint.y,
        )
        .lineTo(left.wrist.x, left.wrist.y)
        .lineTo(right.wrist.x, right.wrist.y)
        .lineTo(right.afterJoint.x, right.afterJoint.y)
        .quadraticCurveTo(
          right.joint.x,
          right.joint.y,
          right.beforeJoint.x,
          right.beforeJoint.y,
        )
        .lineTo(right.root.x, right.root.y)
        .closePath();

    // The hand/foot's "lateral" side - the one away from the body's
    // midline, where the outer toes go.
    const palmCenter = along(wrist, handDir, palmRadius * 0.6);
    let lateral = perpOf(handDir);
    if (lateral.x * outward.x + lateral.y * outward.y < 0) {
      lateral = { x: -lateral.x, y: -lateral.y };
    }

    const outlineWidth = outline.width * 0.6;
    if (pass === "outline") {
      armPath(legShape).stroke({
        width: outlineWidth * 2,
        color: outline.color,
        join: "round",
      });
      legShape
        .circle(palmCenter.x, palmCenter.y, palmRadius)
        .stroke({ width: outlineWidth * 2, color: outline.color });
    } else {
      fillTargets.forEach(([target, alpha]) => {
        armPath(target).fill({ ...paint, alpha });
        target
          .circle(palmCenter.x, palmCenter.y, palmRadius)
          .fill({ ...paint, alpha });
      });
    }

    // Five toes fanned out over a wide arc, from the innermost (I) to the
    // outermost (V), of unequal length the way a lizard's are: the middle
    // ones longest - on a hind foot the 4th longest of all - and the 1st
    // short, like a thumb. A hind foot's 5th toe splays out further, set
    // apart from the rest.
    const toeLengths = front
      ? [0.5, 0.78, 0.95, 1, 0.72]
      : [0.45, 0.72, 0.92, 1.18, 0.7];
    // A webbed swimmer's are paddles, longer and fanned wider - growing so as its
    // webs spread (see addSwimming).
    const webbed = this.webbedFeet ? (this.webGrowth ?? 1) : 0;
    const spread = (front ? 2.4 : 2.3) + WEB_SPREAD * webbed;
    const toeBase =
      scale *
      (front ? 0.11 : 0.12) *
      pair.toeLength *
      (1 + WEB_TOE_GROWTH * webbed);
    // A foot that climbs and digs both: each toe is one or the other (see
    // getMixedToes).
    const mixed = this.hasClaws && this.canBurrow;
    const mixedToes = mixed ? this.getMixedToes(pose.side, front) : null;
    const toes = toeLengths.map((toeLength, i) => {
      let angle = -spread / 2 + (spread * i) / (toeLengths.length - 1);
      if (!front && i === toeLengths.length - 1) angle += 0.25;
      const dir = normalize({
        x: handDir.x * Math.cos(angle) + lateral.x * Math.sin(angle),
        y: handDir.y * Math.cos(angle) + lateral.y * Math.sin(angle),
      });
      return {
        origin: palmCenter,
        dir,
        // Each toe curls a little back toward the middle of the hand.
        curl: -Math.sign(angle) * 0.18,
        length: toeBase * toeLength,
        width: scale * (front ? 0.03 : 0.034),
        startOffset: palmRadius * 0.5,
        paint,
        pass,
        front,
        // Only on a mixed foot: whether this toe is a digger's, not a climber's.
        digs: mixedToes ? mixedToes[i] : undefined,
      };
    });
    // A swimmer's webs go under its toes, so the toes' own fills cover
    // where the skin joins them.
    if (this.webbedFeet) this.drawWebs(legShape, toes, palmCenter, paint, pass);
    toes.forEach((toe) => this.drawToe(fillTargets, toe));
  }

  // A swimmer's webbed foot (see WEB_REACH): skin stretched between each
  // two toes next to each other (`toes` as drawToe takes them, from the
  // palm's center `origin`) up WEB_REACH of their length - or less while
  // it's spreading (webGrowth, see addSwimming) - its free edge dipping
  // back in toward the palm. In `pass` as in drawLimb - onto `graphics`
  // alone, not the legs' scales mask: the skin is bare.
  drawWebs(graphics, toes, origin, paint, pass) {
    const { outline } = this;
    const growth = this.webGrowth ?? 1;
    if (growth <= 0) return;
    // Spreading out from the palm (see addSwimming) - up to WEB_REACH.
    const reach = WEB_FROM + (WEB_REACH - WEB_FROM) * growth;
    // The point `t` along a toe's midline - over its two segments.
    const along = (toe, t) => {
      const { base, knuckle, pad } = this.getToePoints(toe);
      const [from, to, u] =
        t <= 0.55
          ? [base, knuckle, t / 0.55]
          : [knuckle, pad, (t - 0.55) / 0.45];
      return {
        x: from.x + (to.x - from.x) * u,
        y: from.y + (to.y - from.y) * u,
      };
    };
    // Paler than the leg there, a thin membrane - not the leg's gradient,
    // which it would vanish into.
    const skin = mixColors(this.getBodyColorAt(origin), 0xffffff, WEB_PALE);
    for (let i = 0; i + 1 < toes.length; i += 1) {
      // From just off the palm (the palm keeps its own color) out along
      // both toes, the free edge dipping in between their ends.
      const innerA = along(toes[i], WEB_FROM);
      const innerB = along(toes[i + 1], WEB_FROM);
      const a = along(toes[i], reach);
      const b = along(toes[i + 1], reach);
      const dip = {
        x: (a.x + b.x) / 2 + (origin.x - (a.x + b.x) / 2) * WEB_DIP,
        y: (a.y + b.y) / 2 + (origin.y - (a.y + b.y) / 2) * WEB_DIP,
      };
      graphics
        .moveTo(innerA.x, innerA.y)
        .lineTo(a.x, a.y)
        .quadraticCurveTo(dip.x, dip.y, b.x, b.y)
        .lineTo(innerB.x, innerB.y)
        .closePath();
      if (pass === "outline") {
        graphics.stroke({
          width: outline.width * 0.8,
          color: outline.color,
          join: "round",
        });
      } else {
        graphics.fill({ color: skin, alpha: WEB_ALPHA * growth });
      }
    }
  }

  // Where a toe (as drawToe takes it) runs: `base` - where it leaves the
  // palm - `knuckle`, `pad` - its tip - and `tipDir`, the way its tip
  // points past the knuckle's bend.
  getToePoints({ origin, dir, curl, length, startOffset }) {
    const tipDir = {
      x: dir.x * Math.cos(curl) - dir.y * Math.sin(curl),
      y: dir.x * Math.sin(curl) + dir.y * Math.cos(curl),
    };
    const base = {
      x: origin.x + dir.x * startOffset,
      y: origin.y + dir.y * startOffset,
    };
    const knuckle = {
      x: base.x + dir.x * length * 0.55,
      y: base.y + dir.y * length * 0.55,
    };
    const pad = {
      x: knuckle.x + tipDir.x * length * 0.45,
      y: knuckle.y + tipDir.y * length * 0.45,
    };
    return { tipDir, base, knuckle, pad };
  }

  // One toe from the palm's center outward: a base segment, a knuckle where
  // it bends by `curl` (radians) and narrows, a round pad at the tip and a
  // small dark claw just past the pad. `fillTargets`, `paint` (the fill
  // style) and `pass` as in drawLimb - outlines go onto the first target
  // only.
  drawToe(fillTargets, toe) {
    const { outline } = this;
    const [[legShape]] = fillTargets;
    const { length, width, paint, pass, curl } = toe;
    const { tipDir, base, knuckle, pad } = this.getToePoints(toe);
    const padRadius = width * 0.8;
    // Thinner than the arm's, so slim toes still show their own color.
    const outlineWidth = outline.width * 0.3;
    const segments = [
      { from: base, to: knuckle, width },
      { from: knuckle, to: pad, width: width * 0.72 },
    ];

    if (pass === "outline") {
      segments.forEach(({ from, to, width: segmentWidth }) => {
        legShape
          .moveTo(from.x, from.y)
          .lineTo(to.x, to.y)
          .stroke({
            width: segmentWidth + outlineWidth * 2,
            color: outline.color,
            cap: "round",
          });
      });
      legShape
        .circle(pad.x, pad.y, padRadius)
        .stroke({ width: outlineWidth * 2, color: outline.color });
    }

    // The claw: a short dark spike out of the pad's tip. A climber's is a
    // long, thick hook (see CLAW_LENGTH), curving round toward the way the
    // toe curls - growing so (clawGrowth, see addClimbing) - dark in the
    // outline pass, a pale core of horn on top in the fill pass.
    const clawBase = {
      x: pad.x + tipDir.x * padRadius * 0.8,
      y: pad.y + tipDir.y * padRadius * 0.8,
    };
    // A digging toe of a mixed foot (see getMixedToes) has no climber's
    // hook at all - a plain thick, straight digging claw; a climbing one, no
    // digging claw - a plain hook.
    const sharp =
      this.hasClaws && toe.digs !== true ? (this.clawGrowth ?? 1) : 0;
    // A burrower's forefoot: a thick, straight digging claw (see
    // DIG_CLAW_REACH) - on a foot that climbs too, on the toes that dig, hind
    // foot or not.
    const digging =
      this.canBurrow && (toe.digs ?? toe.front)
        ? (this.burrowLookGrowth ?? 1)
        : 0;
    const reach =
      length * (0.22 + (CLAW_LENGTH - 0.22) * sharp + DIG_CLAW_REACH * digging);
    const clawTip = {
      x: pad.x + tipDir.x * (padRadius + reach),
      y: pad.y + tipDir.y * (padRadius + reach),
    };
    // Square to the toe, the way it curls - where the hook bends to.
    const bend = Math.sign(curl) || 1;
    const hook = reach * CLAW_HOOK * sharp;
    const hookTip = {
      x: clawTip.x - tipDir.y * bend * hook - tipDir.x * hook * 0.3,
      y: clawTip.y + tipDir.x * bend * hook - tipDir.y * hook * 0.3,
    };
    const claw = () =>
      legShape
        .moveTo(clawBase.x, clawBase.y)
        .quadraticCurveTo(clawTip.x, clawTip.y, hookTip.x, hookTip.y);

    if (pass === "outline") {
      claw().stroke({
        width: outlineWidth * (2.4 + 2.6 * sharp + DIG_CLAW_THICK * digging),
        color: outline.color,
        cap: "round",
      });
      return;
    }

    fillTargets.forEach(([target, alpha]) => {
      segments.forEach(({ from, to, width: segmentWidth }) => {
        target
          .moveTo(from.x, from.y)
          .lineTo(to.x, to.y)
          .stroke({
            ...paint,
            width: segmentWidth,
            alpha,
            cap: "round",
          });
      });
      target.circle(pad.x, pad.y, padRadius).fill({ ...paint, alpha });
    });
    if (sharp > 0 || digging > 0) {
      claw().stroke({
        width:
          outlineWidth * 2 * Math.max(sharp, digging * (DIG_CLAW_THICK / 2.6)),
        color: mixColors(
          this.bodyGradient.colorStops[0].color,
          0xffffff,
          CLAW_PALE,
        ),
        cap: "round",
      });
    }
  }

  // Bounded random wander, ping-ponging off the screen edges (with a margin
  // for the lizard's own size) and swaying its heading as it walks.
  startWandering(app) {
    const marginX = this.scale * 0.75;
    const marginY = this.scale * 1.55;

    this.tickHandler = (ticker) => {
      const nextX =
        this.figure.x + Math.cos(this.direction) * this.speed * ticker.deltaMS;
      const nextY =
        this.figure.y + Math.sin(this.direction) * this.speed * ticker.deltaMS;

      if (nextX < marginX || nextX > app.screen.width - marginX) {
        this.direction = Math.PI - this.direction;
      }
      if (nextY < marginY || nextY > app.screen.height - marginY) {
        this.direction = -this.direction;
      }

      this.figure.x = Math.max(
        marginX,
        Math.min(app.screen.width - marginX, nextX),
      );
      this.figure.y = Math.max(
        marginY,
        Math.min(app.screen.height - marginY, nextY),
      );
      this.figure.rotation =
        this.direction +
        Math.PI / 2 +
        Math.sin(performance.now() * 0.008 + this.phase) * 0.08;
    };

    getAnimator(app).add(this.tickHandler);
  }

  stopWandering(app) {
    if (this.tickHandler) {
      getAnimator(app).remove(this.tickHandler);
      this.tickHandler = null;
    }
  }
}
