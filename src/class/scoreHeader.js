import { tr } from "../core/i18n.js";

// Default look of a ScoreHeader - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  goldColor: 0xffd23f,
  darkColor: 0x3a2300,
  textColor: 0xffffff,
  accentColor: 0xff5d8f,
  // From Pixi - the number's gold gradient (plain gold without it).
  FillGradient: null,
  numberSize: 84,
  // The number's punch on every change, and the finish's rise.
  punchMs: 220,
  finishMs: 600,
};

const easeOutBack = (t) => {
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};

// Corners of a hexagon of `radius` round (0, 0), flattened - a scale.
const hexPoints = (radius) =>
  Array.from({ length: 6 }, (_, i) => {
    const angle = Math.PI / 6 + (i * Math.PI) / 3;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  }).flat();

// The top of the score screen (see ScoreScreen) - the part that celebrates:
// why the screen is up in small gold capitals, the total in huge gold digits
// that punch up with every step of the count, a rank title that
// swells (with a burst of sparks) as the total passes each rank's score, and
// how far the next one is, and - once the count is done - chips
// with the facts (phases, lizards alive, the stone) and a "NEW BEST!" badge
// if the best score fell. It knows nothing of the game: see set() and
// setTotal(). Its `view` has its origin at the top-middle.
export class ScoreHeader {
  constructor(Container, Graphics, Text, options = {}) {
    this.Container = Container;
    this.Graphics = Graphics;
    this.Text = Text;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const o = this.options;
    this.view = new Container();

    this.label = this.createText("", 15, o.goldColor, true);
    this.label.style.letterSpacing = 4;
    const fill = o.FillGradient
      ? new o.FillGradient({
          type: "linear",
          start: { x: 0, y: 0 },
          end: { x: 0, y: 1 },
          colorStops: [
            { offset: 0, color: "#fffbe0" },
            { offset: 0.45, color: "#ffd23f" },
            { offset: 1, color: "#f08a00" },
          ],
          textureSpace: "local",
        })
      : o.goldColor;
    this.number = new Text({
      text: "0",
      style: {
        fontFamily: "Georgia, serif",
        fontWeight: "bold",
        fontSize: o.numberSize,
        fill,
        stroke: { color: o.darkColor, width: 10, join: "round" },
        dropShadow: {
          color: 0x000000,
          alpha: 0.55,
          blur: 4,
          distance: 5,
          angle: Math.PI / 2,
        },
      },
    });
    this.number.anchor.set(0.5);
    this.glow = new Graphics();

    this.rank = this.createText("", 24, o.goldColor, true);
    this.rank.style.fontStyle = "italic";
    this.hint = this.createText("", 13, o.textColor, false);
    this.hint.alpha = 0;
    this.chips = new Container();
    this.chips.alpha = 0;
    this.badge = this.createBadge(tr("score.newBest"));
    this.badge.visible = false;
    this.sparks = new Container();
    this.view.addChild(
      this.glow,
      this.label,
      this.number,
      this.rank,
      this.hint,
      this.chips,
      this.badge,
      this.sparks,
    );
    this.particles = [];
    this.reset();
  }

  // The height the header takes.
  get height() {
    return 270;
  }

  createText(text, size, color, bold) {
    const label = new this.Text({
      text,
      style: {
        fill: color,
        fontFamily: "Georgia, serif",
        fontSize: size,
        fontWeight: bold ? "bold" : "normal",
        stroke: { color: 0x06200d, width: Math.max(2, size / 6), join: "round" },
      },
    });
    label.anchor.set(0.5);
    return label;
  }

  createBadge(text) {
    const badge = new this.Container();
    const label = this.createText(text, 17, 0xffffff, true);
    const width = label.width + 28;
    const back = new this.Graphics()
      .roundRect(-width / 2, -17, width, 34, 17)
      .fill({ color: this.options.accentColor })
      .stroke({ width: 3, color: 0xffffff });
    badge.addChild(back, label);
    return badge;
  }

  // Back to the start of a count.
  reset() {
    this.shown = -1;
    this.earned = 0;
    this.punch = 0;
    this.finishAge = null;
    this.number.text = "0";
    this.number.scale.set(1);
    this.chips.alpha = 0;
    this.hint.alpha = 0;
    this.badge.visible = false;
    this.particles.forEach((p) => p.view.destroy());
    this.particles = [];
  }

  // What the header is about: `reason` (why the screen is up), the ranks'
  // scores and the rank titles (ranks[n] once n scores are passed), `chips` - [{ text,
  // color? }] shown at the end - and `newBest` - whether to flaunt the badge.
  set({ reason, thresholds, ranks, chips, newBest, total }) {
    this.reset();
    this.data = { thresholds, ranks, newBest, total };
    this.label.text = reason.toUpperCase();
    this.rank.text = ranks[0];
    this.buildChips(chips);
    this.layout(this.width ?? 0);
  }

