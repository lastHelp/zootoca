import { Scenario } from "../core/scenario.js";
import { findRoutes } from "../helpers/routes.js";
import { findPrey } from "../helpers/predation.js";

// Step costs can be fractions (see Lizard.stepCost) - this close counts as
// equal.
const COST_EPSILON = 1e-9;
// How long a lizard that has used up its steps stays in view before the
// next one with steps is selected (see scheduleSwitch) - at least: never
// while it's still busy (see isBusy).
const SWITCH_DELAY_MS = 1500;

// Clicking lizards on the field: the tile whose lizard is selected, plus the
// tiles it can move to (as far as its steps left this turn take it, see
// findRoutes - not onto one taken by another lizard, nor into the fog) -
// outlined in yellow until the selection ends. Clicking one of those tiles
// sends the lizard there ("lizard:move"). Only the player ends a
// selection: lizards hatching, growing legs or moving elsewhere keep it and
// just refresh which tiles it can reach ("field:changed"). A lizard that
// arrives with steps to spare is selected again, ready to go on; one that
// has used them all up hands over, SWITCH_DELAY_MS later, to the next
// lizard in the panel's list that still has steps (see scheduleSwitch).
//
// Listens to: "field:changed", "lizard:ready" (figure), "lizard:arrived"
// (figure), "lizard:focus" (lizard), "drag:start", "drag:end".
// A predator's prey (see findPrey) - the lizards next to it it can kill -
// are outlined in red (game.preyOutline); clicking one, or its tile,
// sets it on them ("lizard:attack" - see PredationScenario).
//
// Emits: "selection:changed" (lizard | null), "lizard:move" (route),
// "lizard:attack" (hunter's figure, prey's figure).
export class SelectionScenario extends Scenario {
  apply(game) {
    super.apply(game);
    this.selectedFigure = null;
    this.reachableFigures = [];
    // The way to each of reachableFigures - see findRoutes.
    this.reachableRoutes = new Map();
    // The tiles of the lizards the selected one can kill - see findPrey.
    this.preyFigures = [];
    this.isDragging = false;
    // The ticker callback waiting to select the next lizard, or null.
    this.pendingSwitch = null;
    this.onRevert(() => this.cancelSwitch());

    this.listen(game.figureContainer, "pointertap", ({ global }) =>
      this.tap(game.sceneCamera.findFigureAt(global.x, global.y)),
    );
    this.on("field:changed", () => this.refreshSelection());
    // Bots play themselves (see BotScenario) - never selected.
    this.on("lizard:ready", (figure) => {
      if (!figure.lizard?.isBot) this.selectIfNothingSelected(figure);
    });
    this.on("lizard:arrived", (figure) => this.arrive(figure));
    // The player (or the "Next" button) picked a lizard - no switching to
    // another one from under them.
    this.on("lizard:focus", (lizard) => {
      this.cancelSwitch();
      this.focusLizard(lizard);
    });
    // While a token is being dragged its drop targets are outlined instead -
    // the selection itself stays and is shown again once the drag ends.
    this.on("drag:start", () => this.setDragging(true));
    this.on("drag:end", () => this.setDragging(false));
  }

  setDragging(isDragging) {
    this.isDragging = isDragging;
    this.showReachable();
  }

  // The lizard on `figure` is there: selected again if it can go on, else
  // it's the next one's go.
  arrive(figure) {
    const { lizard } = figure;
    if (lizard?.isBot) return;
    if (lizard.stepsLeft > COST_EPSILON) this.selectIfNothingSelected(figure);
    else if (!this.selectedFigure) this.scheduleSwitch(lizard);
  }

  // Only tiles out from under the fog of war - active or inactive, in view
  // right now or not; nobody knows what's in the fog. With the fog off
  // (state.fogOfWar), every tile counts as known.
  isKnown(figure) {
    return !this.game.state.fogOfWar || figure.isExplored;
  }

  // Free tiles the lizard on `figure` can get to on the steps it has left
  // this turn - through known, free tiles, and over lizards down their
  // burrows (see helpers/routes.js).
  findRoutes(figure) {
    return findRoutes(figure, this.game.figures, {
      isKnown: (tile) => this.isKnown(tile),
      isFree: (tile) => this.game.isFree(tile),
      canCross: (tile) => this.game.canCross(tile),
    });
  }

  showReachable() {
    this.game.reachableOutline.setTiles(
      this.isDragging ? [] : this.reachableFigures,
      this.selectedFigure ? [this.selectedFigure] : [],
    );
    this.game.preyOutline.setTiles(this.isDragging ? [] : this.preyFigures);
  }

  clearSelection() {
    this.reachableFigures = [];
    this.reachableRoutes = new Map();
    this.preyFigures = [];
    this.selectedFigure = null;
    this.showReachable();
    this.emit("selection:changed", null);
  }

  selectLizardOn(figure) {
    this.selectedFigure = figure;
    this.reachableRoutes = this.findRoutes(figure);
    this.reachableFigures = [...this.reachableRoutes.keys()];
    this.preyFigures = findPrey(figure, this.game.figures, {
      isKnown: (tile) => this.isKnown(tile),
      isClaimed: (tile) => this.game.isClaimed(tile),
    });
    this.showReachable();
    this.emit("selection:changed", figure.lizard);
  }

