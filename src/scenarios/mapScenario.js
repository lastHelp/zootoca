import { Scenario } from "../core/scenario.js";
import { generateTerrain } from "../helpers/mapGenerator.js";
import { traceCoastline } from "../helpers/coastline.js";
import { isDeepSea, Terrain } from "../helpers/terrain.js";
import { getArtVariant, getPatternPatch } from "../helpers/tileArt.js";
import { foodCapacity, rollFood } from "../helpers/food.js";
import { rollRemains } from "../helpers/remains.js";
import { createRandom } from "../helpers/random.js";
import {
  packDiff,
  packFeatureIds,
  unpackDiff,
  unpackFeatureIds,
} from "../helpers/pack.js";
import { FOOD_DRIFT } from "../settings.js";

const randomSeed = () => Math.floor(Math.random() * 1e9);

// A tile's remains packed: 0 for none, else its feature codes.
const packRemains = (remains) =>
  remains ? packFeatureIds(remains.featureIds) : 0;

export class MapScenario extends Scenario {
  apply(game) {
    super.apply(game);
    // Originator (see SaveScenario): "m" = [seed, regrow PRNG state, food
    // diff, remains diff] - the map itself comes back from its seed, only
    // what has changed on it since is kept (see packDiff).
    const saved = game.memento?.get("m");
    this.rollMap(
      saved?.[0] ??
        (Number(new URLSearchParams(window.location.search).get("seed")) ||
          randomSeed()),
      saved,
    );
    this.on("memento:save", ({ put }) => put("m", this.save()));
    this.listen(window, "keydown", (event) => {
      if (event.key.toLowerCase() === "m") this.rerollMap();
    });
    this.on("turn:regrow", () => this.regrowFood());
    this.on("turn:phase", () => this.driftFood());
  }

  // "M" - another map, just like that.
  rerollMap() {
    this.rollMap(randomSeed());
  }

  // The map's terrain, tile by tile (see generateTerrain) - and the food on
  // one tile of it. TutorialMapScenario rolls its own.
  rollTerrain(tiles, options) {
    return generateTerrain(tiles, options);
  }

  rollFoodOn(terrain, isDeep, random) {
    return rollFood(terrain, isDeep, random);
  }

  rollMap(seed, saved = null) {
    const {
      figures,
      figureTemplate,
      terrainTiles,
      foodMarkers,
      remainsMarkers,
      state,
    } = this.game;
    const { cols, rows } = this.game.grid;
    const { colSpacing, rowSpacing } = figureTemplate.getGridLayout();
    const fieldAspect = (cols * colSpacing) / (rows * rowSpacing);
    const terrain = this.rollTerrain(terrainTiles, {
      aspect: fieldAspect,
      seed,
    });
    // The coastline runs along every side with sea on one side of it and
    // land on the other - terrainTiles lists neighbors side by side, in
    // the same order as getEdges() - smoothed into one curve over the
    // whole map (see traceCoastline). Mountains lead their crests on into
    // the mountains next door (joinSides, see tileArt.js).
    const isSea = (index) => terrain[index].terrain === Terrain.SEA;
    const periodX = cols * colSpacing;
    const periodY = rows * rowSpacing;
    const centers = terrainTiles.map(({ u, v }) => ({
      x: u * periodX,
      y: v * periodY,
    }));
    const coastPieces = traceCoastline({
      tiles: terrainTiles.map(({ neighbors }, index) => ({
        ...centers[index],
        isSea: isSea(index),
        neighbors,
      })),
      edges: figureTemplate.getEdges(),
      periodX,
      periodY,
    });
    figures.forEach((figure, index) => {
      const { terrain: kind, tone, detail } = terrain[index];
      const artVariant = getArtVariant(
        kind,
        detail,
        index % cols,
        Math.floor(index / cols),
      );
      const { neighbors } = terrainTiles[index];
      const joinSides = neighbors.map(
        (neighbor) => terrain[neighbor].terrain === kind,
      );
      const coast =
        coastPieces[index].length > 0
          ? { pieces: coastPieces[index], key: `coast${index}` }
          : null;
      figure.setTerrain(kind, tone, artVariant, {
        joinSides,
        neighborTerrains: neighbors.map(
          (neighbor) => terrain[neighbor].terrain,
        ),
        neighborTones: neighbors.map((neighbor) => terrain[neighbor].tone),
        patch: getPatternPatch(index % cols, Math.floor(index / cols)),
        origin: centers[index],
        coast,
      });
    });
    // Food goes by the final terrain - and, out at sea, by how deep it is
    // (isDeepSea, off the tone set above). Its own PRNG off the same seed,
    // so the terrain stays as it was.
    const foodRandom = createRandom(seed ^ 0x5eed);
    figures.forEach((figure, index) => {
      figure.food = this.rollFoodOn(
        terrain[index].terrain,
        isDeepSea(figure),
        foodRandom,
      );
    });
    // For the food growing back later (see regrowFood).
    this.regrowRandom = createRandom(seed ^ 0x6e0f);
    // Carcasses too, off a PRNG of their own (see rollRemains) - the ones
    // of the map before are dropped first.
    const remainsRandom = createRandom(seed ^ 0xdead);
    figures.forEach((figure, index) => {
      figure.remains = rollRemains(terrain[index].terrain, remainsRandom);
    });
    // As the map was first rolled - what save() compares with.
    this.rolled = {
      food: figures.map((figure) => figure.food),
      remains: figures.map((figure) => packRemains(figure.remains)),
    };
    if (saved) this.restore(saved);
    // A fresh (or restored) map shows its food right away - no popping in.
    foodMarkers.setFood(figures, { animate: false });
    remainsMarkers.clear();
    remainsMarkers.setRemains(figures);
    state.seed = seed;
    console.info(`Map seed: ${seed}`);
  }

