import { tr } from "../core/i18n.js";
import { createRandom } from "../helpers/random.js";
import {
  createCarving,
  drawSpeck,
  drawStoneHexagon,
  getStoneTone,
  rollScratch,
  rollSpeck,
  scratchPath,
  STONE_COLOR,
  STONE_EDGE_COLOR,
  strokeScratch,
} from "../helpers/stone.js";

// Default look and timing of a FightScreen - anything passed to the
// constructor's `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  backdropColor: 0x000000,
  fadeMs: 450,
  // The map behind zooming in on where the fight is, this many times as
  // close, over zoomMs - and back out as the screen closes.
  zoom: 1.8,
  zoomMs: 650,
  // Whose turn it is: its tile bordered in this - the yellow of the tiles a
  // lizard can reach on the map (see FieldScene's reachableOutline).
  turnColor: 0xffeb3b,
  // Each side's color on the scale - its half while it rolls for who goes
  // first, its share on its tries: green for the lizard that started the
  // fight (on the left), red for the other.
  leftColor: 0x43a047,
  rightColor: 0xe53935,
  textColor: 0xffffff,
  // The scale in the header: its width (of the screen's, at most
  // maxScaleWidth px), how far its middle is from the top, its bar's
  // height, the pointer's roll - DURATION ms at random within [min, max].
  scaleWidth: 0.46,
  maxScaleWidth: 560,
  scaleY: 84,
  // Where the header ends - the fighters stay below it.
  headerHeight: 168,
  barHeight: 22,
  rollMs: [2000, 4000],
  // The two lizards' avatars at the scale's ends - each on its own side,
  // whose turn it is ringed in yellow, the other dimmed.
  turnIconRadius: 44,
  // The bronze of the pointer's ring, light to dark; the ivory of its fang.
  bronze: [0xf1e3c2, 0xb8965a, 0x5e4726],
  ivory: [0xfffbef, 0xd9c8a2],
  // The rings spreading on the water round a swimmer: their color, how
  // long each lives (as on the property screen).
  rippleColor: 0xeaf7ff,
  rippleLifeMs: 2400,
  // How dark and how blurred the map behind the fight gets.
  shadeAlpha: 0.45,
  blur: 8,
  // The fighters on their tiles, each as wide as this (of the screen's
  // shorter side) at most; their tiles' corners rounded off by this much
  // (of the tile's radius); each lizard as long as this (of its tile's
  // width) - however big it is on the map.
  fighterSize: 0.5,
  lizardFill: 0.95,
  tileCorner: 0.16,
  // Tokens in the footer panel; the slot between the fighters they go
  // into, as big as this (its radius).
  tokenRadius: 34,
  tokenGap: 18,
  slotRadius: 54,
  // A bot's pick this long after its turn comes, a try's result this long
  // (see proclaim), as big as this (of the screen's shorter side, at most
  // maxResultSize px).
  botThinkMs: 1500,
  resultMs: 1100,
  resultSize: 0.15,
  maxResultSize: 120,
  // Two taps on a token this close together are a double click.
  doubleTapMs: 350,
};

const SIDES = ["left", "right"];

// The font of a try's result in the middle of the screen (see proclaim) -
// one already on the computer, no font of our own.
const RESULT_FONT = 'Georgia, "Times New Roman", serif';

const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
const easeOutBack = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const easeInCubic = (t) => t ** 3;

// Corners of a pointy-top hexagon of `radius`, flat [x, y, ...].
const hexPoints = (radius) =>
  Array.from({ length: 6 }, (_, corner) => {
    const angle = Math.PI / 6 + (corner * Math.PI) / 3;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  }).flat();

// A pointy-top hexagon of `radius` with its corners rounded off by
// `corner` (Graphics.roundPoly starts at the top corner).
const roundHex = (graphics, radius, corner) =>
  graphics.roundPoly(0, 0, radius, 6, corner);

// A steady seed for a feature's stone - the same feature always gets the
// same stone (as on the property screen).
const seedOf = (text) =>
  [...text].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7);

// A fight between two lizards (see PredationScenario.fight) - no attacker
// and defender: the one that started it on the left, the other on the
// right, either free to use any attack or defense it has. Behind it the
// bit of the map it started on, blurred and dark. The two in the middle of
// the screen on their tiles (round-cornered), facing each other, the slot
// for the feature tried between them; in the header a stone scale, an
// ivory fang of a pointer over it with its value under it, the two
// lizards' avatars at its ends - whose turn it is ringed in yellow, its
// tile bordered in yellow too.
// The pointer rolls to say who goes first (rollInitiative) - the bar in
// halves, left and right - and then for each try (rollTry): a try succeeds
// if it stops in the trying side's share of the scale (from its own end,
// in the feature's color), as big as its chance. Whose turn it is picks a
// feature (chooseFeature) from the panel at the bottom - dragged onto the
// slot, or double-clicked - or has it picked for it. Every step is a
// promise, resolving once its animation is done; the scenario runs the
// fight with them.
export class FightScreen {
  constructor(
    { Container, Graphics, Text, Sprite, FillGradient, BlurFilter },
    ticker,
    options = {},
  ) {
    this.Container = Container;
    this.Graphics = Graphics;
    this.Text = Text;
    this.Sprite = Sprite;
    this.FillGradient = FillGradient;
    this.BlurFilter = BlurFilter;
    this.ticker = ticker;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.view = null;
    // Everything running on the ticker now - see abort.
    this.ticks = new Set();
  }

  // --- Timing ---

  startTick(tick) {
    this.ticks.add(tick);
    this.ticker.add(tick);
  }

  stopTick(tick) {
    this.ticks.delete(tick);
    this.ticker.remove(tick);
  }

  // Stops everything on the screen where it is, for good - the scene is
  // closing in the middle of the fight. What was being waited for never
  // comes; the view goes with the scene's.
  abort() {
    [...this.ticks].forEach((tick) => this.stopTick(tick));
  }

  // Calls `frame(t)` every tick, t 0..1 over `ms`; resolves at t = 1.
  tween(ms, frame) {
    return new Promise((resolve) => {
      let elapsed = 0;
      const tick = (ticker) => {
        elapsed += ticker.deltaMS;
        const t = Math.min(1, elapsed / ms);
        frame(t);
        if (t < 1) return;
        this.stopTick(tick);
        resolve();
      };
      this.startTick(tick);
      frame(0);
    });
  }

  wait(ms) {
    return this.tween(ms, () => {});
  }

  // --- Opening and closing ---

  // Builds the screen over `parent` (`width` x `height`) and fades it in:
  // `left` and `right` are each { tile ({ texture } - see Figure.snapshot),
  // lizard (its picture, facing the other, centered on its tile), radius
  // (the tile's), avatar (its head's picture), calm (what it does on its
  // own - see helpers/calm.js getCalm), body (a sniffer's: { tip, rotation,
  // scale } - where in the picture its tongue comes out, see
  // PredationScenario.snapshotFighter) } - the lizard that started
  // the fight on the left; `background` the whole screen of the map as it
  // is now, and `focus` ({ x, y }, on screen) where on it the fight is: the
  // map zooms in on that, blurs and darkens, and stays behind the fight,
  // slowly drifting (or plain black, without one). Covers everything on
  // the screen and blocks every click on it.
  async open(parent, width, height, { left, right, background, focus }) {
    const { Container } = this;
    const { options } = this;
    // The size the content is laid out for (width, height) and the size of
    // the screen under it (screenWidth, screenHeight) - they part when the
    // screen is resized while it's open, see fit().
    this.width = width;
    this.height = height;
    this.screenWidth = width;
    this.screenHeight = height;
    this.backgroundTexture = background;
    this.sides = { left, right };
    const view = new Container();
    view.eventMode = "static";
    view.hitArea = { contains: () => true };
    this.view = view;
    this.createBackground(background, focus);
    this.content = new Container();
    view.addChild(this.backdrop, this.content);
    parent.addChild(view);

    this.scaleWidth = Math.min(
      width * options.scaleWidth,
      options.maxScaleWidth,
    );
    // The fighters in the middle of the screen, the slot between them -
    // as big as fits between the header and the panel, and across.
    const middleY = height / 2;
    const panelHeight = options.tokenRadius * 2 + 64;
    const panelY = height - panelHeight / 2 - 16;
    const gap = options.slotRadius + 30;
    // A lizard, fitted to its tile (see createFighter), may reach a little
    // past it.
    const reach = 1.1;
    const fighterSize = Math.max(
      60,
      Math.min(
        Math.min(width, height) * options.fighterSize,
        (width / 2 - gap - 16) / (0.5 + reach / 2),
        ((middleY - options.headerHeight) * 2) / reach,
        ((panelY - panelHeight / 2 - middleY) * 2) / reach,
      ),
    );
    const offset = gap + fighterSize / 2;
    this.fighters = {
      left: this.createFighter(left, fighterSize),
      right: this.createFighter(right, fighterSize),
    };
    // The two don't flick their tongues together - the right one later.
    this.fighters.right.sniffClock =
      (this.fighters.right.calm.sniff?.everyMs ?? 0) * 0.65;
    this.fighters.left.view.position.set(width / 2 - offset, middleY);
    this.fighters.right.view.position.set(width / 2 + offset, middleY);
    this.createScale(width / 2, options.scaleY);
    this.createSlot(width / 2, middleY);
    this.createPanel(width / 2, panelY, panelHeight);
    // A try's result, big in the middle (see proclaim).
    this.banner = new Container();
    this.banner.position.set(width / 2, middleY);
    this.content.addChild(
      this.fighters.left.view,
      this.fighters.right.view,
      this.slot,
      this.scale,
      this.panel,
      this.banner,
    );
    // Every frame while it's open: the map drifting behind, the shimmer
    // over the scale, the pointer settling, the turn border and the slot
    // breathing (see animate).
    this.animator = (ticker) => this.animate(ticker.deltaMS);
    this.startTick(this.animator);

    // Opening: the map zooming in on the fight, going soft and dark; then
    // the fighters sliding in from the sides, the header dropping into
    // place.
    this.content.alpha = 0;
    await this.tween(options.zoomMs, (t) => {
      const eased = easeOutCubic(t);
      this.setZoom(eased);
      this.setShade(eased);
    });
    const homes = {
      left: this.fighters.left.view.x,
      right: this.fighters.right.view.x,
    };
    await this.tween(options.fadeMs, (t) => {
      const eased = easeOutCubic(t);
      this.content.alpha = eased;
      this.fighters.left.view.x = homes.left - (1 - eased) * 120;
      this.fighters.right.view.x = homes.right + (1 - eased) * 120;
      this.scale.y = options.scaleY - (1 - eased) * 40;
      this.slot.scale.set(0.6 + 0.4 * eased);
    });
    this.isOpen = true;
  }

