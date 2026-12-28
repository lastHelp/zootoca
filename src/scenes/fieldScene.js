import {
  AlphaFilter,
  BlurFilter,
  Container,
  FillGradient,
  Filter,
  GlProgram,
  Graphics,
  Matrix,
  MeshRope,
  Rectangle,
  RenderTexture,
  Sprite,
  Text,
  Texture,
  UPDATE_PRIORITY,
} from "pixi.js";
import { Scene } from "../core/scene.js";
import {
  DISABLED_DIM,
  DISABLED_DIM_COLOR,
  DISABLED_HATCH_ALPHA,
  DISABLED_HATCH_COLOR,
  Figure,
} from "../class/figure.js";
import { Hexagon } from "../class/hexagon.js";
import { SceneCamera } from "../class/sceneCamera.js";
import { RegionOutline } from "../class/regionOutline.js";
import { FogOfWar } from "../class/fogOfWar.js";
import { InactiveVeil } from "../class/inactiveVeil.js";
import { FoodMarkers } from "../class/foodMarkers.js";
import { TickMarkers } from "../class/tickMarkers.js";
import { FoodPopups } from "../class/foodPopups.js";
import { HungerAlerts } from "../class/hungerAlerts.js";
import { RemainsMarkers } from "../class/remainsMarkers.js";
import { RockMarkers } from "../class/rockMarkers.js";
import { FEATURES, Lizard } from "../class/lizard.js";
import { createRecordingGraphics } from "../helpers/drawRecorder.js";
import { WaterEffects } from "../class/waterEffects.js";
import { Lighting } from "../class/lighting.js";
import { Panel } from "../class/panel.js";
import { NextButton } from "../class/nextButton.js";
import { LizardCache } from "../class/lizardCache.js";
import { HomeButton } from "../class/homeButton.js";
import { PhaseCounter } from "../class/phaseCounter.js";
import { ScoreScreen } from "../class/scoreScreen.js";
import { LizardPropertyScreen } from "../class/lizardPropertyScreen.js";
import { FeatureInfoWindow } from "../class/featureInfoWindow.js";
import { createHatchCanvas } from "../helpers/patterns.js";
import { TerrainArt } from "../class/terrainArt.js";

// The tiles' painted pictures - shared by every game played, see TerrainArt.
let terrainArt = null;

// How many tiles one period of the endless field has - fixed, so the map
// is the same on every screen. Multiples of PATTERN_COLS / PATTERN_ROWS (or
// the dunes, trees and ripples would break off along the seam), rows even.
// Wide enough for the biggest screen the game's units allow (see Game).
const FIELD_COLS = 20;
const FIELD_ROWS = 28;

// The interface's own sizes, in the virtual screen's units (see
// Game.fitViewport) - independent of the map's tile size.
const TOKEN_RADIUS = 29;

// Works with any Figure subclass: the spacing comes from the template's
// getGridLayout(), and new tiles are created from the template's own class.
// Lays out `cols` x `rows` tiles. The field wraps around endlessly (see
// SceneCamera.setWrapEnabled), so the counts must be whole repeats of the
// terrain patterns (see PATTERN_COLS) - or the dunes, trees and ripples
// would break off along the seam - and the row count even: with an odd one
// the half-column shift of odd rows wouldn't line up across the top/bottom
// seam.
function createFigureGrid(container, template, cols, rows) {
  const FigureClass = template.constructor;
  const { colSpacing, rowSpacing, oddRowOffsetX } = template.getGridLayout();

  const figures = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      let xOffset = col * colSpacing;
      const yOffset = row * rowSpacing;

      // Offset every other row
      if (row % 2 === 1) {
        xOffset += oddRowOffsetX;
      }

      const tile = new FigureClass(
        Graphics,
        template.radius,
        template.alpha,
        xOffset,
        yOffset,
      );
      container.addChild(tile.figure);
      figures.push(tile);
    }
  }
  // Actual pixel size of the generated field, for clamping how far the
  // camera (figureContainer) is allowed to scroll - see edge scrolling below.
  const fieldWidth = cols * colSpacing + oddRowOffsetX;
  const fieldHeight = rows * rowSpacing + rowSpacing;
  // Midpoint between the outermost tile centers - the visual middle of the
  // grid (fieldWidth/fieldHeight include extra margin on one side only).
  const centerX = ((cols - 1) * colSpacing + oddRowOffsetX) / 2;
  const centerY = ((rows - 1) * rowSpacing) / 2;
  return { figures, cols, rows, fieldWidth, fieldHeight, centerX, centerY };
}