  buildChips(chips) {
    this.chips.removeChildren().forEach((child) => child.destroy({ children: true }));
    let x = 0;
    const items = chips.map(({ text, color = 0xffffff }) => {
      const label = this.createText(text, 15, color, true);
      const width = label.width + 30;
      const item = new this.Container();
      item.addChild(
        new this.Graphics()
          .roundRect(0, -16, width, 32, 16)
          .fill({ color: 0x000000, alpha: 0.5 })
          .stroke({ width: 1.5, color, alpha: 0.7 }),
        label,
      );
      label.position.set(width / 2, 0);
      item.position.set(x, 0);
      x += width + 10;
      this.chips.addChild(item);
      return item;
    });
    this.chipsWidth = Math.max(0, x - 10);
    return items;
  }

  layout(width) {
    this.width = width;
    const cx = width / 2;
    this.view.position.set(0, 0);
    this.label.position.set(cx, 26);
    this.number.position.set(cx, 104);
    this.glow
      .clear()
      .circle(cx, 104, 130)
      .fill({ color: this.options.goldColor, alpha: 0.1 })
      .circle(cx, 104, 80)
      .fill({ color: this.options.goldColor, alpha: 0.1 });
    this.rank.position.set(cx, 184);
    this.hint.position.set(cx, 212);
    this.chips.position.set(cx - (this.chipsWidth ?? 0) / 2, 248);
    this.badge.position.set(cx + this.number.width / 2 + 78, 92);
    this.badge.rotation = 0.2;
  }

  // The count has got to `value` (whole points) of `total`; `done` once it
  // has reached the end.
  setTotal(value, done) {
    const whole = Math.round(value);
    if (whole !== this.shown) {
      if (this.shown >= 0) this.punch = 1;
      this.shown = whole;
      this.number.text = String(whole);
    }
    const { thresholds, ranks } = this.data;
    const earned = thresholds.filter((score) => whole >= score).length;
    while (this.earned < earned) {
      // A new rank: the title swells and sparks fly off the number.
      this.burst(this.width / 2, 104, 14);
      this.earned += 1;
      this.rank.text = ranks[this.earned];
      this.rank.scale.set(1.4);
    }
    if (done && this.finishAge === null) this.finish();
  }

  // The count is over: the facts rise in, the next rank's distance shows and
  // the best-score badge slams down; the number's colour sprays on.
  finish() {
    this.finishAge = 0;
    const { thresholds, ranks, total, newBest } = this.data;
    const next = thresholds[this.earned];
    this.hint.text =
      next === undefined
        ? tr("score.topRank")
        : tr("score.nextRank", {
            points: next - total,
            rank: ranks[this.earned + 1],
          });
    this.badge.visible = newBest;
    this.burst(this.width / 2, 104, this.earned > 0 || newBest ? 36 : 12);
  }

  // Sparks flying out of (x, y): little scales in gold, white
  // and lizard green, falling as they fade.
  burst(x, y, count) {
    const colors = [this.options.goldColor, 0xffffff, 0x7bd13f, 0xffa726];
    for (let i = 0; i < count; i += 1) {
      const view = new this.Graphics()
        .poly(hexPoints(3 + Math.random() * 4))
        .fill({ color: colors[i % colors.length] });
      view.position.set(x, y);
      const angle = Math.random() * Math.PI * 2;
      const speed = 90 + Math.random() * 240;
      this.sparks.addChild(view);
      this.particles.push({
        view,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 80,
        spin: (Math.random() - 0.5) * 12,
        age: 0,
        life: 700 + Math.random() * 500,
      });
    }
  }

  update(deltaMS) {
    const o = this.options;
    const seconds = deltaMS / 1000;
    if (this.punch > 0) this.punch = Math.max(0, this.punch - deltaMS / o.punchMs);
    this.number.scale.set(1 + 0.1 * this.punch);
    const rankScale = this.rank.scale.x;
    if (rankScale > 1) this.rank.scale.set(Math.max(1, rankScale - seconds * 2));
    if (this.finishAge !== null && this.finishAge < o.finishMs) {
      this.finishAge += deltaMS;
      const t = Math.min(this.finishAge / o.finishMs, 1);
      this.chips.alpha = t;
      this.hint.alpha = t * 0.85;
      this.chips.y = 248 + (1 - t) * 14;
      if (this.badge.visible) {
        this.badge.scale.set(1 + (1 - easeOutBack(t)) * 2.2);
        this.badge.alpha = Math.min(1, t * 3);
      }
    }
    if (this.badge.visible && this.finishAge >= o.finishMs) {
      this.badge.scale.set(1 + 0.05 * Math.sin(performance.now() / 220));
    }
    this.particles = this.particles.filter((p) => {
      p.age += deltaMS;
      if (p.age >= p.life) {
        p.view.destroy();
        return false;
      }
      p.vy += 420 * seconds;
      p.view.x += p.vx * seconds;
      p.view.y += p.vy * seconds;
      p.view.rotation += p.spin * seconds;
      p.view.alpha = 1 - p.age / p.life;
      return true;
    });
  }

  destroy() {
    this.view.destroy({ children: true });
  }
}