  // The screen has been resized while this is open: the backdrop is drawn
  // anew for the new size, and everything on it keeps its layout - it is
  // scaled as a whole to fit the new screen, and centered.
  fit(width, height) {
    if (!this.view || !this.content) return;
    const { elapsed, mapZoom, shadeAmount } = this;
    const focus = this.focus && {
      x: (this.focus.x * width) / this.screenWidth,
      y: (this.focus.y * height) / this.screenHeight,
    };
    this.screenWidth = width;
    this.screenHeight = height;
    const old = this.backdrop;
    this.view.removeChild(old);
    old.destroy({ children: true });
    this.createBackground(this.backgroundTexture, focus);
    this.view.addChildAt(this.backdrop, 0);
    this.elapsed = elapsed;
    this.setZoom(mapZoom ?? 0);
    this.setShade(shadeAmount ?? 0);
    const scale = Math.min(width / this.width, height / this.height);
    this.content.scale.set(scale);
    this.content.position.set(
      (width - this.width * scale) / 2,
      (height - this.height * scale) / 2,
    );
  }

  // Fades the screen out - the map coming back sharp and zooming back out
  // to just as it is on the field - and takes it down.
  async close() {
    if (!this.view) return;
    this.isOpen = false;
    await this.tween(this.options.fadeMs, (t) => {
      this.content.alpha = 1 - t;
    });
    await this.tween(this.options.zoomMs, (t) => {
      const back = 1 - easeInOutSine(t);
      this.setZoom(back);
      this.setShade(back);
    });
    this.stopTick(this.animator);
    this.view.destroy({ children: true });
    this.view = null;
  }

  // What's behind the fight (this.backdrop): black, covering everything
  // on the screen, the map `background` shows over it - zooming in on
  // `focus` (see setZoom), a blur over it, darkened, the edges darker
  // still.
  createBackground(background, focus) {
    const { Container, Graphics, Sprite } = this;
    const width = this.screenWidth;
    const height = this.screenHeight;
    this.backdrop = new Container();
    const black = new Graphics()
      .rect(0, 0, width, height)
      .fill({ color: this.options.backdropColor });
    this.backdrop.addChild(black);
    this.map = null;
    if (background) {
      const map = new Sprite(background);
      this.focus = focus ?? { x: width / 2, y: height / 2 };
      map.anchor.set(this.focus.x / width, this.focus.y / height);
      map.position.set(this.focus.x, this.focus.y);
      map.width = width;
      map.height = height;
      this.mapScale = map.scale.x;
      this.mapZoom = 0;
      this.blurFilter = new this.BlurFilter({ strength: 0, quality: 4 });
      map.filters = [this.blurFilter];
      this.map = map;
      this.backdrop.addChild(map);
    }
    this.shade = new Graphics()
      .rect(0, 0, width, height)
      .fill({ color: 0x000000 });
    // A vignette: rings of shadow, thicker toward the edges.
    const vignette = new Graphics();
    // Many thin, faint rings - no bands showing between them.
    const rings = 48;
    const step = (Math.min(width, height) * 0.22) / rings;
    for (let ring = 0; ring < rings; ring += 1) {
      const inset = ring * step + step / 2;
      vignette
        .rect(inset, inset, width - inset * 2, height - inset * 2)
        .stroke({
          width: step + 0.5,
          color: 0x000000,
          alpha: 0.06 * (1 - ring / rings) ** 1.5,
        });
    }
    this.backdrop.addChild(this.shade, vignette);
    this.vignette = vignette;
    this.elapsed = 0;
    this.setShade(0);
  }

  // How far the map has zoomed in: 0 - just as it is on the field, 1 -
  // `zoom` times as close, the fight's spot in the middle of the screen,
  // drifting (see animate).
  setZoom(amount) {
    this.mapZoom = amount;
    this.placeMap();
  }

  placeMap() {
    if (!this.map) return;
    const amount = this.mapZoom;
    const t = this.elapsed / 1000;
    const zoom = 1 + (this.options.zoom - 1) * amount;
    const breath = 1 + amount * (0.04 + 0.02 * Math.sin(t / 3.1));
    this.map.scale.set(this.mapScale * zoom * breath);
    const drift = {
      x: Math.sin(t / 4.3) * this.screenWidth * 0.01,
      y: Math.cos(t / 3.7) * this.screenHeight * 0.01,
    };
    // Toward the middle of the screen - but never so far that an edge of
    // the picture comes into view.
    const scale = zoom * breath;
    const cover = (target, focus, size) =>
      Math.min(focus * scale, Math.max(size - (size - focus) * scale, target));
    this.map.position.set(
      cover(
        this.focus.x +
          (this.screenWidth / 2 - this.focus.x + drift.x) * amount,
        this.focus.x,
        this.screenWidth,
      ),
      cover(
        this.focus.y +
          (this.screenHeight / 2 - this.focus.y + drift.y) * amount,
        this.focus.y,
        this.screenHeight,
      ),
    );
  }

  // How far the backdrop has come up: 0 - the map as it is on the field, 1
  // - blurred and darkened behind the fight (plain black, without one).
  // Either way nothing of the screen under it shows.
  setShade(amount) {
    this.shadeAmount = amount;
    if (this.map) {
      this.backdrop.children[0].alpha = 1;
      this.map.alpha = 1;
      this.blurFilter.strength = this.options.blur * amount;
      this.shade.alpha = this.options.shadeAlpha * amount;
    } else {
      this.backdrop.children[0].alpha = amount;
      this.shade.alpha = 0;
    }
    this.vignette.alpha = amount;
  }

  // One frame of what moves on its own: the map slowly drifting and
  // breathing behind the fight, the shimmer sweeping over the scale's
  // colored share, the pointer swinging back upright and its trail fading,
  // the turn border and the slot's halo breathing, the fighters' calm moves
  // (see playCalm).
  animate(deltaMS) {
    this.elapsed += deltaMS;
    const t = this.elapsed / 1000;
    this.placeMap();
    if (this.shimmer) {
      const sweep = (t % 1.8) / 1.8;
      this.shimmer.x = (sweep * 1.6 - 0.8) * this.scaleWidth;
    }
    if (this.fang && !this.rolling) {
      this.pointerTilt *= 0.86;
      this.fang.rotation = this.pointerTilt;
      this.drawTrail();
    }
    const breath = 0.5 + 0.5 * Math.sin(t * 4);
    // Once it's open - nothing's missed while it fades in.
    if (this.isOpen) {
      SIDES.forEach((side) => this.playCalm(this.fighters[side], deltaMS));
    }
    SIDES.forEach((side) => {
      const { border } = this.fighters[side];
      if (border.visible) border.alpha = 0.75 + 0.25 * breath;
    });
    this.slotHalo.alpha = this.slotWaiting ? 0.35 + 0.65 * breath : 0.25;
  }

  // --- Building ---

