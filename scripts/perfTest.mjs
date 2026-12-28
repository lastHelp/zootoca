// Performance test of the real game in a real browser: about 100 bots (or
// --lizards N) on the map, moving, hatching, digging, fighting, catching
// ticks and eating bugs, with no human player. Measures every frame
// (stutter), long tasks, the animation load and the JS heap, and takes a
// CPU profile of the busy part.
//
// No dependencies: starts Vite's dev server, launches Google Chrome (a
// visible window - so it renders on the real GPU, not software GL) with a
// throwaway profile, and drives it over the Chrome DevTools Protocol with
// Node's own WebSocket.
//
// Usage: node scripts/perfTest.mjs [turns] [--lizards N] [--out report.json]
//                                  [--heap]
//   turns       bot turns ("Next" clicks) at full population (default 6)
//   --lizards   the population: N lizards, kept topped up (default 100)
// Before every turn the food regrows - new bugs fly in (see FoodMarkers).
//   --heap  a sampling heap profile too (see topAllocations)
// Every run uses the same map (SEED) and the same random choices
// (Math.random seeded too), as far as timing lets them play out alike.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const TURNS = Number(
  args.find(
    (arg, i) =>
      /^\d+$/.test(arg) && !["--lizards", "--bots"].includes(args[i - 1]),
  ) ?? 6,
);
const outIndex = args.indexOf("--out");
const OUT = outIndex >= 0 ? args[outIndex + 1] : null;
const lizardsIndex = args.indexOf("--lizards");
const LIZARDS = lizardsIndex >= 0 ? Number(args[lizardsIndex + 1]) : 100;
// --heap: a sampling heap profile too - where the memory still alive at
// the end was allocated (for hunting leaks).
const HEAP = args.includes("--heap");
// --trace: times every scenario and Lizard method call (just its own
// synchronous part) and reports the slowest single calls - what the long
// frames are made of.
const TRACE = args.includes("--trace");
// --player: a typical game instead - fog of war on, the player's own
// lizards (--lizards of them, near where the view starts) moving turn by
// turn as a player would move them, the camera gliding to each; the
// game's own bots join in as phases end.
const PLAYER = args.includes("--player");
// --bots N (with --player): N bots on the field too, from the start.
const botsIndex = args.indexOf("--bots");
const BOTS = botsIndex >= 0 ? Number(args[botsIndex + 1]) : 0;
const SEED = 12345;
const PORT = 5199;
const DEBUG_PORT = 9333;
const CHROME =
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Polls `url` until it answers.
async function waitFor(url, timeoutMs = 30000) {
  const start = Date.now();
  for (;;) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
    } catch {
      // not up yet
    }
    if (Date.now() - start > timeoutMs) throw new Error(`No answer: ${url}`);
    await sleep(300);
  }
}

// A minimal CDP client: send(method, params) -> result.
function connect(wsUrl) {
  const socket = new WebSocket(wsUrl);
  let nextId = 1;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  });
  return new Promise((resolve) => {
    socket.addEventListener("open", () =>
      resolve({
        send: (method, params = {}) =>
          new Promise((ok, fail) => {
            const id = nextId++;
            pending.set(id, { resolve: ok, reject: fail });
            socket.send(JSON.stringify({ id, method, params }));
          }),
        close: () => socket.close(),
      }),
    );
  });
}

