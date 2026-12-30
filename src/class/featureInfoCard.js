import { tr } from "../core/i18n.js";
import { createLabel, fillIconRow } from "../helpers/labels.js";

// Default look of a FeatureInfoCard - anything passed to the constructor's
// `options` overrides the matching key here.
const DEFAULT_OPTIONS = {
  padding: 18,
  titleSize: 22,
  textSize: 16,
  textColor: 0xffffff,
  // The border and the fight line, for a feature without a fight color.
  plainColor: 0xffffff,
  // The food line - the food leaves' green (see drawLeaf).
  foodColor: 0x7bd13f,
  backgroundColor: 0x000000,
  backgroundAlpha: 0.55,
  cornerRadius: 12,
  // The faint line at the bottom - how to get rid of the card
  // (a key in locales/*.json).
  hint: "card.clickToGoBack",
};

// A card telling what a feature does: its name, what it does (from
// FEATURE_INFO), its part in a fight - the kind in its color, what it
// gives - and how much more food it makes a lizard need, on a dark
// rounded panel bordered in the feature's fight color. Its `view` is laid
// out from its own top-left corner. Used by the lizard property screen
// (a focused token) and by the feature tokens' info window (see
// FeatureInfoScenario).
export class FeatureInfoCard {
  constructor(Container, Graphics, Text, options = {}) {
    this.Graphics = Graphics;
    this.Text = Text;
    this.options = { ...DEFAULT_OPTIONS, ...options };
    const { titleSize, textSize, textColor } = this.options;
    const label = (size, bold, wrapWidth = 0) => {
      const text = createLabel(Text, "", {
        size,
        bold,
        color: textColor,
        wrapWidth,
      });
      text.anchor.set(0, 0);
      return text;
    };
    this.view = new Container();
    this.background = new Graphics();
    this.title = label(titleSize, true);
    this.text = label(textSize, false, 300);
    // What the feature is in a fight: its kind, in its color, and what it
    // gives.
    this.kind = label(textSize, true, 300);
    this.effects = label(textSize - 1, false, 300);
    // The food icon and the number, in the food leaves' green.
    this.food = new Container();
    this.hint = label(Math.round(textSize * 0.8), false);
    this.hint.alpha = 0.6;
    this.view.addChild(
      this.background,
      this.title,
      this.text,
      this.kind,
      this.effects,
      this.food,
      this.hint,
    );
  }

  // Shows `feature` ({ title, description, fightColor, fightLabel,
  // fightLines, kindText, hunger } - see getFeatureInfo) on a card `width`
  // wide, `foodIcon(graphics, radius)` before its food line.
  fill(feature, width, foodIcon = null) {
    const { padding, textSize, plainColor, foodColor } = this.options;
    const inner = width - padding * 2;
    this.title.text = feature.title;
    this.title.position.set(padding, padding);
    const textTop = padding + this.title.height + 10;
    this.text.style.wordWrapWidth = inner;
    this.text.text = feature.description || tr("card.noDetails");
    this.text.position.set(padding, textTop);
    // Its part in a fight: the kind, colored, over what it gives.
    const color = feature.fightColor ?? plainColor;
    const kindTop = textTop + this.text.height + 12;
    // Something that isn't a feature (ticks) tells its own kind instead.
    this.kind.text =
      feature.kindText ??
      tr("fight.inFight", {
        kind: feature.fightLabel ?? tr("fight.kinds.passive"),
      });
    this.kind.style.fill = color;
    this.kind.style.wordWrapWidth = inner;
    this.kind.position.set(padding, kindTop);
    this.effects.style.wordWrapWidth = inner;
    this.effects.text = (feature.fightLines ?? [])
      .map((line) => `- ${line}`)
      .join("\n");
    const effectsTop = kindTop + this.kind.height + 2;
    this.effects.position.set(padding, effectsTop);
    const foodTop = effectsTop + this.effects.height + 12;
    fillIconRow(
      this.food,
      [{ drawIcon: foodIcon, text: this.describeFood(feature.hunger ?? 0) }],
      {
        Graphics: this.Graphics,
        Text: this.Text,
        size: textSize,
        color: foodColor,
      },
    );
    this.food.position.set(padding, foodTop);
    const hintTop = foodTop + this.food.height + 14;
    this.hint.text = tr(this.options.hint);
    this.hint.position.set(padding, hintTop);
    const height = hintTop + this.hint.height + padding;
    const { backgroundColor, backgroundAlpha, cornerRadius } = this.options;
    this.background
      .clear()
      .roundRect(0, 0, width, height, cornerRadius)
      .fill({ color: backgroundColor, alpha: backgroundAlpha })
      .stroke({ width: 1.5, color, alpha: 0.8 });
  }

  // "+N to be full" (after the food icon) - or that it costs none.
  describeFood(hunger) {
    if (hunger <= 0) return tr("card.noExtraFood");
    return tr("card.extraFood", { food: hunger });
  }
}
