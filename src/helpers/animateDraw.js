import { getAnimator } from "./animator.js";

// Whether `node` won't be drawn this frame anyway: it, or a container it's
// in, is culled off screen (renderable off - see SceneCamera). Replaying
// its log there would be work for nothing - it catches up once it's back,
// and every stage still ends on its whole drawing.
const isOffScreen = (node) => {
  for (let at = node; at; at = at.parent) {
    if (!at.renderable) return true;
  }
  return false;
};

// Path-building calls only get a temporary preview stroke while a node is
// still mid-outline (fill/stroke are the figure's *real* instructions and
// get replayed as-is, in place, once a node's cap reaches them).
const PATH_METHODS = new Set([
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
]);
const FINISH_METHODS = new Set(["fill", "stroke"]);

// Index where a *trailing run* of fill/stroke calls begins (e.g. a shape
// that does .fill() then .stroke() - two finishing calls back to back, not
// just one). log.length if the log doesn't end in a finish call at all.
function trailingFinishStart(log) {
  let i = log.length;
  while (i > 0 && FINISH_METHODS.has(log[i - 1].method)) i -= 1;
  return i;
}

// A node's own preview line should look like *that node's* real color, not a
// fixed default - a green-outlined figure gets a green growing line, a
// red-outlined one gets red, etc. Scans from the end since a node's last
// fill/stroke is its "true" final color even if earlier stages only reveal
// part of the path. Falls back for gradients with no single flat color
// (uses the gradient's middle stop) or anything else unrecognized.
function extractPreviewColor(log, fallback) {
  for (let i = log.length - 1; i >= 0; i -= 1) {
    const { method, args } = log[i];
    if (!FINISH_METHODS.has(method)) continue;
    const style = args[0];
    if (!style || typeof style !== "object") continue;
    if (typeof style.color === "number" || typeof style.color === "string") {
      return style.color;
    }
    const stops = style.fill?.colorStops;
    if (Array.isArray(stops) && stops.length > 0) {
      return stops[Math.floor(stops.length / 2)].color;
    }
  }
  return fallback;
}

