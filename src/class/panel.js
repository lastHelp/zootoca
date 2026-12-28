// Default look/size of a Panel - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  // Which screen edge the panel is docked to: "right" or "left" makes a
  // vertical strip with items in a column, "bottom" a horizontal one with
  // items in a row.
  dock: "right",
  thickness: 96, // size across the strip
  margin: 12, // gap between the panel and the screen edges
  padding: 12, // gap between the panel's border and its items
  cornerRadius: 12,
  // Barely there by default - just enough to tell where the panel is.
  // Can be changed later with setBackground().
  backgroundColor: 0x808080,
  backgroundAlpha: 0.12,
  // Screen space at the strip's far end (the bottom of a "right" panel, the
  // right side of a "bottom" one) already taken by another panel, margins
  // included - pass that panel's occupiedSize. The strip stops a margin
  // short of it.
  endInset: 0,
  // The same at the strip's near end (the top of a "right"/"left" panel,
  // the left side of a "bottom" one): screen space taken by something else
  // there, margins included. The strip starts that far in.
  startInset: 0,
  // Screen space between the docked edge and this panel already taken by
  // another panel docked to the same edge (its occupiedSize) - this one
  // then sits right next to it instead of on top of it.
  edgeInset: 0,
  // Where the items sit along the strip when they don't fill it.
  align: "start", // "start" | "center"

  // Every item gets a square slot of this size, unless add() is given one.
  itemSize: 72,
  itemGap: 10,
  // Ticker driving the sliding of items into place (app.ticker). Without
  // one they jump.
  ticker: null,
  // How quickly an item settles into its place: it covers about two thirds
  // of the way left to go every settleMs.
  settleMs: 90,
};

// Strip docked to a screen edge, showing a scrollable row/column of items.
// Knows nothing about what the items are: an item is any display object,
// placed in a square slot of itemSize with its top-left corner at the
// object's origin. Drawing it, reacting to the pointer and whatever it
// stands for are entirely the item's own business (see AvatarItem,
// TokenSlot).
//
// Items stay in perfect order with no gaps: when one is removed (remove()),
// or its slot is given up for now (setPresent()), the ones after it slide
// up to close the hole, and slide back out of the way again when it
// returns.
//
// Lives on app.stage, not inside the field's container, so it stays put on
// screen while the camera pans underneath it.
export class Panel {
  constructor(Container, Graphics, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.length = 0; // size along the strip, set by layout()

    this.view = new Container();
    // Without this the panel is see-through for events too: taps would fall
    // through to whatever is underneath it.
    this.view.eventMode = "static";

    this.background = new Graphics();
    // Items are scrolled as one block and clipped to the panel, so a long
    // list doesn't spill past its end.
    this.list = new Container();
    this.listMask = new Graphics();
    this.list.mask = this.listMask;
    this.view.addChild(this.background, this.list, this.listMask);

    // The strip's thickness right now, and where it is heading - see
    // setThickness().
    this.thickness = this.options.thickness;
    this.thicknessTarget = this.options.thickness;
    // The screen size of the last layout() - geometry is redone from it
    // while the thickness changes.
    this.screen = null;
    // Called with (panel) whenever the thickness changes, so whatever
    // depends on occupiedSize can follow.
    this.onResize = null;

    this.items = [];
    // Per item: { size, present, along, target } - the size of its slot
    // (see add()), whether the slot takes up room (see setPresent()), where
    // it is along the strip right now and where it is heading.
    this.slots = new Map();
    this.isSliding = false;
    this.scroll = 0;
    this.view.on("wheel", (event) => this.scrollTo(this.scroll + event.deltaY));
  }

  get isHorizontal() {
    return this.options.dock === "bottom";
  }

  // How much of the screen the panel covers across its strip, measured from
  // the docked edge - margins and any panels in front of it (edgeInset)
  // included. The part of whatever is underneath that should be treated as
  // hidden (width for a "right"/"left" panel, height for a "bottom" one).
  get occupiedSize() {
    return this.edgeOffset + this.thickness + this.options.margin;
  }

