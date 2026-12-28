// How far round a lizard (in tile radii) its drawing can reach - for
// culling the ones off screen (see updateCulledLizards).
const LIZARD_CULL_REACH = 3;

// Owns the "camera" (the Container that pans across a field bigger than the
// viewport) and everything that depends on where it currently is:
// - edge scrolling (panning when the pointer nears the canvas edge)
// - the "field is round" visual effect (figures bigger near the viewport's
//   center, smaller toward its edges)
// - the on-screen position/radius each figure ends up at, which hover/click
//   hit-testing needs
//
// These three used to be two separate functions, each adding their own
// ticker callback. That split let the screen-position caching (written by
// the spherical-effect function) be skipped entirely by disabling that one
// function - breaking hit-testing, which depends on it, in a way that
// wasn't obvious from the call site. Bundling them into one class makes
// that caching a mandatory part of camera bookkeeping instead of a
// side-effect of an optional visual flourish.
//
// No dependency on `app`/the ticker, same as Figure.flip(): this class
// only exposes update(ticker) and expects the caller to register it
// (app.ticker.add(sceneCamera.update, sceneCamera)), exactly like flip()
// returns a tick function for main.js to add itself. Screen size comes from
// `canvas` (already needed here for pointer tracking) instead of app.screen.
export class SceneCamera {
  constructor(
    canvas,
    camera,
    figures, // Figure instances (any shape)
    fieldWidth,
    fieldHeight,
    sphericalEffectEnabled = false,
    // The virtual screen (app.screen) - its size is in the game's own units,
    // which are not the canvas's CSS pixels once the display is scaled (see
    // Game.fitViewport).
    screen = null,
  ) {
    this.canvas = canvas;
    this.screen = screen ?? {
      get width() {
        return canvas.clientWidth;
      },
      get height() {
        return canvas.clientHeight;
      },
    };
    this.camera = camera; // the Container being panned (figureContainer)
    this.figures = figures;
    this.fieldWidth = fieldWidth;
    this.fieldHeight = fieldHeight;

    // Edge scrolling, tuned the way strategy games usually do it (see
    // updatePanning()): a slow start, a gentle stop, and fine control near
    // the inner border of the edge zone.
    this.edgeMargin = 80; // px from the canvas edge where scrolling starts
    this.scrollSpeed = 0.28; // px per ms, top speed at the very edge
    // Proximity to the edge is raised to this power, so the outer part of
    // the zone creeps and full speed only comes right at the border.
    this.edgeSpeedCurve = 2;
    // How long the pointer has to stay in the edge zone before the camera
    // starts moving - crossing the zone on the way to a side panel or out
    // of the window shouldn't nudge the view.
    this.edgeDelayMs = 150;
    // Exponential smoothing rates (1/s) for approaching the target velocity:
    // speeding up takes ~0.4s, slowing down is quicker so the camera stops
    // close to where the player let go.
    this.accelerationRate = 6;
    this.decelerationRate = 10;
    // Current camera velocity (px/ms) and time spent in the edge zone.
    this.velocity = { x: 0, y: 0 };
    this.edgeHoldMs = 0;
    this.maxScale = 1.04; // figure scale at the viewport's center
    this.minScale = 0.95; // figure scale at the viewport's edge
    // Toggleable - see setSphericalEffectEnabled(). Turning it off still
    // runs updateSphericalEffect() every frame (see there for why): it just
    // settles every figure back to its plain, undistorted position/scale
    // instead of computing the bulge.
    this.sphericalEffectEnabled = sphericalEffectEnabled;

    // Width (px) along the canvas's right edge covered by an overlay (the
    // avatar Panel) - the part of the field that's there but hidden.
    // Panning, centering and the globe effect all work with what's left of
    // it.
    this.viewportInsetRight = 0;
    // Same for the left edge (the SpawnBar).
    this.viewportInsetLeft = 0;
    // Active focusOn() glide, or null - edge scrolling waits until it's done.
    this.focus = null;
    // (x, y) -> true while the pointer at that canvas point is over
    // something that should hold the camera still - see
    // setPanningBlocker().
    this.isPanningBlocked = () => false;
    // See setWrapEnabled() / detectGrid().
    this.wrapEnabled = false;

    this.pointer = { x: null, y: null };
    this.onPointerMove = (event) => {
      const rect = this.canvas.getBoundingClientRect();
      // CSS pixels -> the virtual screen's units.
      this.pointer.x =
        ((event.clientX - rect.left) * this.screen.width) / rect.width;
      this.pointer.y =
        ((event.clientY - rect.top) * this.screen.height) / rect.height;
    };
    this.onPointerLeave = () => {
      this.pointer.x = null;
      this.pointer.y = null;
    };
    this.canvas.addEventListener("pointermove", this.onPointerMove);
    this.canvas.addEventListener("pointerleave", this.onPointerLeave);
  }

