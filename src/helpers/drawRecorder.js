import { Graphics } from "pixi.js";

// Drawing methods worth intercepting - the ones that actually build or paint
// a path. Everything else (position, getBounds, mask, destroy, ...) passes
// straight through untouched, so a recording Graphics behaves exactly like a
// real one for anything other than replaying its own construction.
const DRAW_METHODS = new Set([
  "moveTo",
  "lineTo",
  "quadraticCurveTo",
  "bezierCurveTo",
  "arcTo",
  "arc",
  "circle",
  "ellipse",
  "rect",
  "roundRect",
  "poly",
  "star",
  "closePath",
  "fill",
  "stroke",
  "clear",
]);

// Returns a Graphics subclass whose instances are Proxies: every draw call
// (moveTo/lineTo/fill/stroke/...) still runs for real (so bounds, masks etc.
// work immediately, exactly as if it were plain Graphics), but is also logged
// to `.drawLog` in order, so the exact sequence used to build the figure can
// be replayed later - by animateDraw, or anything else. Set `.isRecording` to
// false and draw calls still run but aren't logged - for replaying a log
// back into its own node (see animateDraw), which would otherwise log every
// replay on top of the original, frame after frame, and keep it for good.
export function createRecordingGraphics(BaseGraphics = Graphics) {
  return class RecordingGraphics extends BaseGraphics {
    constructor(...args) {
      super(...args);
      this.drawLog = [];
      this.isRecording = true;

      // One wrapper per method, made the first time it's asked for and
      // reused after (as long as the method itself is the same) - not a
      // new bound function on every access: Pixi calls methods on its
      // Graphics many times a frame, and each would be garbage at once.
      const wrappers = new Map();

      return new Proxy(this, {
        get(target, prop, receiver) {
          const value = Reflect.get(target, prop, receiver);
          if (typeof value !== "function") return value;
          const cached = wrappers.get(prop);
          if (cached?.value === value) return cached.wrapper;

          const wrapper = !DRAW_METHODS.has(prop)
            ? value.bind(target)
            : (...callArgs) => {
                if (target.isRecording) {
                  target.drawLog.push({ method: prop, args: callArgs });
                }
                const result = value.apply(target, callArgs);
                // Drawing methods return `this` for chaining - keep the
                // chain on the proxy so the *next* call in the chain gets
                // recorded too.
                return result === target ? receiver : result;
              };
          wrappers.set(prop, { value, wrapper });
          return wrapper;
        },
      });
    }
  };
}
