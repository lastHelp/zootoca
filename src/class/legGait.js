// Footwork for a walking animal: when each foot stays put on the ground and
// when, and where to, it steps - nothing about how a leg looks or where the
// body is. The caller gives every foot a "home" each frame (where it would
// be if the animal stood still in its current pose) and draws the legs to
// wherever `feet` say.
//
// The way procedural legs usually work in games: a planted foot stays on its
// spot in the world while the body moves on, until it has fallen too far
// behind its home (`stepDistance`) - then it lifts and swings to a new spot
// a little ahead of its home (`lead`), so it has room to fall behind again.
//
// Feet step in fixed groups that take turns, one group in the air at a time
// - for a lizard, diagonal pairs (a foreleg with the opposite hind leg), the
// trot sprawling animals use. A group swings as one even if only one of its
// feet needs to step, so the rhythm stays a clean left-right alternation.
//
// Works in whatever units/space the homes are given in - all positions
// passed in and out must just be in the same one.
export class LegGait {
  // `groups` - arrays of foot indices, e.g. [[0, 3], [1, 2]]; `stepDuration`
  // - how long one swing takes, in ms.
  constructor(groups, stepDuration) {
    this.groups = groups;
    this.stepDuration = stepDuration;
    const footCount = groups.flat().length;
    // { x, y, lift, swing }: lift is 0 while planted, up to 1 mid-swing
    // (for drawing a raised foot); swing is null while planted.
    this.feet = Array.from({ length: footCount }, () => ({
      x: 0,
      y: 0,
      lift: 0,
      swing: null,
    }));
    this.nextGroup = 0;
    // The group that set off last, -1 before any - for syncing other
    // motion (the body's sway) with the steps.
    this.lastGroup = -1;
    this.isSettled = true;
  }

  // The group in the air right now and how far through its swing it is
  // ({ group, t }, t 0..1) - or null with every foot down. For moving the
  // rest of the body in time with the steps (see Lizard.walkLegs).
  getSwing() {
    for (let group = 0; group < this.groups.length; group += 1) {
      for (const i of this.groups[group]) {
        const { swing } = this.feet[i];
        if (swing) {
          return { group, t: Math.min(swing.elapsed / this.stepDuration, 1) };
        }
      }
    }
    return null;
  }

  // Every foot down on its home, nothing mid-step.
  plant(homes) {
    this.feet.forEach((foot, i) => {
      foot.x = homes[i].x;
      foot.y = homes[i].y;
      foot.lift = 0;
      foot.swing = null;
    });
    this.isSettled = true;
  }

  // Moves every foot - and every swinging foot's lift-off spot - by `map`
  // ({ x, y } -> { x, y }): for when the ground itself moves (see
  // Lizard.followGround), so planted feet stay where they stand on it.
  shift(map) {
    this.feet.forEach((foot) => {
      const moved = map(foot);
      foot.x = moved.x;
      foot.y = moved.y;
      if (foot.swing) foot.swing.from = map(foot.swing.from);
    });
  }

  // Advances by `deltaMS`. `homes` - every foot's home now; `lead` - the
  // offset ({ x, y }) from its home a swinging foot lands at; `stepDistance`
  // - how far a planted foot may fall behind its home before it steps.
  // To bring every foot home (the animal stopping), pass a zero lead and a
  // tiny stepDistance and wait for isSettled.
  update(deltaMS, homes, lead, stepDistance) {
    let isSwinging = false;
    this.feet.forEach((foot, i) => {
      if (!foot.swing) return;
      foot.swing.elapsed += deltaMS;
      const t = Math.min(foot.swing.elapsed / this.stepDuration, 1);
      // Toward where it lands *now* - the body keeps moving mid-swing, so
      // a target picked at lift-off would already be stale on landing.
      const eased = t * t * (3 - 2 * t);
      foot.x =
        foot.swing.from.x + (homes[i].x + lead.x - foot.swing.from.x) * eased;
      foot.y =
        foot.swing.from.y + (homes[i].y + lead.y - foot.swing.from.y) * eased;
      foot.lift = Math.sin(Math.PI * t);
      if (t >= 1) {
        foot.swing = null;
        foot.lift = 0;
      } else {
        isSwinging = true;
      }
    });

    const fallenBehind = (i) =>
      Math.hypot(this.feet[i].x - homes[i].x, this.feet[i].y - homes[i].y) >
      stepDistance;
    const needsStep = (group) => this.groups[group].some(fallenBehind);

    this.isSettled = false;
    if (isSwinging) return;

    // The group whose turn it is - or, if it has nothing to catch up on,
    // the other one, so a lone straggler is never stuck waiting.
    let group = this.nextGroup;
    if (!needsStep(group)) {
      const other = (group + 1) % this.groups.length;
      if (!needsStep(other)) {
        this.isSettled = true;
        return;
      }
      group = other;
    }
    this.groups[group].forEach((i) => {
      const foot = this.feet[i];
      foot.swing = { from: { x: foot.x, y: foot.y }, elapsed: 0 };
    });
    this.lastGroup = group;
    this.nextGroup = (group + 1) % this.groups.length;
  }
}