  // Distance from the docked edge to the panel's outer side: a margin from
  // the screen edge, or from whatever takes up edgeInset (which already
  // includes its own margin).
  get edgeOffset() {
    return Math.max(this.options.edgeInset, this.options.margin);
  }

  // (along the strip, across it) -> [x, y] for this panel's orientation.
  axis(along, across) {
    return this.isHorizontal ? [along, across] : [across, along];
  }

  // The items whose slots take up room.
  get presentItems() {
    return this.items.filter((item) => this.slots.get(item).present);
  }

  get contentLength() {
    const { itemGap } = this.options;
    return this.presentItems.reduce(
      (length, item, index) =>
        length + this.slots.get(item).size + (index > 0 ? itemGap : 0),
      0,
    );
  }

  get visibleLength() {
    return this.length - this.options.padding * 2;
  }

  layout(screenWidth, screenHeight) {
    this.screen = { width: screenWidth, height: screenHeight };
    // A resized panel is laid out in one go, not slid into shape.
    this.applyGeometry(true);
  }

  // Places and draws the strip and its items for the last layout() size and
  // the thickness it has now; `snap` puts the items at their places at once
  // instead of sliding them there.
  applyGeometry(snap) {
    const { margin, padding, endInset, startInset } = this.options;
    const { thickness } = this;
    const { width: screenWidth, height: screenHeight } = this.screen;
    const screenLength = this.isHorizontal ? screenWidth : screenHeight;
    const start = Math.max(startInset, margin);
    this.length = screenLength - start - Math.max(endInset, margin);

    if (this.isHorizontal) {
      this.view.position.set(
        start,
        screenHeight - this.edgeOffset - thickness,
      );
    } else if (this.options.dock === "left") {
      this.view.position.set(this.edgeOffset, start);
    } else {
      this.view.position.set(screenWidth - this.edgeOffset - thickness, start);
    }

    this.drawBackground();
    this.listMask
      .clear()
      .rect(
        ...this.axis(padding, 0),
        ...this.axis(this.visibleLength, thickness),
      )
      .fill(0xffffff);

    this.positionItems(snap);
    // A longer/shorter panel changes how far the list can scroll.
    this.scrollTo(this.scroll);
  }

  // Makes the strip `value` thick: it grows or narrows smoothly (or at once
  // with `snap`, or without a ticker) - e.g. to make room for an item bigger
  // than the others. Panel.options.thickness is what it starts as and what
  // to go back to.
  setThickness(value, { snap = false } = {}) {
    this.thicknessTarget = value;
    if (snap || !this.options.ticker) {
      this.thickness = value;
      this.resized();
      return;
    }
    this.startSliding();
  }

  resized() {
    if (this.screen) this.applyGeometry(false);
    this.onResize?.(this);
  }

  // Changes the background's color and/or alpha on the fly; either one
  // left undefined keeps its current value.
  setBackground(
    color = this.options.backgroundColor,
    alpha = this.options.backgroundAlpha,
  ) {
    this.options.backgroundColor = color;
    this.options.backgroundAlpha = alpha;
    this.drawBackground();
  }

  drawBackground() {
    const { cornerRadius, backgroundColor, backgroundAlpha } = this.options;
    const { thickness } = this;
    this.background
      .clear()
      .roundRect(0, 0, ...this.axis(this.length, thickness), cornerRadius)
      .fill({ color: backgroundColor, alpha: backgroundAlpha });
  }

  // Puts `item` (any display object - the panel takes ownership of it)
  // into the list: at the end, or at `index`. `size` is its square slot's
  // size - itemSize by default; one bigger than the strip's thickness
  // pokes out of it and gets clipped.
  // The new item appears right at its place; the ones after it slide
  // along to make room.
  add(item, { size = this.options.itemSize, index = this.items.length } = {}) {
    this.list.addChild(item);
    this.items.splice(index, 0, item);
    this.slots.set(item, { size, present: true, along: null, target: 0 });
    this.positionItems();
    return item;
  }

  // Takes `item` out of the list; the ones after it close the gap.
  remove(item) {
    const index = this.items.indexOf(item);
    if (index === -1) return;
    this.items.splice(index, 1);
    this.slots.delete(item);
    this.list.removeChild(item);
    this.positionItems();
    this.scrollTo(this.scroll);
  }

