// How lizards move - every movement style in one place. Lizard.crawlAlong
// asks getMovementStyle() which one moves a given lizard and runs it: it
// turns the lizard on the spot toward its route, lays the route out as a
// smooth path and moves the body along it frame by frame, and the style
// says how - how long a tile takes, how the speed rises and falls, and how
// the body (on its BodySpine) and anything drawn apart from it (legs, a
// fin) look each frame. A style that does the whole move its own way
// (`run` - flying) takes over from crawlAlong altogether.
//
// A style is an object with:
//   id
//   matches(lizard) - whether it moves `lizard`; the first style in
//     MOVEMENT_STYLES that matches wins, so the order matters
//   run(lizard, app, nodes, options) - optional: does the whole move
//     itself (returns a promise); nothing below is used then
//   durationMs - how long a one-tile move takes (longer routes take
//     sqrt(tiles) times as long - a bit faster per tile once it's going)
//   ease(t, state) - how far along the route (0..1) it is at time t (0..1)
//   beforeCapture(lizard) - optional: hides what it draws apart from the
//     body, before the body is snapshotted onto the spine
//   start(lizard, move) - optional: after the snapshot; returns the
//     move's own state (passed back to every other call)
//   turn(lizard, frame, state) - optional: each frame of the turn on the
//     spot, after the spine has been bent for it
//   pose(lizard, frame, state) - each frame of the move: poses the spine
//     (BodySpine.followTrack) and whatever else it draws
//   isSettled(lizard, frame, state) - optional: whether it may stop once
//     the move's time is up (default: yes)
//   finish(lizard, state) - optional: once it's rigid again
//
// `move` - { nodes, pathLength } (the route's tiles and its length in the
// field's units, as it starts). `frame` - { t (0..1 of the move's time),
// progress (0..1 of the way), deltaMS, elapsed (ms since the move began),
// sinceTurn (ms since the turn ended), nodes, travel (how far along the
// path, field units), origin (where the body's origin is on it, with the
// path's direction there), scale (the camera's scale there), track(u) (the
// spot u ahead of the body's origin on the path, as followTrack takes it),
// turnDuration, dashDuration }.
//
// A style may also have inPlace(lizard, spine, elapsed): it poses `spine`
// (a BodySpine fitted to a picture of `lizard`, not necessarily its own)
// the way the style moves the body, `elapsed` ms in, as if on a treadmill -
// the ground sliding by underneath, the body staying where it is. For
// showing how a lizard moves without moving it (the property screen, see
// createInPlaceMotion). A style that draws something apart from the body
// while it moves (a walker's legs) has inPlaceMotion(lizard) instead,
// returning { update(spine, deltaMS), view - drawn apart from the body, in
// its local units, under it; scale - optional, how big the body is now
// (of its size at rest); withoutLegs / withoutWings - the picture of the
// body is to leave them out (they're in `view`); destroy() }.

const clamp01 = (t) => Math.min(Math.max(t, 0), 1);
const smoothstep = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
const easeInOutCubic = (t) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
// 0 -> 1 at a steady speed, easing in over the first `edge` of the way and
// out over the last (a trapezoid of speed): a glide rather than a dart.
const easeGlide = (t, edge) => {
  // Speed while gliding, so the whole way adds up to 1.
  const top = 1 / (1 - edge);
  if (t < edge) return (top * t * t) / (2 * edge);
  if (t > 1 - edge) return 1 - (top * (1 - t) * (1 - t)) / (2 * edge);
  return top * (t - edge / 2);
};
// 0 at both ends of the move, 1 for most of it - fading in and out over
// `fade` of it.
const plateau = (t, fade) => smoothstep(t / fade) * smoothstep((1 - t) / fade);
// How far along the body (0 at the snout, 1 at the tail's tip) the spot u
// ahead of its origin is, on `spine`.
const alongBody = (spine, u) => clamp01((spine.originArc - u) / spine.length);
// A straight track up (the body's own -y), for poses in place: the spot u
// ahead of the origin, as BodySpine.followTrack takes it.
const straightTrack = (u) => ({ x: 0, y: -u, dirX: 0, dirY: -1 });
// How far one tile is, in the lizard's own units - in-place poses slide the
// ground by at the speed a move would cover it.
const tileDistance = (lizard) => lizard.tileRadius * Math.sqrt(3);

