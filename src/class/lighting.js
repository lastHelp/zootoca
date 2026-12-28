// Light and shadows over the field, the way 2D games usually fake them:
//
// - Cast shadows (ShadowFilter): whatever stands on the field (lizards,
//   remains, stones, bugs) gets a soft dark copy of its own silhouette
//   under it, pushed away from the sun. The sun is in the top left, like the
//   flight shadow's (see Lizard.getShadowOffset), so the shadow falls to the
//   bottom right - in screen space, whichever way the lizard is turned. It
//   is made from what is actually drawn, so a fading (camouflaged) lizard's
//   shadow fades with it.
//
// - A light map (lightMap): the light of the time of day, drawn into a
//   screen-sized texture and laid over the tiles with "multiply" - white
//   leaves them as they are, any other color darkens and tints them. On it:
//   the ambient light (a gradient from the sun's corner to the opposite
//   one), a pool of light round every lizard as far as it sees (added on
//   top - "add"), and a vignette darkening the screen's edges.
//   Pixi loses the "multiply" right after a filtered object (as the shadow
//   casters are), so the light map goes under them, and they - lizards,
//   bugs, remains - are tinted with the ambient light instead (tint passes
//   down to every child). A lizard stands in its own light, so it's
//   tinted less.
//
// - The time of day (setTimeOfDay): morning, noon, golden hour and dusk,
//   one for each turn of a phase (see LightingScenario). The colors ease
//   from one to the next. The lizards' own light matters little at noon and
//   is what's left to see by at dusk.
//
// Like the fog, the light map follows the screen, so update() runs every
// frame after SceneCamera.update(). Everything is drawn with Pixi's core
// only (no extra filters package).

// The sun's direction - the way shadows fall, in screen units per unit of
// an object's height (SHADOW_LENGTH).
const SUN_DIRECTION = { x: 0.8, y: 0.6 };
const SHADOW_LENGTH = 7; // units, at noon
const SHADOW_SOFTNESS = 2.5; // units of blur
const SHADOW_ALPHA = 0.42;
const SHADOW_COLOR = [0.08, 0.06, 0.12];

// One entry per turn of a phase (see LightingScenario): the ambient light's
// color at the sun's corner and the opposite one, how strong the lizards'
// light is, the vignette, and how long and dark the shadows are.
export const TIMES_OF_DAY = [
  {
    name: "morning",
    near: 0xfff1dc,
    far: 0xc9d4e6,
    lizardLight: 0.25,
    vignette: 0.35,
    shadowLength: 1.6,
    shadowAlpha: 0.36,
  },
  {
    name: "noon",
    near: 0xffffff,
    far: 0xf2f0ea,
    lizardLight: 0.08,
    vignette: 0.22,
    shadowLength: 0.8,
    shadowAlpha: 0.42,
  },
  {
    name: "golden hour",
    near: 0xffd59a,
    far: 0xb89aa6,
    lizardLight: 0.4,
    vignette: 0.4,
    shadowLength: 2.2,
    shadowAlpha: 0.38,
  },
  {
    name: "dusk",
    near: 0x9a8fc4,
    far: 0x3d4777,
    lizardLight: 0.85,
    vignette: 0.55,
    shadowLength: 2.8,
    shadowAlpha: 0.3,
  },
];
// How long the colors take to ease into the next time of day.
const TIME_EASE_MS = 1600;
// The lizards' light: warm, and as wide as it sees (Lizard.visionRange
// tiles), plus a bit so it fades out past its last tile.
const LIZARD_LIGHT_COLOR = 0xffd9a0;
const LIZARD_LIGHT_REACH = 0.85; // tiles past the range
// How much of the ambient light's darkening a lizard takes - it stands in
// its own pool of light.
const LIZARD_TINT_SHARE = 0.45;

const vertex = `in vec2 aPosition;
out vec2 vTextureCoord;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
void main(void) {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  gl_Position = vec4(position, 0.0, 1.0);
  vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
}`;