  // One side's fighter: its tile, corners rounded off, with the lizard on
  // it, as big as `size` - a yellow border round the tile while it's its
  // turn (see setTurn).
  createFighter(side, size) {
    const { Container, Graphics, Sprite } = this;
    const { turnColor, tileCorner } = this.options;
    const view = new Container();
    const scale = size / (side.radius * 2);
    const radius = side.radius * scale;
    const corner = radius * tileCorner;
    const shadow = roundHex(new Graphics(), radius * 1.02, corner).fill({
      color: 0x000000,
      alpha: 0.45,
    });
    shadow.position.set(4, 8);
    const tile = new Sprite(side.tile.texture);
    tile.anchor.set(0.5);
    tile.scale.set(scale);
    const mask = roundHex(new Graphics(), radius * 0.985, corner).fill({
      color: 0xffffff,
    });
    tile.mask = mask;
    const rim = roundHex(new Graphics(), radius * 0.985, corner).stroke({
      width: 3,
      color: 0x000000,
      alpha: 0.45,
    });
    const border = roundHex(new Graphics(), radius * 1.04, corner * 1.04)
      .stroke({ width: 14, color: turnColor, alpha: 0.25 })
      .stroke({ width: 6, color: turnColor });
    border.visible = false;
    // Rings spreading on the water round a swimmer (see playCalm).
    const ripples = new Graphics();
    // The lizard as long as lizardFill of its tile's width (pointy-top: the
    // flats √3·radius apart) - a hatchling no smaller than a grown one -
    // and never much taller than the tile. In a layer of its own, in the
    // picture's units, that bobs and sways (see playCalm) - its tongue
    // under it, out of its snout (see playSniff).
    const lizard = new Sprite(side.lizard);
    lizard.anchor.set(0.5);
    const lizardLayer = new Container();
    const lizardScale = Math.min(
      (radius * Math.sqrt(3) * this.options.lizardFill) / lizard.texture.width,
      (radius * 2.1) / lizard.texture.height,
    );
    lizardLayer.scale.set(lizardScale);
    const tongue = new Graphics();
    if (side.body) {
      tongue.position.set(side.body.tip.x, side.body.tip.y);
      tongue.rotation = side.body.rotation;
      tongue.scale.set(side.body.scale);
    }
    lizardLayer.addChild(tongue, lizard);
    view.addChild(shadow, tile, mask, ripples, rim, border, lizardLayer);
    const calm = side.calm ?? {};
    return {
      view,
      border,
      lizard,
      lizardLayer,
      lizardScale,
      tongue,
      ripples,
      // How far a ring spreads: out to the tile's flats.
      rippleRadius: radius * Math.cos(Math.PI / 6) * 0.95,
      body: side.body,
      calm,
      calmElapsed: 0,
      // The first flick soon, so it's seen.
      sniffClock: (calm.sniff?.everyMs ?? 0) * 0.3,
      sniffElapsed: -1,
      rippleClock: 0,
      rippleAges: [0],
    };
  }

  // One frame of `fighter`'s calm moves (see open's `calm`): bobbing and
  // swaying, rings on the water round it, its tongue flicking.
  playCalm(fighter, deltaMS) {
    const { bob, sway, ripplesEveryMs, sniff } = fighter.calm;
    fighter.calmElapsed += deltaMS;
    const wave = (periodMs) =>
      Math.sin((fighter.calmElapsed / periodMs) * Math.PI * 2);
    fighter.lizardLayer.scale.set(
      fighter.lizardScale * (bob ? 1 + bob.amount * wave(bob.periodMs) : 1),
    );
    fighter.lizardLayer.rotation = sway ? sway.amount * wave(sway.periodMs) : 0;
    if (ripplesEveryMs) this.playRipples(fighter, deltaMS, ripplesEveryMs);
    if (sniff && fighter.body) this.playSniff(fighter, deltaMS, sniff);
  }

  // A ring every `everyMs`, each spreading from round the lizard out to
  // the tile's edge, fading as it goes.
  playRipples(fighter, deltaMS, everyMs) {
    const { rippleColor, rippleLifeMs } = this.options;
    fighter.rippleClock += deltaMS;
    if (fighter.rippleClock >= everyMs) {
      fighter.rippleClock -= everyMs;
      fighter.rippleAges.push(0);
    }
    fighter.rippleAges = fighter.rippleAges
      .map((age) => age + deltaMS)
      .filter((age) => age < rippleLifeMs);
    fighter.ripples.clear();
    fighter.rippleAges.forEach((age) => {
      const t = age / rippleLifeMs;
      fighter.ripples
        .circle(0, 0, fighter.rippleRadius * (0.35 + 0.65 * Math.sqrt(t)))
        .stroke({ width: 2.5, color: rippleColor, alpha: 0.55 * (1 - t) });
    });
  }

  // A tongue flick every sniff.everyMs, drawn by sniff.draw in the body's
  // units, its root at the snout's tip (the tongue's pivot).
  playSniff(fighter, deltaMS, sniff) {
    if (fighter.sniffElapsed < 0) {
      fighter.sniffClock -= deltaMS;
      if (fighter.sniffClock > 0) return;
      fighter.sniffClock = sniff.everyMs;
      fighter.sniffElapsed = 0;
    }
    fighter.sniffElapsed += deltaMS;
    fighter.tongue.clear();
    if (fighter.sniffElapsed >= sniff.durationMs) {
      fighter.sniffElapsed = -1;
      return;
    }
    sniff.draw(fighter.tongue, fighter.sniffElapsed);
    fighter.tongue.pivot.set(sniff.tip.x, sniff.tip.y);
  }

  // The scale in the header: a bronze frame round a dark groove, the bar
  // in it (see drawBar) - glossy, a shimmer sweeping over its colored
  // share - ticks cut into the frame every tenth, 0, 50 and 100 under it;
  // the pointer over it all (see createPointer); each lizard's avatar at
  // its own end, whose turn it is lit (see setTurn).
  createScale(x, y) {
    const { Container, Graphics } = this;
    const { barHeight, bronze } = this.options;
    const width = this.scaleWidth;
    const half = width / 2;
    const top = -barHeight / 2;
    this.scale = new Container();
    this.scale.position.set(x, y);

    // The frame: a slab of the tokens' stone (see drawStoneBar); the
    // groove cut into it.
    const frame = new Graphics();
    this.drawStoneBar(frame, width + 28, barHeight + 24);
    const grooveWidth = width + 6;
    const grooveHeight = barHeight + 6;
    const groove = createCarving(
      Container,
      barHeight,
      this.stoneTone,
      (color) =>
        new Graphics()
          .roundRect(
            -grooveWidth / 2,
            -grooveHeight / 2,
            grooveWidth,
            grooveHeight,
            grooveHeight / 2,
          )
          .fill({ color }),
      { depth: 1.5 },
    );
    const grooveFloor = new Graphics()
      .roundRect(
        -grooveWidth / 2,
        -grooveHeight / 2,
        grooveWidth,
        grooveHeight,
        grooveHeight / 2,
      )
      .fill({ color: 0x1b1a18 });
    this.bar = new Graphics();
    // The shimmer: a slanted band of light, sweeping over the colored share
    // only (its mask - see drawBar).
    this.zoneMask = new Graphics();
    this.shimmer = new Graphics()
      .poly([-18, top, 18, top, 0, -top, -36, -top])
      .fill({ color: 0xffffff, alpha: 0.35 });
    this.shimmer.mask = this.zoneMask;
    // Gloss over the top half of the bar.
    const gloss = new Graphics()
      .roundRect(-half + 3, top + 2, width - 6, barHeight * 0.42, barHeight / 3)
      .fill({ color: 0xffffff, alpha: 0.22 });
    // Ticks cut into the stone below the groove: dark, lit along their
    // lower edge; the longer ones every half with their numbers.
    const ticks = new Graphics();
    for (let i = 0; i <= 10; i += 1) {
      const tx = -half + (width * i) / 10;
      const long = i % 5 === 0;
      const from = -top + 6;
      const to = -top + (long ? 13 : 10);
      ticks
        .moveTo(tx, from)
        .lineTo(tx, to)
        .stroke({ width: long ? 2.2 : 1.4, color: 0x1e1c1a })
        .moveTo(tx + 1, from)
        .lineTo(tx + 1, to)
        .stroke({ width: 1, color: 0xffffff, alpha: 0.35 });
    }
    const numbers = [0, 50, 100].map((value) => {
      const label = this.createText(`${value}`, 12, true);
      label.alpha = 0.7;
      label.position.set(-half + (width * value) / 100, -top + 30);
      return label;
    });
    const iconX = half + 30 + this.options.turnIconRadius;
    this.turnIcons = {
      left: this.createAvatar("left", this.options.turnIconRadius, 5),
      right: this.createAvatar("right", this.options.turnIconRadius, 5),
    };
    this.turnIcons.left.position.set(-iconX, 0);
    this.turnIcons.right.position.set(iconX, 0);
    SIDES.forEach((side) => this.setAvatarActive(this.turnIcons[side], false));
    this.scale.addChild(
      frame,
      groove,
      grooveFloor,
      this.bar,
      this.zoneMask,
      this.shimmer,
      gloss,
      ticks,
      ...numbers,
      this.turnIcons.left,
      this.turnIcons.right,
    );
    this.createPointer();
    this.drawBar("idle");
    this.setPointer(0.5);
  }

