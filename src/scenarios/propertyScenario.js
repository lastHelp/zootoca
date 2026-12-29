import { CanvasSource, Rectangle, Texture } from "pixi.js";
import { Scenario } from "../core/scenario.js";
import { getCalm, isInWater } from "../helpers/calm.js";
import { getFeatureInfo } from "../helpers/featureInfo.js";
import { createInPlaceMotion } from "../class/movementStyles.js";
import {
  drawBoot,
  drawLeafhopper,
  drawTick,
  drawTickGlyph,
} from "../helpers/icons.js";
import { TICK_HUNGER } from "../helpers/ticks.js";
import { SCORE } from "../helpers/score.js";

// How sharp the lizard's picture on the screen is: texture pixels per
// local unit, on top of the renderer's own resolution - enough for it
// blown up to fill the screen (see LizardPropertyScreen.maxLizardScale).
const SNAPSHOT_SCALE = 6;

// A calm sniffer on the field flicks its tongue every 10s or so (see
// SniffScenario) - on the screen, more often, so it's seen.
const SCREEN_SNIFF_MS = 4000;

// The water over a swimmer's body (see createWaterCover): its color, and
// how see-through it is - WATER_MIN over its back, along the spine, deeper
// out toward its flanks, WATER_MAX over them and beyond (legs, tail).
// Its head is held up out of it: only WATER_HEAD of the depth there.
const WATER_COLOR = 0x2a78ad;
const WATER_MIN = 0.12;
const WATER_MAX = 0.72;
const WATER_HEAD = 0.4;

// How opaque the lizard's picture must be at a spot for it to count as
// on its body (see getBodyTest) - its antialiased edge doesn't.
const BODY_ALPHA = 60;