// The object as it is, over a blurred dark copy of its alpha moved by
// uOffset (texture pixels). 13 taps in two rings - soft enough at the
// distances used here, and cheap.
const fragment = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
// highp like the vertex shader's, or the program won't link.
uniform highp vec4 uInputSize;
uniform highp vec4 uInputClamp;
uniform vec2 uOffset;
uniform float uSoftness;
uniform float uAlpha;
uniform vec3 uColor;

float alphaAt(vec2 uv) {
  if (uv.x < uInputClamp.x || uv.y < uInputClamp.y ||
      uv.x > uInputClamp.z || uv.y > uInputClamp.w) return 0.0;
  return texture(uTexture, uv).a;
}

void main(void) {
  vec4 color = texture(uTexture, vTextureCoord);
  vec2 px = uInputSize.zw;
  vec2 center = vTextureCoord - uOffset * px;
  float sum = alphaAt(center) * 2.0;
  float weight = 2.0;
  for (int i = 0; i < 6; i++) {
    float angle = float(i) * 1.0472;
    vec2 dir = vec2(cos(angle), sin(angle));
    sum += alphaAt(center + dir * uSoftness * 0.5 * px) * 1.5;
    sum += alphaAt(center + vec2(dir.y, -dir.x) * uSoftness * px);
    weight += 2.5;
  }
  float shadow = sum / weight * uAlpha;
  // The object over its shadow (premultiplied colors).
  finalColor = color + vec4(uColor * shadow, shadow) * (1.0 - color.a);
}`;

// Paints a white radial gradient onto a canvas: full in the middle, gone at
// the edge - a light's pool (`inner` is where it starts to fade).
function createRadialCanvas(size, stops) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  const half = size / 2;
  const gradient = context.createRadialGradient(half, half, 0, half, half, half);
  stops.forEach(([at, color]) => gradient.addColorStop(at, color));
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  return canvas;
}

const lerp = (a, b, t) => a + (b - a) * t;
const lerpColor = (a, b, t) => {
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, t));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t));
  const bl = Math.round(lerp(a & 255, b & 255, t));
  return (r << 16) | (g << 8) | bl;
};
const lerpTime = (a, b, t) => ({
  near: lerpColor(a.near, b.near, t),
  far: lerpColor(a.far, b.far, t),
  lizardLight: lerp(a.lizardLight, b.lizardLight, t),
  vignette: lerp(a.vignette, b.vignette, t),
  shadowLength: lerp(a.shadowLength, b.shadowLength, t),
  shadowAlpha: lerp(a.shadowAlpha, b.shadowAlpha, t),
});

export class Lighting {
  // pixi: the Pixi classes it draws with - { Container, Graphics, Sprite,
  // Texture, RenderTexture, FillGradient, Filter, GlProgram }.
  // tileSpacing: field units between two tiles' centers.
  constructor(pixi, { renderer, screen, tileSpacing }) {
    this.pixi = pixi;
    this.renderer = renderer;
    this.screen = screen;
    this.tileSpacing = tileSpacing;
    this.enabled = true;
    // What gives off light and casts shadows - see addLizard.
    this.lizards = new Set();

    const { Container, Graphics, Sprite, Texture, RenderTexture } = pixi;

    // One shadow filter for everything - it's the same sun.
    // At the screen's own resolution ("inherit"): a filter draws what it's
    // on into a texture of its own first, and at Pixi's default (1) the
    // lizards, bugs and stones would come out at half the screen's
    // sharpness - blocky.
    this.shadowFilter = new pixi.Filter({
      resolution: "inherit",
      glProgram: pixi.GlProgram.from({ vertex, fragment, name: "cast-shadow" }),
      resources: {
        shadowUniforms: {
          uOffset: { value: new Float32Array([0, 0]), type: "vec2<f32>" },
          uSoftness: { value: 1, type: "f32" },
          uAlpha: { value: SHADOW_ALPHA, type: "f32" },
          uColor: { value: new Float32Array(SHADOW_COLOR), type: "vec3<f32>" },
        },
      },
    });
    this.shadowCasters = new Set();

    // The light map: drawn into lightTexture, shown by `view` (multiply).
    this.lightScene = new Container();
    this.ambient = new Graphics();
    this.lightPools = new Container();
    const poolCanvas = createRadialCanvas(256, [
      [0, "rgba(255,255,255,1)"],
      [0.45, "rgba(255,255,255,0.75)"],
      [1, "rgba(255,255,255,0)"],
    ]);
    this.poolTexture = Texture.from(poolCanvas);
    const vignetteCanvas = createRadialCanvas(256, [
      [0, "rgba(0,0,0,0)"],
      [0.55, "rgba(0,0,0,0)"],
      [1, "rgba(0,0,0,1)"],
    ]);
    this.vignette = new Sprite(Texture.from(vignetteCanvas));
    this.lightScene.addChild(this.ambient, this.lightPools, this.vignette);
    this.poolSprites = new Map();

    this.lightTexture = RenderTexture.create({
      width: screen.width,
      height: screen.height,
      resolution: 0.5,
    });
    this.view = new Sprite(this.lightTexture);
    this.view.blendMode = "multiply";
    this.view.eventMode = "none";

    this.time = { ...TIMES_OF_DAY[0] };
    this.timeFrom = this.time;
    this.timeTo = TIMES_OF_DAY[0];
    this.timeElapsed = TIME_EASE_MS;
  }

  // Which TIMES_OF_DAY entry to light the field with; eases there unless
  // `snap`.
  setTimeOfDay(index, { snap = false } = {}) {
    const target = TIMES_OF_DAY[index % TIMES_OF_DAY.length];
    if (target === this.timeTo && !snap) return;
    this.timeFrom = snap ? target : { ...this.time };
    this.timeTo = target;
    this.timeElapsed = snap ? TIME_EASE_MS : 0;
    if (snap) this.time = { ...target };
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    this.view.visible = enabled;
    this.shadowCasters.forEach((target) => {
      this.applyShadow(target, enabled);
      if (!enabled) target.tint = 0xffffff;
    });
  }

  // Something standing on the field: casts the sun's shadow from now on.
  castShadow(target) {
    this.shadowCasters.add(target);
    this.applyShadow(target, this.enabled);
  }

  dropShadow(target) {
    this.shadowCasters.delete(target);
    this.applyShadow(target, false);
    target.tint = 0xffffff;
  }

  applyShadow(target, on) {
    const filters = (target.filters ?? []).filter(
      (filter) => filter !== this.shadowFilter,
    );
    target.filters = on ? [...filters, this.shadowFilter] : filters;
  }

  // A lizard: casts a shadow and lights the tiles it sees.
  addLizard(lizard) {
    this.lizards.add(lizard);
    this.castShadow(lizard.figure);
    const pool = new this.pixi.Sprite(this.poolTexture);
    pool.anchor.set(0.5);
    pool.tint = LIZARD_LIGHT_COLOR;
    pool.blendMode = "add";
    this.lightPools.addChild(pool);
    this.poolSprites.set(lizard, pool);
  }

  removeLizard(lizard) {
    this.lizards.delete(lizard);
    this.dropShadow(lizard.figure);
    this.poolSprites.get(lizard)?.destroy();
    this.poolSprites.delete(lizard);
  }

  update(ticker) {
    if (!this.enabled) return;
    this.easeTime(ticker.deltaMS);
    this.updateShadow();
    this.updateTints();
    this.drawLightMap();
  }

  // The ambient light on what stands over the light map (see the top).
  updateTints() {
    const ambient = lerpColor(this.time.near, this.time.far, 0.5);
    const lizardTint = lerpColor(0xffffff, ambient, LIZARD_TINT_SHARE);
    this.shadowCasters.forEach((target) => {
      target.tint = ambient;
    });
    this.lizards.forEach((lizard) => {
      lizard.figure.tint = lizardTint;
    });
  }

  easeTime(deltaMS) {
    if (this.timeElapsed >= TIME_EASE_MS) return;
    this.timeElapsed = Math.min(TIME_EASE_MS, this.timeElapsed + deltaMS);
    const t = this.timeElapsed / TIME_EASE_MS;
    const eased = t * t * (3 - 2 * t);
    this.time = lerpTime(this.timeFrom, this.timeTo, eased);
  }

  updateShadow() {
    const { uniforms } = this.shadowFilter.resources.shadowUniforms;
    // In the filter's texture pixels - it works at the renderer's
    // resolution.
    const resolution = this.renderer.resolution;
    const length = SHADOW_LENGTH * this.time.shadowLength * resolution;
    uniforms.uOffset[0] = SUN_DIRECTION.x * length;
    uniforms.uOffset[1] = SUN_DIRECTION.y * length;
    uniforms.uSoftness = SHADOW_SOFTNESS * resolution * (0.6 + this.time.shadowLength * 0.4);
    uniforms.uAlpha = this.time.shadowAlpha;
    // The shadow reaches past the object's own bounds.
    this.shadowFilter.padding = Math.ceil(
      (SHADOW_LENGTH * this.time.shadowLength + SHADOW_SOFTNESS * 2) * 1.2,
    );
    // Lizards that cast none right now: under water (it's the water's
    // look then) or in flight (it has its own, see Lizard.flightShadow).
    this.lizards.forEach((lizard) => {
      const flying = lizard.flightShadow?.visible;
      const casts = !lizard.isSubmerged && !flying;
      const has = lizard.figure.filters?.includes(this.shadowFilter);
      if (casts !== Boolean(has)) this.applyShadow(lizard.figure, casts);
    });
  }

  drawLightMap() {
    const { width, height } = this.screen;
    if (
      this.lightTexture.width !== width ||
      this.lightTexture.height !== height
    ) {
      this.lightTexture.resize(width, height);
    }
    const { near, far, lizardLight, vignette } = this.time;

    // The ambient light only changes while the time of day eases (see
    // easeTime) or the screen resizes - its gradient (a texture of its own)
    // is made again then, not every frame.
    const ambientKey = `${near}|${far}|${width}|${height}`;
    if (ambientKey !== this.ambientKey) {
      this.ambientKey = ambientKey;
      const gradient = new this.pixi.FillGradient({
        type: "linear",
        start: { x: 0, y: 0 },
        end: { x: 1, y: 1 },
        colorStops: [
          { offset: 0, color: near },
          { offset: 1, color: far },
        ],
        textureSpace: "local",
      });
      this.ambient.clear().rect(0, 0, width, height).fill(gradient);
      this.gradient?.destroy();
      this.gradient = gradient;
    }

    this.poolSprites.forEach((pool, lizard) => {
      const figure = lizard.figure;
      // Not for one culled off screen (see SceneCamera) - its light
      // wouldn't reach the screen either.
      pool.visible =
        Boolean(figure.parent) &&
        figure.visible &&
        figure.renderable &&
        lizardLight > 0.01;
      if (!pool.visible) return;
      const at = figure.getGlobalPosition();
      // The camera's globe squash shrinks tiles toward the edges - the
      // light shrinks with the lizard's own scale on screen.
      const scale = Math.abs(figure.worldTransform.a) + Math.abs(figure.worldTransform.b);
      const tiles = (lizard.visionRange ?? 1) + LIZARD_LIGHT_REACH;
      const size = tiles * this.tileSpacing * 2 * Math.max(0.5, Math.min(1.2, scale || 1));
      pool.position.set(at.x, at.y);
      pool.width = pool.height = size;
      pool.alpha = lizardLight;
    });

    this.vignette.position.set(-width * 0.15, -height * 0.15);
    this.vignette.width = width * 1.3;
    this.vignette.height = height * 1.3;
    this.vignette.alpha = vignette;

    this.renderer.render({
      container: this.lightScene,
      target: this.lightTexture,
      clear: true,
    });
    // `view` sits in the field's container, which the camera doesn't move
    // (it moves the tiles) - still, keep it on the screen's top left.
    const parent = this.view.parent;
    if (parent) {
      const origin = parent.toLocal({ x: 0, y: 0 });
      this.view.position.copyFrom(origin);
    }
    this.view.width = width;
    this.view.height = height;
  }

  destroy() {
    [...this.lizards].forEach((lizard) => this.removeLizard(lizard));
    [...this.shadowCasters].forEach((target) => this.dropShadow(target));
    this.gradient?.destroy();
    this.lightTexture.destroy(true);
    this.lightScene.destroy({ children: true });
    this.view.destroy();
  }
}