  // A slab of the tokens' stone (see drawStoneHexagon), `width` x
  // `height`, round-ended, around its origin: mottled, speckled and
  // scratched, a chiselled rim lit along the top and shaded along the
  // bottom, a dark edge. Keeps its tone in this.stoneTone, for what's cut
  // into it.
  drawStoneBar(graphics, width, height) {
    const random = createRandom(seedOf("scale"));
    const tone = getStoneTone(STONE_COLOR, random);
    this.stoneTone = tone;
    const half = width / 2;
    const radius = height / 2;
    const rect = () =>
      graphics.roundRect(-half, -radius, width, height, radius);
    rect().fill({ color: tone });
    // A point on the slab, kept `margin` in from its edge.
    const inside = (margin) => [
      (random() * 2 - 1) * (half - radius),
      (random() * 2 - 1) * Math.max(0, radius - margin),
    ];
    for (let blotch = 0; blotch < 14; blotch += 1) {
      const size = radius * (0.4 + random() * 0.5);
      const [x, y] = inside(size);
      graphics.circle(x, y, size).fill({
        color: random() < 0.5 ? 0xffffff : 0x000000,
        alpha: 0.04 + random() * 0.05,
      });
    }
    for (let speck = 0; speck < 90; speck += 1) {
      const [x, y] = inside(2);
      drawSpeck(graphics, x, y, rollSpeck(random), radius * 2.2);
    }
    for (let scratch = 0; scratch < 6; scratch += 1) {
      const [x, y] = inside(4);
      const length = radius * (0.6 + random());
      const angle = (random() - 0.5) * 1.2;
      const line = rollScratch(random);
      strokeScratch(
        graphics,
        scratchPath(
          [x, y],
          [x + Math.cos(angle) * length, y + Math.sin(angle) * length],
          line,
        ),
        radius * 2.2,
        line,
      );
    }
    // The chiselled rim: lit along the top, shaded along the bottom.
    const rim = height * 0.12;
    graphics
      .roundRect(
        -half + rim / 2,
        -radius + rim / 2,
        width - rim,
        height - rim,
        radius - rim / 2,
      )
      .stroke({ width: rim, color: 0xffffff, alpha: 0.12 });
    graphics
      .moveTo(-half + radius, radius - rim / 2)
      .lineTo(half - radius, radius - rim / 2)
      .stroke({ width: rim, color: 0x000000, alpha: 0.22, cap: "round" })
      .moveTo(-half + radius, -radius + rim / 2)
      .lineTo(half - radius, -radius + rim / 2)
      .stroke({ width: rim, color: 0xffffff, alpha: 0.18, cap: "round" });
    rect().stroke({ width: 2, color: STONE_EDGE_COLOR });
  }

  // `which` side's head in a circle of `radius`, ringed in the turn's
  // yellow - for the avatars by the scale (see setTurn).
  createAvatar(which, radius, ringWidth) {
    const { Container, Graphics, Sprite } = this;
    const avatar = new Container();
    const back = new Graphics().circle(0, 0, radius).fill({ color: 0x2a2a2a });
    const head = new Sprite(this.sides[which].avatar);
    head.anchor.set(0.5);
    head.width = radius * 2;
    head.height = radius * 2;
    const mask = new Graphics().circle(0, 0, radius).fill({ color: 0xffffff });
    head.mask = mask;
    const ring = new Graphics()
      .circle(0, 0, radius + ringWidth * 1.5)
      .stroke({
        width: ringWidth * 2,
        color: this.options.turnColor,
        alpha: 0.25,
      })
      .circle(0, 0, radius)
      .stroke({ width: ringWidth, color: this.options.turnColor });
    // While it isn't its turn: a plain dark ring instead (see
    // setAvatarActive).
    const plainRing = new Graphics()
      .circle(0, 0, radius)
      .stroke({ width: ringWidth, color: 0x3a3a3a });
    plainRing.visible = false;
    avatar.addChild(back, head, mask, ring, plainRing);
    avatar.ring = ring;
    avatar.plainRing = plainRing;
    return avatar;
  }

  // `avatar` (see createAvatar) lit - yellow ring, full size - or dimmed.
  setAvatarActive(avatar, active) {
    avatar.ring.visible = active;
    avatar.plainRing.visible = !active;
    avatar.alpha = active ? 1 : 0.5;
    avatar.scale.set(active ? 1 : 0.85);
  }

  // The pointer: an ivory fang hanging from a bronze ring over the scale,
  // swinging as it goes (see setPointer, animate), a beam of light down
  // through the bar from its tip, a trail of fading ghosts behind it, and
  // under the bar a badge with its value, ringed in the color of the share
  // it's over. A burst of light where it stops (see burst).
  createPointer() {
    const { Container, Graphics } = this;
    const { barHeight, bronze, ivory } = this.options;
    const top = -barHeight / 2;
    this.trail = new Graphics();
    this.pointer = new Container();
    const beam = new Graphics()
      .rect(-4, top - 2, 8, barHeight + 4)
      .fill({ color: 0xffffff, alpha: 0.18 })
      .rect(-1.2, top - 2, 2.4, barHeight + 4)
      .fill({ color: 0xffffff, alpha: 0.95 });
    // The fang swings from its ring: its pivot there.
    const ringY = top - 46;
    this.fang = new Container();
    this.fang.position.set(0, ringY);
    this.ivoryFill = this.gradient([
      [0, ivory[0]],
      [1, ivory[1]],
    ]);
    const tooth = new Graphics()
      .moveTo(-10, 8)
      .quadraticCurveTo(-11, 26, 0, 46 - 2)
      .quadraticCurveTo(11, 26, 10, 8)
      .quadraticCurveTo(0, 2, -10, 8)
      .closePath()
      .fill({ fill: this.ivoryFill })
      .stroke({ width: 2, color: 0x3a2c1a })
      .moveTo(-4, 12)
      .quadraticCurveTo(-5, 26, -1, 38)
      .stroke({ width: 2, color: 0xffffff, alpha: 0.8, cap: "round" });
    const ring = new Graphics()
      .circle(0, 0, 7)
      .stroke({ width: 4, color: bronze[1] })
      .circle(0, 0, 7)
      .stroke({ width: 1, color: 0x2b2114, alpha: 0.7 });
    this.fang.addChild(tooth, ring);
    this.pointerTilt = 0;
    // The badge under the bar, its value.
    this.badge = new Container();
    this.badge.position.set(0, -top + 62);
    this.badgeBack = new Graphics();
    this.pointerValue = this.createText("50", 17, true);
    this.badge.addChild(this.badgeBack, this.pointerValue);
    this.pointer.addChild(beam, this.fang, this.badge);
    this.bursts = new Container();
    this.scale.addChild(this.trail, this.pointer, this.bursts);
    this.history = [];
  }

  // A vertical gradient over what it fills, `stops` [offset, color] pairs.
  gradient(stops) {
    return new this.FillGradient({
      type: "linear",
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      colorStops: stops.map(([offset, color]) => ({ offset, color })),
      textureSpace: "local",
    });
  }

  // The slot between the fighters the chosen feature's token goes into: a
  // hexagon of the tokens' stone, studs on its sides, a dark well sunk in
  // it and a yellow halo that breathes while it waits for a token
  // (see chooseFeature, animate).
  createSlot(x, y) {
    const { Container, Graphics } = this;
    const { slotRadius, turnColor } = this.options;
    const corner = slotRadius * 0.2;
    this.slot = new Container();
    this.slot.position.set(x, y);
    this.slotHalo = new Graphics();
    for (let ring = 4; ring >= 1; ring -= 1) {
      roundHex(this.slotHalo, slotRadius + 6 + ring * 5, corner * 1.4).fill({
        color: turnColor,
        alpha: 0.07,
      });
    }
    // Cut from the tokens' stone, as the scale is.
    const frame = new Graphics();
    drawStoneHexagon(frame, slotRadius + 8, createRandom(seedOf("slot")), {
      tone: this.stoneTone,
      edgeColor: STONE_EDGE_COLOR,
    });
    const wellFill = this.gradient([
      [0, 0x050403],
      [1, 0x2a2219],
    ]);
    const well = roundHex(new Graphics(), slotRadius - 4, corner * 0.8)
      .fill({ fill: wellFill })
      .stroke({ width: 2, color: 0x000000, alpha: 0.9 });
    const inner = roundHex(
      new Graphics(),
      slotRadius - 12,
      corner * 0.6,
    ).stroke({
      width: 1.5,
      color: turnColor,
      alpha: 0.35,
    });
    this.slotStuds = new Graphics();
    const points = hexPoints(slotRadius + 1);
    for (let corner6 = 0; corner6 < 6; corner6 += 1) {
      const [px, py] = [points[corner6 * 2], points[corner6 * 2 + 1]];
      const [mx, my] = [
        (px + points[((corner6 + 1) % 6) * 2]) / 2,
        (py + points[((corner6 + 1) % 6) * 2 + 1]) / 2,
      ];
      this.slotStuds
        .circle(mx * 0.98, my * 0.98, 3)
        .fill({ color: 0xfff3c4 })
        .stroke({ width: 1, color: 0x2b2114 });
    }
    this.slot.addChild(this.slotHalo, frame, this.slotStuds, well, inner);
    this.slotWaiting = false;
  }

  // The panel at the bottom middle the tokens of whose turn it is lie in -
  // as the token panel on the field. `height` fits a token and its chance
  // under it.
  createPanel(x, y, height) {
    const { Container, Graphics } = this;
    this.panel = new Container();
    this.panel.position.set(x, y);
    this.panelHeight = height;
    this.panelBack = new Graphics();
    this.panelTokens = new Container();
    this.panel.addChild(this.panelBack, this.panelTokens);
    this.panel.alpha = 0;
  }

  createText(text, size, bold) {
    const label = new this.Text({
      text,
      style: {
        fill: this.options.textColor,
        fontFamily: "Georgia, serif",
        fontSize: size,
        fontWeight: bold ? "bold" : "normal",
        stroke: { color: 0x000000, width: 3 },
        align: "center",
      },
    });
    label.anchor.set(0.5);
    return label;
  }

  // --- The scale ---

