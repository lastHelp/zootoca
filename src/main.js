import "./styles.css";
import { Game } from "./core/game.js";
import { GameCaretaker, TUTORIAL_KEY } from "./core/memento.js";
import { Music } from "./core/music.js";
import musicUrl from "../assets/audio/Flight_Through_Ancient_Green.mp3";
import { FieldScene } from "./scenes/fieldScene.js";
import { MainScene } from "./scenes/mainScene.js";
import { TutorialScene } from "./scenes/tutorialScene.js";
import { MainScenario } from "./scenarios/mainScenario.js";
import { HomeScenario } from "./scenarios/homeScenario.js";
import { SaveScenario } from "./scenarios/saveScenario.js";
import { MapScenario } from "./scenarios/mapScenario.js";
import { GlobeScenario } from "./scenarios/globeScenario.js";
import { VisionScenario } from "./scenarios/visionScenario.js";
import { AvatarScenario } from "./scenarios/avatarScenario.js";
import { SelectionScenario } from "./scenarios/selectionScenario.js";
import { SwimScenario } from "./scenarios/swimScenario.js";
import { MovementScenario } from "./scenarios/movementScenario.js";
import { FeedingScenario } from "./scenarios/feedingScenario.js";
import { TickScenario } from "./scenarios/tickScenario.js";
import { ShedScenario } from "./scenarios/shedScenario.js";
import { FoodPopupScenario } from "./scenarios/foodPopupScenario.js";
import { HungerAlertScenario } from "./scenarios/hungerAlertScenario.js";
import { LizardScenario } from "./scenarios/lizardScenario.js";
import { TokenScenario } from "./scenarios/tokenScenario.js";
import { RockScenario } from "./scenarios/rockScenario.js";
import { HoverScenario } from "./scenarios/hoverScenario.js";
import { DragScenario } from "./scenarios/dragScenario.js";
import { TurnScenario } from "./scenarios/turnScenario.js";
import { ShellScenario } from "./scenarios/shellScenario.js";
import { TailScenario } from "./scenarios/tailScenario.js";
import { SniffScenario } from "./scenarios/sniffScenario.js";
import { BurrowScenario } from "./scenarios/burrowScenario.js";
import { CamouflageScenario } from "./scenarios/camouflageScenario.js";
import { ScoreScenario } from "./scenarios/scoreScenario.js";
import { PropertyScenario } from "./scenarios/propertyScenario.js";
import { ReductionScenario } from "./scenarios/reductionScenario.js";
import { FeatureInfoScenario } from "./scenarios/featureInfoScenario.js";
import { BotScenario } from "./scenarios/botScenario.js";
import { StarvationScenario } from "./scenarios/starvationScenario.js";
import { PredationScenario } from "./scenarios/predationScenario.js";
import { LightingScenario } from "./scenarios/lightingScenario.js";
import { TutorialSaveScenario } from "./scenarios/tutorialSaveScenario.js";
import { TutorialMapScenario } from "./scenarios/tutorialMapScenario.js";
import { TutorialTokenScenario } from "./scenarios/tutorialTokenScenario.js";
import { TutorialStarvationScenario } from "./scenarios/tutorialStarvationScenario.js";
import { TutorialScenario } from "./scenarios/tutorialScenario.js";

import { FOG_OF_WAR, LIGHTING, SPHERICAL_EFFECT } from "./settings.js";
const game = new Game(document.getElementById("gameCanvas"), {
  // Switches - see settings.js.
  fogOfWar: FOG_OF_WAR,
  lighting: LIGHTING,
  sphericalEffect: SPHERICAL_EFFECT,
  // The current map's seed - see MapScenario.
  seed: null,
  // Keeps the saved progress - see SaveScenario.
  saves: new GameCaretaker("zootoca.save"),
  // ...and the tutorial's - see TutorialSaveScenario.
  tutorialSaves: new GameCaretaker(TUTORIAL_KEY),
  // The background track, looping for the whole game - muted from the main
  // screen's sound switch.
  music: new Music(musicUrl),
});

// The only place that decides which scenarios run on which scene - the game
// itself only ever sees the scene.
game.addScene("main", new MainScene([new MainScenario()]));
game.addScene(
  "field",
  new FieldScene([
    // First: the others start from the progress it loads.
    new SaveScenario(),
    new MapScenario(),
    new GlobeScenario(),
    new VisionScenario(),
    new AvatarScenario(),
    new SelectionScenario(),
    // Before MovementScenario - see SwimScenario.
    new SwimScenario(),
    new MovementScenario(),
    new FeedingScenario(),
    new TickScenario(),
    new ShedScenario(),
    new FoodPopupScenario(),
    new HungerAlertScenario(),
    new LizardScenario(),
    new TokenScenario(),
    // After TokenScenario - it asks that one for its features and tokens.
    new RockScenario(),
    // new HoverScenario(),
    new DragScenario(),
    new TurnScenario(),
    new ShellScenario(),
    new TailScenario(),
    new SniffScenario(),
    new BurrowScenario(),
    new CamouflageScenario(),
    new LightingScenario(),
    new PropertyScenario(),
    new ReductionScenario(),
    new FeatureInfoScenario(),
    new HomeScenario(),
    // Before StarvationScenario and PredationScenario - see ScoreScenario.
    new ScoreScenario(),
    new StarvationScenario(),
    new PredationScenario(),
    // Last: its bots hatch once everything else is in place.
    new BotScenario(),
  ]),
);

// The tutorial: the same field and rules, with a map, tokens and progress of
// its own - and no stones, score or bots, but the one it brings in to fight.
game.addScene(
  "tutorial",
  new TutorialScene([
    // First, as on the field.
    new TutorialSaveScenario(),
    new TutorialMapScenario(),
    new GlobeScenario(),
    new VisionScenario(),
    new AvatarScenario(),
    new SelectionScenario(),
    new SwimScenario(),
    new MovementScenario(),
    new FeedingScenario(),
    new TickScenario(),
    new ShedScenario(),
    new FoodPopupScenario(),
    new HungerAlertScenario(),
    new LizardScenario(),
    new TutorialTokenScenario(),
    new DragScenario(),
    new TurnScenario(),
    new ShellScenario(),
    new TailScenario(),
    new LightingScenario(),
    new PropertyScenario(),
    new FeatureInfoScenario(),
    new HomeScenario(),
    new TutorialStarvationScenario(),
    new PredationScenario(),
    // Last: it plays its script on everything above.
    new TutorialScenario(),
  ]),
);

// The game opens on the main screen - its buttons lead on to the field.
// For poking at the game from the console / tests: open the page with ?debug.
if (new URLSearchParams(location.search).has("debug")) window.__game = game;

game.start("main");