// --- Slither: a lizard without legs, like a snake ---
//
// Lateral undulation: the body lies in S-curves keyed to the ground - every
// part of it passes the same spots the head did, sliding through the bends,
// which stay put. How far (of lizard.scale) the bends swing out at their
// widest, their wave length (of the body's own length - shorter, more bends
// at once), how much of that swing the head gets (a snake keeps its head
// steadier than its body) and how far down the body the swing has grown to
// its full width. The bends come in and die away over SLITHER_FADE of the
// move, so it sets off and arrives straight, and it glides at a steady
// speed, speeding up and slowing down over SLITHER_EASE of it.
const SLITHER_DURATION_MS = 1100;
const SLITHER_AMPLITUDE = 0.16;
const SLITHER_WAVELENGTH = 0.5;
const SLITHER_HEAD_SWING = 0.35;
const SLITHER_FULL_AT = 0.35;
const SLITHER_FADE = 0.2;
const SLITHER_EASE = 0.2;

const slither = {
  id: "slither",
  matches: () => true,
  durationMs: SLITHER_DURATION_MS,
  ease: (t) => easeGlide(t, SLITHER_EASE),
  // Which side the first swerve goes to, different every move.
  start: () => ({ wavePhase: Math.random() * Math.PI * 2 }),
  pose(lizard, frame, state) {
    const { t, travel, scale, track } = frame;
    const amplitude = lizard.scale * SLITHER_AMPLITUDE;
    const wavelength = lizard.spine.length * SLITHER_WAVELENGTH;
    const bends = plateau(t, SLITHER_FADE);
    // The bends are keyed to the spot on the path (travel + u), so they
    // stay put on the ground while the body slides through them.
    lizard.spine.followTrack(track, (u) => {
      const swing =
        SLITHER_HEAD_SWING +
        (1 - SLITHER_HEAD_SWING) *
          smoothstep(alongBody(lizard.spine, u) / SLITHER_FULL_AT);
      return (
        amplitude *
        bends *
        swing *
        Math.sin(
          ((travel / scale + u) / wavelength) * Math.PI * 2 + state.wavePhase,
        )
      );
    });
  },
};

// --- Slug: a lizard with a shell but no legs ---
//
// A snail's gait: no bends side to side - it glides straight along its
// path, slowly, on waves rippling down its sole. The soft parts stretch and
// draw in again in pulses (SLUG_PULSE of the way, of lizard.scale, apart):
// the head reaches out ahead and the tail drags out behind (by up to
// SLUG_STRETCH of their own length, from the shell's rim) while the shelled
// trunk all but stops, then the trunk surges forward (SLUG_SURGE - how much
// of its speed comes and goes with the pulses) as they draw back in. The
// shell itself never stretches (see Lizard.getShellSpan). Its head sways
// slowly from side to side as it goes (SLUG_HEAD_SWAY of lizard.scale, once
// every SLUG_SWAY_MS), feeling its way. All of it comes in and dies away
// over SLUG_FADE of the move, so it sets off and arrives at rest.
const SLUG_DURATION_MS = 2000;
const SLUG_PULSE = 0.5;
const SLUG_STRETCH = 0.35;
const SLUG_SURGE = 0.35;
const SLUG_HEAD_SWAY = 0.06;
const SLUG_SWAY_MS = 1600;
const SLUG_FADE = 0.2;
const SLUG_EASE = 0.25;