  // The bar: `zone` null - halves in the two sides' colors, for who goes
  // first; "idle" - all dark, waiting for a pick; or { side, chance, color }
  // - that side's share of it in `color`, from its own end, as big as its
  // chance, the rest dark. The colors deepen toward the bar's ends; the
  // shimmer sweeps over the colored part (zoneMask).
  drawBar(zone) {
    const { barHeight, leftColor, rightColor } = this.options;
    const width = this.scaleWidth;
    const half = width / 2;
    const top = -barHeight / 2;
    const radius = barHeight / 2;
    this.zone = zone;
    this.bar.clear();
    this.zoneMask.clear();
    const deep = (color) => this.mix(color, 0x000000, 0.45);
    const bright = (color) => this.mix(color, 0xffffff, 0.15);
    const segment = (from, size, color) => {
      // Its color brightest nearest the middle of the bar.
      const steps = 8;
      for (let k = 0; k < steps; k += 1) {
        const x = from + (size * k) / steps;
        const middleness = 1 - Math.abs(x + size / steps / 2) / half;
        this.bar
          .rect(x, top, size / steps + 0.5, barHeight)
          .fill({ color: this.mix(deep(color), bright(color), middleness) });
      }
    };
    if (zone === "idle") {
      this.bar
        .roundRect(-half, top, width, barHeight, radius)
        .fill({ color: 0x2a2622 });
      return;
    }
    if (!zone) {
      segment(-half, half, leftColor);
      segment(0, half, rightColor);
      // The line between the halves.
      this.bar
        .rect(-1.5, top, 3, barHeight)
        .fill({ color: 0xffffff, alpha: 0.85 });
      this.zoneMask
        .roundRect(-half, top, width, barHeight, radius)
        .fill({ color: 0xffffff });
    } else {
      const share = width * zone.chance;
      const from = zone.side === "left" ? -half : half - share;
      this.bar
        .roundRect(-half, top, width, barHeight, radius)
        .fill({ color: 0x2a2622 });
      segment(from, share, zone.color);
      // A bright edge where the share ends.
      const edge = zone.side === "left" ? from + share : from;
      this.bar
        .rect(edge - 1.5, top, 3, barHeight)
        .fill({ color: 0xffffff, alpha: 0.9 });
      this.zoneMask.rect(from, top, share, barHeight).fill({ color: 0xffffff });
    }
    // The bar's ends rounded off: the corners outside the round end cut away
    // by drawing the groove's dark over them.
    [-1, 1].forEach((side) => {
      const x = side * half;
      this.bar
        .moveTo(x, top)
        .lineTo(x - side * radius, top)
        .arc(x - side * radius, 0, radius, -Math.PI / 2, Math.PI / 2, side < 0)
        .lineTo(x, -top)
        .closePath()
        .fill({ color: 0x0d0b09 });
    });
  }

  // `from` blended toward `to` by t (0..1), channel by channel.
  mix(from, to, t) {
    const channel = (shift) => {
      const a = (from >> shift) & 0xff;
      const b = (to >> shift) & 0xff;
      return Math.round(a + (b - a) * t) << shift;
    };
    return channel(16) | channel(8) | channel(0);
  }

  // Whether the pointer at `at` (0..1) is in the share of the bar `zone`
  // ({ side, chance }) gives its side - by the whole numbers on show: the
  // badge says 50 and the try's chance says 50% - it's in.
  isInside(zone, at) {
    const value = Math.round(at * 100);
    const share = Math.round(zone.chance * 100);
    return zone.side === "left" ? value <= share : value >= 100 - share;
  }

  // The color of the share of the bar at `at` (0..1): which half, for who
  // goes first; the try's color in its share, grey outside it; white while
  // it waits.
  colorAt(at) {
    const { zone } = this;
    if (zone === "idle") return 0xffffff;
    if (!zone) {
      return at < 0.5 ? this.options.leftColor : this.options.rightColor;
    }
    return this.isInside(zone, at) ? zone.color : 0x9e9e9e;
  }

  // The pointer at `at` (0 the left end .. 1 the right): the fang swinging
  // behind as it moves (the faster, the more), its trail, the badge with its
  // value (0..100) ringed in the color it's over.
  setPointer(at) {
    const x = (at - 0.5) * this.scaleWidth;
    const moved = this.pointer.x === undefined ? 0 : x - this.pointer.x;
    this.pointerAt = at;
    this.pointer.x = x;
    const swing = Math.max(-0.55, Math.min(0.55, -moved * 0.045));
    this.pointerTilt += (swing - this.pointerTilt) * 0.35;
    this.fang.rotation = this.pointerTilt;
    this.history.unshift(x);
    this.history.length = Math.min(this.history.length, 7);
    this.drawTrail();
    const color = this.colorAt(at);
    this.pointerValue.text = `${Math.round(at * 100)}`;
    this.badgeBack
      .clear()
      .poly([-7, -15, 7, -15, 0, -23])
      .fill({ color })
      .roundRect(-30, -15, 60, 30, 15)
      .fill({ color: 0x15110c, alpha: 0.92 })
      .stroke({ width: 2.5, color });
  }

  // Ghost fangs where the pointer just was, fading out - the faster it
  // went, the longer the trail.
  drawTrail() {
    const { barHeight } = this.options;
    const top = -barHeight / 2;
    this.trail.clear();
    this.history.slice(1).forEach((x, i) => {
      const alpha = 0.32 * (1 - i / 7);
      this.trail
        .poly([x - 7, top - 38, x + 7, top - 38, x, top - 4])
        .fill({ color: 0xfffbef, alpha });
    });
    if (!this.rolling)
      this.history.length = Math.max(1, this.history.length - 1);
  }

  // A ring of light bursting out of the bar at the pointer, in `color`, and
  // the fang bobbing down and up as it settles.
  burst(color) {
    const ring = new this.Graphics();
    ring.position.set(this.pointer.x, 0);
    this.bursts.addChild(ring);
    return this.tween(520, (t) => {
      const eased = easeOutCubic(t);
      ring
        .clear()
        .circle(0, 0, 8 + 56 * eased)
        .stroke({ width: 5 * (1 - t) + 1, color, alpha: 1 - t });
      this.fang.y =
        -this.options.barHeight / 2 - 46 + Math.sin(Math.PI * t) * 8;
      this.badge.scale.set(1 + 0.25 * Math.sin(Math.PI * t));
      if (t >= 1) ring.destroy();
    });
  }

  // The pointer swinging about the scale at random, slower and slower, for
  // a random while (rollMs), stopping at `final` - a few waypoints, each
  // stretch eased, each longer than the one before - and bursting there.
  // Resolves when it has settled.
  async rollPointer(final) {
    const [min, max] = this.options.rollMs;
    const duration = min + Math.random() * (max - min);
    const count = Math.max(4, Math.round(duration / 320));
    const points = [this.pointerAt];
    for (let i = 1; i < count; i += 1) points.push(Math.random());
    points.push(final);
    const weights = points.slice(1).map((_, i) => 1 + i * 0.35);
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    const ends = [];
    weights.reduce((sum, w) => {
      ends.push((sum + w) / totalWeight);
      return sum + w;
    }, 0);
    this.rolling = true;
    await this.tween(duration, (t) => {
      const leg = ends.findIndex((end) => t <= end);
      const index = leg === -1 ? ends.length - 1 : leg;
      const start = index === 0 ? 0 : ends[index - 1];
      const local = (t - start) / (ends[index] - start || 1);
      const from = points[index];
      const to = points[index + 1];
      this.setPointer(from + (to - from) * easeInOutSine(Math.min(1, local)));
    });
    this.rolling = false;
    await this.burst(this.colorAt(final));
  }

  // --- The fight's steps ---

  // Who goes first: the bar in halves, the pointer rolls - the half it
  // stops in wins - its tile swelling a little, and its turn marked (see
  // setTurn). Resolves with "left" or "right".
  async rollInitiative() {
    this.drawBar(null);
    const final = Math.random();
    await this.rollPointer(final);
    const first = final < 0.5 ? "left" : "right";
    await this.pulse(this.fighters[first].view);
    this.setTurn(first);
    return first;
  }

  // Marks `which` side's turn (null - nobody's): its tile bordered in
  // yellow, its avatar by the scale lit, the other's dimmed.
  setTurn(which) {
    SIDES.forEach((side) => {
      this.fighters[side].border.visible = side === which;
    });
    if (this.turnSide === which) return;
    this.turnSide = which;
    SIDES.forEach((side) =>
      this.setAvatarActive(this.turnIcons[side], side === which),
    );
    if (!which) return;
    // Its avatar popping as its turn comes.
    const icon = this.turnIcons[which];
    this.tween(300, (t) => icon.scale.set(0.85 + 0.15 * easeOutBack(t)));
  }

  // `text` big in the middle of the screen, over the slot - a try's
  // result (see proclaim): a success in gold, glowing in `color`, a burst of
  // light and sparks behind it; anything else ("Failed!") in grey stone,
  // dropping in with a thud and a puff of dust.
  say(text, color = this.options.textColor, ms = this.options.resultMs) {
    return this.proclaim(text, { success: false, color, ms });
  }

