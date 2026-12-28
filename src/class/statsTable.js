// Default look of a StatsTable - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  fontSize: 18,
  color: 0xffffff,
  headerColor: 0xd7f5c4,
  highlightColor: 0xffd54f,
  columnGap: 36,
  rowGap: 6,
};

// A plain table of text - no borders, no background: a header row and
// rows of cells, numbers right-aligned under their headers. Knows nothing
// of the game: set(columns, rows). Its `view` has its origin at the top
// middle.
export class StatsTable {
  constructor(Container, Text, options = {}) {
    this.Container = Container;
    this.Text = Text;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.view = new Container();
    this.rows = [];
  }

  get rowHeight() {
    return this.options.fontSize * 1.25 + this.options.rowGap;
  }

  // columns: [{ title, align: "left" | "right" }]; rows: [{ cells:
  // [string], highlight? }].
  set(columns, rows) {
    this.view.removeChildren().forEach((child) => child.destroy());
    this.rows = [];
    if (columns.length === 0) return;
    const { fontSize, color, headerColor, highlightColor, columnGap } =
      this.options;
    const makeText = (text, fill, bold) =>
      new this.Text({
        text,
        style: {
          fontFamily: "Arial",
          fontWeight: bold ? "bold" : "normal",
          fontSize,
          fill,
          dropShadow: {
            color: 0x000000,
            alpha: 0.5,
            blur: 2,
            distance: 1,
            angle: Math.PI / 2,
          },
        },
      });
    const lines = [
      columns.map(({ title }) => makeText(title, headerColor, true)),
      ...rows.map(({ cells, highlight }) =>
        cells.map((cell) =>
          makeText(String(cell), highlight ? highlightColor : color, highlight),
        ),
      ),
    ];
    const widths = columns.map((_, column) =>
      Math.max(...lines.map((line) => line[column].width)),
    );
    const total =
      widths.reduce((sum, width) => sum + width, 0) +
      columnGap * (columns.length - 1);
    this.rows = lines.map((line, row) => {
      const holder = new this.Container();
      let x = -total / 2;
      line.forEach((text, column) => {
        text.x =
          columns[column].align === "right" ? x + widths[column] - text.width : x;
        holder.addChild(text);
        x += widths[column] + columnGap;
      });
      holder.y = row * this.rowHeight;
      this.view.addChild(holder);
      return holder;
    });
  }

  // How tall all its rows are together.
  get height() {
    return this.rows.length * this.rowHeight;
  }

  destroy() {
    this.view.destroy({ children: true });
  }
}
