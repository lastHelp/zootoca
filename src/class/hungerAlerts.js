import { drawLeafhopper } from "../helpers/icons.js";
import { mixColors } from "../helpers/color.js";

// The hungry warning on the map (see HungerAlertScenario): the food icon
// (the "bug") pulsing next to a lizard's head for a moment - yellow while
// its phase is running out, red on its last turn (it starves if it's still
// not full when that is over).
//
// Each alert follows its lizard's head on screen (camera pan, globe
// squash, the lizard crawling or turning) - like FoodPopups, so update()
// has to run every frame after SceneCamera.update(). The bug itself stays
// upright, just off the head's side.
const DEFAULT_OPTIONS = {
  durationMs: 2000,
  fadeInMs: 200,
  fadeOutMs: 400,
  iconSize: 14, // px across, as the hunger bar's food cell was
  // Where the bug sits from the head's top, in px.
  offsetX: 18,
  offsetY: -14,
  warnColor: 0xffd21f,
  dangerColor: 0xff2a1a,
  warnPulseMs: 1200,
  dangerPulseMs: 600,
};

export class HungerAlerts {
  constructor(Container, Graphics, options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.Container = Container;
    this.Graphics = Graphics;
    this.view = new Container();
    // One alert per lizard: { view, glow, icon, lizard, danger, age }.
    this.alerts = new Map();
  }

  // Pulses the bug by `lizard`'s head for durationMs - red if `danger`,
  // yellow otherwise. Showing it again starts it over.
  show(lizard, danger) {
    let alert = this.alerts.get(lizard);
    if (!alert) {
      const view = new this.Container();
      const glow = new this.Graphics();
      const icon = new this.Graphics();
      drawLeafhopper(icon, this.options.iconSize * 0.9);
      view.addChild(glow, icon);
      this.view.addChild(view);
      alert = { view, glow, icon, lizard };
      this.alerts.set(lizard, alert);
    }
    alert.danger = danger;
    alert.age = 0;
  }

  hide(lizard) {
    const alert = this.alerts.get(lizard);
    if (!alert) return;
    alert.view.destroy({ children: true });
    this.alerts.delete(lizard);
  }

  update(ticker) {
    const o = this.options;
    this.alerts.forEach((alert, lizard) => {
      alert.age += ticker.deltaMS;
      if (alert.age >= o.durationMs || lizard.figure.destroyed) {
        this.hide(lizard);
        return;
      }
      const { view, glow, icon, danger, age } = alert;
      view.visible = lizard.figure.visible && lizard.figure.renderable;
      if (!view.visible) return;
      const head = this.view.toLocal(
        lizard.figure.toGlobal({ x: 0, y: lizard.getSnoutTipY() }),
      );
      view.position.set(head.x + o.offsetX, head.y + o.offsetY);
      const fadeIn = Math.min(age / o.fadeInMs, 1);
      const fadeOut = Math.min((o.durationMs - age) / o.fadeOutMs, 1);
      view.alpha = Math.min(fadeIn, fadeOut);
      view.scale.set(0.6 + 0.4 * fadeIn);

      // The pulse: the glow swells and fades, the bug takes on the
      // alert's color.
      const period = danger ? o.dangerPulseMs : o.warnPulseMs;
      const pulse = (1 - Math.cos((age / period) * Math.PI * 2)) / 2;
      const color = danger ? o.dangerColor : o.warnColor;
      const radius = o.iconSize * (0.75 + 0.35 * pulse);
      glow
        .clear()
        .circle(0, 0, radius * 1.3)
        .fill({ color, alpha: 0.12 + 0.2 * pulse })
        .circle(0, 0, radius)
        .fill({ color, alpha: 0.25 + 0.5 * pulse });
      icon.tint = mixColors(0xffffff, color, 0.35 + 0.5 * pulse);
    });
  }

  clear() {
    [...this.alerts.keys()].forEach((lizard) => this.hide(lizard));
  }
}
