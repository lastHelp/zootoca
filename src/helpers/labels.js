// Text and icon rows for the game's screens and cards (the lizard property
// screen, the feature info card) - one look for all of them. Pixi classes
// come from the caller, as everywhere else.

// A label in the screens' serif, centered on its origin (anchor 0.5);
// `wrapWidth` > 0 wraps it at that width.
export const createLabel = (
  Text,
  text,
  { size, bold = false, color = 0xffffff, wrapWidth = 0 },
) => {
  const label = new Text({
    text,
    style: {
      fill: color,
      fontFamily: "Georgia, serif",
      fontSize: size,
      fontWeight: bold ? "bold" : "normal",
      wordWrap: wrapWidth > 0,
      wordWrapWidth: wrapWidth,
      lineHeight: Math.round(size * 1.4),
    },
  });
  label.anchor.set(0.5);
  return label;
};

// Fills `row` with `items` ({ drawIcon(graphics, radius), text }) left to
// right from its origin, each icon before its bold text, the row's middle
// on y = size / 2. `size` - the text's; `gap` - between items.
export const fillIconRow = (
  row,
  items,
  { Graphics, Text, size, gap = 20, color = 0xffffff },
) => {
  row.removeChildren().forEach((child) => child.destroy({ children: true }));
  const iconRadius = size * 1.3;
  let x = 0;
  items.forEach(({ drawIcon, text }, index) => {
    if (index > 0) x += gap;
    if (drawIcon) {
      const icon = new Graphics();
      drawIcon(icon, iconRadius);
      icon.position.set(x + iconRadius * 0.65, size / 2);
      row.addChild(icon);
      x += iconRadius * 1.3 + 6;
    }
    const label = createLabel(Text, text, { size, bold: true, color });
    label.anchor.set(0, 0.5);
    label.position.set(x, size / 2);
    row.addChild(label);
    x += label.width;
  });
};