// --- In the page ----------------------------------------------------------
// Runs inside the game's page (opened with ?debug, which puts the Game on
// window.__game). Everything it reports comes back as one JSON object.
async function pageHarness(
  turnCount,
  seed,
  lizardCount,
  trace,
  playerMode,
  botCount,
) {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // The same random choices every run (mulberry32).
  let state = seed >>> 0;
  Math.random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const { FEATURES } = await import("/src/settings.js");
  const { getAnimator } = await import("/src/helpers/animator.js");
  while (!window.__game) await sleep(100);
  const game = window.__game;
  while (!game.currentScene) await sleep(100);

  // Fog of war off: with no player lizard every tile would count as unseen
  // and every bot would just jump, unanimated - the map would idle.
  if (!playerMode) game.state.fogOfWar = false;
  await game.switchTo("field");
  await sleep(1500);
  const scene = game.currentScene;
  const world = scene.game;
  const byName = (name) =>
    scene.scenarios.find((scenario) => scenario.constructor.name === name);
  const bots = byName("BotScenario");
  const turns = byName("TurnScenario");
  const lizards = byName("LizardScenario");

  // --- Instruments ---
  const frames = []; // [time, frame ms, phase]
  let phase = "setup";
  let last = performance.now();
  let measuring = true;
  const onFrame = (now) => {
    frames.push([now, now - last, phase]);
    last = now;
    if (measuring) requestAnimationFrame(onFrame);
  };
  requestAnimationFrame(onFrame);
  const longTasks = [];
  new PerformanceObserver((list) => {
    list.getEntries().forEach((entry) =>
      longTasks.push([entry.startTime, entry.duration, phase]),
    );
  }).observe({ type: "longtask", buffered: false });
  // Long animation frames (Chrome's LoAF): what each frame over 50 ms was
  // made of - its scripts (by function and file), and how long rendering
  // (Pixi's draw included, in the rAF callback) and the browser's own
  // style/layout/paint took.
  const longFrames = [];
  try {
    new PerformanceObserver((list) => {
      list.getEntries().forEach((entry) => {
        if (phase !== "turns") return;
        longFrames.push({
          duration: Math.round(entry.duration),
          blocking: Math.round(entry.blockingDuration),
          browserWork: Math.round(
            entry.startTime + entry.duration - entry.renderStart,
          ),
          scripts: entry.scripts
            .map((script) => ({
              ms: Math.round(script.duration),
              forcedStyleMs: Math.round(script.forcedStyleAndLayoutDuration),
              what: `${script.invokerType}:${script.invoker} ${
                script.sourceFunctionName || ""
              } ${(script.sourceURL || "").split("/src/")[1] ?? ""}`.trim(),
            }))
            .sort((a, b) => b.ms - a.ms)
            .slice(0, 3),
        });
      });
    }).observe({ type: "long-animation-frame", buffered: false });
  } catch {
    // Not supported here - longFrames stays empty.
  }
  // Inside each frame: how long the scene update, every animation
  // callback, the lizard cache and Pixi's render took - kept for frames
  // over 40 ms, with the slowest animation callbacks (a bit of their code,
  // to tell them apart).
  const frameParts = [];
  let current = null;
  const timed = (label, fn) =>
    function (...callArgs) {
      const start = performance.now();
      try {
        return fn.apply(this, callArgs);
      } finally {
        if (current) {
          current[label] = (current[label] ?? 0) + performance.now() - start;
        }
      }
    };
  const animatorForParts = getAnimator(world.app);
  const originalStep = animatorForParts.step;
  animatorForParts.step = () => {
    const start = performance.now();
    const slow = [];
    for (const callback of [...animatorForParts.callbacks]) {
      if (!animatorForParts.callbacks.has(callback)) continue;
      const begin = performance.now();
      try {
        callback(animatorForParts.ticker);
      } catch (error) {
        console.error(error);
        animatorForParts.callbacks.delete(callback);
      }
      const ms = performance.now() - begin;
      if (ms > 5) slow.push({ ms: Math.round(ms), code: callback.toString().replace(/\s+/g, " ").slice(0, 110) });
    }
    if (animatorForParts.callbacks.size === 0) animatorForParts.detach();
    if (current) {
      current.animations = (current.animations ?? 0) + performance.now() - start;
      current.slowAnimations = slow;
    }
  };
  // The animator's ticker listener is the old step - swap it in place.
  if (animatorForParts.isAttached) {
    world.app.ticker.remove(originalStep);
    world.app.ticker.add(animatorForParts.step);
  }
  scene.render = timed("scene", scene.render.bind(scene));
  const cache = world.lizardCache;
  if (cache) {
    world.app.ticker.remove(cache.update, cache);
    cache.update = timed("lizardCache", cache.update.bind(cache));
    world.app.ticker.add(cache.update, null, -24);
  }
  const renderer = world.app.renderer;
  renderer.render = timed("pixiRender", renderer.render.bind(renderer));
  let frameStart = performance.now();
  const frameWatch = (now) => {
    if (current && phase === "turns") {
      current.total = now - frameStart;
      if (current.total > 40) {
        frameParts.push(
          Object.fromEntries(
            Object.entries(current).map(([k, v]) => [
              k,
              typeof v === "number" ? Math.round(v) : v,
            ]),
          ),
        );
      }
    }
    frameStart = now;
    current = {};
    if (measuring) requestAnimationFrame(frameWatch);
  };
  requestAnimationFrame(frameWatch);
  const counts = {};
  const count = (name) => (counts[name] = (counts[name] ?? 0) + 1);
  ["lizard:move", "lizard:spawn", "lizard:died", "lizard:attack", "lizard:arrived", "lizard:ate", "turn:regrow"]
    .forEach((event) => scene.on(event, () => count(event)));
  scene.on("lizard:move", (route, options = {}) => {
    if (options.instant) count("move (instant, unseen)");
  });
  // Digging and ticks: counted where they happen.
  const anyLizard = () => world.figures.find((figure) => figure.lizard)?.lizard;
  const samples = [];
  // Every display object under `node`, and every draw call still kept in
  // a RecordingGraphics' drawLog - for spotting what keeps growing.
  const countScene = (node) => {
    let objects = 0;
    let drawLogEntries = 0;
    const visit = (item) => {
      objects += 1;
      if (Array.isArray(item.drawLog)) drawLogEntries += item.drawLog.length;
      item.children?.forEach(visit);
      if (item.mask && !item.mask.parent) visit(item.mask);
    };
    visit(node);
    return { objects, drawLogEntries };
  };
  const animator = getAnimator(world.app);
  const sampler = setInterval(() => {
    const onField = world.figures.filter((figure) => figure.lizard);
    samples.push({
      t: performance.now(),
      phase,
      lizards: onField.length,
      // Not culled off screen (see SceneCamera) - actually rendered.
      lizardsRendered: onField.filter(
        ({ lizard }) => lizard.figure.renderable && lizard.figure.visible,
      ).length,
      animations: animator.callbacks.size,
      lizardsCached: world.lizardCache?.cachedCount ?? 0,
      heapMB: performance.memory
        ? performance.memory.usedJSHeapSize / 1048576
        : null,
      ...countScene(world.app.stage),
    });
  }, 1000);
  const wrapCounts = (target, methods, prefix) =>
    methods.forEach((method) => {
      const original = target[method];
      if (typeof original !== "function") return;
      target[method] = function (...callArgs) {
        count(`${prefix}${method}`);
        return original.apply(this, callArgs);
      };
    });

  // Hatches one bot at once (no draw-in) on a random free tile - the way a
  // saved game brings its lizards back (see LizardScenario.restore).
  const hatchNow = (withFeatures = []) => {
    const free = world.figures.filter((figure) => world.isFree(figure));
    for (let tries = 0; tries < 50 && free.length; tries += 1) {
      const [figure] = free.splice(Math.floor(Math.random() * free.length), 1);
      const features = [...bots.pickFeatures(2)];
      withFeatures.forEach((feature) => {
        if (!features.includes(feature)) features.push(feature);
      });
      const granted = bots.birthFeatures(figure, features);
      if (!granted) continue;
      const { lizard } = lizards.hatch(figure, [...features, ...granted], true);
      scene.emit("lizard:drawn", lizard);
      lizards.release(figure);
      scene.emit("lizard:hunger", lizard);
      scene.emit("lizard:steps", lizard);
      return lizard;
    }
    return null;
  };
  const alive = () => world.figures.filter((figure) => figure.lizard).length;
  const settle = async (maxMs = 60000) => {
    const start = performance.now();
    while (
      (world.state.field.claimedFigures.size > 0 ||
        world.figures.some(({ lizard }) => lizard?.isMoving)) &&
      performance.now() - start < maxMs
    ) {
      await sleep(200);
    }
  };
  const turnTimes = [];
  const playTurn = async (label) => {
    const start = performance.now();
    await turns.nextTurn();
    await settle();
    turnTimes.push({ label, ms: performance.now() - start, lizards: alive() });
  };

  const gl = world.app.renderer.gl;
  const debugInfo = gl?.getExtension("WEBGL_debug_renderer_info");
  const gpu = debugInfo
    ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
    : (world.app.renderer.name ?? "unknown");

  // Slowest calls by method: { name -> { calls, totalMs, maxMs } }.
  const traced = new Map();
  const traceMethods = (proto, label) => {
    Object.getOwnPropertyNames(proto).forEach((name) => {
      if (name === "constructor") return;
      const descriptor = Object.getOwnPropertyDescriptor(proto, name);
      if (typeof descriptor.value !== "function") return;
      const original = descriptor.value;
      const key = `${label}.${name}`;
      proto[name] = function (...callArgs) {
        const start = performance.now();
        try {
          return original.apply(this, callArgs);
        } finally {
          const ms = performance.now() - start;
          const entry = traced.get(key) ?? { calls: 0, totalMs: 0, maxMs: 0, over30: 0 };
          entry.calls += 1;
          entry.totalMs += ms;
          entry.maxMs = Math.max(entry.maxMs, ms);
          if (ms > 30) entry.over30 += 1;
          traced.set(key, entry);
        }
      };
    });
  };
  if (trace) {
    scene.scenarios.forEach((scenario) =>
      traceMethods(Object.getPrototypeOf(scenario), scenario.constructor.name),
    );
  }

  let peakLizards = 0;
  const instrumentLizards = (lizard) => {
    const LizardProto = Object.getPrototypeOf(lizard);
    wrapCounts(LizardProto, ["digForFood", "digBurrow", "leaveBurrow", "fillPit"], "dig:");
    wrapCounts(world.tickMarkers, ["attach"], "tick:");
    if (trace) traceMethods(LizardProto, "Lizard");
  };

  if (playerMode) {
    // --- A typical game: the player's own lizards, fog of war on ---
    phase = "hatch";
    const selection = byName("SelectionScenario");
    const homeOf = (lizard) =>
      world.figures.find((figure) => figure.lizard === lizard);
    // Near where the view starts, a couple of tiles apart.
    const center = world.figureContainer.toLocal({
      x: world.app.screen.width / 2,
      y: world.app.screen.height / 2,
    });
    const spacing = world.figures[0].getNeighborDistance() * 2;
    const distance = (figure) => Math.hypot(figure.x - center.x, figure.y - center.y);
    const homes = [];
    world.figures
      .filter((figure) => world.isFree(figure))
      .sort((a, b) => distance(a) - distance(b))
      .forEach((figure) => {
        if (homes.length >= lizardCount) return;
        const crowded = homes.some(
          (home) => Math.hypot(home.x - figure.x, home.y - figure.y) < spacing,
        );
        if (crowded) return;
        const features = [...bots.pickFeatures(1)];
        const granted = bots.birthFeatures(figure, features);
        if (!granted) return;
        homes.push(figure);
        const { lizard } = lizards.hatch(figure, [...features, ...granted], false);
        scene.emit("lizard:drawn", lizard);
        lizards.release(figure);
        scene.emit("lizard:hunger", lizard);
        scene.emit("lizard:steps", lizard);
      });
    // The bots, anywhere on the field - mostly out in the fog, where they
    // play without being animated, as in a real game.
    for (let i = 0; i < botCount; i += 1) hatchNow();
    scene.emit("vision:update");
    const players = homes.map((figure) => figure.lizard);
    instrumentLizards(players[0]);
    peakLizards = alive();
    await sleep(3000);

    phase = "turns";
    for (let i = 0; i < turnCount; i += 1) {
      const start = performance.now();
      // Each lizard in turn: the camera goes to it, and it walks as far as
      // it can, again while it has steps left - the way a player plays.
      for (const lizard of players) {
        for (let moves = 0; moves < 4 && lizard.stepsLeft > 1e-9; moves += 1) {
          const figure = homeOf(lizard);
          const { claimedFigures } = world.state.field;
          if (!figure || lizard.isMoving || claimedFigures.has(figure)) break;
          scene.emit("lizard:focus", lizard);
          await sleep(400);
          const routes = [...selection.findRoutes(figure).values()];
          if (routes.length === 0) break;
          const longest = Math.max(...routes.map((route) => route.length));
          const far = routes.filter((route) => route.length === longest);
          scene.emit("lizard:move", far[Math.floor(Math.random() * far.length)]);
          const until = performance.now() + 15000;
          await sleep(50);
          while (
            (lizard.isMoving || claimedFigures.size > 0) &&
            performance.now() < until
          ) {
            await sleep(100);
          }
          await sleep(200);
        }
      }
      await turns.nextTurn();
      await settle();
      turnTimes.push({
        label: `turn ${i + 1}`,
        ms: performance.now() - start,
        lizards: alive(),
      });
    }
  } else {
    // --- 1. Baseline: 10 lizards ---
    // The last few of the population hatch the game's own (animated) way
    // (see 3.) - half of it for a small one, 15 at most.
    const spawnCount = Math.min(15, Math.floor(lizardCount / 2));
    phase = "baseline-10";
    for (let i = 0; i < Math.min(10, lizardCount - spawnCount); i += 1) {
      hatchNow();
    }
    instrumentLizards(anyLizard());
    await sleep(3000);
    await playTurn("baseline");
    await sleep(2000);

    // --- 2. All but the last few at once; ticks on 40 tiles ---
    phase = "populate";
    const burrowing = FEATURES.burrowing;
    for (
      let i = 0;
      alive() < lizardCount - spawnCount && i < lizardCount * 3;
      i += 1
    ) {
      hatchNow(Math.random() < 0.35 && burrowing ? [burrowing] : []);
    }
    const tickTiles = world.figures
      .filter((figure) => !figure.lizard && figure.terrain !== "sea")
      .sort(() => Math.random() - 0.5)
      .slice(0, 40);
    tickTiles.forEach((figure) => (figure.tick = 1 + Math.floor(Math.random() * 2)));
    world.tickMarkers.setTicks(tickTiles);
    await sleep(2000);

    // --- 3. Spawning: the last few hatch the game's own (animated) way ---
    phase = "spawn";
    for (let i = 0; i < spawnCount; i += 1) bots.spawnBot(2);
    await settle(120000);
    peakLizards = alive();

    // --- 4. Turns at full population: moving, digging, fighting, ticks
    // jumping on, bugs flying in and being eaten ---
    phase = "turns";
    for (let i = 0; i < turnCount; i += 1) {
      // Topped back up - the dead aren't replaced by the game itself.
      let added = 0;
      while (alive() < lizardCount && added < 20) {
        if (!bots.spawnBot(2)) break;
        added += 1;
      }
      // New bugs fly in onto the tiles that have food again.
      scene.emit("turn:regrow");
      await playTurn(`turn ${i + 1}`);
    }
  }
  phase = "done";
  await sleep(500);
  measuring = false;
  clearInterval(sampler);

  return {
    gpu,
    screen: {
      width: world.app.screen.width,
      height: world.app.screen.height,
      resolution: world.app.renderer.resolution,
      devicePixelRatio: window.devicePixelRatio,
    },
    peakLizards,
    frames,
    longTasks,
    samples,
    counts,
    turnTimes,
    longFrames,
    frameParts,
    slowCalls: [...traced.entries()]
      .filter(([, entry]) => entry.maxMs > 8)
      .sort((a, b) => b[1].maxMs - a[1].maxMs)
      .slice(0, 30)
      .map(([name, entry]) => ({
        name,
        calls: entry.calls,
        maxMs: +entry.maxMs.toFixed(1),
        avgMs: +(entry.totalMs / entry.calls).toFixed(2),
        over30ms: entry.over30,
      })),
  };
}

