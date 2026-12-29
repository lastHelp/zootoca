// Default look of an AvatarItem - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  size: 72, // should match the panel's itemSize
  cornerRadius: 10,
  inset: 4, // gap between the frame and the picture
  color: 0xffffff,
  alpha: 0.25,
  hoverAlpha: 0.45,
  selectedColor: 0xffd700,
  selectedWidth: 3,
  // Outlined so while it's somewhere a dragged token may be dropped -
  // the field's drop outline color - and lighter while the token is right
  // over it.
  candidateColor: 0xffeb3b,
  candidateWidth: 3,
  onTap: () => {},
  // A second tap within doubleTapMs of the first is a double tap - after
  // its own onTap, onDoubleTap runs too.
  onDoubleTap: () => {},
  doubleTapMs: 350,
};

// A clickable picture in a rounded frame (a double click has a callback of
// its own, see onDoubleTap) - lighter while hovered, outlined
// while selected, or while it's a drop candidate (see setDropCandidate).
// Its `view` is what goes into a Panel.
//
// `picture` is any display object (the item takes ownership of it);
// `bounds` ({ x, y, width, height }, in the picture's own units) is the
// part of it to show: that region is scaled to fit the frame and anything
// outside is clipped. Defaults to the whole picture.
//
// A live display object rather than a pre-rendered texture on purpose:
// snapshotting a picture that uses masks with generateTexture() relies on
// stencil masks inside a render texture, which some GPUs/browsers get
// wrong (everything drawn after the mask just vanishes). Drawn here
// directly, it goes through the same path as the rest of the scene.
export class AvatarItem {
  constructor(
    Container,
    Graphics,
    picture,
    bounds = picture.getLocalBounds(),
    options = {},
  ) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const { size, inset, cornerRadius } = this.options;
    this.hovered = false;
    this.selected = false;
    this.dropCandidate = false;
    this.dropTarget = false;

    this.view = new Container();
    this.view.eventMode = "static";
    this.view.cursor = "pointer";

    this.frame = new Graphics();
    this.picture = picture;
    this.setBounds(bounds);
    picture.eventMode = "none"; // taps belong to the whole item
    this.pictureMask = new Graphics()
      .roundRect(0, 0, size, size, cornerRadius)
      .fill(0xffffff);
    picture.mask = this.pictureMask;
    this.view.addChild(this.frame, picture, this.pictureMask);
    this.drawFrame();

    this.view.on("pointerover", () => {
      this.hovered = true;
      this.drawFrame();
    });
    this.view.on("pointerout", () => {
      this.hovered = false;
      this.drawFrame();
    });
    let lastTapAt = -Infinity;
    this.view.on("pointertap", () => {
      this.options.onTap();
      const now = performance.now();
      if (now - lastTapAt <= this.options.doubleTapMs) {
        lastTapAt = -Infinity;
        this.options.onDoubleTap();
      } else {
        lastTapAt = now;
      }
    });
  }

  // Shows `bounds` of the picture (see the constructor) instead - for a
  // picture that changes, its crop with it.
  setBounds(bounds) {
    const { size, inset } = this.options;
    const scale = (size - inset * 2) / Math.max(bounds.width, bounds.height);
    this.picture.scale.set(scale);
    this.picture.position.set(
      size / 2 - (bounds.x + bounds.width / 2) * scale,
      size / 2 - (bounds.y + bounds.height / 2) * scale,
    );
  }

  // Swaps the picture for `picture` (taken over the same way - the old one
  // is destroyed), showing its `bounds`.
  setPicture(picture, bounds = picture.getLocalBounds()) {
    const old = this.picture;
    old.mask = null;
    this.picture = picture;
    this.setBounds(bounds);
    picture.eventMode = "none";
    picture.mask = this.pictureMask;
    this.view.addChildAt(picture, this.view.getChildIndex(old));
    old.destroy({ children: true });
  }

  setSelected(selected) {
    if (this.selected === selected) return;
    this.selected = selected;
    this.drawFrame();
  }

  // Outlined as somewhere a dragged token may go (`candidate`), lit up
  // while it's right over it (`target`).
  setDropCandidate(candidate, target = false) {
    if (this.dropCandidate === candidate && this.dropTarget === target) return;
    this.dropCandidate = candidate;
    this.dropTarget = target;
    this.drawFrame();
  }

  drawFrame() {
    const { size, cornerRadius, color, alpha, hoverAlpha } = this.options;
    this.frame
      .clear()
      .roundRect(0, 0, size, size, cornerRadius)
      .fill({
        color,
        alpha: this.hovered || this.dropTarget ? hoverAlpha : alpha,
      });
    if (this.dropCandidate) {
      this.frame.stroke({
        width: this.options.candidateWidth,
        color: this.options.candidateColor,
      });
    } else if (this.selected) {
      this.frame.stroke({
        width: this.options.selectedWidth,
        color: this.options.selectedColor,
      });
    }
  }
}