// Input for generateTerrain: each tile of createFigureGrid's row-major grid
// as { u, v, neighbors } - its spot as a fraction of one period of the
// endless field, and the indices of the tiles next to it, wrapping around
// the edges like the field does. Built from grid indices rather than
// figure.x/y (SceneCamera moves those around while wrapping), and from the
// shape's own getEdges(), so any Figure subclass works.
function getTerrainTiles(template, cols, rows) {
  const { colSpacing, rowSpacing, oddRowOffsetX } = template.getGridLayout();
  const edges = template.getEdges();
  const mod = (value, n) => ((value % n) + n) % n;
  const tiles = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = col * colSpacing + (row % 2) * oddRowOffsetX;
      const neighbors = edges.map(({ neighborX, neighborY }) => {
        const neighborRow = row + Math.round(neighborY / rowSpacing);
        const neighborCol = Math.round(
          (x + neighborX - mod(neighborRow, 2) * oddRowOffsetX) / colSpacing,
        );
        return mod(neighborRow, rows) * cols + mod(neighborCol, cols);
      });
      tiles.push({
        u: x / (cols * colSpacing),
        v: (row * rowSpacing) / (rows * rowSpacing),
        neighbors,
      });
    }
  }
  return tiles;
}

// The hex field with the lizard panel on the right and the token panel on
// the left. Builds only what's on screen - the tiles, panels, camera, fog
// and outlines - and keeps them moving every frame (render). Everything
// that happens on it (the map, lizards, selection, tokens) comes from the
// scenarios it's given.
export class FieldScene extends Scene {
  async build(app, state) {
    // Sizes here are in the game's own units: the virtual screen's shorter
    // side always spans the same number of them (see Game.fitViewport), so
    // a tile - like every panel, button and font - is the same part of the
    // screen on any device.
    const HEX_RADIUS = 48;
    // Stripes for the disabled look of tiles no lizard sees any more - shared
    // by every tile shape, so set on Figure itself before any tile exists.
    Figure.disabledPattern = Texture.from(createHatchCanvas());
    // ...laid over the tiles as one rounded shape (see InactiveVeil below).
    Figure.disabledOverlay = true;
    // Fog of war over the tiles no lizard has seen yet (see FogOfWar below).
    // Switch it off (state.fogOfWar) to see the whole generated map, e.g.
    // while tuning the terrain - tiles still keep track of being explored
    // underneath. While it's on, a tile shows its terrain only once
    // explored: the fog is a bit see-through, and the map mustn't show
    // through it.
    Figure.hidesUnexploredTerrain = state.fogOfWar;
    // The only place that picks a concrete shape - swap in any other Figure
    // subclass here and the grid, camera and interactions all follow.
    const figureTemplate = new Hexagon(Graphics, HEX_RADIUS, 1);

    // Painted terrain pictures for the tiles (see TerrainArt), at the tiles'
    // size in real screen pixels.
    Figure.Matrix = Matrix;
    const measureArtHeight = () =>
      Math.ceil(figureTemplate.radius * 2 * app.renderer.resolution);
    // A tile's picture reaches a pixel past its sides (Figure's
    // JOIN_OVERLAP), just off the edge of the texture. Pixi turns a texture
    // fill's clamping into repeating, which would fetch the opposite edge
    // there - a thin line of the wrong colors down every tile's side.
    // Mirrored, it gets the edge's own pixels back.
    const artTexture = (canvas) => {
      const texture = Texture.from(canvas);
      texture.source.style.addressMode = "mirror-repeat";
      return texture;
    };
    terrainArt ??= new TerrainArt({
      edges: figureTemplate.getEdges(),
      radius: figureTemplate.radius,
      height: measureArtHeight(),
      toTexture: artTexture,
    });
    Figure.terrainArt = (...picture) => terrainArt.get(...picture);

    // Paints the terrain pictures anew for the renderer's current
    // resolution, and has the tiles pick them up - see redraw().
    this.repaintArt = () => {
      const oldTextures = terrainArt.resize(measureArtHeight());
      if (!oldTextures) return;
      const oldLooks = Figure.resetLooks();
      figures.forEach((figure) => figure.draw());
      oldTextures.forEach((texture) => texture.destroy(true));
      oldLooks.forEach((context) => context.destroy());
    };

    const figureContainer = new Container();
    // The tiles in a layer of their own, under everything else on the
    // field (zIndex 0), as a render group: Pixi batches each render group's
    // drawing into one buffer and uploads it again whenever anything in it
    // changes - with the tiles in with the lizards, markers and effects,
    // every frame something moves the visible tiles go to the GPU all over
    // again. On their own, they're re-uploaded only when tiles themselves
    // change (the camera pans, a tile fades or flips). Same coordinates as
    // figureContainer (it sits at 0, 0), sorted the same way - a hovered
    // or pulsing tile still rises over its neighbors (see Figure).
    const tileLayer = new Container({ isRenderGroup: true });
    tileLayer.sortableChildren = true;
    figureContainer.addChild(tileLayer);

    // One period of the endless field - a fixed number of tiles, whatever
    // the screen (a bigger screen just shows more of them). Whole repeats
    // of the terrain patterns, see createFigureGrid.
    const { figures, cols, rows, fieldWidth, fieldHeight, centerX, centerY } =
      createFigureGrid(tileLayer, figureTemplate, FIELD_COLS, FIELD_ROWS);
    // It may have changed since the last game's pictures were painted.
    this.repaintArt();
    const terrainTiles = getTerrainTiles(figureTemplate, cols, rows);

    // Green leaves for the food on every tile (see rollFood).
    // New bugs fly in from tiles out of view, or off the screen's edge.
    const foodMarkers = new FoodMarkers(Container, Graphics, {
      figures,
      screen: app.screen,
    });

    // Ticks - the bad bug (see TickScenario).
    const tickMarkers = new TickMarkers(Container, Graphics, {
      figures,
      screen: app.screen,
    });

    // Lizard remains on some desert tiles (see rollRemains): a dead lizard
    // with the features the tile rolled, drawn like a living one.
    const RecordingGraphics = createRecordingGraphics(Graphics);
    const remainsMarkers = new RemainsMarkers({
      Container,
      Graphics,
      Sprite,
      Rectangle,
      renderer: app.renderer,
      makeLizard: (fig) =>
        new Lizard(
          RecordingGraphics,
          Container,
          FillGradient,
          MeshRope,
          Rectangle,
          Sprite,
          Texture,
          fig.radius / 1.2,
          fig.remains.featureIds.map((id) => FEATURES[id]),
          0,
          0,
          fig.radius,
          fig.terrain,
          AlphaFilter,
        ),
    });

    // Feature stones lying on the tiles (see RockScenario).
    const rockMarkers = new RockMarkers(Container);

    // Avatars of every lizard on the field (see AvatarScenario). Each panel
    // item is the avatar with its HungerBar above it, in a square slot as
    // tall as the two together - the avatar is centered across it, so it
    // stays where it was in the strip.
    const AVATAR_SIZE = 72;
    const HUNGER_BAR_HEIGHT = 12;
    const HUNGER_BAR_GAP = 4;
    const avatarLayout = {
      avatarSize: AVATAR_SIZE,
      hungerBarHeight: HUNGER_BAR_HEIGHT,
      hungerBarGap: HUNGER_BAR_GAP,
      itemSize: AVATAR_SIZE + HUNGER_BAR_HEIGHT + HUNGER_BAR_GAP,
    };
    // Sized like the token panel on the other side: a strip just thick
    // enough for its items with the same padding on both sides, so the
    // avatars sit in the middle of it instead of poking out toward the
    // screen's edge.
    const AVATAR_PANEL_PADDING = 10;
    const AVATAR_PANEL_FIRST_THICKNESS = 96;
    const lizardPanel = new Panel(Container, Graphics, {
      ticker: app.ticker,
      // Placed like the token panel's items: centered along the strip, with
      // the same gap between them.
      align: "center",
      itemGap: 24,
      padding: AVATAR_PANEL_PADDING,
      thickness: avatarLayout.itemSize + AVATAR_PANEL_PADDING * 2,
      itemSize: avatarLayout.itemSize,
    });

    // A column of hexagon tokens along the left edge (see TokenScenario).
    // Sized by the screen's units like the rest of the interface - not by
    // the map's tiles, so changing the tiles' size leaves the panel alone.
    const tokenRadius = TOKEN_RADIUS;
    const TOKEN_PANEL_PADDING = 10;
    const spawnPanel = new Panel(Container, Graphics, {
      ticker: app.ticker,
      dock: "left",
      align: "center",
      padding: TOKEN_PANEL_PADDING,
      itemGap: 24,
      // Square slots just big enough for a pointy-top hexagon (2 * radius
      // tall), and a strip just thick enough for them.
      itemSize: tokenRadius * 2,
      thickness: tokenRadius * 2 + TOKEN_PANEL_PADDING * 2,
    });

    // The "Next" button ending the turn (see TurnScenario): bottom middle
    // of the field between the two panels, clear of the screen's edge.
    const nextButton = new NextButton(Container, Graphics, Text, {
      ticker: app.ticker,
    });
    this.onClose(() => nextButton.destroy());
    const NEXT_BUTTON_MARGIN = 18;
    // The phase (see TurnScenario) on a stone hexagon like the tokens', at
    // the top of the field, in the middle between the two panels.
    const phaseCounter = new PhaseCounter(Container, Graphics, Text, {
      ticker: app.ticker,
    });
    this.onClose(() => phaseCounter.destroy());
    const PHASE_COUNTER_MARGIN = 14;
    // The way back to the main screen - a little house in the screen's top
    // left corner, over the token strip (see HomeScenario, which gives it
    // its onTap).
    const homeButton = new HomeButton(Container, Graphics, {
      ticker: app.ticker,
    });
    this.onClose(() => homeButton.destroy());
    const HOME_MARGIN = 14;
    // The token strip starts below it, this far under its plate.
    const HOME_PANEL_GAP = 10;
    spawnPanel.options.startInset =
      HOME_MARGIN + homeButton.halfSize * 2 + HOME_PANEL_GAP;

    // A lizard's property screen over the whole scene (see
    // PropertyScenario) - hidden until a lizard is inspected.
    const propertyScreen = new LizardPropertyScreen(
      Container,
      Graphics,
      Text,
      Sprite,
      MeshRope,
      { ticker: app.ticker },
    );
    this.onClose(() => propertyScreen.destroy());

    // A small window telling what a feature token does (see
    // FeatureInfoScenario) - hidden until a token is double-clicked.
    const featureInfoWindow = new FeatureInfoWindow(Container, Graphics, Text, {
      ticker: app.ticker,
    });
    this.onClose(() => featureInfoWindow.destroy());

    // The score screen over everything (see ScoreScenario) - hidden until
    // the game's score is shown.
    const scoreScreen = new ScoreScreen(Container, Graphics, Text, MeshRope, {
      ticker: app.ticker,
      FillGradient,
    });
    this.onClose(() => scoreScreen.destroy());

    this.onClose(() => {
      lizardPanel.destroy();
      spawnPanel.destroy();
    });
    // Where the middle of the visible field was on screen at the last
    // layout - a resize moves the field along with it, so the same part of
    // the map stays in the middle.
    let viewCenter = null;
    // The buttons sit in the middle between the two panels - which moves
    // when a panel changes its width (see Panel.setThickness).
    const placeButtons = (width, height) => {
      const left = spawnPanel.occupiedSize;
      const right = width - lizardPanel.occupiedSize;
      // The buttons keep the middle they had when the avatar strip was
      // AVATAR_PANEL_FIRST_THICKNESS thick - it was made thicker since (see
      // lizardPanel), which would otherwise nudge them sideways.
      const middle =
        (left +
          right +
          (lizardPanel.thickness - AVATAR_PANEL_FIRST_THICKNESS)) /
        2;
      nextButton.view.position.set(
        middle,
        height - NEXT_BUTTON_MARGIN - nextButton.options.radius,
      );
      phaseCounter.view.position.set(
        middle,
        PHASE_COUNTER_MARGIN + phaseCounter.options.radius,
      );
      homeButton.view.position.set(
        spawnPanel.options.thickness / 2,
        HOME_MARGIN + homeButton.halfSize,
      );
      return { left, right };
    };
    const layoutPanels = (width, height) => {
      lizardPanel.layout(width, height);
      spawnPanel.layout(width, height);
      const { left, right } = placeButtons(width, height);
      if (viewCenter) {
        figureContainer.x += (left + right) / 2 - viewCenter.x;
        figureContainer.y += height / 2 - viewCenter.y;
      }
      viewCenter = { x: (left + right) / 2, y: height / 2 };
      propertyScreen.layout(width, height);
      featureInfoWindow.layout(width, height);
      scoreScreen.layout(width, height);
    };
    layoutPanels(app.screen.width, app.screen.height);
    app.renderer.on("resize", layoutPanels);
    this.onClose(() => app.renderer.off("resize", layoutPanels));
    // The part of the field actually visible, between the two side panels.
    const visibleLeft = spawnPanel.occupiedSize;
    const visibleWidth =
      app.screen.width - spawnPanel.occupiedSize - lizardPanel.occupiedSize;
    const visibleHeight = app.screen.height;

    // Start on the grid's middle tile area instead of pinned to its top-left
    // corner, so the field stretches away in every direction from the start.
    figureContainer.x = visibleLeft + visibleWidth / 2 - centerX;
    figureContainer.y = visibleHeight / 2 - centerY;

    // Panels after figureContainer, so they're drawn on top and catch taps
    // first.
    this.view.addChild(
      figureContainer,
      lizardPanel.view,
      spawnPanel.view,
      nextButton.view,
      phaseCounter.view,
      homeButton.view,
      // Over the panels and the field.
      featureInfoWindow.view,
      // Over everything - it covers the whole screen.
      propertyScreen.view,
      scoreScreen.view,
    );
    figureContainer.eventMode = "static";
    // Hover/click resolve the tile via sceneCamera.findFigureAt(), so Pixi's
    // own per-child hit-testing (a walk over every tile on each pointer
    // event) is pure overhead - stop it at the container, and give the
    // container a hit area of its own since it no longer gets one from its
    // children.
    figureContainer.interactiveChildren = false;
    // The field wraps around endlessly, so the hit area has no edges either.
    figureContainer.hitArea = { contains: () => true };
    // Highlighted tiles and lizards are layered via zIndex.
    figureContainer.sortableChildren = true;

    const sceneCamera = new SceneCamera(
      app.canvas,
      figureContainer,
      figures,
      fieldWidth,
      fieldHeight,
      state.sphericalEffect, // "G" toggles it (see GlobeScenario)
      app.screen,
    );
    this.onClose(() => sceneCamera.destroy());
    // Endless field: tiles scrolling off one side come back on the other.
    sceneCamera.setWrapEnabled(true);
    sceneCamera.setViewportInsetRight(lizardPanel.occupiedSize);
    sceneCamera.setViewportInsetLeft(spawnPanel.occupiedSize);
    // The token panel widens while the rock is in it (see RockScenario):
    // the buttons and the camera's visible part follow, every frame. The
    // field itself stays where it is.
    spawnPanel.onResize = () => {
      const { left, right } = placeButtons(app.screen.width, app.screen.height);
      viewCenter = { x: (left + right) / 2, y: viewCenter.y };
      sceneCamera.setViewportInsetLeft(left);
    };
    // Over a panel's empty background the field keeps scrolling; only its
    // items (avatars, tokens) hold the camera still - and the "Next"
    // button, down at the bottom edge.
    // Nor does it move under the property screen.
    sceneCamera.setPanningBlocker(
      (x, y) =>
        propertyScreen.isOpen ||
        featureInfoWindow.isOpen ||
        scoreScreen.isOpen ||
        lizardPanel.hitsItem(x, y) ||
        spawnPanel.hitsItem(x, y) ||
        nextButton.containsPoint(x, y) ||
        homeButton.containsPoint(x, y),
    );

    // Above the tiles (hovered/pulsing ones are 1-2), below the fog so it
    // hides them along with the terrain, and below lizards.
    foodMarkers.view.zIndex = 2.5;
    figureContainer.addChild(foodMarkers.view);
    // Ticks next to the food; one jumping onto a lizard over the lizards.
    tickMarkers.view.zIndex = 2.55;
    tickMarkers.jumpView.zIndex = 11;
    figureContainer.addChild(tickMarkers.view, tickMarkers.jumpView);
    // Over the leaves, under the lizards.
    remainsMarkers.view.zIndex = 2.6;
    figureContainer.addChild(remainsMarkers.view);
    this.onClose(() => remainsMarkers.clear());
    // Over the remains, under the lizards.
    rockMarkers.view.zIndex = 2.7;
    figureContainer.addChild(rockMarkers.view);

    // Light and shadows (see Lighting, LightingScenario): the light map
    // right over the tiles - under the food, remains and stones (2.5-2.7),
    // which cast shadows and get the light as a tint instead (see
    // Lighting), and under the fog and the region outlines (3) so those
    // stay as they are. "L" toggles it.
    const lighting = new Lighting(
      {
        Container,
        Graphics,
        Sprite,
        Texture,
        RenderTexture,
        FillGradient,
        Filter,
        GlProgram,
      },
      {
        renderer: app.renderer,
        screen: app.screen,
        tileSpacing: figureTemplate.getGridLayout().colSpacing,
      },
    );
    lighting.view.zIndex = 2.45;
    figureContainer.addChild(lighting.view);
    // What lies on the tiles casts the sun's shadow too.
    [
      foodMarkers.view,
      tickMarkers.view,
      remainsMarkers.view,
      rockMarkers.view,
    ].forEach((view) => lighting.castShadow(view));
    lighting.setEnabled(state.lighting !== false);
    this.onClose(() => lighting.destroy());

    // Splashes, ripples and wakes around swimming lizards (see
    // SwimScenario). Above the fog and the region outlines (3), below the
    // lizards (10).
    const waterEffects = new WaterEffects(Container, Graphics);
    waterEffects.view.zIndex = 3.5;
    figureContainer.addChild(waterEffects.view);
    this.onClose(() => waterEffects.clear());

    // "+N" floating up from a tile a lizard has just eaten on (see
    // FoodPopupScenario). Over the lizards (10), so it's never hidden
    // behind the one that ate.
    const foodPopups = new FoodPopups(Container, Text);
    foodPopups.view.zIndex = 11;
    figureContainer.addChild(foodPopups.view);
    this.onClose(() => foodPopups.clear());

    // The hungry bug pulsing by a lizard's head when it gets the focus
    // (see HungerAlertScenario). Over the lizards, like foodPopups.
    const hungerAlerts = new HungerAlerts(Container, Graphics);
    hungerAlerts.view.zIndex = 11;
    figureContainer.addChild(hungerAlerts.view);
    this.onClose(() => hungerAlerts.clear());

    // Fog of war over the tiles no lizard has seen yet (see
    // VisionScenario). Above the tiles (hovered/pulsing ones are 1-2),
    // added before the region outlines so they're drawn over it on the same
    // zIndex. The blur softens its edges into the explored tiles around it.
    // Rounded corners for every frame round a group of tiles - the fog's
    // and the yellow outlines' alike.
    const cornerRadius = figureTemplate.radius * 0.3;
    // The fog's corners as round as they go - half a side (see
    // RegionOutline), so its edge is one smooth wave.
    const fogCornerRadius = figureTemplate.radius * 0.5;
    // The dim and stripes of tiles no lizard sees any more, as one rounded
    // shape under the fog (see InactiveVeil).
    const inactiveVeil = new InactiveVeil(
      Container,
      Graphics,
      BlurFilter,
      sceneCamera,
      figureTemplate.getGridLayout(),
      fogCornerRadius,
      {
        dimColor: DISABLED_DIM_COLOR,
        dimAlpha: DISABLED_DIM,
        hatch: Figure.disabledPattern,
        hatchColor: DISABLED_HATCH_COLOR,
        hatchAlpha: DISABLED_HATCH_ALPHA,
      },
    );
    inactiveVeil.view.zIndex = 3;
    figureContainer.addChild(inactiveVeil.view);
    let fogOfWar = null;
    if (state.fogOfWar) {
      fogOfWar = new FogOfWar(
        Container,
        Graphics,
        Matrix,
        Texture,
        sceneCamera,
        figureTemplate.getGridLayout(),
        fogCornerRadius,
      );
      fogOfWar.view.zIndex = 3;
      fogOfWar.view.filters = [new BlurFilter({ strength: 4 })];
      figureContainer.addChild(fogOfWar.view);
    }

    // Yellow outlines around a group of tiles as a whole - the tiles a
    // selected lizard can move to, or the ones a dragged token can land on -
    // and green ones round the food a lizard has sniffed out (see
    // SniffScenario), red, yellow and brown ones what else it has.
    // Above the tiles (hovered/pulsing ones are 1-2), below the drag shadow
    // and the lizards.
    const createRegionOutline = (color = 0xffeb3b) => {
      const outline = new RegionOutline(
        Graphics,
        sceneCamera,
        figureTemplate.getGridLayout(),
        { width: 3, color, cap: "round", join: "round" },
        cornerRadius,
      );
      outline.view.zIndex = 3;
      figureContainer.addChild(outline.view);
      return outline;
    };
    const reachableOutline = createRegionOutline();
    const dropOutline = createRegionOutline();
    const scentOutline = createRegionOutline(0x6fe36f);
    // What else a sniffing lizard notices (see SniffScenario): predators near
    // in red, other lizards near in yellow, lizard remains in brown.
    const predatorOutline = createRegionOutline(0xff4d4d);
    const lizardOutline = createRegionOutline(0xffeb3b);
    const remainsOutline = createRegionOutline(0x8b4a1c);
    // Ticks near, in venom's violet (a venomous deep-sea swimmer's fin).
    const tickOutline = createRegionOutline(0x8d4fd8);
    // The lizards a selected predator can kill (see SelectionScenario).
    const preyOutline = createRegionOutline(0xe53935);

    // Idle lizards drawn as cached pictures (see LizardCache) - checked
    // every frame after everything else (the scene, every animation) has
    // had its say and right before Pixi renders (its render runs at LOW).
    const lizardCache = new LizardCache(figures);
    app.ticker.add(lizardCache.update, lizardCache, UPDATE_PRIORITY.LOW + 1);
    this.onClose(() => app.ticker.remove(lizardCache.update, lizardCache));

    // Updated in this order every frame (see render): the outlines trace
    // this frame's tile positions, so they go after sceneCamera.
    this.frameUpdates = [
      sceneCamera,
      foodMarkers,
      tickMarkers,
      remainsMarkers,
      rockMarkers,
      waterEffects,
      lighting,
      foodPopups,
      hungerAlerts,
      inactiveVeil,
      fogOfWar,
      reachableOutline,
      dropOutline,
      scentOutline,
      predatorOutline,
      lizardOutline,
      remainsOutline,
      tickOutline,
      preyOutline,
    ].filter(Boolean);

    // Tiles that something is about to happen on, shared by the scenarios:
    // claimedFigures - a dropped token is falling onto it (or its lizard is
    // still hatching / growing a feature), nothing else may land or move
    // there; crawledFigures - a lizard is crawling over it right now.
    state.field = {
      claimedFigures: new Set(),
      crawledFigures: new Set(),
    };

    return {
      figures,
      figureTemplate,
      figureContainer,
      grid: { cols, rows },
      terrainTiles,
      sceneCamera,
      foodMarkers,
      tickMarkers,
      remainsMarkers,
      rockMarkers,
      waterEffects,
      lighting,
      fogOfWar,
      foodPopups,
      hungerAlerts,
      lizardPanel,
      spawnPanel,
      avatarLayout,
      tokenRadius,
      reachableOutline,
      dropOutline,
      scentOutline,
      predatorOutline,
      lizardOutline,
      remainsOutline,
      tickOutline,
      preyOutline,
      nextButton,
      homeButton,
      phaseCounter,
      propertyScreen,
      featureInfoWindow,
      scoreScreen,
      lizardCache,
    };
  }

  // The screen changed size or orientation: the panels, buttons and the
  // camera already follow (see layoutPanels), what's left is the painted
  // terrain, which is sharp only at the resolution it was painted for.
  async redraw() {
    this.repaintArt?.();
  }

  // Under the loader: the map is rolled by now (see MapScenario) - all its
  // pictures are painted before anything comes out of the fog, or the first
  // tile of each kind to do so would hold up a frame mid-game.
  async ready() {
    const { game } = this;
    await terrainArt.paintAll(game.figures, () => this.game !== game);
    if (this.game === game) await super.ready();
  }

  render(ticker) {
    this.frameUpdates.forEach((target) => target.update(ticker));
    super.render(ticker);
  }

  close() {
    super.close();
    this.frameUpdates = [];
  }
}