const smoothstep = (from, to, value) => {
  const t = Math.min(Math.max((value - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

// Food is a leafhopper (see HungerBar, FoodMarkers); steps a boot, white
// over a dark copy of itself so it reads on the dark backdrop as on the
// steps badge (see StepsBadge).
const drawFoodIcon = (graphics, radius) => drawLeafhopper(graphics, radius);
const drawStepsIcon = (graphics, radius) => {
  drawBoot(graphics, radius, 0x1b1b1b);
  const boot = new graphics.constructor();
  drawBoot(boot, radius, 0xffffff);
  boot.position.set(-1, -1);
  graphics.addChild(boot);
};

// Steps can be fractions (see Lizard.stepCost) - shown to one decimal then.
const formatSteps = (steps) =>
  Number.isInteger(steps) ? String(steps) : steps.toFixed(1);

// The lizard property screen (game.propertyScreen): a double click on a
// lizard's avatar ("lizard:inspect") opens it for that lizard - a picture of
// its whole body on a picture of its tile, each feature's token pointing at the part of the body
// that shows it (see Lizard.getFeatureAnchor), the rules of each one from
// FEATURE_INFO. In the sea it's half under water - its back and head
// showing most, the way it floats on the field (see Lizard.setSubmerged).
// It does what it does calm on the field: floats bobbing with rings
// round it, hovers over water, flicks its tongue if it sniffs. Escape puts
// a focused token back, or closes the screen. Opened for a reduction token
// (see ReductionScenario), it has the red slot a feature is dragged into
// to be removed - see LizardPropertyScreen.open's `removal`.
//
// Listens to: "lizard:inspect" (lizard, removal).
export class PropertyScenario extends Scenario {
  apply(game) {
    super.apply(game);
    const { propertyScreen } = game;
    this.onRevert(() => propertyScreen.close());
    this.on("lizard:inspect", (lizard, removal) =>
      this.inspect(lizard, removal),
    );
    this.listen(window, "keydown", (event) => {
      if (event.key === "Escape") this.goBack();
    });
  }

  // Puts a focused token back - or, with none, closes the screen.
  goBack() {
    const { propertyScreen } = this.game;
    if (!propertyScreen.isOpen) return;
    if (propertyScreen.focused) propertyScreen.unfocus();
    else propertyScreen.close();
  }

  inspect(lizard, removal = null) {
    const { app, propertyScreen } = this.game;
    // Mid-crawl it's already on its destination tile (see
    // MovementScenario) - that one's shown.
    const figure = this.game.figureOf(lizard);
    if (!figure) return;
    const resolution = app.renderer.resolution * SNAPSHOT_SCALE;
    // Moving on its tile the way it moves on the field - slithering,
    // walking, swimming, gliding like a slug. A walker's legs step apart
    // from its body, so its picture leaves them out.
    const motion = createInPlaceMotion(lizard);
    const picture = lizard.snapshotBody(app.renderer, Rectangle, resolution, {
      withoutLegs: Boolean(motion?.withoutLegs),
      withoutWings: Boolean(motion?.withoutWings),
    });
    // Drawn live on the screen, not snapshotted - smooth edges at any size.
    const tile = { getContext: () => figure.figure.context };
    const inWater = isInWater(lizard, figure);
    const image = app.renderer.extract.pixels(picture.texture);
    const waterCover = inWater
      ? this.createWaterCover(lizard, picture, image, resolution)
      : null;
    const features = lizard.features.map((feature) => ({
      id: feature.id,
      ...getFeatureInfo(feature),
      // How much more food it makes the lizard need (see Lizard.hunger).
      hunger: feature.hunger ?? 0,
      anchor: lizard.getFeatureAnchor(feature),
    }));
    // Its ticks (see TickScenario) - not a feature, but told about the
    // same way: one token, its line to where the first of them sits.
    const ticks = lizard.ticks.length;
    if (ticks > 0) features.push(this.describeTicks(lizard, ticks));
    propertyScreen.open({
      lizard: picture,
      tile,
      waterCover,
      isOnBody: this.getBodyTest(picture, image),
      features,
      calm: getCalm(lizard, inWater, SCREEN_SNIFF_MS),
      motion,
      // The same icons as its hunger bar and steps badge (see
      // AvatarScenario).
      stats: [
        {
          drawIcon: drawFoodIcon,
          text:
            `${lizard.eaten} / ${lizard.hunger}` +
            (lizard.hasFatReserve ? ` (+${lizard.fat} fat)` : ""),
        },
        {
          drawIcon: drawStepsIcon,
          text: `${formatSteps(lizard.stepsLeft)} / ${formatSteps(lizard.maxSteps)}`,
        },
        ...(ticks > 0
          ? [
              {
                drawIcon: (graphics, radius) => drawTick(graphics, radius),
                text: `${ticks}`,
              },
            ]
          : []),
      ],
      foodIcon: drawFoodIcon,
      removal,
    });
  }

  // The ticks' token on the property screen, as a feature's would be (see
  // getFeatureInfo) - `kindText` in place of the fight kind: ticks don't
  // fight.
  describeTicks(lizard, ticks) {
    return {
      id: "ticks",
      title: ticks > 1 ? `Ticks ×${ticks}` : "Tick",
      description:
        "Picked up off a tile it stopped on - a tick stays on the lizard " +
        "for good. Each one makes it need more food to be full, but is " +
        "worth points.",
      drawIcon: drawTickGlyph,
      hunger: ticks * TICK_HUNGER,
      anchor: lizard.getTickPoint(lizard.ticks[0]),
      fightColor: 0xd2452b,
      kindText: "Parasite",
      // Not a feature - never dragged into a reduction's red slot.
      fixed: true,
      fightLines: [`+${SCORE.tick} score each (+${ticks * SCORE.tick} in all)`],
    };
  }

  // Whether a spot (x, y) in the lizard's local units is on its body -
  // anything of it, legs, tail, shell and all - as `picture` (see
  // Lizard.snapshotBody) shows it: opaque there in `image`, its pixels.
  // The picture is turned head-left: its x runs down the body (local y),
  // its y across it, local x = -y (see BodySpine.capture).
  getBodyTest(picture, image) {
    const { headY, tailY, halfWidth } = picture;
    const { pixels, width, height } = image;
    return (x, y) => {
      const px = Math.floor(((y - headY) / (tailY - headY)) * width);
      const py = Math.floor(((halfWidth - x) / (halfWidth * 2)) * height);
      if (px < 0 || py < 0 || px >= width || py >= height) return false;
      return pixels[(py * width + px) * 4 + 3] >= BODY_ALPHA;
    };
  }

  // Water over the swimmer's body in `picture` (see Lizard.snapshotBody):
  // the body's own shape, filled with WATER_COLOR - faint along its back,
  // deeper toward its flanks and over its legs and tail, its head held up
  // out of it. Same size and turn as the picture, for a rope on the same
  // joints.
  createWaterCover(lizard, picture, image, resolution) {
    const { pixels, width, height } = image;
    const { headY, tailY, halfWidth } = picture;
    const headBase = lizard.bodyTop - lizard.neckLength;
    const thin = lizard.scale * 0.02;
    // Down the body (the texture's x): how wide it is there, and how far
    // its depth counts.
    const columns = Array.from({ length: width }, (_, px) => {
      const y = headY + ((px + 0.5) / width) * (tailY - headY);
      const isTail = y > lizard.rearY;
      return {
        halfWidth: isTail ? thin : Math.max(lizard.getHalfWidthAt(y), thin),
        depth: y < headBase ? WATER_HEAD : 1,
      };
    });
    const red = (WATER_COLOR >> 16) & 0xff;
    const green = (WATER_COLOR >> 8) & 0xff;
    const blue = WATER_COLOR & 0xff;
    const cover = new ImageData(width, height);
    const out = cover.data;
    for (let py = 0; py < height; py += 1) {
      // Across the body (the texture's y): how far off the midline.
      const across = Math.abs(((py + 0.5) / height) * 2 - 1) * halfWidth;
      for (let px = 0; px < width; px += 1) {
        const i = (py * width + px) * 4;
        const alpha = pixels[i + 3];
        if (alpha === 0) continue;
        const column = columns[px];
        const depth =
          smoothstep(0.3, 1, across / column.halfWidth) * column.depth;
        out[i] = red;
        out[i + 1] = green;
        out[i + 2] = blue;
        out[i + 3] = alpha * (WATER_MIN + (WATER_MAX - WATER_MIN) * depth);
      }
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d").putImageData(cover, 0, 0);
    return new Texture({
      source: new CanvasSource({ resource: canvas, resolution }),
    });
  }
}