  async proclaim(text, { success, color, ms = this.options.resultMs }) {
    const { Graphics, Container } = this;
    const { options } = this;
    const size = Math.min(
      Math.min(this.width, this.height) * options.resultSize,
      options.maxResultSize,
    );
    const fill = success
      ? this.gradient([
          [0, 0xfffbe6],
          [0.45, 0xffd54f],
          [0.55, 0xf4b400],
          [1, 0x9a6a00],
        ])
      : this.gradient([
          [0, 0xf2f2f2],
          [0.5, 0xa8a8a8],
          [1, 0x505050],
        ]);
    const label = new this.Text({
      text: text.toUpperCase(),
      style: {
        fontFamily: RESULT_FONT,
        fontWeight: "900",
        fontSize: size,
        letterSpacing: size * 0.04,
        fill,
        stroke: { color: 0x160f06, width: size * 0.1, join: "round" },
        dropShadow: {
          color: success ? color : 0x000000,
          alpha: success ? 1 : 0.8,
          blur: size * (success ? 0.3 : 0.12),
          distance: success ? 0 : size * 0.06,
          angle: Math.PI / 2,
        },
        padding: size * 0.5,
      },
    });
    label.anchor.set(0.5);
    // Never wider than the screen.
    const fit = Math.min(1, (this.width * 0.92) / label.width);
    const behind = new Graphics();
    const holder = new Container();
    holder.addChild(behind, label);
    this.banner.addChild(holder);

    if (success) {
      // Rays of light turning behind it and sparks flying out.
      const sparks = Array.from({ length: 16 }, (_, i) => ({
        angle: (i / 16) * Math.PI * 2 + Math.random() * 0.3,
        reach: size * (1.6 + Math.random() * 1.6),
        radius: size * (0.04 + Math.random() * 0.04),
      }));
      const drawBurst = (t) => {
        behind.clear();
        const rays = 14;
        const spin = t * 0.6;
        const length = size * (1.2 + 1.4 * easeOutCubic(Math.min(1, t * 2)));
        for (let i = 0; i < rays; i += 1) {
          const angle = spin + (i / rays) * Math.PI * 2;
          const half = Math.PI / rays / 2;
          behind
            .moveTo(0, 0)
            .lineTo(
              Math.cos(angle - half) * length,
              Math.sin(angle - half) * length,
            )
            .lineTo(
              Math.cos(angle + half) * length,
              Math.sin(angle + half) * length,
            )
            .closePath()
            .fill({ color, alpha: 0.22 * (1 - t) });
        }
        behind.circle(0, 0, size * 0.9).fill({ color, alpha: 0.18 * (1 - t) });
        sparks.forEach((spark) => {
          const out = easeOutCubic(Math.min(1, t * 1.4));
          const x = Math.cos(spark.angle) * spark.reach * out;
          const y = Math.sin(spark.angle) * spark.reach * out * 0.6;
          const r = spark.radius * (1 - t);
          behind
            .poly([x, y - r * 2.5, x + r, y, x, y + r * 2.5, x - r, y])
            .fill({ color: 0xfff3b0, alpha: 1 - t })
            .poly([x - r * 2.5, y, x, y - r, x + r * 2.5, y, x, y + r])
            .fill({ color: 0xfff3b0, alpha: 1 - t });
        });
      };
      const total = 420 + ms;
      let elapsed = 0;
      const burst = (ticker) => {
        elapsed += ticker.deltaMS;
        drawBurst(Math.min(1, elapsed / total));
      };
      this.startTick(burst);
      // Slammed in big, settling with a bounce and a little tilt.
      await this.tween(420, (t) => {
        holder.alpha = Math.min(1, t * 3);
        holder.scale.set(fit * (2.2 - 1.2 * easeOutBack(t)));
        label.rotation = -0.12 * (1 - t);
      });
      await this.tween(ms, (t) => {
        holder.scale.set(fit * (1 + 0.04 * Math.sin(t * Math.PI * 3)));
      });
      await this.tween(300, (t) => {
        holder.alpha = 1 - t;
        holder.y = -size * 0.5 * easeInOutSine(t);
        holder.scale.set(fit * (1 + 0.15 * t));
      });
      this.stopTick(burst);
    } else {
      // Dropping in from above, a thud of dust under it, a shake.
      const puffs = Array.from({ length: 10 }, (_, i) => ({
        x: (i / 9 - 0.5) * label.width * fit * 0.9,
        radius: size * (0.12 + Math.random() * 0.12),
      }));
      await this.tween(280, (t) => {
        holder.alpha = Math.min(1, t * 3);
        holder.scale.set(fit);
        holder.y = -size * 1.2 * (1 - t * t);
      });
      let landed = 0;
      const dust = (ticker) => {
        landed += ticker.deltaMS;
        const t = Math.min(1, landed / 700);
        behind.clear();
        puffs.forEach((puff) => {
          behind
            .circle(
              puff.x * (1 + 0.3 * t),
              size * 0.45 - size * 0.2 * t,
              puff.radius * (0.6 + t),
            )
            .fill({ color: 0x9e9e9e, alpha: 0.35 * (1 - t) });
        });
      };
      this.startTick(dust);
      await this.tween(360, (t) => {
        holder.x = Math.sin(t * Math.PI * 6) * size * 0.08 * (1 - t);
        label.rotation = Math.sin(t * Math.PI * 4) * 0.03 * (1 - t);
      });
      await this.wait(Math.max(0, ms - 360));
      await this.tween(300, (t) => {
        holder.alpha = 1 - t;
        holder.y = size * 0.4 * easeInOutSine(t);
      });
      this.stopTick(dust);
    }
    holder.destroy({ children: true });
    fill.destroy();
  }

  // `which` side picks one of `options` ([{ feature, title, drawIcon,
  // color, chance }]) for its try: they're laid out in the panel, and the
  // pick goes into the slot - dragged there, or double-clicked (a lizard
  // the player steers), or `autoPick` (one of `options`) after botThinkMs
  // (one it doesn't). Resolves with the option picked, its token sitting in
  // the slot.
  async chooseFeature(which, options, autoPick = null) {
    this.setTurn(which);
    this.drawBar("idle");
    const tokens = this.layoutPanel(options);
    this.slotWaiting = true;
    await this.tween(300, (t) => {
      this.panel.alpha = t;
    });
    const picked = await new Promise((resolve) => {
      if (autoPick) {
        this.wait(this.options.botThinkMs).then(() =>
          resolve(tokens.find((token) => token.option === autoPick)),
        );
        return;
      }
      tokens.forEach((token) => this.makeDraggable(token, resolve));
    });
    this.slotWaiting = false;
    tokens.forEach((token) => {
      token.view.eventMode = "none";
    });
    await this.flyToSlot(picked);
    // The token moves over into the slot; the panel, the rest of the
    // tokens with it, fades away.
    const { view } = picked;
    const at = this.slot.toLocal(view.getGlobalPosition());
    this.slot.addChild(view);
    view.position.set(at.x, at.y);
    await this.tween(250, (t) => {
      this.panel.alpha = 1 - t;
    });
    this.picked = picked;
    return picked.option;
  }

  // The tokens of `options` in a row in the panel, its back sized to them
  // - each token's chance under it inside the panel too. Returns [{ view,
  // option, home }].
  layoutPanel(options) {
    const { tokenRadius, tokenGap, turnColor } = this.options;
    this.panelTokens
      .removeChildren()
      .forEach((child) => child.destroy({ children: true }));
    const step = tokenRadius * 2 + tokenGap;
    const rowWidth = options.length * step - tokenGap;
    const width = Math.max(rowWidth, 160) + 48;
    const height = this.panelHeight;
    this.panelBack
      .clear()
      .roundRect(-width / 2, -height / 2, width, height, 16)
      .fill({ color: 0x000000, alpha: 0.35 })
      .stroke({ width: 2, color: turnColor, alpha: 0.6 });
    // The token and its chance (tokenRadius + 26 tall under its middle)
    // centered in the panel.
    const tokenY = -height / 2 + 14 + tokenRadius;
    return options.map((option, index) => {
      const view = this.createToken(option);
      const home = {
        x: -rowWidth / 2 + tokenRadius + index * step,
        y: tokenY,
      };
      view.position.set(home.x, home.y);
      this.panelTokens.addChild(view);
      return { view, option, home };
    });
  }

  // A stone token for `option` (the property screen's look): its icon cut
  // in, a border in its fight color, its chance under it.
  createToken(option) {
    const { Container, Graphics } = this;
    const { tokenRadius } = this.options;
    const view = new Container();
    const random = createRandom(seedOf(option.feature.id));
    const tone = getStoneTone(STONE_COLOR, random);
    const stone = new Graphics();
    drawStoneHexagon(stone, tokenRadius, random, {
      tone,
      edgeColor: STONE_EDGE_COLOR,
    });
    const carving = createCarving(Container, tokenRadius, tone, (color) => {
      const icon = new Graphics();
      option.drawIcon?.(icon, tokenRadius, color);
      return icon;
    });
    const border = new Graphics()
      .poly(hexPoints(tokenRadius))
      .stroke({ width: 3, color: option.color });
    const chance = this.createText(
      `${Math.round(option.chance * 100)}%`,
      14,
      true,
    );
    chance.position.set(0, tokenRadius + 14);
    view.addChild(stone, carving, border, chance);
    view.chance = chance;
    return view;
  }

  // Lets the player drag `token` onto the slot, or double-click it -
  // either way `resolve` is called with it. Dropped anywhere else, it goes
  // back home.
  makeDraggable(token, resolve) {
    const { view } = token;
    view.eventMode = "static";
    view.cursor = "grab";
    let dragging = null;
    let lastTap = 0;
    view.on("pointerdown", (event) => {
      const now = performance.now();
      if (now - lastTap < this.options.doubleTapMs) {
        resolve(token);
        return;
      }
      lastTap = now;
      const local = this.panelTokens.toLocal(event.global);
      dragging = { dx: view.x - local.x, dy: view.y - local.y };
      view.cursor = "grabbing";
      this.panelTokens.addChild(view);
      view.scale.set(1.08);
    });
    view.on("globalpointermove", (event) => {
      if (!dragging) return;
      const local = this.panelTokens.toLocal(event.global);
      view.position.set(local.x + dragging.dx, local.y + dragging.dy);
    });
    const drop = () => {
      if (!dragging) return;
      dragging = null;
      view.cursor = "grab";
      view.scale.set(1);
      const slot = this.panelTokens.toLocal(this.slot.getGlobalPosition());
      const near =
        Math.hypot(view.x - slot.x, view.y - slot.y) <
        this.options.slotRadius * 1.3;
      if (near) {
        resolve(token);
        return;
      }
      const from = { x: view.x, y: view.y };
      this.tween(240, (t) => {
        const eased = easeOutCubic(t);
        view.position.set(
          from.x + (token.home.x - from.x) * eased,
          from.y + (token.home.y - from.y) * eased,
        );
      });
    };
    view.on("pointerup", drop);
    view.on("pointerupoutside", drop);
  }