const slug = {
  id: "slug",
  matches: (lizard) => lizard.hasShell && !lizard.hasLegs,
  durationMs: SLUG_DURATION_MS,
  // The glide, sped up and held back by the pulses: pulses * 2π cycles
  // over the move, each adding to the speed and taking it away again.
  ease(t, state) {
    const cycle = Math.PI * 2 * state.pulses;
    return (
      easeGlide(t, SLUG_EASE) +
      (SLUG_SURGE / cycle) * Math.sin(cycle * t) * plateau(t, SLUG_FADE)
    );
  },
  start(lizard, { nodes, pathLength }) {
    // How many pulses fit the way - in the body's own units (the tiles'
    // scale, then the lizard's size).
    const distance = pathLength / (nodes[0].scale.x || 1) / (lizard.scale || 1);
    return { pulses: Math.max(1, Math.round(distance / SLUG_PULSE)) };
  },
  pose(lizard, frame, state) {
    const { t, elapsed, track } = frame;
    const calm = plateau(t, SLUG_FADE);
    // 0 drawn in (the trunk surging) .. 1 stretched out (the trunk all but
    // still) - in step with the speed's pulses (see ease).
    const stretch =
      ((1 - Math.cos(Math.PI * 2 * state.pulses * t)) / 2) *
      SLUG_STRETCH *
      calm;
    // The shell's rim along the path: u ahead of the origin is local -y.
    const shell = lizard.getShellSpan();
    const shellFront = -shell.front;
    const shellBack = -shell.back;
    const headTip = lizard.spine.originArc;
    // Past the shell's rim the soft parts stretch away from it - the
    // farther out, the more; under the shell nothing moves.
    const reach = (u) => {
      if (u > shellFront) return u + (u - shellFront) * stretch;
      if (u < shellBack) return u + (u - shellBack) * stretch;
      return u;
    };
    const sway =
      lizard.scale *
      SLUG_HEAD_SWAY *
      Math.sin((elapsed / SLUG_SWAY_MS) * Math.PI * 2) *
      calm;
    lizard.spine.followTrack(
      (u) => track(reach(u)),
      // Only the head and neck - out ahead of the shell - sway.
      (u) => sway * smoothstep((u - shellFront) / (headTip - shellFront || 1)),
    );
  },
  // Its pulses - stretching out and drawing in - one every SLUG_PULSE of
  // the way at its gliding speed, and its head swaying.
  inPlace(lizard, spine, elapsed) {
    const pulseMs =
      (SLUG_DURATION_MS * SLUG_PULSE * lizard.scale) / tileDistance(lizard);
    const stretch =
      ((1 - Math.cos((elapsed / pulseMs) * Math.PI * 2)) / 2) * SLUG_STRETCH;
    const shell = lizard.getShellSpan();
    const shellFront = -shell.front;
    const shellBack = -shell.back;
    const headTip = spine.originArc;
    const reach = (u) => {
      if (u > shellFront) return u + (u - shellFront) * stretch;
      if (u < shellBack) return u + (u - shellBack) * stretch;
      return u;
    };
    const sway =
      lizard.scale *
      SLUG_HEAD_SWAY *
      Math.sin((elapsed / SLUG_SWAY_MS) * Math.PI * 2);
    spine.followTrack(
      (u) => straightTrack(reach(u)),
      (u) => sway * smoothstep((u - shellFront) / (headTip - shellFront || 1)),
    );
  },
};

// --- Swim: a sea swimmer, like an eel ---
//
// A wave runs down its body from head to tail, growing as it goes, the
// tail sweeping widest - the way eels, axolotls and swimming snakes swim;
// not keyed to the ground, like a crawl's, the water slips past. How far
// (of lizard.scale) the tail's tip sweeps to each side, how long the wave
// is (of the spine's length), how long one beat takes, and how far the
// head still sways (of the tail's sweep). The fin along its back is drawn
// apart from the bent body, flopping with the wave (see
// Lizard.drawSwimmingFin).
const SWIM_DURATION_MS = 800;
const SWIM_AMPLITUDE = 0.17;
const SWIM_WAVELENGTH = 0.85;
const SWIM_BEAT_MS = 520;
const SWIM_HEAD_SWAY = 0.15;

