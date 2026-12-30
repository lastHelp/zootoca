import { tr } from "../core/i18n.js";
import { Scenario } from "../core/scenario.js";
import { FEATURES } from "../settings.js";
import { getFeatureInfo } from "../helpers/featureInfo.js";

// The reduction token (see SERVICE_TOKENS, TokenScenario): dropped onto one
// of the player's lizards ("token:reduce"), it opens the lizard's property
// screen with a red slot (see PropertyScenario, LizardPropertyScreen.open's
// `removal`). A feature dragged into the slot is gone - once the screen has
// closed, the lizard is drawn again without it ("lizard:loseFeature", see
// LizardScenario) and the token stays used up. Closed with none taken off
// (its close button, Escape), the token goes back into its slot in the
// token panel. Either way the lizard's tile, claimed since the drop (see
// DragScenario.dropToken), is let go of.
//
// A feature the lizard is using right now can't go (see Lizard.canLose) -
// dropped into the slot, it says so and goes back.
//
// Listens to: "token:reduce" ({ figure, slot, face }).
// Emits: "lizard:inspect" (lizard, removal), "lizard:loseFeature" (figure,
// feature), "lizard:ready" (figure).
export class ReductionScenario extends Scenario {
  apply(game) {
    super.apply(game);
    // The reduction going on right now, or null: { figure, slot, face,
    // feature (the one taken off, once it is) }.
    this.pending = null;
    this.on("token:reduce", ({ figure, slot, face }) =>
      this.start(figure, slot, face),
    );
    // Never saved halfway - the token would be lost (see SaveScenario).
    this.on("memento:save", ({ busy }) => {
      if (this.pending) busy();
    });
    this.onRevert(() => {
      this.pending = null;
    });
  }

  // The token from `slot` (showing `face`) landed on `figure`'s lizard: its
  // property screen opens, with the red slot.
  start(figure, slot, face) {
    const { lizard } = figure;
    this.pending = { figure, slot, face, feature: null };
    this.emit("lizard:inspect", lizard, {
      canRemove: (id) => this.canRemove(figure, id),
      onRemove: (id) => this.remove(id),
      onClose: () => this.finish(),
    });
  }

  // Whether the feature `id` may be taken off `figure`'s lizard - true, or
  // why not.
  canRemove(figure, id) {
    const feature = this.featureOf(id);
    if (feature && figure.lizard.canLose(feature, figure)) return true;
    if (!feature) return tr("properties.cannotRemove");
    return tr("properties.inUse", { feature: getFeatureInfo(feature).title });
  }

  // The feature `id` went into the red slot - taken off once the screen
  // has closed (see finish).
  remove(id) {
    if (!this.pending) return;
    this.pending.feature = this.featureOf(id);
  }

  // The screen's closed: the lizard loses the feature that went into the
  // slot - or, with none, the token goes back to the panel and the tile is
  // let go of.
  finish() {
    const { pending } = this;
    this.pending = null;
    if (!pending || !this.game) return;
    const { figure, slot, face, feature } = pending;
    if (feature && figure.lizard) {
      // Lets go of the tile once it's done (see LizardScenario).
      this.emit("lizard:loseFeature", figure, feature);
      return;
    }
    slot.refill(face);
    this.game.release(figure);
    if (figure.lizard) this.emit("lizard:ready", figure);
  }

  featureOf(id) {
    return Object.values(FEATURES).find((feature) => feature.id === id) ?? null;
  }
}