  // Gives up (false) or takes back (true) the room of `item`'s slot while
  // it stays in the list - e.g. an item that has nothing to show for now:
  // the others close the gap, and make way for it again when it's back. The
  // item's own view isn't touched.
  setPresent(item, present) {
    const slot = this.slots.get(item);
    if (!slot || slot.present === present) return;
    slot.present = present;
    this.positionItems();
    this.scrollTo(this.scroll);
  }

  // Whether screen point (x, y) is over one of the items - and over the
  // part of the list that isn't clipped away. Only the item's own drawn
  // bounds count, so an item that has nothing to show (e.g. an emptied
  // slot) never does.
  hitsItem(x, y) {
    // The visible part of the list, worked out from the layout rather than
    // listMask.getBounds(): Pixi marks a mask as not measurable, so its
    // bounds always come back empty.
    const local = this.view.toLocal({ x, y });
    const [along, across] = this.isHorizontal
      ? [local.x, local.y]
      : [local.y, local.x];
    const { padding } = this.options;
    const { thickness } = this;
    if (
      along < padding ||
      along > padding + this.visibleLength ||
      across < 0 ||
      across > thickness
    ) {
      return false;
    }
    return this.items.some(
      (item) => item.visible && item.getBounds().containsPoint(x, y),
    );
  }

  // Works out where every item belongs and sets them sliding there - or
  // puts them there at once with `snap`. An item not placed yet (just
  // added) always starts at its place.
  positionItems(snap = false) {
    const { padding, itemGap, align } = this.options;
    const { thickness } = this;
    const slack = Math.max(0, this.visibleLength - this.contentLength);
    let along = padding + (align === "center" ? slack / 2 : 0);
    this.items.forEach((item) => {
      const slot = this.slots.get(item);
      slot.target = along;
      slot.across = (thickness - slot.size) / 2;
      if (slot.along === null || snap || !this.options.ticker) {
        slot.along = along;
      }
      // A slot given up takes no room - it sits where the next one will.
      if (slot.present) along += slot.size + itemGap;
      this.placeItem(item);
    });
    this.startSliding();
  }

  placeItem(item) {
    const { along, across } = this.slots.get(item);
    item.position.set(...this.axis(along, across));
  }

  startSliding() {
    const { ticker } = this.options;
    if (this.isSliding || !ticker) return;
    if (this.isAtRest) return;
    this.isSliding = true;
    ticker.add(this.slide, this);
  }

  get isAtRest() {
    return (
      this.thickness === this.thicknessTarget &&
      this.items.every((item) => this.isSettled(item))
    );
  }

  isSettled(item) {
    const { along, target } = this.slots.get(item);
    return along === target;
  }

  // Every frame while something is on its way: each item closes a share of
  // the distance left, so it eases to a stop; the last bit snaps.
  slide(ticker) {
    const share = 1 - Math.exp(-ticker.deltaMS / this.options.settleMs);
    if (this.thickness !== this.thicknessTarget) {
      // A bit slower than the items - a whole strip changing size.
      const left = this.thicknessTarget - this.thickness;
      this.thickness =
        Math.abs(left) < 0.25
          ? this.thicknessTarget
          : this.thickness + left * share * 0.6;
      this.resized();
    }
    this.items.forEach((item) => {
      const slot = this.slots.get(item);
      const left = slot.target - slot.along;
      slot.along = Math.abs(left) < 0.25 ? slot.target : slot.along + left * share;
      this.placeItem(item);
    });
    if (this.isAtRest) {
      ticker.remove(this.slide, this);
      this.isSliding = false;
    }
  }

  destroy() {
    if (this.isSliding) this.options.ticker.remove(this.slide, this);
    this.isSliding = false;
  }

  scrollTo(value) {
    const maxScroll = Math.max(0, this.contentLength - this.visibleLength);
    this.scroll = Math.min(Math.max(value, 0), maxScroll);
    if (this.isHorizontal) {
      this.list.x = -this.scroll;
    } else {
      this.list.y = -this.scroll;
    }
  }
}