// --- Report ---------------------------------------------------------------

const percentile = (sorted, p) =>
  sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]
    : 0;

function summarizeFrames(frames) {
  const times = frames.map(([, ms]) => ms).sort((a, b) => a - b);
  const total = times.reduce((sum, ms) => sum + ms, 0);
  return {
    frames: times.length,
    seconds: +(total / 1000).toFixed(1),
    avgFps: +(times.length / (total / 1000)).toFixed(1),
    meanMs: +(total / times.length).toFixed(2),
    p50Ms: +percentile(times, 50).toFixed(2),
    p95Ms: +percentile(times, 95).toFixed(2),
    p99Ms: +percentile(times, 99).toFixed(2),
    maxMs: +(times[times.length - 1] ?? 0).toFixed(1),
    over33ms: times.filter((ms) => ms > 33.4).length,
    over50ms: times.filter((ms) => ms > 50).length,
    over100ms: times.filter((ms) => ms > 100).length,
  };
}

// Self time per function from a CDP CPU profile, top `limit`.
function topFunctions(profile, limit = 15) {
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const self = new Map();
  const interval =
    (profile.endTime - profile.startTime) / 1000 / profile.samples.length;
  profile.samples.forEach((id) => {
    const node = byId.get(id);
    const { functionName, url, lineNumber } = node.callFrame;
    const file = url ? url.split("/").slice(-2).join("/") : "";
    const key = `${functionName || "(anonymous)"} ${file}:${lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + interval);
  });
  const total = [...self.values()].reduce((sum, ms) => sum + ms, 0);
  return [...self.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([fn, ms]) => ({ fn, ms: Math.round(ms), share: `${((ms / total) * 100).toFixed(1)}%` }));
}

// Live memory by where it was allocated, from a sampling heap profile:
// each site's own bytes plus, with its callers' chain, the top `limit`.
function topAllocations(profile, limit = 20) {
  const sites = new Map();
  const visit = (node, stack) => {
    const { functionName, url, lineNumber } = node.callFrame;
    const file = url ? url.split("/").slice(-2).join("/") : "";
    const frame = `${functionName || "(anonymous)"} ${file}:${lineNumber + 1}`;
    const chain = [frame, ...stack].slice(0, 4);
    if (node.selfSize > 0) {
      const key = chain.join(" <- ");
      sites.set(key, (sites.get(key) ?? 0) + node.selfSize);
    }
    node.children.forEach((child) => visit(child, chain));
  };
  visit(profile.head, []);
  const total = [...sites.values()].reduce((sum, bytes) => sum + bytes, 0);
  return {
    totalMB: +(total / 1048576).toFixed(1),
    top: [...sites.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([site, bytes]) => ({ site, MB: +(bytes / 1048576).toFixed(1) })),
  };
}

// Total time (its own and everything it calls) per function of the game's
// own code (src/), from a CDP CPU profile - which of our functions the
// frame time goes to, Pixi's work included. Recursion counted once.
function topGameFunctions(profile, limit = 25) {
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const parent = new Map();
  profile.nodes.forEach((node) =>
    (node.children ?? []).forEach((child) => parent.set(child, node.id)),
  );
  const interval =
    (profile.endTime - profile.startTime) / 1000 / profile.samples.length;
  const total = new Map();
  const keyOf = (node) => {
    const { functionName, url, lineNumber } = node.callFrame;
    if (!url.includes("/src/")) return null;
    const file = url.split("/src/")[1].split("?")[0];
    return `${functionName || "(anonymous)"} ${file}:${lineNumber + 1}`;
  };
  profile.samples.forEach((id) => {
    const seen = new Set();
    for (let at = id; at !== undefined; at = parent.get(at)) {
      const key = keyOf(byId.get(at));
      if (!key || seen.has(key)) continue;
      seen.add(key);
      total.set(key, (total.get(key) ?? 0) + interval);
    }
  });
  const all = profile.samples.length * interval;
  return [...total.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([fn, ms]) => ({ fn, ms: Math.round(ms), share: `${((ms / all) * 100).toFixed(1)}%` }));
}

// --- Run ------------------------------------------------------------------

const profileDir = mkdtempSync(path.join(tmpdir(), "zootoca-perf-"));
const vite = spawn("npx", ["vite", "--port", String(PORT), "--strictPort"], {
  cwd: root,
  stdio: "ignore",
});
let chrome = null;
try {
  await waitFor(`http://localhost:${PORT}/`);
  chrome = spawn(
    CHROME,
    [
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${profileDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--window-size=1440,900",
      "--autoplay-policy=no-user-gesture-required",
      // Keep it running full speed even if it ends up behind other windows.
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
      "--enable-precise-memory-info",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  await waitFor(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
  const target = await (
    await fetch(
      `http://127.0.0.1:${DEBUG_PORT}/json/new?about:blank`,
      { method: "PUT" },
    )
  ).json();
  const cdp = await connect(target.webSocketDebuggerUrl);
  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable");
  await cdp.send("Page.navigate", {
    url: `http://localhost:${PORT}/?debug&seed=${SEED}`,
  });
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
  await sleep(3000);
  await cdp.send("Profiler.start");
  if (HEAP) {
    await cdp.send("HeapProfiler.enable");
    await cdp.send("HeapProfiler.startSampling", { samplingInterval: 65536 });
  }
  const evaluated = await cdp.send("Runtime.evaluate", {
    expression: `(${pageHarness.toString()})(${TURNS}, ${SEED}, ${LIZARDS}, ${TRACE}, ${PLAYER}, ${BOTS})`,
    awaitPromise: true,
    returnByValue: true,
    timeout: 30 * 60 * 1000,
  });
  const { profile } = await cdp.send("Profiler.stop");
  let heapSites = null;
  if (HEAP) {
    // Garbage first, so only what's really kept alive counts.
    await cdp.send("HeapProfiler.collectGarbage");
    const { profile: heap } = await cdp.send("HeapProfiler.stopSampling");
    heapSites = topAllocations(heap);
  }
  if (evaluated.exceptionDetails) {
    throw new Error(
      evaluated.exceptionDetails.exception?.description ??
        evaluated.exceptionDetails.text,
    );
  }
  const data = evaluated.result.value;
  const phases = [...new Set(data.frames.map(([, , phase]) => phase))];
  const report = {
    gpu: data.gpu,
    screen: data.screen,
    peakLizards: data.peakLizards,
    byPhase: Object.fromEntries(
      phases.map((phase) => [
        phase,
        summarizeFrames(data.frames.filter(([, , p]) => p === phase)),
      ]),
    ),
    longTasks: {
      count: data.longTasks.length,
      totalMs: Math.round(data.longTasks.reduce((s, [, d]) => s + d, 0)),
      longestMs: Math.round(Math.max(0, ...data.longTasks.map(([, d]) => d))),
      byPhase: data.longTasks.reduce((acc, [, d, p]) => {
        acc[p] = (acc[p] ?? 0) + 1;
        return acc;
      }, {}),
    },
    turnTimes: data.turnTimes.map(({ label, ms, lizards }) => ({
      label,
      seconds: +(ms / 1000).toFixed(1),
      lizards,
    })),
    load: {
      maxAnimations: Math.max(...data.samples.map((s) => s.animations)),
      // At full population: how many were actually drawn (the rest culled).
      lizardsCachedAvg: Math.round(
        data.samples
          .filter((s) => s.phase === "turns")
          .reduce((sum, s, _, all) => sum + s.lizardsCached / all.length, 0),
      ),
      lizardsRenderedAvg: Math.round(
        data.samples
          .filter((s) => s.phase === "turns")
          .reduce((sum, s, _, all) => sum + s.lizardsRendered / all.length, 0),
      ),
    },
    scene: {
      start: { objects: data.samples[0]?.objects, drawLogEntries: data.samples[0]?.drawLogEntries },
      end: { objects: data.samples.at(-1)?.objects, drawLogEntries: data.samples.at(-1)?.drawLogEntries },
      peakDrawLogEntries: Math.max(...data.samples.map((s) => s.drawLogEntries ?? 0)),
    },
    heapMB: {
      start: +data.samples[0]?.heapMB?.toFixed(1),
      peak: +Math.max(...data.samples.map((s) => s.heapMB ?? 0)).toFixed(1),
      end: +data.samples.at(-1)?.heapMB?.toFixed(1),
    },
    counts: data.counts,
    cpuHotspots: topFunctions(profile),
    gameFunctions: topGameFunctions(profile),
    ...(TRACE ? { slowCalls: data.slowCalls } : {}),
    longFrames: data.longFrames,
    frameParts: data.frameParts,
    ...(heapSites ? { liveMemoryByAllocationSite: heapSites } : {}),
  };
  const json = JSON.stringify(report, null, 2);
  if (OUT) writeFileSync(OUT, json);
  console.log(json);
  cdp.close();
} finally {
  chrome?.kill();
  vite.kill();
  await sleep(500);
  rmSync(profileDir, { recursive: true, force: true });
}