  // Stops tracking the pointer - for when the scene it belongs to closes.
  destroy() {
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerleave", this.onPointerLeave);
  }

  // The visible viewport spans canvas x from viewportLeft to
  // viewportLeft + viewportWidth.
  get viewportLeft() {
    return this.viewportInsetLeft;
  }

  get viewportWidth() {
    return (
      this.screen.width - this.viewportInsetLeft - this.viewportInsetRight
    );
  }

  get viewportHeight() {
    return this.screen.height;
  }

  setViewportInsetRight(width) {
    this.viewportInsetRight = width;
  }

  setViewportInsetLeft(width) {
    this.viewportInsetLeft = width;
  }

  // Edge scrolling keeps going with the pointer over an overlay (the
  // panels) - at full speed, as if it were right at the viewport's edge -
  // unless `isBlocked(x, y)` says that spot should hold the camera still
  // (e.g. a panel's item, so it can be picked or clicked).
  setPanningBlocker(isBlocked) {
    this.isPanningBlocked = isBlocked;
  }

  // Camera position that puts local point (x, y) at the center of the
  // visible viewport, clamped like edge scrolling so the field never pulls
  // away from the viewport's edges (a point near the field's border just
  // ends up off-center).
  clampCamera(x, y) {
    // An endless field has no edges to keep in view.
    if (this.isWrapping) return { x, y };
    const maxX = this.viewportLeft;
    const minX = Math.min(maxX, maxX + this.viewportWidth - this.fieldWidth);
    const minY = Math.min(0, this.viewportHeight - this.fieldHeight);
    return {
      x: Math.min(Math.max(x, minX), maxX),
      y: Math.min(Math.max(y, minY), 0),
    };
  }

  // Glides the camera over durationMs until local point (x, y) - in the
  // camera container's own coordinates, e.g. a tile's fig.x/fig.y - sits at
  // the center of the visible viewport. A new call takes over from wherever
  // the previous glide had got to.
  focusOn(x, y, durationMs = 600) {
    const target = this.clampCamera(
      this.viewportLeft + this.viewportWidth / 2 - x,
      this.viewportHeight / 2 - y,
    );
    this.velocity.x = 0;
    this.velocity.y = 0;
    this.focus = {
      fromX: this.camera.x,
      fromY: this.camera.y,
      toX: target.x,
      toY: target.y,
      elapsed: 0,
      duration: durationMs,
    };
  }

  updateFocus(ticker) {
    const focus = this.focus;
    focus.elapsed += ticker.deltaMS;
    const t = Math.min(focus.elapsed / focus.duration, 1);
    const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    this.camera.x = focus.fromX + (focus.toX - focus.fromX) * eased;
    this.camera.y = focus.fromY + (focus.toY - focus.fromY) * eased;
    if (t >= 1) this.focus = null;
  }

  // -1..1: how deep `position` is into the scroll zone at either end of
  // `size`. Past the end (over an overlay) counts as all the way in.
  edgeProximity(position, size) {
    if (position < this.edgeMargin) {
      return Math.min((this.edgeMargin - position) / this.edgeMargin, 1);
    }
    if (position > size - this.edgeMargin) {
      return -Math.min(
        (position - (size - this.edgeMargin)) / this.edgeMargin,
        1,
      );
    }
    return 0;
  }

  // Speed (-1..1) for one axis: 0 outside the edge zone, eased by
  // edgeSpeedCurve inside it.
  edgeSpeed(position, size) {
    const proximity = this.edgeProximity(position, size);
    return Math.sign(proximity) * Math.abs(proximity) ** this.edgeSpeedCurve;
  }

