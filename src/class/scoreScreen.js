import { tr } from "../core/i18n.js";
import { ScoreCard } from "./scoreCard.js";
import { ScaleBackground } from "./scaleBackground.js";
import { ScoreButton } from "./scoreButton.js";
import { ScoreHeader } from "./scoreHeader.js";
import { StatsTable } from "./statsTable.js";

// Default look of a ScoreScreen - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  textColor: 0xffffff,
  // From Pixi, for the header's gold digits.
  FillGradient: null,
  // Room taken by the header at the top and the buttons at the bottom.
  headerHeight: 280,
  footerHeight: 100,
  margin: 20,
  cardGap: 12,
  // Room between the cards and the stats table under them.
  statsGap: 36,
  // Cards shrink to this at the smallest - a longer list scrolls.
  minCardScale: 0.7,
  buttonWidth: 160,
  buttonHeight: 46,
  buttonGap: 24,
  // How long one card takes to fill, and how long the next one waits.
  fillMs: 1400,
  staggerMs: 220,
  // Ticker driving the count-up (app.ticker) - without one the numbers jump
  // straight to their end.
  ticker: null,
};

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

// A full-screen screen over the scene with the game's score (see
// ScoreScenario, which fills it): the sum of all points big at the top with
// how many phases were played, a ScoreCard per lizard below it - each filling
// its bar and counting its points up one after another, the total counting
// along - and "New game" / "Continue" buttons at the bottom.
//
// Knows nothing about lizards - it gets cards' entries and numbers (see
// open). Its `view` goes on top of the scene and swallows every pointer
// event while it's open.
export class ScoreScreen {
  constructor(Container, Graphics, Text, MeshRope, options = {}) {
    this.Container = Container;
    this.Graphics = Graphics;
    this.Text = Text;
    this.MeshRope = MeshRope;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.width = 0;
    this.height = 0;
    // What open() was given, or null while closed.
    this.data = null;
    this.cards = [];
    this.elapsed = 0;
    this.tick = null;

    this.view = new Container();
    this.view.visible = false;
    this.view.eventMode = "static";
    this.view.hitArea = { contains: () => true };

    // Green lizard skin, edge to edge.
    this.backdrop = new ScaleBackground(Graphics);
    this.header = new ScoreHeader(Container, Graphics, Text, {
      FillGradient: this.options.FillGradient,
    });
    this.cardLayer = new Container();
    // The cards scroll behind a window of their own (see layoutCards).
    this.listMask = new Graphics();
    this.scrollbar = new Graphics();
    this.scrollY = 0;
    this.maxScroll = 0;
    this.listArea = { top: 0, height: 0 };
    this.cardLayer.mask = this.listMask;
    // Every game so far, under the cards - scrolling along with them.
    this.stats = new StatsTable(Container, Text);
    this.cardLayer.addChild(this.stats.view);
    this.dragFrom = null;
    this.view.on("wheel", (event) => this.scrollBy(event.deltaY));
    this.view.on("pointerdown", (event) => {
      this.dragFrom = { y: event.global.y, scroll: this.scrollY };
    });
    const endDrag = () => {
      this.dragFrom = null;
    };
    this.view.on("pointerup", endDrag);
    this.view.on("pointerupoutside", endDrag);
    this.view.on("globalpointermove", (event) => {
      if (!this.dragFrom) return;
      this.setScroll(this.dragFrom.scroll - (event.global.y - this.dragFrom.y));
    });
    const { buttonWidth, buttonHeight } = this.options;
    const makeButton = (label, onTap, colors = {}) =>
      new ScoreButton(Container, Graphics, Text, {
        width: buttonWidth,
        height: buttonHeight,
        label,
        onTap,
        ticker: this.options.ticker,
        ...colors,
      });
    this.newButtonItem = makeButton(tr("menu.newGame"), () => this.data?.onNew(), {
      rimColor: 0x7a4a0c,
      baseColor: 0xe0922a,
      lightColor: 0xffd48a,
    });
    this.continueButtonItem = makeButton(tr("menu.continue"), () =>
      this.data?.onContinue(),
    );
    this.newButton = this.newButtonItem.view;
    this.continueButton = this.continueButtonItem.view;
    this.view.addChild(
      this.backdrop.view,
      this.header.view,
      this.cardLayer,
      this.listMask,
      this.scrollbar,
      this.newButton,
      this.continueButton,
    );
  }

  get isOpen() {
    return this.data !== null;
  }