// The swimming wave `elapsed` ms into a swim, at `u` ahead of the body's
// origin (as BodySpine.followTrack takes it) on `spine` (the lizard's own by
// default): how far it sweeps the body aside there, and its phase there.
const swimWave = (lizard, u, elapsed, spine = lizard.spine) => {
  const along = alongBody(spine, u);
  const phase =
    (along / SWIM_WAVELENGTH) * Math.PI * 2 -
    (elapsed / SWIM_BEAT_MS) * Math.PI * 2;
  const reach = SWIM_HEAD_SWAY + (1 - SWIM_HEAD_SWAY) * along ** 1.5;
  return {
    sweep: lizard.scale * SWIM_AMPLITUDE * reach * Math.sin(phase),
    phase,
  };
};

const swim = {
  id: "swim",
  // A sea swimmer swims even on legs - always in the water, its legs under
  // it (see Lizard.setSubmerged).
  matches: (lizard) => lizard.isSeaSwimmer,
  durationMs: SWIM_DURATION_MS,
  ease: easeInOutCubic,
  // The fin sways on its own while swimming.
  beforeCapture(lizard) {
    if (lizard.fin) lizard.fin.visible = false;
  },
  pose(lizard, frame) {
    const { elapsed, track } = frame;
    // 0 at both ends of the swim, 1 mid-way.
    const envelope = Math.sin(Math.PI * frame.t);
    const wave = (u) => swimWave(lizard, u, elapsed);
    lizard.spine.followTrack(track, (u) => wave(u).sweep * envelope);
    lizard.drawSwimmingFin(wave, envelope);
  },
  finish(lizard) {
    if (!lizard.fin) return;
    lizard.fin.visible = true;
    if (lizard.swimFin) lizard.swimFin.visible = false;
  },
  // Its full wave, beat after beat - the water slipping past.
  inPlace(lizard, spine, elapsed) {
    spine.followTrack(
      straightTrack,
      (u) => swimWave(lizard, u, elapsed, spine).sweep,
    );
  },
};

// --- Walk: a lizard on legs ---
//
// A trot: diagonal pairs of legs take turns stepping, feet planted on the
// ground until they fall behind, legs bent to reach them by IK, the trunk
// swaying with the steps - see Lizard.startWalking / walkLegs, which do the
// footwork. Slower than a slither, easing in and out gently, so the steps
// never have to outrun the body; it isn't done until every foot is back
// home (or WALK_SETTLE_TIMEOUT_MS has passed - a lizard is never left
// stepping on the spot).
const WALK_DURATION_MS = 1300;
// Lizards walk in bursts - a dash, a stop, a look round, on again: over a
// route of several tiles, it stops a moment on each one it passes, the
// stops together WALK_PAUSE of the move's time, each tile-to-tile stretch
// eased in and out (see easeLegs).
const WALK_PAUSE = 0.18;

// 0 -> 1 over `legs` stretches of equal length, each eased in and out
// (easeInOutSine), with a standstill of `pause` (of the whole time, shared
// out) between each two - one stretch is just easeInOutSine.
const easeLegs = (t, legs, pause) => {
  if (legs <= 1) return easeInOutSine(t);
  const legTime = (1 - pause) / legs;
  const stopTime = pause / (legs - 1);
  let at = 0;
  for (let i = 0; i < legs; i += 1) {
    if (t < at + legTime) return (i + easeInOutSine((t - at) / legTime)) / legs;
    at += legTime;
    if (i < legs - 1) {
      if (t < at + stopTime) return (i + 1) / legs;
      at += stopTime;
    }
  }
  return 1;
};

