// Idle lizards drawn from a picture of themselves (Pixi's cacheAsTexture):
// a lizard's body is dozens of Graphics - scales, eyes, legs, outlines -
// and Pixi updates and draws every one of them each frame. One that hasn't
// changed for QUIET_FRAMES frames is cached instead: rendered once into a
// texture and drawn as that one picture, its parts skipped altogether,
// until something on it changes again.
//
// Nothing ever shows stale: each lizard's body is its own render group, so
// Pixi lists every change inside it (a part redrawn, shown, moved, added -
// see hasPendingChanges) - checked here every frame just before Pixi
// renders (see update). A cached lizard that changed has its picture
// redrawn; one that keeps changing (BUSY_FRAMES frames in a row - digging,
// blinking, being drawn in...) goes back to being drawn live, and is cached
// again once it has been still for QUIET_FRAMES. A crawling one is always
// live (its body is hidden then anyway - see BodySpine). The body's own
// position, scale, rotation, alpha and tint are the picture's, so moving
// or bobbing it as a whole never needs a redraw.
//
// Only lizards that are actually drawn take part: one culled off screen
// (see SceneCamera) or hidden (a bot in the fog) gives up its picture and
// its render group too - Pixi keeps every render group up to date, uploads
// included, every frame, drawn or not, and most lizards are off screen at
// any moment. Back in view it's a render group again, and cached once it
// has been still for QUIET_FRAMES.
//
// Pixi classes aren't needed - it only works with the lizards' own nodes.
const QUIET_FRAMES = 20;
const BUSY_FRAMES = 3;

// Whether Pixi has anything queued to update inside render group `group`
// since it last rendered: its structure, a child's transform or
// visibility, or a child's own drawing (a Graphics redrawn).
const hasPendingChanges = (group) => {
  if (group.structureDidChange) return true;
  if (group.childrenRenderablesToUpdate.index > 0) return true;
  for (const depth in group.childrenToUpdate) {
    if (group.childrenToUpdate[depth].index > 0) return true;
  }
  return false;
};

// Makes `container` (a lizard's body) drawn live again if it's cached:
// before a picture is taken of it with something changed just for that
// picture (its legs hidden, say) - a cached body would be drawn from the
// picture it was cached as, and the change wouldn't show. LizardCache
// caches it again once it's been still for QUIET_FRAMES.
export const dropCachedLook = (container) => {
  const group = container.renderGroup;
  if (!group?.isCachedAsTexture) return;
  group.disableCacheAsTexture();
  const parent = group.renderGroupParent;
  if (parent) parent.structureDidChange = true;
};

export class LizardCache {
  // `figures` - the field's tiles; their lizards are the ones cached.
  constructor(figures) {
    this.figures = figures;
    // Per lizard: { quiet, busy } - frames unchanged / changed in a row.
    this.states = new WeakMap();
    this.cachedCount = 0;
  }

  // Every frame, after everything else has moved and redrawn, just before
  // Pixi renders - see FieldScene.
  update() {
    let cached = 0;
    for (const figure of this.figures) {
      const { lizard } = figure;
      if (!lizard || lizard.body.destroyed) continue;
      if (this.updateLizard(lizard)) cached += 1;
    }
    this.cachedCount = cached;
  }

  // Caches, refreshes or uncaches `lizard` - see above. Returns whether it
  // is cached now.
  updateLizard(lizard) {
    const { body, figure } = lizard;
    let state = this.states.get(lizard);
    if (!state) {
      state = { quiet: 0, busy: 0 };
      this.states.set(lizard, state);
    }
    if (!figure.renderable || !figure.visible) {
      if (body.renderGroup) {
        if (body.renderGroup.isCachedAsTexture) {
          body.renderGroup.disableCacheAsTexture();
        }
        body.disableRenderGroup();
      }
      state.quiet = 0;
      state.busy = 0;
      return false;
    }
    if (!body.renderGroup) body.enableRenderGroup();
    const group = body.renderGroup;
    const changed = hasPendingChanges(group);

    if (lizard.isMoving || !body.visible) {
      if (group.isCachedAsTexture) this.setCached(group, false);
      state.quiet = 0;
      return false;
    }
    if (group.isCachedAsTexture) {
      if (!changed) {
        state.busy = 0;
        return true;
      }
      state.busy += 1;
      if (state.busy > BUSY_FRAMES) {
        this.setCached(group, false);
        state.quiet = 0;
        return false;
      }
      group.updateCacheTexture();
      return true;
    }
    state.quiet = changed ? 0 : state.quiet + 1;
    if (state.quiet < QUIET_FRAMES) return false;
    state.busy = 0;
    this.setCached(group, true);
    return true;
  }

  // Turning the cache on or off changes how the group's parent draws it
  // (its picture, or its parts) - so the parent rebuilds its instructions.
  setCached(group, cached) {
    if (cached) group.enableCacheAsTexture();
    else group.disableCacheAsTexture();
    const parent = group.renderGroupParent;
    if (parent) parent.structureDidChange = true;
  }
}