  // The pointer only sets a *target* velocity; the camera eases toward it
  // with frame-rate independent exponential smoothing (1 - e^(-rate*dt)),
  // so it accelerates and coasts to a stop the same way at any FPS instead
  // of jumping between full speed and standstill.
  updatePanning(ticker) {
    let targetX = 0;
    let targetY = 0;
    const pointer = this.pointer;
    if (pointer.x !== null && !this.isPanningBlocked(pointer.x, pointer.y)) {
      const dx = this.edgeSpeed(
        pointer.x - this.viewportLeft,
        this.viewportWidth,
      );
      const dy = this.edgeSpeed(pointer.y, this.viewportHeight);
      if (dx !== 0 || dy !== 0) {
        this.edgeHoldMs += ticker.deltaMS;
        if (this.edgeHoldMs >= this.edgeDelayMs) {
          targetX = dx * this.scrollSpeed;
          targetY = dy * this.scrollSpeed;
        }
      } else {
        this.edgeHoldMs = 0;
      }
    } else {
      this.edgeHoldMs = 0;
    }

    const velocity = this.velocity;
    const speedingUp =
      Math.abs(targetX) + Math.abs(targetY) >
      Math.abs(velocity.x) + Math.abs(velocity.y);
    const rate = speedingUp ? this.accelerationRate : this.decelerationRate;
    const blend = 1 - Math.exp((-rate * ticker.deltaMS) / 1000);
    velocity.x += (targetX - velocity.x) * blend;
    velocity.y += (targetY - velocity.y) * blend;
    // Exponential decay never quite reaches zero - snap it, or the camera
    // would keep drifting by fractions of a pixel (and every frame would
    // count as "moved" for the culling in updateSphericalEffect()).
    if (targetX === 0 && Math.abs(velocity.x) < 0.002) velocity.x = 0;
    if (targetY === 0 && Math.abs(velocity.y) < 0.002) velocity.y = 0;
    if (velocity.x === 0 && velocity.y === 0) return;

    const { x, y } = this.clampCamera(
      this.camera.x + velocity.x * ticker.deltaMS,
      this.camera.y + velocity.y * ticker.deltaMS,
    );
    // Ran into a (non-wrapping) field edge - drop the velocity on that axis
    // so it doesn't keep pushing against it.
    if (x === this.camera.x) velocity.x = 0;
    if (y === this.camera.y) velocity.y = 0;
    this.camera.x = x;
    this.camera.y = y;
  }

  setSphericalEffectEnabled(enabled) {
    this.sphericalEffectEnabled = enabled;
  }

  toggleSphericalEffect() {
    this.sphericalEffectEnabled = !this.sphericalEffectEnabled;
  }