  // Shows the screen:
  //   entries - [{ picture, tile, score, text, lost }], one per lizard (see
  //     ScoreCard);
  //   bonus - { label, points } for the whole game, or null;
  //   phases - how many phases were played;
  //   reason - why the screen came up;
  //   thresholds, ranks - the ranks' scores and the rank titles (see
  //     ScoreHeader);
  //   history - every game so far, oldest first: [{ score, phases,
  //     current }] - `current` is this one;
  //   best - the best total before this one (0 for none), bestPhases -
  //     how many phases that game was played for;
  //   alive, lizards - how many of the lizards are alive, out of how many;
  //   canContinue - false hides the "Continue" button (the game is over);
  //   onNew(), onContinue() - the buttons.
  // A screen already open is closed first. The pictures' textures stay the
  // caller's.
  open({
    entries,
    bonus = null,
    phases = 0,
    reason = "",
    thresholds = [],
    ranks = [""],
    best = 0,
    bestPhases = 0,
    history = [],
    alive = 0,
    lizards = 0,
    canContinue = true,
    onNew = () => {},
    onContinue = () => {},
  }) {
    if (this.isOpen) this.close();
    const sum = entries.reduce((total, { score }) => total + score, 0);
    const total = sum + (bonus?.points ?? 0);
    this.data = { entries, bonus, onNew, onContinue, total, canContinue };
    this.continueButton.visible = canContinue;
    this.continueButton.eventMode = canContinue ? "static" : "none";
    const chips = [
      { text: tr("score.phasesChip", { phases }) },
      {
        text: tr("score.aliveChip", { alive, lizards }),
        color: alive ? 0x9be36b : 0xff8a80,
      },
    ];
    if (bonus) {
      chips.push({
        text: tr("score.stoneChip", { points: bonus.points }),
        color: 0xffeb3b,
      });
    }
    if (best > 0) {
      // This game's phases if it's the new best.
      const [bestTotal, playedFor] =
        total > best ? [total, phases] : [best, bestPhases];
      chips.push({
        text: tr("score.bestChip", { score: bestTotal, phases: playedFor }),
        color: 0xb3e5fc,
      });
    }
    this.header.set({
      reason,
      thresholds,
      ranks,
      chips,
      newBest: total > best,
      total,
    });
    // One scale for every bar, so they can be compared - the biggest score
    // fills its bar.
    const barMax = Math.max(1, ...entries.map(({ score }) => score));
    this.cards = entries.map(
      (entry) =>
        new ScoreCard(
          this.Container,
          this.Graphics,
          this.Text,
          this.MeshRope,
          entry,
          barMax,
        ),
    );
    this.cards.forEach((card) => this.cardLayer.addChild(card.view));
    this.setStats(history);
    this.view.visible = true;
    this.layout(this.width, this.height);
    this.play();
  }

  // The games as a plain table, newest first: points and phases, the best
  // one in gold - none at all until there's a game.
  setStats(history) {
    if (history.length === 0) {
      this.stats.set([], []);
      return;
    }
    const bestScore = Math.max(...history.map(({ score }) => score));
    this.stats.set(
      [
        { title: tr("score.game"), align: "left" },
        { title: tr("score.score"), align: "right" },
        { title: tr("score.phases"), align: "right" },
      ],
      history
        .map(({ score, phases, current }, index) => ({
          cells: [current ? tr("score.thisGame") : `#${index + 1}`, score, phases],
          highlight: score === bestScore && score > 0,
        }))
        .reverse(),
    );
  }

  close() {
    if (!this.isOpen) return;
    this.stopPlay();
    this.cards.forEach((card) => card.destroy());
    this.cards = [];
    this.scrollY = 0;
    this.data = null;
    this.view.visible = false;
  }

  destroy() {
    this.close();
    this.header.destroy();
    this.stats.destroy();
    this.newButtonItem.destroy();
    this.continueButtonItem.destroy();
    this.view.destroy({ children: true });
  }

  // Fits everything to a screen of `width` x `height` - on open and on
  // every resize.
  layout(width, height) {
    this.width = width;
    this.height = height;
    const { margin } = this.options;
    this.backdrop.layout(width, height);
    this.header.layout(width);
    const { buttonWidth, buttonGap, buttonHeight } = this.options;
    const buttonsY = height - margin - buttonHeight / 2 - 12;
    // Alone in the middle when there's no "Continue".
    const together = this.data?.canContinue ?? true;
    const offset = (buttonWidth + buttonGap) / 2;
    this.newButton.position.set(width / 2 - (together ? offset : 0), buttonsY);
    this.continueButton.position.set(width / 2 + offset, buttonsY);
    if (this.isOpen) this.layoutCards();
  }