// Runs one stage: a batch of { node, upTo, fade } entries animated together
// over `duration`, each capped at `upTo` instructions ("full" = its entire
// log). `revealed` is the whole sequence's shared progress map - a node that
// also appeared in an earlier stage picks up from where that stage left it,
// instead of hiding and re-growing from scratch (the accumulating, "artist
// keeps drawing" look, rather than a reset per stage).
//
// An entry with `fade: true` (and upTo: "full", ending in a real fill/stroke)
// gets its outline drawn like any other, but its own final fill/stroke isn't
// applied in one instant pop - once the outline is done, a second phase
// re-issues that same call repeatedly with alpha ramping 0 -> 1, so the color
// itself washes in gradually instead of appearing all at once.
function animateStage(
  app,
  entries,
  logs,
  revealed,
  { duration, lineColor, lineWidth, fadeDuration },
) {
  return new Promise((resolve) => {
    const prepared = entries.map(({ node, upTo, fade, skipOutline }) => {
      const log = logs.get(node);
      const cap = upTo === "full" ? log.length : Math.min(upTo, log.length);
      const finishStart = trailingFinishStart(log);
      const hasFade = !!fade && cap === log.length && finishStart < log.length;
      // Fade entries stop the discrete reveal right before their whole
      // trailing run of finish calls (could be just a fill, or a fill *and*
      // a stroke back to back) - that run is handled by the fade phase below.
      const instructionCap = hasFade ? finishStart : cap;
      // skipOutline: this node's path is a duplicate of one another node
      // already traced on screen (e.g. silhouette retraces contour's exact
      // path) - jump straight to "outline done" with no second, redundant
      // preview-stroke pass over the same line. The fade phase below always
      // redraws the full path from scratch anyway, so nothing is lost by
      // not animating it here a second time.
      const start = skipOutline ? instructionCap : revealed.get(node);
      revealed.set(node, start); // keep in sync so the tick loop below never
      // fires a redundant redraw for an entry with nothing left to reveal.
      const previewColor = extractPreviewColor(log, lineColor);
      return {
        node,
        log,
        cap,
        start,
        hasFade,
        instructionCap,
        finishStart,
        previewColor,
      };
    });

    const redraw = (p, count) => {
      const { node, log } = p;
      node.clear();
      for (let i = 0; i < count; i += 1) {
        const { method, args } = log[i];
        node[method](...args);
      }
      const stillMidOutline = count > 0 && count < log.length;
      if (stillMidOutline && PATH_METHODS.has(log[count - 1].method)) {
        node.stroke({ width: lineWidth, color: p.previewColor, alpha: 0.9 });
      }
      node.visible = count > 0;
      revealed.set(node, count);
    };

    const anyToReveal = prepared.some((p) => p.instructionCap > p.start);

    const fadeEntries = prepared.filter((p) => p.hasFade);

    const runFadePhase = () => {
      if (fadeEntries.length === 0) {
        resolve();
        return;
      }

      const fades = fadeEntries.map((p) => ({
        p,
        finishCalls: p.log.slice(p.finishStart),
      }));

      let fadeElapsed = 0;
      const onFadeTick = (ticker) => {
        fadeElapsed += ticker.deltaMS;
        const t = Math.min(fadeElapsed / fadeDuration, 1);

        fades.forEach(({ p, finishCalls }) => {
          const { node, log, finishStart } = p;
          if (t < 1 && isOffScreen(node)) return;
          node.clear();
          for (let i = 0; i < finishStart; i += 1) {
            const { method: pathMethod, args } = log[i];
            node[pathMethod](...args);
          }
          finishCalls.forEach(({ method, args }) => {
            const styledArgs = args.map((arg) =>
              arg && typeof arg === "object" ? { ...arg, alpha: t } : arg,
            );
            node[method](...styledArgs);
          });
          node.visible = true;
        });

        if (t >= 1) {
          getAnimator(app).remove(onFadeTick);
          fadeEntries.forEach((p) => revealed.set(p.node, p.log.length));
          resolve();
        }
      };

      getAnimator(app).add(onFadeTick);
    };

    if (!anyToReveal) {
      runFadePhase();
      return;
    }

    // Every entry advances through its *own* range at the same shared
    // progress `t`, independently of how many other entries there are or
    // how big each one's own range is. A single shared instruction "budget"
    // consumed in array order would let early entries each swallow their
    // whole range in one frame once the frame's budget exceeds their size -
    // with many small entries (hundreds of tiny hexagons, say), most would
    // pop in fully formed on frame one, and only the last few still mid-draw
    // would ever visibly grow. Driving each entry by `t` directly means
    // every entry's lines appear one at a time, in lockstep with the rest,
    // regardless of how many entries are in the stage.
    let elapsed = 0;

    const onTick = (ticker) => {
      elapsed += ticker.deltaMS;
      const t = Math.min(elapsed / duration, 1);

      for (const p of prepared) {
        const available = Math.max(0, p.instructionCap - p.start);
        const count = p.start + Math.floor(t * available);
        if (count !== revealed.get(p.node) && !isOffScreen(p.node)) {
          redraw(p, count);
        }
      }

      if (t >= 1) {
        getAnimator(app).remove(onTick);
        prepared.forEach((p) => redraw(p, p.instructionCap));
        runFadePhase();
      }
    };

    getAnimator(app).add(onTick);
  });
}

// Plays an ordered list of stages one after another - each stage (an array of
// { node, upTo, fade? } entries) fully completes before the next one starts.
// `node` must be built via createRecordingGraphics(); `upTo` is an
// instruction count or "full". See Lizard.getDrawStages() for how a figure
// assembles this list.
export function animateDrawStages(app, stages, options = {}) {
  const {
    duration = 1000,
    fadeDuration = 500,
    lineColor = 0xffffff,
    lineWidth = 0.5,
  } = options;

  // Snapshot every node's log once, up front, before any stage runs - the
  // stages replay from these. While they do, the nodes don't record (see
  // createRecordingGraphics): every frame of every stage replays a node's
  // log into it, and logged it would pile up for good, many times the
  // size of the drawing itself. Once it's over they record again, their
  // logs just their own drawing, as before.
  const nodes = new Set();
  stages.forEach((entries) => entries.forEach(({ node }) => nodes.add(node)));
  const logs = new Map([...nodes].map((node) => [node, node.drawLog.slice()]));
  const revealed = new Map([...nodes].map((node) => [node, 0]));

  // Hide every node in the whole sequence right now, synchronously - a node
  // built with createRecordingGraphics() is drawn for real immediately (bounds,
  // hit-testing etc. must work from frame one), so anything not yet hidden
  // would flash fully-drawn until its own stage gets around to it.
  nodes.forEach((node) => {
    node.visible = false;
    node.isRecording = false;
  });

  const done = stages.reduce(
    (promise, entries) =>
      promise.then(() =>
        animateStage(app, entries, logs, revealed, {
          duration,
          fadeDuration,
          lineColor,
          lineWidth,
        }),
      ),
    Promise.resolve(),
  );
  return done.finally(() =>
    nodes.forEach((node) => {
      if (!node.destroyed) node.isRecording = true;
    }),
  );
}
