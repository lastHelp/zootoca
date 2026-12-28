import { Application, Container, Graphics } from "pixi.js";
import { BoardLoader } from "../class/boardLoader.js";

// The game is drawn on a virtual screen the size of the browser window, in the
// game's own units: the zoom follows the window's width (one design width per
// orientation), so every size and font is relative to the window, and the
// window's height just shows more or less of the map.
const DESIGN_LANDSCAPE = { width: 1422 };
const DESIGN_PORTRAIT = { width: 640 };
// A resize is applied right away, but the heavy redrawing (see
// Scene.redraw) waits until the screen has stopped changing this long.
const REDRAW_DELAY_MS = 250;

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
// The most frames to wait for the loader to fade in (see whenLoaderShown).
const MAX_LOADER_FRAMES = 90;

// The entry point: owns the Pixi app, the state of the whole game and its
// scenes, and shows one scene at a time. It only talks to scenes (init,
// render, close) - what happens inside them is up to their scenarios, which
// the game never sees.
export class Game {
  constructor(canvas, state = {}) {
    this.canvas = canvas;
    this.app = new Application();
    // Shared by every scene (and, through ScenarioGame, by its
    // scenarios) - survives switching scenes.
    this.state = state;
    this.scenes = new Map();
    this.currentScene = null;
    this.currentSceneName = null;
    this.loader = null;
    this.redrawTimer = null;
    this.redrawRun = 0;
    this.restarting = false;
    // Scenes start a new game through this (see ScoreScenario).
    this.state.restart = () => this.restart();
    // ...and go to another scene (e.g. the field back to the main screen).
    this.state.openScene = (name) => this.openScene(name);
  }

  // The virtual screen for this display: its size in game units, how many
  // CSS pixels one unit takes (zoom) and how many device pixels (resolution).
  measureViewport() {
    // The canvas's parent - the canvas itself is sized by the result.
    const holder = this.canvas.parentElement;
    const displayWidth = Math.max(1, holder.clientWidth);
    const displayHeight = Math.max(1, holder.clientHeight);
    const isPortrait = displayHeight > displayWidth;
    const design = isPortrait ? DESIGN_PORTRAIT : DESIGN_LANDSCAPE;
    // Follows the window's width only: the virtual screen is always
    // design.width units wide, and its height shows more or less of the map.
    const zoom = displayWidth / design.width;
    return {
      zoom,
      isPortrait,
      width: displayWidth / zoom,
      height: displayHeight / zoom,
      resolution: (window.devicePixelRatio || 1) * zoom,
    };
  }

  // Fits the renderer to the display: the virtual screen (app.screen) gets
  // the new size and the canvas the matching number of pixels - the canvas
  // itself fills the display (CSS). Everything listening to the renderer's
  // "resize" (the panels, buttons, ...) lays itself out again.
  fitViewport() {
    const viewport = this.measureViewport();
    this.state.viewport = viewport;
    const { width, height, resolution } = viewport;
    const { renderer } = this.app;
    if (
      renderer.screen.width !== width ||
      renderer.screen.height !== height ||
      renderer.resolution !== resolution
    ) {
      renderer.resize(width, height, resolution);
    }
    this.loader?.layout(width, height);
    return viewport;
  }

  // The display's size or orientation changed: fit to it at once, cover the
  // screen with the loader and, once it has settled, redraw the interface.
  onDisplayChanged() {
    if (!this.currentScene) return;
    const before = this.state.viewport;
    const viewport = this.fitViewport();
    if (
      before &&
      before.width === viewport.width &&
      before.height === viewport.height &&
      before.resolution === viewport.resolution
    ) {
      return;
    }
    this.loader.show();
    clearTimeout(this.redrawTimer);
    this.redrawTimer = setTimeout(() => this.redraw(), REDRAW_DELAY_MS);
  }

  // Resolves once the loader is fully faded in and has been painted. The
  // heavy work that follows (building the map, redrawing the interface)
  // blocks the page - the loader has to be on screen *before* it starts, or
  // the player stares at an empty page instead of at it.
  async whenLoaderShown() {
    for (
      let frame = 0;
      frame < MAX_LOADER_FRAMES && this.loader.view.alpha < 1;
      frame += 1
    ) {
      await nextFrame();
    }
    // One more to paint it, one more to be sure it has reached the screen.
    await nextFrame();
    await nextFrame();
  }

  async redraw() {
    const run = ++this.redrawRun;
    await this.whenLoaderShown();
    await this.currentScene?.redraw(this.state.viewport);
    if (run === this.redrawRun) this.loader.hide();
  }

  addScene(name, scene) {
    this.scenes.set(name, scene);
    return this;
  }

  // Starts the app and opens the scene called `sceneName`.
  async start(sceneName) {
    const { width, height, resolution } = this.measureViewport();
    await this.app.init({
      canvas: this.canvas,
      // The virtual screen, not the canvas's CSS size - see fitViewport.
      width,
      height,
      resolution,
      antialias: true,
    });
    this.state.viewport = this.measureViewport();
    this.loader = new BoardLoader(Container, Graphics, {
      ticker: this.app.ticker,
    });
    this.loader.layout(width, height);
    this.app.stage.addChild(this.loader.view);
    window.addEventListener("resize", () => this.onDisplayChanged());
    window.addEventListener("orientationchange", () => this.onDisplayChanged());
    window.visualViewport?.addEventListener("resize", () =>
      this.onDisplayChanged(),
    );
    // Added before anything a scene registers on the ticker, so the scene
    // renders first in every frame.
    this.app.ticker.add((ticker) => this.currentScene?.render(ticker));
    // The loader is up while the first scene is built - fully, before the
    // building starts.
    this.loader.show();
    await this.whenLoaderShown();
    await this.switchTo(sceneName);
    // A new game begun meanwhile hides it itself once it's ready.
    if (!this.restarting) this.loader.hide();
  }

  // A new game: the scene that's open is built again from scratch, under
  // the loader.
  async restart() {
    if (this.restarting || !this.currentSceneName) return;
    this.restarting = true;
    try {
      this.loader.show();
      await this.whenLoaderShown();
      await this.switchTo(this.currentSceneName);
      this.loader.hide();
    } finally {
      this.restarting = false;
    }
  }

  // Another scene, under the loader: the one that's open is closed, the
  // one called `name` built and shown.
  async openScene(name) {
    if (this.restarting || name === this.currentSceneName) return;
    this.restarting = true;
    try {
      this.loader.show();
      await this.whenLoaderShown();
      await this.switchTo(name);
      this.loader.hide();
    } finally {
      this.restarting = false;
    }
  }

  // Closes the scene that's open and opens the one called `name` instead.
  async switchTo(name) {
    const scene = this.scenes.get(name);
    if (!scene) throw new Error(`Unknown scene: ${name}`);
    this.currentScene?.close();
    this.currentScene = null;
    await scene.init(this);
    this.currentScene = scene;
    this.currentSceneName = name;
    // The loader stays over whatever the scene has put on the stage.
    if (this.loader) this.app.stage.addChild(this.loader.view);
    // Rendering by now - and still under the loader while it gets ready
    // (e.g. saved progress coming back, see SaveScenario).
    await scene.ready();
  }
}