  // Scale alone would break the tiling: fig.x/fig.y stay fixed to the
  // regular grid, so figures scaled up in place would overlap their
  // neighbors near the center while shrunk ones near the edge would leave
  // visible gaps. Displacing each figure's rendered position radially from
  // the viewport center by the *same* factor as its scale keeps neighbors
  // touching at every distance (a standard radial lens-distortion: position
  // and size scale together, so local spacing is preserved even as it
  // bulges overall). fig.x/fig.y (the logical grid position used for
  // neighbor lookups) are left untouched - only figure.position moves.
  //
  // This runs every frame regardless of sphericalEffectEnabled: turning the
  // effect off still has to settle every figure at its plain position/scale
  // and keep the hit-test cache current (a figure could be mid-bulge from
  // when the effect was last on) - see the class comment for why that
  // upkeep must never depend on whether the visual flourish itself is on.
  // Performance notes (CPU-side work reduction):
  // - Viewport culling: only figures whose rendered circle can reach the
  //   canvas (full canvas incl. inset panels) are updated and renderable;
  //   the rest are marked renderable=false and left as they were. Since the
  //   globe scale is in [minScale, maxScale], a figure rendered on screen
  //   must sit within (half-extent + radius) / minScale of the viewport
  //   center in local space - that bound picks a row/col range directly
  //   from the grid layout instead of testing every figure.
  // - Dirty flag: when camera, viewport and effect toggle are unchanged the
  //   visible figures' positions are already correct; only flipping
  //   figures (hit-test cache), lizards (may have just landed) and figures
  //   that redrew themselves (cameraDirty) are revisited.
  // - Wrapping (setWrapEnabled): the grid repeats endlessly in both
  //   directions. Every time the camera moves, each figure's fig.x/fig.y
  //   jumps to whichever of its periodic copies is nearest the viewport
  //   center, so tiles leaving one side reappear on the other and everything
  //   near the viewport (neighbor lookups, lizards, focusOn) sees one
  //   consistent, seamless patch of the field.
  // Falls back to the original full pass if the figures aren't a regular
  // row-major grid.
  detectGrid() {
    const figs = this.figures;
    this.grid = null;
    if (figs.length < 4) return;
    const y0 = figs[0].y;
    let cols = 1;
    while (cols < figs.length && figs[cols].y === y0) cols += 1;
    if (cols < 2 || figs.length % cols !== 0) return;
    const rows = figs.length / cols;
    const colSpacing = figs[1].x - figs[0].x;
    const rowSpacing = rows > 1 ? figs[cols].y - y0 : 1;
    const oddOffset = rows > 1 ? figs[cols].x - figs[0].x : 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const f = figs[r * cols + c];
        const ex = figs[0].x + c * colSpacing + (r % 2 ? oddOffset : 0);
        const ey = y0 + r * rowSpacing;
        if (Math.abs(f.x - ex) > 1e-6 || Math.abs(f.y - ey) > 1e-6) return;
      }
    }
    let maxRadius = 0;
    for (const f of figs) if (f.radius > maxRadius) maxRadius = f.radius;
    this.grid = {
      x0: figs[0].x,
      y0,
      cols,
      rows,
      colSpacing,
      rowSpacing,
      oddOffset,
      maxRadius,
      len: figs.length,
      // One period of the endless field. With an odd row count the
      // half-column shift of odd rows wouldn't line up across the seam.
      wrapWidth: cols * colSpacing,
      wrapHeight: rows * rowSpacing,
      canWrap: rows % 2 === 0,
    };
    if (this.wrapEnabled && !this.grid.canWrap) {
      console.warn("SceneCamera: wrapping needs an even row count - disabled");
    }
  }

  get isWrapping() {
    return this.wrapEnabled && Boolean(this.grid?.canWrap);
  }

  setWrapEnabled(enabled) {
    this.wrapEnabled = enabled;
    this.invalidate();
  }

  // Inclusive [c0,c1]x[r0,r1] cell range covering local box [x0,x1]x[y0,y1].
  // When wrapping, cells run past the grid's edges (see cellIndex()), capped
  // at one period so no figure is listed twice.
  cellRange(minX, maxX, minY, maxY, out) {
    const g = this.grid;
    const pad = Math.abs(g.oddOffset);
    out.c0 = Math.floor((minX - pad - g.x0) / g.colSpacing);
    out.c1 = Math.ceil((maxX - g.x0) / g.colSpacing);
    out.r0 = Math.floor((minY - g.y0) / g.rowSpacing);
    out.r1 = Math.ceil((maxY - g.y0) / g.rowSpacing);
    if (this.isWrapping) {
      out.c1 = Math.min(out.c1, out.c0 + g.cols - 1);
      out.r1 = Math.min(out.r1, out.r0 + g.rows - 1);
    } else {
      out.c0 = Math.max(0, out.c0);
      out.c1 = Math.min(g.cols - 1, out.c1);
      out.r0 = Math.max(0, out.r0);
      out.r1 = Math.min(g.rows - 1, out.r1);
    }
    return out;
  }

  // Figure index for cell (row, col) - wrapped into the grid when wrapping.
  cellIndex(row, col) {
    const { rows, cols } = this.grid;
    const r = ((row % rows) + rows) % rows;
    const c = ((col % cols) + cols) % cols;
    return r * cols + c;
  }

  // Moves every figure's fig.x/fig.y to its periodic copy nearest the
  // viewport center (cx, cy) - see the wrapping note above.
  wrapFigures(cx, cy) {
    const g = this.grid;
    const figs = this.figures;
    for (let i = 0; i < figs.length; i++) {
      const r = Math.floor(i / g.cols);
      const baseX =
        g.x0 + (i - r * g.cols) * g.colSpacing + (r % 2 ? g.oddOffset : 0);
      const baseY = g.y0 + r * g.rowSpacing;
      const fig = figs[i];
      fig.x = baseX + Math.round((cx - baseX) / g.wrapWidth) * g.wrapWidth;
      fig.y = baseY + Math.round((cy - baseY) / g.wrapHeight) * g.wrapHeight;
    }
  }

  updateSphericalEffect() {
    if (!this.grid || this.grid.len !== this.figures.length) this.detectGrid();
    if (!this.grid) {
      this.prepareFrame();
      this.figures.forEach((fig) => this.updateFigure(fig));
      return;
    }
    const screenWidth = this.viewportWidth;
    const screenHeight = this.viewportHeight;
    const canvasWidth = this.screen.width;
    const camX = this.camera.x;
    const camY = this.camera.y;
    const enabled = this.sphericalEffectEnabled;
    const k = this.lastKey;
    const clean =
      k &&
      k.camX === camX &&
      k.camY === camY &&
      k.w === screenWidth &&
      k.h === screenHeight &&
      k.left === this.viewportLeft &&
      k.cw === canvasWidth &&
      k.enabled === enabled &&
      k.minScale === this.minScale &&
      k.maxScale === this.maxScale;

    this.prepareFrame();
    const figs = this.figures;
    const g = this.grid;

    if (clean) {
      for (const fig of this.visibleFigures) {
        if (fig.isFlipping || fig.lizard || fig.cameraDirty)
          this.updateFigure(fig);
      }
      this.updateCulledLizards();
      return;
    }
    this.lastKey = {
      camX,
      camY,
      w: screenWidth,
      h: screenHeight,
      left: this.viewportLeft,
      cw: canvasWidth,
      enabled,
      minScale: this.minScale,
      maxScale: this.maxScale,
    };

    const f = this.frame;
    if (this.isWrapping) this.wrapFigures(f.cx, f.cy);

    // Local-space box whose figures can end up (partly) on the canvas.
    const sMin = enabled ? Math.min(this.minScale, 1) : 1;
    const reach = g.maxRadius * Math.max(this.maxScale, 1) + 2;
    const left = (0 - camX - reach - f.cx) / sMin + f.cx;
    const right = (canvasWidth - camX + reach - f.cx) / sMin + f.cx;
    const top = (0 - camY - reach - f.cy) / sMin + f.cy;
    const bottom = (screenHeight - camY + reach - f.cy) / sMin + f.cy;
    const range = this.cellRange(
      left - g.maxRadius,
      right + g.maxRadius,
      top - g.maxRadius,
      bottom + g.maxRadius,
      {},
    );

    // Show and update the figures in range, then hide the ones that left it.
    const stamp = (this.visibleStamp = (this.visibleStamp ?? 0) + 1);
    const visible = [];
    for (let r = range.r0; r <= range.r1; r++) {
      for (let c = range.c0; c <= range.c1; c++) {
        const fig = figs[this.cellIndex(r, c)];
        fig.visibleStamp = stamp;
        fig.figure.renderable = true;
        this.updateFigure(fig);
        visible.push(fig);
      }
    }
    const previous = this.visibleFigures ?? figs;
    for (const fig of previous) {
      if (fig.visibleStamp !== stamp) fig.figure.renderable = false;
    }
    this.visibleFigures = visible;
    this.updateCulledLizards();
  }

  // A lizard on a culled tile still has to follow it, or it could hang on
  // screen at a stale spot (e.g. after a long focusOn() glide, or its tile
  // wrapping to the far side). Lizards are few, so a plain scan is cheap.
  //
  // Lizards are culled too, the way the tiles are: one whose body can't
  // reach the canvas (LIZARD_CULL_REACH tile radii round where it is now -
  // tail, legs, wings and all) isn't rendered. The field is several
  // screens across, so most of them are off it at any moment - and a
  // Graphics that isn't rendered isn't re-triangulated either, so a
  // walker's legs or a swimmer's fin redrawn off screen cost next to
  // nothing.
  updateCulledLizards() {
    const reach = (this.grid?.maxRadius ?? 0) * LIZARD_CULL_REACH;
    const right = this.screen.width + reach;
    const bottom = this.viewportHeight + reach;
    for (const fig of this.figures) {
      const { lizard } = fig;
      if (!lizard) continue;
      if (fig.visibleStamp !== this.visibleStamp) this.updateFigure(fig);
      const node = lizard.figure;
      if (node.destroyed) continue;
      // Not on the field right now (on the fight screen, say): always drawn.
      if (node.parent !== this.camera) {
        lizard.setOnScreen(true);
        continue;
      }
      const x = this.camera.x + node.position.x;
      const y = this.camera.y + node.position.y;
      lizard.setOnScreen(x > -reach && x < right && y > -reach && y < bottom);
    }
  }

  // Per-frame constants shared by updateFigure().
  prepareFrame() {
    const screenWidth = this.viewportWidth;
    const screenHeight = this.viewportHeight;
    const maxRadius = Math.hypot(screenWidth, screenHeight) / 2;
    this.frame = {
      cx: this.viewportLeft + screenWidth / 2 - this.camera.x,
      cy: screenHeight / 2 - this.camera.y,
      maxRadius,
      maxRadiusSq: maxRadius * maxRadius,
    };
  }

  // Forces a full pass next frame (e.g. after external code moved figures).
  invalidate() {
    this.lastKey = null;
  }

  updateFigure(fig) {
    const {
      cx: viewportCenterX,
      cy: viewportCenterY,
      maxRadius,
      maxRadiusSq,
    } = this.frame;
    fig.cameraDirty = false;
    {
      if (fig.isFlipping) {
        // flip() owns figure.position/scale while it's running - don't
        // fight it, but the hit-test cache below still has to stay valid.
        this.cacheScreenPosition(
          fig,
          fig.figure.position.x,
          fig.figure.position.y,
          fig.figure.scale.x,
        );
        return;
      }

      let localX;
      let localY;
      // Scale across the radius (globeScale) and along it (radialScale),
      // plus the unit vector pointing away from the viewport center.
      let globeScale;
      let radialScale;
      let unitX = 1;
      let unitY = 0;

      if (!this.sphericalEffectEnabled) {
        localX = fig.x;
        localY = fig.y;
        globeScale = 1;
        radialScale = 1;
      } else {
        const dx = fig.x - viewportCenterX;
        const dy = fig.y - viewportCenterY;
        const distanceSq = dx * dx + dy * dy;
        const spread = this.maxScale - this.minScale;

        // Beyond maxRadius the result is always the same (fully clamped) -
        // skip sqrt/cos for whichever figures are out there, which at this
        // field size is most of them at any given moment.
        if (distanceSq >= maxRadiusSq) {
          globeScale = this.minScale;
          radialScale = this.minScale;
        } else {
          const phase = (Math.sqrt(distanceSq) / maxRadius) * Math.PI;
          // Raised cosine: 1 at center, 0 at maxRadius - and, unlike a plain
          // quarter cosine, flat at both ends, so the squash below eases
          // into the constant minScale beyond maxRadius instead of jumping
          // (which showed up as a ring of overlapping tiles there).
          const eased = (1 + Math.cos(phase)) / 2;
          globeScale = this.minScale + spread * eased;
          // The field maps distance r to r * globeScale(r); its derivative
          // is how tightly rows pack along the radius at this spot. Sizing
          // tiles by that (instead of by globeScale alone) is what keeps
          // neighbors touching - otherwise they overlap more and more
          // toward the edge, where globeScale is shrinking.
          radialScale = globeScale - spread * (phase / 2) * Math.sin(phase);
        }
        if (distanceSq > 1e-6) {
          const distance = Math.sqrt(distanceSq);
          unitX = dx / distance;
          unitY = dy / distance;
        }

        localX = viewportCenterX + dx * globeScale;
        localY = viewportCenterY + dy * globeScale;
      }

      fig.figure.position.set(localX, localY);
      this.applyGlobeTransform(
        fig.figure,
        globeScale,
        radialScale,
        unitX,
        unitY,
      );
      this.cacheScreenPosition(
        fig,
        localX,
        localY,
        globeScale,
        radialScale,
        unitX,
        unitY,
      );

      // A lizard sitting on this figure was placed at the figure's *original*
      // (undistorted) spot and never moves on its own - without this it
      // stays put while the figure bulges/shrinks out from under it, ending
      // up visibly detached ("floating") from its own tile. A lizard mid-crawl
      // is already registered on its destination tile but drives its own
      // position/scale until it gets there - see Lizard.crawlAlong().
      if (fig.lizard && !fig.lizard.isMoving) {
        fig.lizard.figure.position.set(localX, localY);
        fig.lizard.figure.scale.set(globeScale);
      }
    }
  }

  // Squashes `view` by radialScale along (unitX, unitY) and by globeScale
  // across it: the symmetric matrix
  //   M = globeScale * I + (radialScale - globeScale) * u u^T
  // written as the scale/skew pair Pixi composes it from (rotation stays 0:
  // a = cos(skew.y) * scale.x, b = sin(skew.y) * scale.x,
  // c = sin(skew.x) * scale.y, d = cos(skew.x) * scale.y).
  applyGlobeTransform(view, globeScale, radialScale, unitX, unitY) {
    const squash = radialScale - globeScale;
    if (squash === 0) {
      view.skew.set(0, 0);
      view.scale.set(globeScale);
      return;
    }
    const a = globeScale + squash * unitX * unitX;
    const d = globeScale + squash * unitY * unitY;
    const b = squash * unitX * unitY;
    view.skew.set(Math.atan2(b, d), Math.atan2(b, a));
    view.scale.set(Math.hypot(a, b), Math.hypot(b, d));
  }

  // Local (figureContainer-space) position/scale -> cached on-screen spot,
  // in the same global coordinate space as event.global - what
  // findFigureAt() below actually checks against. screenRadius is the
  // largest extent (across the radius); the squash along it is kept
  // separately for Figure.screenDistanceSq().
  cacheScreenPosition(
    fig,
    localX,
    localY,
    scale,
    radialScale = scale,
    unitX = 1,
    unitY = 0,
  ) {
    fig.screenX = this.camera.x + localX;
    fig.screenY = this.camera.y + localY;
    fig.screenRadius = fig.radius * scale;
    fig.screenScale = scale;
    fig.screenRadialScale = radialScale;
    fig.screenUnitX = unitX;
    fig.screenUnitY = unitY;
  }

  // Of the figures whose (squashed) circle contains the point, the one it's
  // closest to relative to that figure's size - with tiles packed edge to
  // edge that's the tile actually under the point, where taking the first
  // hit could pick a neighbor whose circle pokes into it.
  pickClosest(candidate, best, x, y) {
    const distanceSq = candidate.screenDistanceSq(x, y);
    if (distanceSq > 1) return best;
    if (best && best.distanceSq <= distanceSq) return best;
    return { fig: candidate, distanceSq };
  }

  update(ticker) {
    if (this.focus) {
      this.updateFocus(ticker);
    } else {
      this.updatePanning(ticker);
    }
    this.updateSphericalEffect();
  }

  // Cheap stand-in for fig.isCollision(x, y), using the on-screen position
  // this class already computed this frame instead of figure.getBounds().
  // getBounds() has to recompute the figure's full world transform from
  // scratch every call, because position/scale change every single frame
  // (the globe effect) - Pixi has nothing stable left to cache. With
  // field-size-many figures and pointermove firing several times per
  // rendered frame while the cursor moves, a linear scan calling
  // getBounds() was the actual source of stutter; cheap arithmetic against
  // an already-known position fixes it. A circle (vs the figure's true
  // shape) is a close enough approximation for hover/click, and was already
  // the effective precision of the old bounding-box check - see
  // Figure.containsScreenPoint().
  findFigureAt(x, y) {
    const g = this.grid;
    if (!g || g.len !== this.figures.length || !this.frame) {
      let best = null;
      for (const fig of this.figures) best = this.pickClosest(fig, best, x, y);
      return best?.fig;
    }
    // Screen point -> local; a figure at local offset d renders at
    // offset d*s with s in [sMin, sMax], so it must lie in this box.
    const f = this.frame;
    const lx = x - this.camera.x - f.cx;
    const ly = y - this.camera.y - f.cy;
    const sMin = Math.min(this.minScale, 1);
    const sMax = Math.max(this.maxScale, 1);
    const reach = g.maxRadius * sMax + 2;
    const xa = (lx - reach) / sMin,
      xb = (lx - reach) / sMax;
    const xc = (lx + reach) / sMin,
      xd = (lx + reach) / sMax;
    const ya = (ly - reach) / sMin,
      yb = (ly - reach) / sMax;
    const yc = (ly + reach) / sMin,
      yd = (ly + reach) / sMax;
    const r = this.cellRange(
      f.cx + Math.min(xa, xb) - g.maxRadius,
      f.cx + Math.max(xc, xd) + g.maxRadius,
      f.cy + Math.min(ya, yb) - g.maxRadius,
      f.cy + Math.max(yc, yd) + g.maxRadius,
      this.hitRange || (this.hitRange = {}),
    );
    const figs = this.figures;
    let best = null;
    for (let row = r.r0; row <= r.r1; row++) {
      for (let col = r.c0; col <= r.c1; col++) {
        best = this.pickClosest(figs[this.cellIndex(row, col)], best, x, y);
      }
    }
    return best?.fig;
  }
}