  // Something on the field changed (a lizard hatched, moved or is about
  // to) - recompute where the selected lizard can go, so its outline never
  // offers a tile that has just been taken. Only drops the selection if
  // its own lizard can't be selected any more.
  refreshSelection() {
    if (!this.selectedFigure) return;
    const { lizard } = this.selectedFigure;
    const isClaimed = this.game.isClaimed(this.selectedFigure);
    if (!lizard || lizard.isMoving || isClaimed) {
      this.clearSelection();
      return;
    }
    this.selectLizardOn(this.selectedFigure);
  }

  // A lizard that just finished hatching or growing legs becomes the
  // selected one - unless the player has picked another lizard meanwhile,
  // which must not be taken away from under them.
  selectIfNothingSelected(figure) {
    if (this.selectedFigure) this.refreshSelection();
    else this.selectLizardOn(figure);
  }

  // Selects the next lizard with steps after `lizard` (selectNextWithSteps)
  // SWITCH_DELAY_MS from now, or once it's done with everything it was at
  // (digging, eating - see isBusy) if that takes longer - on the ticker, so
  // it waits along with the game. Called off by any tap on the field or avatar click meanwhile
  // (the player has taken over), or by a newer switch.
  scheduleSwitch(lizard) {
    this.cancelSwitch();
    const { ticker } = this.game;
    let elapsed = 0;
    this.pendingSwitch = () => {
      elapsed += ticker.deltaMS;
      if (elapsed < SWITCH_DELAY_MS || this.isBusy(lizard)) return;
      this.cancelSwitch();
      if (!this.selectedFigure) this.selectNextWithSteps(lizard);
    };
    this.animator.add(this.pendingSwitch);
  }

  // Whether `lizard` is still at something worth watching: crawling, its
  // tile held (digging, a burrow, a fight, growing - see
  // ScenarioGame.claim), or a "+N" of what it ate still floating up.
  isBusy(lizard) {
    const figure = this.game.figureOf(lizard);
    if (!figure) return false;
    const { foodPopups } = this.game;
    return (
      lizard.isMoving ||
      lizard.isDigging ||
      this.game.isClaimed(figure) ||
      Boolean(foodPopups?.isShowingOn(figure))
    );
  }

  cancelSwitch() {
    if (!this.pendingSwitch) return;
    this.animator.remove(this.pendingSwitch);
    this.pendingSwitch = null;
  }

  // Selects the lizard after `lizard` in the panel's list (going round
  // from the top again) that still has steps left and can be selected now
  // - not mid-crawl or still hatching - flying the camera over to it, like
  // clicking its avatar. None left: nothing is selected (that's when the
  // "Next" button comes up, see TurnScenario).
  selectNextWithSteps(lizard) {
    const { lizardAvatars } = this.game;
    const lizards = lizardAvatars.getLizards();
    const start = lizards.indexOf(lizard);
    for (let i = 1; i <= lizards.length; i += 1) {
      const candidate = lizards[(start + i) % lizards.length];
      const figure = this.game.figureOf(candidate);
      if (
        figure &&
        candidate.stepsLeft > COST_EPSILON &&
        !candidate.isMoving &&
        !this.game.isClaimed(figure)
      ) {
        this.focusLizard(candidate);
        return;
      }
    }
  }

  // Panel avatar click: glide the camera to the lizard's tile and select it.
  // A lizard mid-crawl is already registered on its destination tile (see
  // MovementScenario), so that's where the camera heads; it can't be
  // selected until it arrives, same as clicking it on the field.
  focusLizard(lizard) {
    const { sceneCamera } = this.game;
    const figure = this.game.figureOf(lizard);
    if (!figure) return;
    sceneCamera.focusOn(figure.x, figure.y);
    // Still hatching (see LizardScenario) - it selects itself once it's done.
    if (lizard.isMoving || this.game.isClaimed(figure)) {
      this.clearSelection();
    } else {
      this.selectLizardOn(figure);
    }
  }

  // The player clicked `clickedFigure` - or, with none, past the tiles.
  tap(clickedFigure) {
    this.cancelSwitch();

    // A predator's prey, clicked: it goes for it.
    if (this.selectedFigure && this.preyFigures.includes(clickedFigure)) {
      const hunter = this.selectedFigure;
      this.clearSelection();
      this.emit("lizard:attack", hunter, clickedFigure);
      return;
    }

    if (this.selectedFigure && this.reachableFigures.includes(clickedFigure)) {
      const route = this.reachableRoutes.get(clickedFigure);
      this.clearSelection();
      this.emit("lizard:move", route);
      return;
    }

    // Anything else drops the current selection, and the click then goes
    // to whatever was actually clicked.
    const wasSelected = clickedFigure && clickedFigure === this.selectedFigure;
    this.clearSelection();
    if (!clickedFigure) return;

    // Clicking the selected lizard again just deselects it. Clicking an
    // empty tile only drops the selection - new lizards come from dragging
    // a "+1" out of the spawn bar.
    if (
      clickedFigure.lizard &&
      !clickedFigure.lizard.isBot &&
      !wasSelected &&
      !clickedFigure.lizard.isMoving &&
      !this.game.isClaimed(clickedFigure)
    ) {
      this.selectLizardOn(clickedFigure);
    }
  }
}