  // The cards in a centered grid under the header, scaled down together
  // until they all fit between it and the buttons.
  layoutCards() {
    const { headerHeight, footerHeight, margin, cardGap } = this.options;
    const { width: cardWidth, height: cardHeight } = this.cards[0]?.options ?? {
      width: 310,
      height: 108,
    };
    const areaWidth = this.width - margin * 2;
    const areaHeight = this.height - headerHeight - footerHeight;
    const count = this.cards.length;
    let scale = 1;
    let cols = 1;
    let rows = count;
    for (; scale > this.options.minCardScale; scale -= 0.05) {
      cols = Math.max(
        1,
        Math.floor((areaWidth + cardGap) / ((cardWidth + cardGap) * scale)),
      );
      rows = Math.ceil(count / cols);
      if (rows * (cardHeight + cardGap) * scale - cardGap * scale <= areaHeight)
        break;
    }
    scale = Math.max(scale, this.options.minCardScale);
    cols = Math.max(
      1,
      Math.floor((areaWidth + cardGap) / ((cardWidth + cardGap) * scale)),
    );
    rows = Math.ceil(count / cols);
    const gridHeight = (rows * (cardHeight + cardGap) - cardGap) * scale;
    // The stats go under the cards, in the same scrolling list.
    const statsHeight =
      this.stats.height > 0 ? this.options.statsGap + this.stats.height : 0;
    const listHeight = gridHeight + statsHeight;
    const top = headerHeight + Math.max(0, (areaHeight - listHeight) / 2);
    this.stats.view.position.set(
      this.width / 2,
      top + gridHeight + this.options.statsGap,
    );
    // Too long even at the smallest size: the list scrolls (wheel, drag).
    this.listArea = { top: headerHeight, height: areaHeight };
    this.maxScroll = Math.max(0, listHeight - areaHeight);
    this.listMask
      .clear()
      .rect(0, headerHeight, this.width, areaHeight)
      .fill({ color: 0xffffff });
    this.setScroll(this.scrollY);
    this.cards.forEach((card, index) => {
      const row = Math.floor(index / cols);
      const inRow = Math.min(cols, count - row * cols);
      const rowWidth = (inRow * (cardWidth + cardGap) - cardGap) * scale;
      const col = index - row * cols;
      card.view.scale.set(scale);
      card.view.position.set(
        (this.width - rowWidth) / 2 + col * (cardWidth + cardGap) * scale,
        top + row * (cardHeight + cardGap) * scale,
      );
    });
  }

  scrollBy(delta) {
    this.setScroll(this.scrollY + delta);
  }

  setScroll(value) {
    this.scrollY = Math.min(Math.max(value, 0), this.maxScroll);
    this.cardLayer.y = -this.scrollY;
    const { top, height } = this.listArea;
    this.scrollbar.clear();
    if (this.maxScroll <= 0) return;
    const thumb = Math.max(30, (height * height) / (height + this.maxScroll));
    const y = top + (this.scrollY / this.maxScroll) * (height - thumb);
    this.scrollbar
      .roundRect(this.width - 10, y, 4, thumb, 2)
      .fill({ color: 0xffffff, alpha: 0.45 });
  }

  // Every card fills in turn, the total counting along; the stone's bonus
  // joins in after the last card.
  play() {
    this.elapsed = 0;
    this.showProgress();
    const { ticker } = this.options;
    if (!ticker) {
      this.elapsed = Infinity;
      this.showProgress();
      return;
    }
    this.tick = (frame) => {
      this.elapsed += frame.deltaMS;
      this.showProgress();
      const { fillMs, staggerMs } = this.options;
      const end = this.cards.length * staggerMs + fillMs;
      if (this.elapsed >= end) this.stopPlay();
    };
    ticker.add(this.tick);
  }

  stopPlay() {
    if (this.tick) this.options.ticker?.remove(this.tick);
    this.tick = null;
  }

  showProgress() {
    const { fillMs, staggerMs } = this.options;
    const progressAt = (index) =>
      easeOutCubic(
        Math.min(1, Math.max(0, (this.elapsed - index * staggerMs) / fillMs)),
      );
    let total = 0;
    this.cards.forEach((card, index) => {
      const progress = progressAt(index);
      card.setProgress(progress);
      total += card.entry.score * progress;
    });
    const { bonus } = this.data;
    if (bonus) total += bonus.points * progressAt(this.cards.length);
    const end = this.cards.length * staggerMs + fillMs;
    this.header.setTotal(total, this.elapsed >= end);
  }

  // Redrawn tiles are picked up (see ScoreCard.update).
  update(deltaMS = 16) {
    this.header.update(deltaMS);
    this.cards.forEach((card) => card.update());
  }

  createText(text, size, bold) {
    const label = new this.Text({
      text,
      style: {
        fill: this.options.textColor,
        fontFamily: "Georgia, serif",
        fontSize: size,
        fontWeight: bold ? "bold" : "normal",
        align: "center",
        stroke: { color: 0x06200d, width: Math.max(2, size / 7), join: "round" },
        lineHeight: Math.round(size * 1.4),
      },
    });
    label.anchor.set(0.5);
    return label;
  }
}
