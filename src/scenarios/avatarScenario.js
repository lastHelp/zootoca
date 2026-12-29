import { Container, Graphics, Text } from "pixi.js";
import { Scenario } from "../core/scenario.js";
import { AvatarItem } from "../class/avatarItem.js";
import { HungerBar } from "../class/hungerBar.js";
import { StepsBadge } from "../class/stepsBadge.js";
import { PhaseToken } from "../class/phaseToken.js";
import { TURNS_PER_PHASE } from "../helpers/turns.js";

// Gap between the steps badge and the avatar's frame edges.
const BADGE_INSET = 3;
// The phase token's radius.
const PHASE_TOKEN_RADIUS = 11;

// Avatars of every lizard on the field, in lizardPanel - each with its
// HungerBar above it, its StepsBadge (steps left this turn) in its
// top-left corner and a PhaseToken in its top-right one - a mini feature
// token built up a part (a quarter) per turn of the lizard's phase
// (Lizard.phaseTurn). When the phase is over (and the lizard survived it)
// the token is whole: it flies off as a new feature token into the token
// panel ("token:add", see TokenScenario) and starts over. Clicking an
// avatar flies the camera over to the lizard and selects it ("lizard:focus"); double-clicking it opens its property
// screen too ("lizard:inspect", see PropertyScenario). A dragged feature token may be dropped onto
// an avatar instead of the lizard's tile - see DragScenario; this is
// game.lizardAvatars, for it to ask which avatar is where.
//
// Listens to: "lizard:born" (lizard, portrait), "lizard:drawn" (lizard),
// "lizard:hunger" (lizard), "lizard:steps" (lizard), "lizard:phaseTurn"
// (lizard), "lizard:portrait" (lizard), "lizard:repainted" (lizard,
// portrait), "selection:changed" (lizard |
// null), "lizard:died" (lizard).
// Emits: "lizard:focus" (lizard), "lizard:inspect" (lizard),
// "token:pickFeatures" (count, reply), "token:add" ({ features, from }).
export class AvatarScenario extends Scenario {
  apply(game) {
    super.apply(game);
    // Each lizard's AvatarItem and HungerBar, by lizard.
    this.avatars = new Map();
    this.hungerBars = new Map();
    this.stepsBadges = new Map();
    // Each lizard's whole panel item (avatar, bar, badge, token).
    this.items = new Map();
    this.phaseTokens = new Map();
    game.lizardAvatars = this;
    this.onRevert(() => {
      this.stepsBadges.forEach((badge) => badge.destroy());
      this.phaseTokens.forEach((token) => token.destroy());
      // A bar still popping in would go on animating its destroyed view.
      this.hungerBars.forEach((bar) => bar.destroy());
    });

    // Only the player's lizards - bots play themselves (see BotScenario).
    this.on("lizard:born", (lizard, portrait) => {
      if (lizard.isBot) return;
      this.addAvatar(lizard, portrait.view, lizard.getHeadBounds());
    });
    // The bar and the badge stay hidden until the avatar has been drawn.
    this.on("lizard:drawn", (lizard) => this.showGauges(lizard));
    // A new feature may change how many steps it has, as well as its hunger.
    this.on("lizard:hunger", (lizard) => {
      this.updateHunger(lizard);
      this.updateSteps(lizard);
    });
    this.on("lizard:steps", (lizard) => this.updateSteps(lizard));
    this.on("lizard:phaseTurn", (lizard) => this.updatePhase(lizard));
    // Drawn anew (it gave up a feature, see LizardScenario.loseFeature):
    // the new picture in its avatar.
    this.on("lizard:repainted", (lizard, portrait) =>
      this.repaint(lizard, portrait),
    );
    // Its head changed shape: another part of the picture is its head.
    this.on("lizard:portrait", (lizard) =>
      this.avatars.get(lizard)?.setBounds(lizard.getHeadBounds()),
    );
    this.on("selection:changed", (lizard) => this.setSelectedAvatar(lizard));
    // Starved (see StarvationScenario): its avatar leaves the panel.
    this.on("lizard:died", (lizard) => this.removeAvatar(lizard));
  }

  // The bar, badge and token of `lizard`'s avatar pop in.
  showGauges(lizard) {
    if (!this.avatars.has(lizard)) return;
    this.hungerBars.get(lizard).appear();
    this.stepsBadges.get(lizard).appear();
    this.phaseTokens.get(lizard).appear();
  }