const walk = {
  id: "walk",
  matches: (lizard) => lizard.hasLegs,
  durationMs: WALK_DURATION_MS,
  ease: (t, state) => easeLegs(t, state.legs, WALK_PAUSE),
  // Taken out of the snapshot - they're drawn on their own while walking.
  beforeCapture(lizard) {
    lizard.legs.visible = false;
  },
  start(lizard, { nodes }) {
    lizard.startWalking();
    return { legs: nodes.length - 1 };
  },
  // Turning on the spot: the feet step round with the body, but land right
  // on their resting spots - no way to lead toward.
  turn(lizard, frame) {
    lizard.walkLegs(frame.deltaMS, frame.nodes[0], null, false);
  },
  pose(lizard, frame) {
    const { t, progress, nodes, origin, track, deltaMS } = frame;
    // 0 at both ends of the walk, 1 mid-way.
    const envelope = Math.sin(Math.PI * t);
    // The trunk swaying with the steps; u is how far ahead of the origin,
    // so the body's own local y is -u.
    lizard.spine.followTrack(
      track,
      (u) => lizard.walkSway * envelope * lizard.girdleWave(-u),
    );
    // Still on the way, the feet land a little ahead, in the direction of
    // travel; once there, they're brought home. The ground under the feet
    // is the route tile the lizard is nearest.
    const groundNode = nodes[Math.round(progress * (nodes.length - 1))];
    lizard.walkLegs(deltaMS, groundNode, t < 1 ? origin : null, t >= 1);
  },
  isSettled(lizard, frame) {
    return (
      lizard.gait.isSettled ||
      frame.elapsed >
        frame.turnDuration + frame.dashDuration + lizard.walkSettleTimeoutMs
    );
  },
  finish(lizard) {
    lizard.stopWalking();
  },
  // The trot itself: the legs, drawn apart from the body, stepping on the
  // ground sliding back at the walk's speed (see Lizard.createWalkInPlace)
  // - the trunk straight, as it walks on the field.
  inPlaceMotion(lizard) {
    const legs = lizard.createWalkInPlace(
      tileDistance(lizard) / WALK_DURATION_MS,
    );
    return {
      view: legs.view,
      withoutLegs: true,
      update(spine, deltaMS) {
        // The trunk bending with the steps, as on the field - from last
        // frame's steps, before this frame's are taken on the new pose.
        spine.followTrack(straightTrack, legs.sway);
        legs.update(spine, deltaMS);
      },
      destroy: legs.destroy,
    };
  },
};

// --- Fly: a flyer glides (see Lizard.flyAlong) ---
const fly = {
  id: "fly",
  matches: (lizard) => lizard.canFly,
  // Gliding on the spot - wings spread, the body straight, riding the air
  // (see Lizard.createFlyInPlace).
  inPlaceMotion(lizard) {
    const flight = lizard.createFlyInPlace();
    return {
      view: flight.view,
      withoutWings: true,
      get scale() {
        return flight.scale;
      },
      update(spine, deltaMS) {
        spine.followTrack(straightTrack, () => 0);
        flight.update(spine, deltaMS);
      },
      destroy: flight.destroy,
    };
  },
  run: (lizard, app, nodes, { land = true } = {}) =>
    lizard.flyAlong(app, nodes, land),
};

// Most particular first: the first style that matches a lizard moves it.
export const MOVEMENT_STYLES = [fly, swim, walk, slug, slither];

export const getMovementStyle = (lizard) =>
  MOVEMENT_STYLES.find((style) => style.matches(lizard));

// `lizard`'s own way of moving, shown on the spot (see inPlace and
// inPlaceMotion above) - or null for a style that has neither (a flyer just
// hovers). { update(spine, deltaMS), view, withoutLegs, withoutWings,
// scale, destroy } - see inPlaceMotion.
export const createInPlaceMotion = (lizard) => {
  const style = getMovementStyle(lizard);
  if (style?.inPlaceMotion) return style.inPlaceMotion(lizard);
  if (!style?.inPlace) return null;
  let elapsed = 0;
  return {
    update(spine, deltaMS) {
      elapsed += deltaMS;
      style.inPlace(lizard, spine, elapsed);
    },
  };
};