  // `token` gliding into the slot, growing to fill its well, settling
  // there with a little bounce - its chance hidden (the scale shows it).
  async flyToSlot(token) {
    const { view } = token;
    const target = this.panelTokens.toLocal(this.slot.getGlobalPosition());
    const from = { x: view.x, y: view.y, scale: view.scale.x };
    const size =
      ((this.options.slotRadius - 10) / this.options.tokenRadius) *
      this.slot.scale.x;
    await this.tween(460, (t) => {
      const eased = easeInOutSine(t);
      view.position.set(
        from.x + (target.x - from.x) * eased,
        from.y + (target.y - from.y) * eased - Math.sin(Math.PI * t) * 60,
      );
      view.scale.set(from.scale + (size - from.scale) * easeOutBack(t));
      view.chance.alpha = 1 - t;
    });
  }

  // `which` side's try with `option`: the bar showing its chance as its
  // share, from its end, in its color (see leftColor), the pointer rolling -
  // landing in the share is a success. The result shown, the token cleared
  // away. Resolves with whether it succeeded.
  async rollTry(which, option) {
    const zone = {
      side: which,
      chance: option.chance,
      color:
        which === "left" ? this.options.leftColor : this.options.rightColor,
    };
    this.drawBar(zone);
    // Always a whole number on the scale, as the badge shows it.
    const final = Math.round(Math.random() * 100) / 100;
    await this.rollPointer(final);
    const success = this.isInside(zone, final);
    if (success) await this.pulse(this.fighters[which].view);
    await this.proclaim(tr(success ? "fight.success" : "fight.failed"), {
      success,
      color: zone.color,
    });
    await this.clearPick();
    return success;
  }

  // The token in the slot fading off, the panel cleared.
  async clearPick() {
    const view = this.picked?.view;
    await this.tween(260, (t) => {
      if (view) view.alpha = 1 - t;
    });
    view?.destroy({ children: true });
    this.panelTokens
      .removeChildren()
      .forEach((child) => child.destroy({ children: true }));
    this.picked = null;
  }

  // --- Getaways: what a lizard that won with an escape does on its tile ---

  // What every getaway starts with (see runAway, swimAway, flyAway): the
  // lizard of `which` side's fighter, which way is away from the other (the
  // left one goes left, the right one right), the half turn over the top
  // that points its head that way, how far out past its tile's edge it goes
  // (in the lizard layer's units) - and a Graphics for what it kicks up,
  // dust, foam, wind, under it (see drawEffects, `puffs` its bits).
  prepareEscape(which) {
    const fighter = this.fighters[which];
    const { lizard, lizardLayer, lizardScale } = fighter;
    const away = which === "left" ? -1 : 1;
    // No tongue flicking on the way.
    fighter.sniffElapsed = -1;
    fighter.tongue.clear();
    fighter.sniffClock = Infinity;
    const effects = new this.Graphics();
    fighter.view.addChildAt(effects, fighter.view.getChildIndex(lizardLayer));
    return {
      fighter,
      lizard,
      lizardLayer,
      lizardScale,
      away,
      // The left one's head swings up and over to the left
      // (counter-clockwise), the right one's to the right.
      turn: Math.PI * away,
      start: lizard.rotation,
      reach: (fighter.rippleRadius * 3) / lizardScale,
      effects,
      puffs: [],
      // Time to the next bit.
      next: 0,
    };
  }

  // Adds a bit to `escape`'s effects: { kind ("dust", "ring", "foam" or
  // "streak"), x, y (on the tile, in its pixels), size, life (ms), dir (a
  // streak's way) }.
  addPuff(escape, puff) {
    escape.puffs.push({ age: 0, dir: escape.away, ...puff });
  }

  // `escape`'s effects drawn, `deltaMS` older, the ones that have lived their
  // life gone: dust puffs swelling and thinning, rings spreading on the
  // water, foam shrinking, streaks of wind fading.
  drawEffects(escape, deltaMS) {
    const { effects, puffs } = escape;
    puffs.forEach((puff) => {
      puff.age += deltaMS;
    });
    escape.puffs = puffs.filter((puff) => puff.age < puff.life);
    effects.clear();
    escape.puffs.forEach(({ kind, x, y, age, life, size, dir }) => {
      const t = age / life;
      const fade = 1 - t;
      const grow = easeOutCubic(t);
      if (kind === "dust") {
        effects
          .circle(x, y, size * (0.5 + 1.1 * grow))
          .fill({ color: 0xe0d2ae, alpha: 0.5 * fade });
      } else if (kind === "ring") {
        const wide = size * (0.4 + 1.6 * grow);
        effects.ellipse(x, y, wide, wide * 0.55).stroke({
          width: 2.5 * fade + 0.5,
          color: this.options.rippleColor,
          alpha: 0.75 * fade,
        });
      } else if (kind === "foam") {
        effects
          .circle(x, y, size * (1 - 0.45 * t))
          .fill({ color: 0xffffff, alpha: 0.75 * fade });
      } else if (kind === "streak") {
        effects
          .moveTo(x, y)
          .lineTo(x - dir * size * (0.6 + 0.8 * grow), y)
          .stroke({
            width: 2,
            color: 0xffffff,
            alpha: 0.6 * fade,
            cap: "round",
          });
      }
    });
  }

  // The getaway over: the last bits of what it kicked up fading out, the
  // lizard gone (hidden), its effects taken down - `extra` nodes too.
  async finishEscape(escape, ...extra) {
    const { effects, lizard } = escape;
    lizard.visible = false;
    await this.tween(700, () => this.drawEffects(escape, 16));
    effects.destroy();
    extra.forEach((node) => node.destroy());
  }

  // The lizard on `which` side getting away on its legs (see
  // FIGHT_SUCCESS): it rears up and swings half a turn round on its tile,
  // over the top, until its head points away from the other - then it's off,
  // across its tile and out of it, faster and faster, its body wriggling as
  // it goes, dust kicked up behind it, fading as it leaves. Gone (hidden)
  // by the end. Resolves once it is.
  async runAway(which) {
    const escape = this.prepareEscape(which);
    const { lizard, lizardLayer, away, turn, start, reach } = escape;
    // Rearing up and turning round.
    await this.tween(420, (t) => {
      lizard.rotation = start + turn * easeInOutSine(t);
      lizard.scale.set(1 + 0.12 * Math.sin(Math.PI * t));
      lizard.x = -away * 16 * Math.sin(Math.PI * t);
      this.drawEffects(escape, 16);
    });
    lizard.scale.set(1);
    // Off: speeding up, wriggling, kicking up dust.
    let last = 0;
    const runMs = 1000;
    await this.tween(runMs, (t) => {
      const deltaMS = (t - last) * runMs;
      last = t;
      lizard.x = away * reach * (easeInCubic(t) * 0.75 + t * 0.25);
      // A wriggle down its body: swinging side to side faster as it speeds,
      // a little lean into the run.
      lizard.rotation =
        start + turn + Math.sin(t * 34) * 0.1 * (0.4 + t) + away * 0.05;
      lizard.alpha = t < 0.55 ? 1 : 1 - easeInOutSine((t - 0.55) / 0.45);
      escape.next -= deltaMS;
      if (escape.next <= 0 && t < 0.85) {
        escape.next = 55;
        this.addPuff(escape, {
          kind: "dust",
          x: lizard.x * lizardLayer.scale.x - away * 22,
          y: (Math.random() - 0.5) * 26,
          size: 7 + Math.random() * 6,
          life: 520,
        });
      }
      this.drawEffects(escape, deltaMS);
    });
    await this.finishEscape(escape);
  }

