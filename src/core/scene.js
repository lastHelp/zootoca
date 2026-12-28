import { Container } from "pixi.js";
import { EventBus } from "./eventBus.js";
import { ScenarioGame } from "./scenarioGame.js";

// What's on screen right now. A Game holds its scenes and switches between
// them (Game.switchTo): init() builds the scene and applies its scenarios,
// render() runs every frame, close() reverts the scenarios and tears it all
// down again.
//
// A scene doesn't know what its scenarios do: it just builds its world
// (subclasses override build()), puts it into `game` and applies every
// scenario to that game - they bring the behavior.
export class Scene {
  constructor(scenarios = []) {
    this.scenarios = scenarios;
    this.events = new EventBus();
    // Root of everything this scene draws - the only child of app.stage
    // while the scene is open.
    this.view = null;
    // What every scenario gets in apply() - see init().
    this.game = null;
    this.disposers = [];
  }

  // Builds the scene inside the Game's `app` and applies the scenarios, in the
  // order they were given.
  async init({ app, state }) {
    this.view = new Container();
    app.stage.addChild(this.view);
    const world = await this.build(app, state);
    this.game = new ScenarioGame({
      app,
      state,
      events: this.events,
      view: this.view,
      ...world,
    });
    this.scenarios.forEach((scenario) => scenario.apply(this.game));
  }

  // After init(), once the scene is open and rendering (see Game.switchTo):
  // every scenario is in place - for what has to be heard by all of them
  // (e.g. SaveScenario bringing saved progress back). Whoever needs time
  // for it hands a promise to `wait`: the scene isn't ready - and the
  // game's loader stays up - until all of them are done.
  async ready() {
    const pending = [];
    this.events.emit("scene:ready", (promise) => pending.push(promise));
    await Promise.allSettled(pending);
  }

  // Override: creates the scene's display objects inside this.view and
  // returns the ones the scenarios work with - they end up in `game`.
  async build() {
    return {};
  }

  // Every frame, from Game. Override to update the world first (call
  // super.render last) - scenarios get their "update" after that.
  render(ticker) {
    this.events.emit("update", ticker);
  }

  // The screen's size or orientation has changed (the renderer has already
  // been fitted to it, and anything listening to its "resize" laid itself
  // out): override to redraw whatever depends on the size in more than
  // layout. Runs under the loader, `viewport` is Game.measureViewport()'s.
  async redraw() {}

  // Scenarios go in reverse order, so a later one never outlives what it
  // was built on.
  close() {
    [...this.scenarios].reverse().forEach((scenario) => scenario.revert());
    this.disposers.reverse().forEach((dispose) => dispose());
    this.disposers = [];
    this.events.clear();
    this.view.destroy({ children: true });
    this.view = null;
    this.game = null;
  }

  // For build(): runs `dispose` on close().
  onClose(dispose) {
    this.disposers.push(dispose);
  }

  // Events on this scene's bus - the same bus the scenarios use.
  on(event, handler) {
    return this.events.on(event, handler);
  }

  off(event, handler) {
    this.events.off(event, handler);
  }

  emit(event, ...args) {
    this.events.emit(event, ...args);
  }
}
