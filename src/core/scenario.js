// One piece of game behavior (business logic + the events it listens to).
// A Scene takes an array of them and runs each one's apply(game) on init
// and revert() on close. A scenario never sees the scene itself - only the
// `game` it gets (see ScenarioGame): the shared state, the scene's
// event bus, its view and the world objects the scene built.
//
// Subclasses override apply(game), calling super.apply(game) first,
// and subscribe through on()/listen()/onRevert() - revert() then undoes all
// of it by itself, so most scenarios never override revert().
export class Scenario {
  constructor() {
    this.game = null;
    this.disposers = [];
  }

  // Adds this scenario's behavior to whatever `game` belongs to.
  apply(game) {
    this.game = game;
  }

  // Takes it all back out again: every subscription made via on()/listen()
  // and every onRevert() callback, newest first.
  revert() {
    this.disposers.reverse().forEach((dispose) => dispose());
    this.disposers = [];
    this.game = null;
  }

  // Subscribes to an event on the scene's bus until revert().
  on(event, handler) {
    this.onRevert(this.game.on(event, handler));
  }

  emit(event, ...args) {
    this.game.emit(event, ...args);
  }

  // The app's animator (see helpers/animator.js) - what the scenario's own
  // per-frame callbacks, tweens and waits run on.
  get animator() {
    return this.game.animator;
  }

  // Subscribes to a DOM target (addEventListener) or a Pixi object (on/off)
  // until revert().
  listen(target, event, handler) {
    if (target.addEventListener) {
      target.addEventListener(event, handler);
      this.onRevert(() => target.removeEventListener(event, handler));
    } else {
      target.on(event, handler);
      this.onRevert(() => target.off(event, handler));
    }
  }

  onRevert(dispose) {
    this.disposers.push(dispose);
  }
}