  // The lizard on `which` side pulling into its shell (see FIGHT_SUCCESS):
  // the picture of it out of its shell fading and shrinking toward the
  // middle as the one tucked in comes up in its place - head, legs and tail
  // drawn in - the shell bobbing a little, a ring spreading round it, and it
  // stays so, safe. Resolves once it's in.
  async hideInShell(which) {
    const fighter = this.fighters[which];
    const { lizard, lizardLayer } = fighter;
    const { hidden } = this.sides[which];
    if (!hidden) return;
    // No tongue flicking out of it.
    fighter.sniffElapsed = -1;
    fighter.tongue.clear();
    fighter.sniffClock = Infinity;
    const inside = new this.Sprite(hidden);
    inside.anchor.set(0.5);
    inside.alpha = 0;
    lizardLayer.addChildAt(inside, lizardLayer.getChildIndex(lizard) + 1);
    const ring = new this.Graphics();
    fighter.view.addChildAt(ring, fighter.view.getChildIndex(lizardLayer));
    const radius = fighter.rippleRadius * 0.7;
    await this.tween(650, (t) => {
      const eased = easeInOutSine(t);
      // The lizard drawing in: smaller toward the middle, out of the picture.
      lizard.scale.set(1 - 0.38 * eased);
      lizard.alpha = 1 - easeInOutSine(Math.min(1, t * 1.4));
      inside.alpha = easeInOutSine(Math.max(0, (t - 0.15) / 0.85));
      // The shell settling down over it: a bob, a bump as it lands.
      inside.scale.set(1 + 0.07 * Math.sin(Math.PI * t) - 0.02 * eased);
      ring
        .clear()
        .circle(0, 0, radius * (0.5 + 0.9 * easeOutCubic(t)))
        .stroke({
          width: 4 * (1 - t) + 0.5,
          color: 0xffffff,
          alpha: 0.55 * (1 - t),
        });
    });
    lizard.visible = false;
    inside.scale.set(0.98);
    ring.destroy();
    // The shell bobbing once more, as it comes to rest.
    await this.tween(260, (t) => {
      inside.scale.set(0.98 + 0.03 * Math.sin(Math.PI * t));
    });
  }

  // Puts the lizard's own figure (`node` - see Lizard.figure) in place of
  // the picture of it on `which` side, turned `facing` and put off its
  // middle by `center` as that was (see PredationScenario.snapshotFighter),
  // so what it does - digging in, say
  // (see Lizard.digBurrow) - is played by the lizard itself, as on the map.
  // No tongue flicking meanwhile. Hand the figure back with takeBack.
  hostLizard(which, node, facing, center) {
    const fighter = this.fighters[which];
    fighter.sniffElapsed = -1;
    fighter.tongue.clear();
    fighter.sniffClock = Infinity;
    fighter.lizard.visible = false;
    node.position.set(-center.x, -center.y);
    node.scale.set(1);
    node.rotation = facing;
    fighter.lizardLayer.addChild(node);
  }

  // Takes the figure given to hostLizard off the screen, the picture of the
  // lizard coming back in its place - `texture`, as it is now.
  takeBack(which, node, texture) {
    const fighter = this.fighters[which];
    fighter.lizardLayer.removeChild(node);
    fighter.lizard.texture = texture;
    fighter.lizard.visible = true;
  }

  // The lizard on `which` side has had its tail bitten off (see
  // PredationScenario.chompTail): it jolts, and the picture of it whole
  // gives way to the one with just the stump left (see
  // PredationScenario.snapshotFighter, `tailless`) - and it stays so. A red
  // ring spreads from it. Resolves once it's done.
  async dropTail(which) {
    const fighter = this.fighters[which];
    const { lizard, lizardLayer } = fighter;
    const { tailless } = this.sides[which];
    if (!tailless) return;
    const stump = new this.Sprite(tailless);
    stump.anchor.set(0.5);
    stump.rotation = lizard.rotation;
    stump.position.copyFrom(lizard.position);
    stump.scale.copyFrom(lizard.scale);
    stump.alpha = 0;
    lizardLayer.addChildAt(stump, lizardLayer.getChildIndex(lizard) + 1);
    const ring = new this.Graphics();
    fighter.view.addChildAt(ring, fighter.view.getChildIndex(lizardLayer));
    const radius = fighter.rippleRadius * 0.8;
    const scale = lizard.scale.x;
    await this.tween(420, (t) => {
      // A jolt, settling back.
      const jolt = 1 + 0.08 * Math.sin(Math.PI * t) * (1 - t);
      lizard.scale.set(scale * jolt);
      stump.scale.set(scale * jolt);
      stump.alpha = easeInOutSine(Math.min(1, t * 2.5));
      lizard.alpha = 1 - stump.alpha;
      ring
        .clear()
        .circle(0, 0, radius * (0.4 + 0.9 * easeOutCubic(t)))
        .stroke({
          width: 4 * (1 - t) + 0.5,
          color: 0xe53935,
          alpha: 0.6 * (1 - t),
        });
    });
    lizard.visible = false;
    ring.destroy();
    await this.wait(350);
  }

  // The lizard on `which` side swimming off on its fin: it dips and swings
  // round - a ring spreading where it was - then glides away over its tile,
  // low in the water, its body undulating slowly, a wake behind it of foam
  // and rings spreading on the water, sinking and fading as it goes. Gone
  // (hidden) by the end. Resolves once it is.
  async swimAway(which) {
    const escape = this.prepareEscape(which);
    const { lizard, lizardLayer, away, turn, start, reach } = escape;
    const ringAt = (x) =>
      this.addPuff(escape, {
        kind: "ring",
        x: x * lizardLayer.scale.x,
        y: (Math.random() - 0.5) * 16,
        size: 26 + Math.random() * 12,
        life: 900,
      });
    // Diving in and turning round.
    ringAt(0);
    await this.tween(360, (t) => {
      lizard.rotation = start + turn * easeInOutSine(t);
      lizard.scale.set(1 - 0.1 * Math.sin(Math.PI * t));
      this.drawEffects(escape, 16);
    });
    // Off: a smooth glide, rings and foam in its wake.
    let last = 0;
    const swimMs = 1250;
    await this.tween(swimMs, (t) => {
      const deltaMS = (t - last) * swimMs;
      last = t;
      lizard.x = away * reach * easeInOutSine(t);
      lizard.rotation = start + turn + Math.sin(t * 22) * 0.13;
      // Down into the water and out of sight.
      const sink = t < 0.4 ? 0 : easeInOutSine((t - 0.4) / 0.6);
      lizard.alpha = 1 - sink;
      lizard.scale.set(0.9 - 0.12 * sink);
      escape.next -= deltaMS;
      if (escape.next <= 0 && t < 0.9) {
        escape.next = 80;
        const behind = lizard.x * lizardLayer.scale.x - away * 30;
        for (let k = 0; k < 2; k += 1) {
          this.addPuff(escape, {
            kind: "foam",
            x: behind + (Math.random() - 0.5) * 12,
            y: (Math.random() - 0.5) * 30,
            size: 3 + Math.random() * 4,
            life: 600,
          });
        }
        if (Math.random() < 0.5) ringAt(lizard.x - away * 30);
      }
      this.drawEffects(escape, deltaMS);
    });
    await this.finishEscape(escape);
  }

  // The lizard on `which` side flying off on its wings: it crouches and
  // swings round on its tile, then pushes off - rising and growing as it
  // comes nearer the camera, beating its wings, away over its tile and out
  // of it, streaks of wind behind it, its shadow left on the tile behind,
  // shrinking and fading. Gone (hidden) by the end. Resolves once it is.
  async flyAway(which) {
    const escape = this.prepareEscape(which);
    const { lizard, lizardLayer, away, turn, start, reach } = escape;
    // The shadow on the tile, copying the lizard from the ground.
    const shadow = new this.Sprite(lizard.texture);
    shadow.anchor.set(0.5);
    shadow.tint = 0x000000;
    shadow.alpha = 0.3;
    shadow.rotation = start;
    lizardLayer.addChildAt(shadow, lizardLayer.getChildIndex(lizard));
    // Crouching, swinging round, gathering itself to jump.
    await this.tween(480, (t) => {
      const eased = easeInOutSine(t);
      lizard.rotation = start + turn * eased;
      shadow.rotation = lizard.rotation;
      // Down low, then up at the end.
      const squash = t < 0.7 ? 1 - 0.1 * Math.sin((Math.PI * t) / 0.7) : 1;
      lizard.scale.set(squash + (t > 0.7 ? 0.1 * ((t - 0.7) / 0.3) : 0));
      this.drawEffects(escape, 16);
    });
    // Off: up and away, bigger and bigger, wings beating.
    let last = 0;
    const flyMs = 1150;
    await this.tween(flyMs, (t) => {
      const deltaMS = (t - last) * flyMs;
      last = t;
      const run = easeInCubic(t) * 0.8 + t * 0.2;
      lizard.x = away * reach * run;
      lizard.y = -reach * 0.3 * easeOutCubic(t);
      const size = 1.1 + 0.7 * easeInOutSine(t);
      // The wings: a quick beat, squeezing the picture and letting it go.
      const beat = Math.sin(t * 64);
      lizard.scale.set(size * (1 + 0.035 * beat), size * (1 - 0.035 * beat));
      lizard.rotation = start + turn + Math.sin(t * 9) * 0.06;
      lizard.alpha = t < 0.6 ? 1 : 1 - easeInOutSine((t - 0.6) / 0.4);
      // The shadow stays on the ground, going where it goes but never up,
      // small and fading.
      shadow.x = lizard.x;
      shadow.rotation = lizard.rotation;
      shadow.scale.set(1 - 0.2 * t);
      shadow.alpha = 0.3 * (1 - t);
      escape.next -= deltaMS;
      if (escape.next <= 0 && t < 0.9) {
        escape.next = 45;
        const behind = lizard.x * lizardLayer.scale.x - away * 24;
        this.addPuff(escape, {
          kind: "streak",
          x: behind,
          y: lizard.y * lizardLayer.scale.x + (Math.random() - 0.5) * 70,
          size: 26 + Math.random() * 30,
          life: 380,
        });
      }
      this.drawEffects(escape, deltaMS);
    });
    await this.finishEscape(escape, shadow);
  }

  // `view` swelling and settling - a "that one!".
  pulse(view) {
    return this.tween(420, (t) => {
      view.scale.set(1 + 0.12 * Math.sin(Math.PI * t));
    });
  }
}
