// One animator per Pixi app: every map animation (a lizard's crawl or dig,
// a tile's fade, a wait...) runs off its single ticker callback instead of
// adding one of its own to app.ticker. That one callback goes onto the
// ticker the first time anything animates - after the game's own scene
// render (see Game.start), so animations always see this frame's tile
// positions, which SceneCamera sets there - and comes off again once
// nothing is left running.
//
// Each frame it calls every running callback with the app's ticker (as
// ticker.add would - so `onTick(ticker)` callbacks work unchanged), going
// over a copy of them: a callback may add or remove others, or itself,
// while it runs. One that throws is logged and dropped instead of breaking
// the frame for all the others.
//
// What it gives over app.ticker itself: one place to see, cancel or wait
// out the map's animations, tween() / wait() as promises instead of a
// hand-written tick loop each, and no per-animation ticker bookkeeping.

class Animator {
  constructor(ticker) {
    this.ticker = ticker;
    this.callbacks = new Set();
    this.isAttached = false;
    this.step = () => {
      for (const callback of [...this.callbacks]) {
        if (!this.callbacks.has(callback)) continue;
        try {
          callback(this.ticker);
        } catch (error) {
          console.error(error);
          this.callbacks.delete(callback);
        }
      }
      if (this.callbacks.size === 0) this.detach();
    };
  }

  // Calls `callback(ticker)` every frame until remove(callback) - the same
  // as ticker.add. Returns a function that removes it again.
  add(callback) {
    this.callbacks.add(callback);
    if (!this.isAttached) {
      this.ticker.add(this.step);
      this.isAttached = true;
    }
    return () => this.remove(callback);
  }

  remove(callback) {
    this.callbacks.delete(callback);
  }

  detach() {
    if (!this.isAttached) return;
    this.ticker.remove(this.step);
    this.isAttached = false;
  }

  // Calls `onFrame(t)` every frame for `duration` ms, starting next frame,
  // t running from 0 to 1 (the last call gets 1 exactly - a duration of 0
  // or less gets just that one); resolves after that one. Rejects if
  // onFrame throws - so whoever waits on it isn't left hanging.
  tween(duration, onFrame) {
    return new Promise((resolve, reject) => {
      let elapsed = 0;
      const tick = (ticker) => {
        elapsed += ticker.deltaMS;
        const t = duration > 0 ? Math.min(elapsed / duration, 1) : 1;
        try {
          onFrame(t);
        } catch (error) {
          this.remove(tick);
          reject(error);
          return;
        }
        if (t < 1) return;
        this.remove(tick);
        resolve();
      };
      this.add(tick);
    });
  }

  // Resolves `ms` later, by the game's own clock (it stops with the game).
  wait(ms) {
    return this.tween(ms, () => {});
  }

  // Resolves once `isDone()` is true - checked every frame, starting now.
  // Rejects if isDone throws.
  until(isDone) {
    if (isDone()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const tick = () => {
        let done;
        try {
          done = isDone();
        } catch (error) {
          this.remove(tick);
          reject(error);
          return;
        }
        if (!done) return;
        this.remove(tick);
        resolve();
      };
      this.add(tick);
    });
  }
}

const animators = new WeakMap();

// The animator of `app` (a Pixi Application) - made the first time it's
// asked for.
export const getAnimator = (app) => {
  let animator = animators.get(app);
  if (!animator) {
    animator = new Animator(app.ticker);
    animators.set(app, animator);
  }
  return animator;
};
