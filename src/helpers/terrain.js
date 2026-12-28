import { mixColors } from "./color.js";

// What a tile is made of - rolled once per map by generateTerrain (see
// helpers/mapGenerator.js). Figure fills a tile with its terrain's painted
// picture (see helpers/tileArt.js).
export const Terrain = Object.freeze({
  SEA: "sea",
  STEPPE: "steppe",
  FOREST: "forest",
  DESERT: "desert",
  MOUNTAIN: "mountain",
});

// What each terrain does in play, as callbacks - the game asks a tile
// (see Figure.blocksView) instead of checking for terrains by name, so a
// terrain's behavior lives here, next to the terrain itself. Every terrain
// has every rule; a new rule gets an entry in each.
//   blocksView(tile, viewer) - whether `tile` hides what lies behind it
//     from `viewer` (the lizard looking, see hasLineOfSight in main.js).
//     The tile itself still shows.
//   overlooks(tile, viewer) - whether `tile` broadens the view (mountains,
//     sand): a lizard on it sees one ring farther than usual, over forests
//     and mountains alike (see VisionScenario.getTilesInView). Sharp eyes
//     already give that ring, so the two don't add up.
//   canEnter(tile, mover) - whether the lizard `mover` may crawl onto (or
//     through) `tile` (see SelectionScenario.findRoutes).
//   moveRange(tile, mover) - how many tiles like `tile` the lizard `mover`
//     gets across in one move: each one it enters takes 1/moveRange of the
//     move (see SelectionScenario.findRoutes).
// Land is crossed as far as the lizard walks (Lizard.landRange - legs
// take it further), the sea as far as it swims (waterRange).
//
// The deep sea is out of reach for a swimmer - only a sea swimmer (see
// Lizard.canDive) goes out there: a sea tile at least
// DEEP_SEA_TONE deep (its tone, see generateTerrain - 0 along the coast,
// 1 some tiles out). The two darkest of its shades (see TONE_STEPS), so
// the water a lizard can't go into is the water that looks deep.
const DEEP_SEA_TONE = 0.625;
export const isDeepSea = (tile) =>
  tile.terrain === Terrain.SEA && tile.terrainTone >= DEEP_SEA_TONE;
//   canLand(tile, mover) - whether a flyer may come down on `tile` at the
//     end of a flight (see Lizard.flyAlong) - on land, yes; on water only if
//     it swims there (the shallows, the deep sea too if it dives - see
//     SwimScenario.landOnWater), otherwise it stays up in the air.
// A flyer glides over any tile (Lizard.canFly), flyRange of them a move
// - see withFlight.
//
// A sea swimmer never comes out onto land (Lizard.isSeaBound).
const LAND_RULES = {
  blocksView: () => false,
  overlooks: () => false,
  canEnter: (tile, mover) => !mover.isSeaBound,
  moveRange: (tile, mover) => mover.landRange,
  canLand: () => true,
};
const TERRAIN_RULES = {
  // Only a swimmer gets into the sea - and only into its shallows, unless
  // it dives too (a sea swimmer).
  [Terrain.SEA]: {
    blocksView: () => false,
    overlooks: () => false,
    canEnter: (tile, mover) =>
      mover.canSwim && (mover.canDive || !isDeepSea(tile)),
    moveRange: (tile, mover) => mover.waterRange,
    canLand: (tile, mover) =>
      mover.canSwim && (mover.canDive || !isDeepSea(tile)),
  },
  [Terrain.STEPPE]: LAND_RULES,
  // Trees cut the view short like mountains do - sharp sight included: a
  // lizard sees the forest tile, not what lies past it.
  [Terrain.FOREST]: {
    ...LAND_RULES,
    blocksView: () => true,
  },
  // Open sand with nothing in the way: every desert tile broadens the view.
  [Terrain.DESERT]: {
    ...LAND_RULES,
    overlooks: () => true,
  },
  // Mountains wall the view off, and only a climber gets up them.
  [Terrain.MOUNTAIN]: {
    ...LAND_RULES,
    blocksView: () => true,
    overlooks: () => true,
    canEnter: (tile, mover) => mover.canClimb && !mover.isSeaBound,
  },
};
// For a tile without terrain (plain status colors, see Figure.terrain).
const DEFAULT_RULES = LAND_RULES;

// A terrain's rules with flying on top: a flyer gets onto (over) any tile,
// flyRange of them a move, whatever the terrain says for walkers and
// swimmers.
const withFlight = (rules) => ({
  ...rules,
  canEnter: (tile, mover) => mover.canFly || rules.canEnter(tile, mover),
  moveRange: (tile, mover) =>
    mover.canFly ? mover.flyRange : rules.moveRange(tile, mover),
});
const FLIGHT_RULES = new Map(
  [...Object.values(Terrain), null].map((terrain) => [
    terrain,
    withFlight(TERRAIN_RULES[terrain] ?? DEFAULT_RULES),
  ]),
);

export const getTerrainRules = (terrain) =>
  FLIGHT_RULES.get(terrain) ?? FLIGHT_RULES.get(null);

// The picture is tinted (multiplied) from white at tone 0 to this color at
// tone 1 - generateTerrain picks the tone: sea darkens with depth (the
// pictures themselves are shallows-bright), land with lower ground. Land
// barely: a tile's picture runs on into its neighbors of the same terrain
// (see tileArt.js), and a stronger shade would show each tile as a patch.
// Sand not at all: smooth dunes show even the faintest step at a tile's
// edge, where grass, trees and rock hide it.
const DARKEST_TINTS = {
  [Terrain.SEA]: 0x6a86ad,
  [Terrain.STEPPE]: 0xe6e6e6,
  [Terrain.FOREST]: 0xe0e0e0,
  [Terrain.DESERT]: 0xffffff,
  [Terrain.MOUNTAIN]: 0xdcdcdc,
};
// Tones are rounded to this many shades, so tiles keep sharing a handful
// of GraphicsContexts per terrain (see Figure.draw) instead of one each.
const TONE_STEPS = 5;

export const getTerrainTint = (terrain, tone) => {
  const step = Math.round(tone * (TONE_STEPS - 1)) / (TONE_STEPS - 1);
  return mixColors(0xffffff, DARKEST_TINTS[terrain], step);
};