  save() {
    const { figures, state } = this.game;
    return [
      state.seed,
      this.regrowRandom.getState(),
      packDiff(
        figures.map((figure) => figure.food ?? 0),
        this.rolled.food,
      ),
      packDiff(
        figures.map((figure) => packRemains(figure.remains)),
        this.rolled.remains,
      ),
    ];
  }

  restore([, regrowState, food, remains]) {
    const { figures } = this.game;
    this.regrowRandom = createRandom(regrowState);
    unpackDiff(food, (index, amount) => {
      figures[index].food = amount;
    });
    unpackDiff(remains, (index, codes) => {
      figures[index].remains =
        codes === 0 ? null : { featureIds: unpackFeatureIds(codes) };
    });
  }

  // As every phase ends, each bug of food flies over to a tile next to its
  // own with FOOD_DRIFT likelihood - one with room for it (see
  // foodCapacity), no lizard on it and nothing about to happen there.
  driftFood() {
    const { game } = this;
    const { figures, foodMarkers } = game;
    const random = this.regrowRandom;
    const hasRoom = (tile) =>
      !tile.lizard &&
      !game.isClaimed(tile) &&
      (tile.food ?? 0) < foodCapacity(tile.terrain, isDeepSea(tile));
    // Decided for every tile before any bug moves, so none moves twice.
    const leaving = figures
      .filter((tile) => (tile.food ?? 0) > 0 && !tile.lizard)
      .flatMap((tile) =>
        Array.from({ length: tile.food }, () => tile).filter(
          () => random() < FOOD_DRIFT,
        ),
      );
    leaving.forEach((from) => {
      if ((from.food ?? 0) <= 0) return;
      const options = from.getNeighbors(figures).filter(hasRoom);
      if (options.length === 0) return;
      const to = options[Math.floor(random() * options.length)];
      from.food -= 1;
      to.food = (to.food ?? 0) + 1;
      foodMarkers.setFood([from]);
      foodMarkers.setFood([to], { from });
    });
  }

  // Every tile eaten bare gets food again, rolled by its terrain's odds
  // (rollFood) - which may still be none.
  regrowFood() {
    const { figures, foodMarkers } = this.game;
    const bare = figures.filter((figure) => (figure.food ?? 0) === 0);
    bare.forEach((figure) => {
      figure.food = rollFood(
        figure.terrain,
        isDeepSea(figure),
        this.regrowRandom,
      );
    });
    foodMarkers.setFood(bare);
  }
}