  addAvatar(lizard, picture, bounds) {
    const { lizardPanel, ticker } = this.game;
    const { avatarSize, hungerBarHeight, hungerBarGap, itemSize } =
      this.game.avatarLayout;
    const avatar = new AvatarItem(Container, Graphics, picture, bounds, {
      size: avatarSize,
      selectedColor: 0xffd700, // same gold as a hovered tile
      onTap: () => this.emit("lizard:focus", lizard),
      onDoubleTap: () => this.emit("lizard:inspect", lizard),
    });
    this.avatars.set(lizard, avatar);
    const hungerBar = new HungerBar(Container, Graphics, {
      width: avatarSize,
      height: hungerBarHeight,
      ticker,
      hidden: true,
    });
    this.hungerBars.set(lizard, hungerBar);
    this.updateHunger(lizard);
    const stepsBadge = new StepsBadge(Container, Graphics, Text, {
      ticker,
      hidden: true,
    });
    this.stepsBadges.set(lizard, stepsBadge);
    this.updateSteps(lizard);
    const item = new Container();
    const left = (itemSize - avatarSize) / 2;
    const top = hungerBarHeight + hungerBarGap;
    hungerBar.view.position.set(left, 0);
    avatar.view.position.set(left, top);
    // Its origin is its own top-left corner - pinned into the avatar's.
    stepsBadge.view.position.set(left + BADGE_INSET, top + BADGE_INSET);
    const phaseToken = new PhaseToken(Container, Graphics, {
      radius: PHASE_TOKEN_RADIUS,
      ticker,
      hidden: true,
    });
    this.phaseTokens.set(lizard, phaseToken);
    phaseToken.setProgress(lizard.phaseTurn, { animate: false });
    phaseToken.view.position.set(
      left + avatarSize - BADGE_INSET - PHASE_TOKEN_RADIUS,
      top + BADGE_INSET + PHASE_TOKEN_RADIUS,
    );
    item.addChild(
      hungerBar.view,
      avatar.view,
      stepsBadge.view,
      phaseToken.view,
    );
    lizardPanel.add(item);
    this.items.set(lizard, item);
  }

  repaint(lizard, portrait) {
    this.avatars.get(lizard)?.setPicture(portrait.view, lizard.getHeadBounds());
  }

  removeAvatar(lizard) {
    const item = this.items.get(lizard);
    if (!item) return;
    this.game.lizardPanel.remove(item);
    this.stepsBadges.get(lizard)?.destroy();
    this.hungerBars.get(lizard)?.destroy();
    this.phaseTokens.get(lizard)?.destroy();
    // Its picture goes with the item - the lizard must stop drawing on it.
    lizard.dropPortrait();
    item.destroy({ children: true });
    [
      this.items,
      this.avatars,
      this.hungerBars,
      this.stepsBadges,
      this.phaseTokens,
    ].forEach((map) => map.delete(lizard));
  }

  // One more turn of the lizard's phase: one more part of its token. When
  // the phase has just ended (the turn count is back at 0 with parts built)
  // the token is finished first, then flies off as a random feature token.
  async updatePhase(lizard) {
    const token = this.phaseTokens.get(lizard);
    if (!token) return;
    if (lizard.phaseTurn > 0 || token.progress === 0) {
      token.setProgress(lizard.phaseTurn);
      return;
    }
    await token.setProgress(TURNS_PER_PHASE);
    // Gone (starved, reverted) while it was being built.
    if (!this.game || this.phaseTokens.get(lizard) !== token) return;
    let features = [];
    this.emit("token:pickFeatures", 1, (picked) => {
      features = picked;
    });
    this.emit("token:add", { features, from: [token.getGlobalCenter()] });
    token.setProgress(0, { animate: false });
  }

  updateHunger(lizard) {
    this.hungerBars
      .get(lizard)
      ?.setLevel(lizard.eaten, lizard.hunger, lizard.fat);
  }

  // Every lizard, in the panel's list order (oldest first).
  getLizards() {
    return [...this.avatars.keys()];
  }

  // The lizard at the top of the panel's list (the oldest one) - or null
  // if there are none.
  getFirstLizard() {
    return this.getLizards()[0] ?? null;
  }

  // Counted in tiles like the one it's on (Lizard.stepsLeftOn) - a
  // crawling lizard counts as on its destination already.
  updateSteps(lizard) {
    const figure = this.game.figureOf(lizard);
    this.stepsBadges
      .get(lizard)
      ?.setSteps(figure ? lizard.stepsLeftOn(figure) : lizard.stepsLeft);
  }

  // The lizard whose avatar is at screen point (x, y) - over the part of
  // the panel's list that shows - or null.
  lizardAt(x, y) {
    if (!this.game.lizardPanel.hitsItem(x, y)) return null;
    for (const [lizard, avatar] of this.avatars) {
      if (avatar.view.getBounds().containsPoint(x, y)) return lizard;
    }
    return null;
  }

  // Outlines the avatars of `candidates` (lizards a dragged token may be
  // dropped on) and no others, `target`'s lit up too; no candidates clears
  // them all.
  setDropCandidates(candidates, target = null) {
    this.avatars.forEach((avatar, lizard) =>
      avatar.setDropCandidate(candidates.includes(lizard), lizard === target),
    );
  }

  // `lizard`'s avatar on screen: its center and how big it is across.
  getAvatarSpot(lizard) {
    const bounds = this.avatars.get(lizard).view.getBounds();
    return {
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
      size: Math.min(bounds.width, bounds.height),
    };
  }

  // Outlines `lizard`'s avatar and no other; null clears them all.
  setSelectedAvatar(lizard) {
    this.avatars.forEach((avatar, owner) =>
      avatar.setSelected(owner === lizard),
    );
  }
}
