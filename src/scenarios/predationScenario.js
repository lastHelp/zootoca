import { tr } from "../core/i18n.js";
import {
  AlphaFilter,
  BlurFilter,
  Container,
  FillGradient,
  Graphics,
  Rectangle,
  Sprite,
  Text,
} from "pixi.js";
import { FrontHead } from "../class/frontHead.js";
import { TornTail } from "../class/tornTail.js";
import { getCalm, getSnoutTip, isInWater } from "../helpers/calm.js";
import { getFeatureInfo } from "../helpers/featureInfo.js";
import {
  getFightOptions,
  getSuccessChance,
  isKillingFeature,
  MAX_FIGHT_TRIES,
  pickBestFeature,
  simulateFight,
} from "../helpers/fightOdds.js";
import {
  FLEE_DISTANCES,
  BURROWS_AFTER,
  HIDES_AFTER,
  playFightSuccess,
  savesWithTail,
  TAIL_FOOD,
} from "../helpers/fightSuccess.js";
import { findFleeRoutes } from "../helpers/predation.js";
import { isInPlayerView } from "../helpers/vision.js";
import { Scenario } from "../core/scenario.js";
import { getDirtColor } from "./burrowScenario.js";
import { preyFood } from "../helpers/predation.js";
import { dropCachedLook } from "../class/lizardCache.js";
// Before a fight the map zooms in on it, ZOOM times as close (see
// FightScreen - the picture of it, not the field itself) - its picture is
// taken as sharp as that needs.
const ZOOM = 1.8;
// How sharp the fighters' pictures on the fight screen are taken: the
// tile's, and the lizard's - this many times the renderer's own, as the
// property screen takes its picture (see PropertyScenario), since it's shown
// a few times bigger than on the field.
const FIGHTER_RESOLUTION = 2;
const LIZARD_SNAPSHOT_SCALE = 6;
const HEAD_RESOLUTION_FIGHT = 3;
// A sniffer on the fight screen flicks its tongue this often (see
// getCalm) - more often than on the field, so it's seen.
const FIGHT_SNIFF_MS = 3500;

// The chomp in the middle of the screen (see chomp): how long it lasts, how
// long it fades in and out of that, how many times the jaws snap shut, how
// big the head is (its width, of the screen's shorter side) and how dark the
// screen goes behind it. Each bite shakes the screen (SHAKE, of the head's
// size, over SHAKE_MS) and flashes it red (BITE_FLASH alpha at most).
const CHOMP_MS = 2000;
const CHOMP_FADE_MS = 300;
const CHOMP_SNAPS = 3;
const HEAD_SIZE = 0.55;
const BACKDROP_ALPHA = 0.55;
const SHAKE = 0.025;
const SHAKE_MS = 140;
const BITE_FLASH = 0.18;

// The camouflaged lizard's face in the middle of the screen (see fadeFace):
// it's there whole for FACE_HOLD_MS, then goes see-through over FACE_FADE_MS
// down to FACE_ALPHA, stays so for FACE_END_MS, and the screen goes with it.
const FACE_HOLD_MS = 600;
const FACE_FADE_MS = 1400;
const FACE_ALPHA = 0.2;
const FACE_END_MS = 450;

// The predator's jaws closing on a tail instead of the kill (see
// chompTail): how long it all lasts, when the jaws snap shut on the tail,
// how far they stay open on it (0..1, see FrontHead.update), chewing on it
// that much more, and how hard the tail wriggles in them at first, dying
// down. The head shakes it side to side (TAIL_SHAKE radians).
const TAIL_CHOMP_MS = 2400;
const TAIL_SNAP_AT = 520;
const TAIL_HOLD_OPEN = 0.34;
const TAIL_CHEW = 0.06;
const TAIL_SHAKE = 0.06;

// Predators killing other lizards ("lizard:attack" - the player picked a
// prey for the selected predator, see SelectionScenario and findPrey): both
// tiles are claimed meanwhile; the screen darkens and the predator's head,
// face on, snaps its jaws in the middle of it for CHOMP_MS (see chomp); then
// the prey
// dies - off the field, its body left on its tile as remains, bitten (see
// RemainsMarkers.addKill) - the predator gets its food (preyFood - KILL_FOOD
// and FOOD_PER_FEATURE for each of the prey's features), uses up one of its kills this turn
// (Lizard.bitesLeft) and moves onto the prey's tile - for the kill, no steps
// spent on it.
//
// Prey with no attack or defense of its own to use (see getFightOptions -
// none at all, or only passive features) is just eaten: the predator's
// chomp, no fight screen. Prey with a whole tail (Lizard.canDropTail) loses
// just that: the chomp comes with the tail in the jaws (see chompTail), the
// predator eats it (TAIL_FOOD), both stay where they are - no fight screen
// either. Prey that can fight back - bite, or defend - does: the fight
// screen comes up, the map zooming in on the two of them
// (see fight) - turn by turn each side tries one of its attacks or
// defenses until one succeeds. An attack's success is the kill - of the
// prey, or, if the prey bit back, of the predator (the prey eats it and
// stays where it is, but for a predator with a tail, which only loses that,
// see savesWithTail); a defense's is an escape, nobody hurt (the kill used
// up all the same). A bot's attack nobody sees comes with `instant`: no
// chomp, no fight screen - a fight is played out at once by the odds (see
// simulateFight) and the predator, if it won, is just there. The chomps and
// fights the player does see play one after another, never on top of each
// other. `wait`, if given, gets the attack's promise - resolved with
// whether the predator killed, once it has set off onto the prey's tile
// (or it's called off). After a fight the player saw, the camera goes back
// to the player's lizard they last selected - or, dead now, to another of
// theirs at random (see focusAfterFight).
//
// Listens to: "lizard:attack" (hunter's figure, prey's figure, { instant,
// wait }), "selection:changed" (lizard | null), "lizard:arrived" (figure).
// Emits: "fight:open" ({ screen, wait }) - the fight screen is up; nothing
// rolls until the promises given to wait() are done, "fight:turn" ({ which
// ("left" | "right"), isPlayers }) - whose turn it is to pick, "fight:over"
// ({ which, feature } of the winner, or null), "field:changed",
// "lizard:died" (lizard, figure), "lizard:ate" (figure, amount),
// "lizard:hunger" (lizard), "vision:update", "lizard:move" (route),
// "lizard:focus" (lizard).
export class PredationScenario extends Scenario {
  apply(game) {
    super.apply(game);
    // The chomp playing now (and the ones queued after it) - see attack.
    this.chomping = Promise.resolve();
    this.on("lizard:attack", (hunterFigure, preyFigure, options = {}) => {
      const done = this.attack(hunterFigure, preyFigure, options);
      options.wait?.(done);
    });
    // The player's lizard they selected last - for the camera to go back
    // to after a fight (see focusAfterFight).
    this.lastSelected = null;
    this.on("selection:changed", (lizard) => this.rememberSelected(lizard));
    // Drops the fight going on, if the scene closes in the middle of it.
    this.abandonFight = null;
    this.onRevert(() => this.abandonFight?.());
  }

  rememberSelected(lizard) {
    if (lizard && !lizard.isBot) this.lastSelected = lizard;
  }

  // The attack (see strike) - and, if the player saw a fight, the camera
  // back on their lizard after it.
  async attack(hunterFigure, preyFigure, options = {}) {
    const seen = {
      fight: false,
      fled: null,
      hid: null,
      tore: null,
      burrowed: null,
    };
    const killed = await this.strike(hunterFigure, preyFigure, options, seen);
    if (seen.fight) this.focusAfterFight();
    return killed;
  }

  // After a fight: the camera flies to the player's lizard they selected
  // last and selects it ("lizard:focus") - or, if that one's dead, another
  // of theirs at random. One still crawling (onto its kill's tile) is
  // focused once it's there.
  focusAfterFight() {
    if (!this.game) return;
    const own = this.game.figures.filter(
      (figure) => figure.lizard && !figure.lizard.isBot,
    );
    const figure =
      own.find((candidate) => candidate.lizard === this.lastSelected) ??
      own[Math.floor(Math.random() * own.length)];
    if (!figure) return;
    const { lizard } = figure;
    if (!lizard.isMoving) {
      this.emit("lizard:focus", lizard);
      return;
    }
    const stop = this.game.on("lizard:arrived", (arrived) => {
      if (arrived.lizard !== lizard) return;
      stop();
      if (this.game) this.emit("lizard:focus", lizard);
    });
  }

  // Plays `show` (a chomp, a fight) once the ones before it are over. If it
  // fails, `letGo` is called - and the ones after it still play.
  async playNext(show, letGo) {
    const played = this.chomping.then(() => (this.game ? show() : undefined));
    this.chomping = played.catch(() => {});
    try {
      await played;
    } catch (error) {
      letGo();
      if (this.game) this.emit("field:changed");
      throw error;
    }
  }

  // `seen.fight` is set if the fight screen came up for it, `seen.fled` to
  // { figure, tiles } of the lizard that got away on its legs, fin or wings
  // (see FLEE_DISTANCES) and how far, if one did, `seen.hid` to the figure of
  // the lizard that hid in its shell (see HIDES_AFTER), `seen.tore` to {
  // figure, by } - the figures of the lizard whose tail was bitten off and
  // of the one that bit it (see savesWithTail), `seen.burrowed` to the
  // figure of the lizard that went down its burrow (see BURROWS_AFTER).
  async strike(hunterFigure, preyFigure, { instant = false } = {}, seen = {}) {
    const { game } = this;
    const hunter = hunterFigure.lizard;
    const prey = preyFigure.lizard;
    // Full by now (it ate meanwhile): no hunting.
    if (!hunter || !prey || hunter.isFull || hunter.bitesLeft <= 0) {
      return false;
    }
    hunter.bitesLeft -= 1;
    game.claim(hunterFigure);
    game.claim(preyFigure);
    const release = () => {
      game.release(hunterFigure);
      game.release(preyFigure);
    };
    this.emit("field:changed");

    // Prey with a whole tail only loses that. Prey with something to fight
    // back with fights: who kills whom - "starter" (the predator), "other"
    // (the prey) or null (nobody). Any other is just eaten.
    const tailed = prey.canDropTail;
    const fights =
      !tailed && getFightOptions(prey, preyFigure.terrain).length > 0;
    let killer = "starter";
    if (tailed) {
      killer = null;
      seen.tore = { figure: preyFigure, by: hunterFigure };
    }
    // The fight screen only comes up for a fight one of the player's own
    // lizards is in. Bots among themselves fight it out by the odds (see
    // byOdds) - and, if the player sees it (not `instant`), the winner's
    // face chomps (see chomp, chompTail) when somebody is bitten.
    const ownInvolved = !hunter.isBot || !prey.isBot;
    if (ownInvolved) instant = false;
    if (instant || !ownInvolved) {
      if (fights) killer = this.byOdds(hunterFigure, preyFigure, seen);
      if (!instant) {
        const bitten = seen.tore ?? (killer && {
          by: killer === "starter" ? hunterFigure : preyFigure,
          figure: killer === "starter" ? preyFigure : hunterFigure,
        });
        // Only where the player sees the biter.
        const seesBiter =
          bitten && isInPlayerView(bitten.by, this.game.state.fogOfWar);
        if (bitten && seesBiter) {
          await this.playNext(async () => {
            if (seen.tore) {
              await this.chompTail(bitten.by.lizard, bitten.figure.lizard);
            } else await this.chomp(bitten.by.lizard);
          }, release);
        }
      }
    } else {
      await this.playNext(async () => {
        if (tailed) await this.chompTail(hunter, prey);
        else if (fights) {
          seen.fight = true;
          killer = await this.fight(hunterFigure, preyFigure, seen);
        } else await this.chomp(hunter);
      }, release);
    }
    // Reverted meanwhile.
    if (!this.game) return false;
    // Nobody died, or one of them is gone from there meanwhile.
    if (
      !killer ||
      preyFigure.lizard !== prey ||
      hunterFigure.lizard !== hunter
    ) {
      release();
      this.emit("field:changed");
      // One of them got away: it's off, as far as its feature takes it.
      if (seen.fled?.figure.lizard) {
        this.flee(seen.fled.figure, seen.fled.tiles, instant);
      }
      // Or pulled into its shell, where it stays.
      if (seen.hid?.lizard) this.hide(seen.hid);
      // Or gone down its burrow.
      if (seen.burrowed?.lizard) this.burrow(seen.burrowed, instant);
      // Or lost its tail to it.
      if (seen.tore) this.tearTail(seen.tore.figure, seen.tore.by);
      return false;
    }
    // The prey bit back: the predator dies, the prey eats it where it is.
    if (killer === "other") {
      this.kill(hunterFigure, prey);
      const amount = prey.eat(preyFood(hunter));
      if (amount > 0) {
        this.emit("lizard:ate", preyFigure, amount);
        this.emit("lizard:hunger", prey);
      }
      release();
      this.emit("vision:update");
      this.emit("field:changed");
      return false;
    }

    this.kill(preyFigure, hunter);
    const amount = hunter.eat(preyFood(prey));
    if (amount > 0) {
      this.emit("lizard:ate", hunterFigure, amount);
      this.emit("lizard:hunger", hunter);
    }
    release();
    this.emit("vision:update");
    this.emit("field:changed");
    this.emit("lizard:move", [hunterFigure, preyFigure], {
      free: true,
      instant,
    });
    return true;
  }

  // A fight played out at once by the odds (see simulateFight), nothing
  // shown: who kills whom - "starter", "other" or null - with `seen` filled
  // in as in strike.
  byOdds(hunterFigure, preyFigure, seen) {
    const result = simulateFight(
      hunterFigure.lizard,
      preyFigure.lizard,
      Math.random,
      { starter: hunterFigure.terrain, other: preyFigure.terrain },
    );
    let killer = result.kill ? result.winner : null;
    const [winnerFigure, loserFigure] =
      result.winner === "starter"
        ? [hunterFigure, preyFigure]
        : [preyFigure, hunterFigure];
    if (killer && savesWithTail(result.feature, loserFigure.lizard)) {
      killer = null;
      seen.tore = { figure: loserFigure, by: winnerFigure };
    }
    if (HIDES_AFTER.has(result.feature?.id)) seen.hid = winnerFigure;
    if (BURROWS_AFTER.has(result.feature?.id)) seen.burrowed = winnerFigure;
    const tiles = FLEE_DISTANCES[result.feature?.id];
    if (tiles) seen.fled = { figure: winnerFigure, tiles };
    return killer;
  }

  // The fight between the predator on `hunterFigure` and its prey on
  // `preyFigure` - no attacker and defender: the fight screen comes up over
  // the field, its picture zooming in on them (see FightScreen) - the one
  // that started it on the left, the other on the right, the bit of the
  // map they're on blurred behind. The pointer rolls for who goes first;
  // then turn by turn whose turn it is picks one of its attacks or defenses
  // (see getFightOptions) and the pointer rolls for it (its chance, see
  // getSuccessChance) - until one succeeds. The player picks for their own
  // lizard that started it; every other lizard - a bot, or the player's
  // own that's being attacked by another of theirs - goes for its best
  // chance (see pickBestFeature), biting back if that's it. The success
  // plays (see playFightSuccess - an attack's is the winner's chomp), then
  // the screen fades out as the map zooms back. Resolves with who killed
  // - "starter", "other" - or null (an escape: nobody).
  async fight(hunterFigure, preyFigure, seen = {}) {
    const { app, view } = this.game;
    const hunter = hunterFigure.lizard;
    const prey = preyFigure.lizard;
    // The fight screen is loaded on demand (its own chunk), the first time
    // a fight comes up.
    const { FightScreen } = await import("../class/fightScreen.js");
    // Closed meanwhile.
    if (!this.game) return null;
    const screen = new FightScreen(
      { Container, Graphics, Text, Sprite, FillGradient, BlurFilter },
      app.ticker,
      { zoom: ZOOM },
    );
    // Behind the fight: the map as the screen shows it now, zooming in on
    // the two of them. (The field itself stays put - zooming the field's
    // container would throw off the camera's culling of tiles.)
    const background = this.snapshotField(hunterFigure, preyFigure);
    const at = (figure) =>
      this.game.figureContainer.toGlobal(figure.figure.position);
    const [from, to] = [at(hunterFigure), at(preyFigure)];
    const focus = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    // Each side as the screen shows it, facing the other.
    // Each side as the screen shows it, facing the other - and what it
    // does there on its own (floating in the water, flicking its tongue).
    const side = (figure, facing) => ({
      ...this.snapshotFighter(figure, facing),
      avatar: this.snapshotHead(figure.lizard),
      calm: getCalm(
        figure.lizard,
        isInWater(figure.lizard, figure),
        FIGHT_SNIFF_MS,
      ),
    });
    const sides = {
      left: side(hunterFigure, Math.PI / 2),
      right: side(preyFigure, -Math.PI / 2),
    };
    // The screen may be resized (or the device turned) during the fight.
    const refit = (width, height) => screen.fit(width, height);
    app.renderer.on("resize", refit);
    const dropPictures = () => {
      this.abandonFight = null;
      app.renderer.off("resize", refit);
      background.destroy(true);
      Object.values(sides).forEach(
        ({ tile, lizard, hidden, tailless, burrowed, avatar }) => {
          hidden?.destroy(true);
          tailless?.destroy(true);
          burrowed?.destroy(true);
          tile.texture.destroy(true);
          lizard.destroy(true);
          avatar.destroy(true);
        },
      );
    };
    this.abandonFight = () => {
      screen.abort();
      dropPictures();
    };
    await screen.open(view, app.screen.width, app.screen.height, {
      ...sides,
      background,
      focus,
    });

    const lizards = { left: hunter, right: prey };
    const figures = { left: hunterFigure, right: preyFigure };
    const other = (which) => (which === "left" ? "right" : "left");
    // The player steers only their own lizard that started the fight (or
    // their own attacked by a bot); the rest pick their best.
    const steered = (which) =>
      !lizards[which].isBot && (which === "left" || hunter.isBot);
    const waits = [];
    this.emit("fight:open", { screen, wait: (promise) => waits.push(promise) });
    await Promise.all(waits);
    let which = await screen.rollInitiative();
    let winner = null;
    for (let attempt = 0; attempt < MAX_FIGHT_TRIES && !winner; attempt += 1) {
      this.emit("fight:turn", { which, isPlayers: steered(which) });
      const user = lizards[which];
      const enemy = lizards[other(which)];
      const options = getFightOptions(user, figures[which].terrain).map(
        (feature) => {
          const info = getFeatureInfo(feature);
          return {
            feature,
            title: info.title,
            drawIcon: info.drawIcon,
            color: info.fightColor,
            chance: getSuccessChance(feature, user, enemy),
          };
        },
      );
      if (options.length === 0) {
        screen.setTurn(which);
        await screen.say(tr("fight.noMove"), 0xbdbdbd);
      } else {
        const best = steered(which)
          ? null
          : pickBestFeature(
              user,
              enemy,
              figures[which].terrain,
              which === "left",
            );
        const choice = await screen.chooseFeature(
          which,
          options,
          best && options.find((option) => option.feature === best),
        );
        if (await screen.rollTry(which, choice)) {
          winner = { which, feature: choice.feature };
        }
      }
      if (!winner) which = other(which);
    }
    screen.setTurn(null);

    // A kill that only bites the loser's tail off (see savesWithTail).
    const tore =
      winner && savesWithTail(winner.feature, lizards[other(winner.which)]);
    if (tore) {
      await this.chompTail(lizards[winner.which], lizards[other(winner.which)]);
      await screen.dropTail(other(winner.which));
    } else if (winner) {
      const winnerLizard = lizards[winner.which];
      await playFightSuccess(winner.feature, {
        winner: winnerLizard,
        loser: lizards[other(winner.which)],
        which: winner.which,
        feature: winner.feature,
        screen,
        bite: () => this.chomp(winnerLizard),
        fadeFace: () => this.fadeFace(winnerLizard),
        burrowIn: () =>
          this.burrowDown(
            figures[winner.which],
            winner.which,
            screen,
            sides[winner.which],
          ),
      });
    }
    await screen.close();
    dropPictures();
    this.emit("fight:over", winner);
    if (winner && HIDES_AFTER.has(winner.feature.id)) {
      seen.hid = winner.which === "left" ? hunterFigure : preyFigure;
    }
    const tiles = winner && FLEE_DISTANCES[winner.feature.id];
    if (tiles) {
      seen.fled = {
        figure: winner.which === "left" ? hunterFigure : preyFigure,
        tiles,
      };
    }
    if (winner && BURROWS_AFTER.has(winner.feature.id)) {
      seen.burrowed = figures[winner.which];
    }
    if (tore) {
      const [by, figure] =
        winner.which === "left"
          ? [hunterFigure, preyFigure]
          : [preyFigure, hunterFigure];
      seen.tore = { figure, by };
    }
    if (!winner || tore || !isKillingFeature(winner.feature)) return null;
    return winner.which === "left" ? "starter" : "other";
  }

  // The lizard on `figure`, saved from a fight by its shell, hides in it on
  // the field too (see Lizard.setInShell) - the way a lizard does at the end
  // of its turn, and it stays in until its next one (see ShellScenario). It
  // has used up its steps for it: a lizard in its shell can't be going
  // anywhere.
  hide(figure) {
    const { app } = this.game;
    const { lizard } = figure;
    lizard.spendSteps(lizard.stepsLeft);
    this.emit("lizard:steps", lizard);
    lizard.setInShell(app, true);
  }

  // The lizard on `figure` went down a burrow to get away from a fight: it
  // has used up its steps for it - a lizard down a burrow isn't going
  // anywhere - and stays down there until it's hungry (see BurrowScenario).
  // Not down yet, in a fight nobody saw (`instant`): it digs in there on
  // the field ("lizard:burrow"); on the fight screen it did (see
  // burrowDown).
  burrow(figure, instant) {
    const { lizard } = figure;
    lizard.spendSteps(lizard.stepsLeft);
    this.emit("lizard:steps", lizard);
    if (instant) this.emit("lizard:burrow", figure);
  }

  // The lizard on `figure` (`which` side on the fight screen, its picture
  // `side`, see snapshotFighter) digging in and going down its burrow on its
  // tile, there on the fight screen - the lizard's own figure is brought
  // out for it, playing the same animation as on the map (see
  // Lizard.digBurrow), and goes back to the field once it's down, leaving
  // the hole, which is how the picture of it ends up (side.burrowed).
  // Resolves then.
  async burrowDown(figure, which, screen, side) {
    const { app } = this.game;
    const { lizard } = figure;
    if (lizard.inBurrow || lizard.isDigging) return;
    const node = lizard.figure;
    const parent = node.parent;
    const index = parent.getChildIndex(node);
    const saved = {
      x: node.x,
      y: node.y,
      rotation: node.rotation,
      scale: node.scale.x,
    };
    // Out of its shell - not hiding in it down there.
    if (lizard.inShell) {
      lizard.poseInShell(false);
      lizard.inShell = false;
    }
    // The camera leaves it be (see SceneCamera).
    lizard.isMoving = true;
    screen.hostLizard(
      which,
      node,
      which === "left" ? Math.PI / 2 : -Math.PI / 2,
      side.center,
    );
    await lizard.digBurrow(app, getDirtColor(figure.terrain));
    // Its picture as it ended up - the hole - the same crop as before.
    const holder = new Container();
    holder.addChild(node);
    node.position.set(0, 0);
    lizard.setOnScreen(true); // culled off screen, maybe (see SceneCamera)
    // As it is now, not a picture cached before it dug in (see LizardCache).
    lizard.body.renderGroup?.updateCacheTexture();
    side.burrowed = app.renderer.generateTexture({
      target: holder,
      frame: side.frame,
      resolution: side.resolution,
    });
    screen.takeBack(which, node, side.burrowed);
    parent.addChildAt(node, index);
    node.position.set(saved.x, saved.y);
    node.rotation = saved.rotation;
    node.scale.set(saved.scale);
    holder.destroy();
    lizard.isMoving = false;
  }

  // The lizard on `figure` has had its tail bitten off by the one on `by`
  // (see savesWithTail): just the stump left on it (see Lizard.loseTail),
  // for 2 phases (see TailScenario), and the other eats the tail -
  // TAIL_FOOD, as much as it still needs. Either gone from there meanwhile:
  // that one's left out.
  tearTail(figure, by) {
    figure.lizard?.loseTail();
    const eater = by.lizard;
    if (!eater) return;
    const amount = eater.eat(TAIL_FOOD);
    if (amount > 0) {
      this.emit("lizard:ate", by, amount);
      this.emit("lizard:hunger", eater);
    }
  }

  // The lizard on `figure`, got away from a fight (on its legs, its fin or
  // its wings), goes off to a tile `tiles` away at random (see
  // findFleeRoutes) - one its terrain lets it onto - for free, no steps
  // spent. The fog of war doesn't hold it back: it runs blind, and what's
  // there clears once it has landed (see "vision:update"). Nowhere to go: it
  // stays where it is.
  flee(figure, tiles, instant = false) {
    const { game } = this;
    const { lizard } = figure;
    const routes = findFleeRoutes(
      figure,
      game.figures,
      {
        isKnown: () => true,
        isFree: (tile) => game.isFree(tile),
      },
      tiles,
    );
    if (routes.length === 0) return;
    const route = routes[Math.floor(Math.random() * routes.length)];
    this.emit("lizard:move", route, { free: true, instant });
  }

  // The field as the camera shows it right now - the whole screen of it -
  // for behind the fight screen: everything on the map
  // (game.figureContainer) in the screen's rectangle, but the two
  // fighters on `hunterFigure` and `preyFigure` (they're on the fight
  // screen itself).
  snapshotField(hunterFigure, preyFigure) {
    const { app, figureContainer } = this.game;
    const fighters = [hunterFigure.lizard.figure, preyFigure.lizard.figure];
    fighters.forEach((node) => {
      node.visible = false;
    });
    const topLeft = figureContainer.toLocal({ x: 0, y: 0 });
    const bottomRight = figureContainer.toLocal({
      x: app.screen.width,
      y: app.screen.height,
    });
    const texture = app.renderer.generateTexture({
      target: figureContainer,
      frame: new Rectangle(
        topLeft.x,
        topLeft.y,
        bottomRight.x - topLeft.x,
        bottomRight.y - topLeft.y,
      ),
      resolution: app.renderer.resolution * ZOOM,
    });
    fighters.forEach((node) => {
      node.visible = true;
    });
    return texture;
  }

  // The lizard on `figure` for the fight screen: its tile's picture
  // (Figure.snapshot), and its own, turned `facing` (radians, its head up
  // at 0), centered on the tile - its figure taken off the field for a
  // moment for it, at its own size, and put back - out of its shell even if
  // it's hiding in it on the field: it only hides on the fight screen once
  // its shell has saved it (see FightScreen.hideInShell). Returns { tile,
  // lizard (the texture), hidden (a lizard with a shell: the same picture
  // with its head, legs and tail drawn in under it, the same crop),
  // tailless (a lizard that can drop its tail: the same with it bitten off,
  // see Lizard.poseTail), center ({ x, y } - where the picture's middle is,
  // from the lizard's own origin), frame, resolution (how it was cropped
  // and how sharp, for taking it again, see burrowDown), radius
  // (the tile's), body (a sniffer's: { tip, rotation,
  // scale } - where its body's snout tip is in the picture, measured from
  // its middle, turned and scaled how) }.
  snapshotFighter(figure, facing) {
    const { renderer } = this.game.app;
    const node = figure.lizard.figure;
    const parent = node.parent;
    const index = parent.getChildIndex(node);
    const saved = {
      x: node.x,
      y: node.y,
      rotation: node.rotation,
      scale: node.scale.x,
    };
    // Bare: the field's cast shadow (a filter - see Lighting.castShadow)
    // would be baked in at the filter's own, low resolution, and the time
    // of day's tint with it - the fight screen lights it its own way.
    saved.filters = node.filters;
    saved.tint = node.tint;
    node.filters = null;
    node.tint = 0xffffff;
    node.position.set(0, 0);
    node.scale.set(1);
    node.rotation = facing;
    const holder = new Container();
    holder.addChild(node);
    // Off screen it may have been culled (see SceneCamera) - drawn for the
    // picture all the same.
    figure.lizard.setOnScreen(true);
    // Out of its shell, whatever it's doing on the field.
    const wasInShell = figure.lizard.inShell;
    if (wasInShell) figure.lizard.poseInShell(false);
    // As it is now, not a picture cached before (see LizardCache).
    figure.lizard.body.renderGroup?.updateCacheTexture();
    // Cropped to the lizard's own outline - so every lizard is as big on
    // its tile as the next, however its head and tail reach (a burrower's
    // tube, with no tail, would come out small if it were cropped evenly
    // round its middle) - and put in the middle of its tile (`center`: where
    // the picture's middle is, from the lizard's own origin).
    const bounds = holder.getLocalBounds();
    const frame = new Rectangle(
      bounds.minX,
      bounds.minY,
      bounds.maxX - bounds.minX,
      bounds.maxY - bounds.minY,
    );
    const center = {
      x: (bounds.minX + bounds.maxX) / 2,
      y: (bounds.minY + bounds.maxY) / 2,
    };
    const resolution = renderer.resolution * LIZARD_SNAPSHOT_SCALE;
    const picture = () =>
      renderer.generateTexture({ target: holder, frame, resolution });
    const lizard = picture();
    // Where its body is in the picture - for drawing its tongue (in the
    // body's own units) onto it: its snout's tip, which way the snout
    // points and how big the body is drawn there.
    let body = null;
    if (figure.lizard.canSniff) {
      const tip = getSnoutTip(figure.lizard);
      const from = holder.toLocal(tip, figure.lizard.body);
      const ahead = holder.toLocal(
        { x: tip.x, y: tip.y - 1 },
        figure.lizard.body,
      );
      body = {
        tip: { x: from.x - center.x, y: from.y - center.y },
        rotation: Math.atan2(ahead.y - from.y, ahead.x - from.x) + Math.PI / 2,
        scale: Math.hypot(ahead.x - from.x, ahead.y - from.y),
      };
    }
    // The same again with its tail bitten off, to cross-fade to.
    let tailless = null;
    if (figure.lizard.canDropTail) {
      figure.lizard.poseTail(true);
      tailless = picture();
      figure.lizard.poseTail(false);
    }
    // The same again, tucked into its shell, to cross-fade to.
    let hidden = null;
    if (figure.lizard.hasShell) {
      figure.lizard.poseInShell(true);
      hidden = picture();
      // As it was on the field.
      figure.lizard.poseInShell(wasInShell);
    }
    parent.addChildAt(node, index);
    node.position.set(saved.x, saved.y);
    node.rotation = saved.rotation;
    node.scale.set(saved.scale);
    node.filters = saved.filters;
    node.tint = saved.tint;
    holder.destroy();
    return {
      tile: figure.snapshot(renderer, FIGHTER_RESOLUTION),
      lizard,
      center,
      hidden,
      tailless,
      frame,
      resolution,
      radius: figure.radius,
      body,
    };
  }

  // A picture of `lizard`'s head as it looks now (see Lizard.getHeadBounds)
  // - its avatar on the fight screen - its body taken off it for a moment,
  // at its own size and unturned, and put back. Out of its shell, if it's
  // hiding in it on the field: with its head drawn in, there'd be nothing in
  // the picture.
  snapshotHead(lizard) {
    const { renderer } = this.game.app;
    const { body, figure } = lizard;
    // As it is now, not a picture cached of it (see LizardCache).
    dropCachedLook(body);
    const index = figure.getChildIndex(body);
    const saved = {
      scale: body.scale.x,
      rotation: body.rotation,
      x: body.position.x,
      y: body.position.y,
    };
    body.scale.set(1);
    body.rotation = 0;
    body.position.set(0, 0);
    const wasInShell = lizard.inShell;
    if (wasInShell) lizard.poseInShell(false);
    const holder = new Container();
    holder.addChild(body);
    const bounds = lizard.getHeadBounds();
    const texture = renderer.generateTexture({
      target: holder,
      frame: new Rectangle(bounds.x, bounds.y, bounds.width, bounds.height),
      resolution: HEAD_RESOLUTION_FIGHT,
    });
    if (wasInShell) lizard.poseInShell(true);
    figure.addChildAt(body, index);
    body.scale.set(saved.scale);
    body.rotation = saved.rotation;
    body.position.set(saved.x, saved.y);
    holder.destroy();
    return texture;
  }

  // The prey on `figure` is dead: off the field, its body left there as
  // remains (`killedBy` - who killed it), there for scavengers: a scavenger
  // predator eats them as it moves onto the tile, if it's still hungry
  // after the kill (see FeedingScenario).
  kill(figure, hunter) {
    const { lizard } = figure;
    const { remainsMarkers, app } = this.game;
    figure.lizard = null;
    if (lizard.isAirborne) lizard.stopHover(app);
    if (lizard.isSubmerged) lizard.setSubmerged(app, false);
    figure.remains = {
      featureIds: lizard.features.map((feature) => feature.id),
      killedBy: hunter,
    };
    remainsMarkers.addKill(figure, lizard);
    this.emit("lizard:died", lizard, figure);
  }

  // The overlay for a lizard's face, face on, big in the middle of the
  // darkened screen (see chomp, fadeFace): blocks clicks. Returns { head (the
  // FrontHead), rig (its holder - alpha, scale, position), backdrop, flash,
  // size, width, height, close() }.
  openFace(lizard) {
    const { view } = this.game;
    const { width, height } = this.game.app.screen;
    const head = new FrontHead(lizard);
    const overlay = new Container();
    overlay.eventMode = "static";
    overlay.hitArea = new Rectangle(0, 0, width, height);
    const backdrop = new Graphics()
      .rect(0, 0, width, height)
      .fill({ color: 0x000000 });
    const flash = new Graphics()
      .rect(0, 0, width, height)
      .fill({ color: 0x8a0d12 });
    flash.alpha = 0;
    const rig = new Container();
    rig.addChild(head.view);
    const size = Math.min(width, height) * HEAD_SIZE;
    overlay.addChild(backdrop, rig, flash);
    view.addChild(overlay);
    return {
      head,
      rig,
      backdrop,
      flash,
      size,
      width,
      height,
      close: () => {
        head.destroy();
        overlay.destroy({ children: true });
      },
    };
  }

  // The predator's head, face on, big in the middle of the darkened screen
  // (see FrontHead): it swells into view, swaying as it breathes, its
  // lower jaw dropping open and snapping shut CHOMP_SNAPS times - the
  // screen shaking and flashing red at each bite, its pupils narrowing as
  // it strikes, a sniffer's forked tongue flicking. Fades in, then out
  // again; blocks clicks meanwhile. Resolves once it's gone.
  chomp(hunter) {
    const { animator } = this;
    const { head, rig, backdrop, flash, size, width, height, close } =
      this.openFace(hunter);

    return new Promise((resolve) => {
      let elapsed = 0;
      let wasOpen = 0;
      // When the last bite landed, for its shake and flash.
      let bitAt = -Infinity;
      const onTick = (ticker) => {
        elapsed += ticker.deltaMS;
        const t = Math.min(elapsed / CHOMP_MS, 1);
        const fade = Math.max(
          0,
          Math.min(
            1,
            elapsed / CHOMP_FADE_MS,
            (CHOMP_MS - elapsed) / CHOMP_FADE_MS,
          ),
        );
        backdrop.alpha = BACKDROP_ALPHA * fade;
        rig.alpha = fade;
        // Open and shut, CHOMP_SNAPS times - shut at the start and the end,
        // eased so it lingers open and bites shut fast.
        const open = Math.abs(Math.sin(Math.PI * CHOMP_SNAPS * t)) ** 0.7;
        if (wasOpen > 0.3 && open < 0.08) bitAt = elapsed;
        wasOpen = open;
        const sinceBite = elapsed - bitAt;
        const shaking = sinceBite < SHAKE_MS ? 1 - sinceBite / SHAKE_MS : 0;
        flash.alpha = BITE_FLASH * shaking * fade;
        // Swelling into view, breathing, jolting toward the viewer and
        // shaking as it bites.
        const grow = 0.85 + 0.15 * (1 - (1 - Math.min(1, elapsed / 450)) ** 3);
        const jolt = 1 + 0.05 * shaking;
        rig.scale.set((size / head.unit) * grow * jolt);
        rig.rotation = 0.025 * Math.sin(elapsed / 520);
        rig.position.set(
          width / 2 + size * SHAKE * shaking * Math.sin(elapsed * 0.9),
          height / 2 +
            size * 0.01 * Math.sin(elapsed / 380) +
            size * SHAKE * shaking * Math.cos(elapsed * 1.3),
        );
        head.update(open, elapsed, shaking);
        if (t < 1) return;
        animator.remove(onTick);
        close();
        resolve();
      };
      animator.add(onTick);
    });
  }

  // The predator's head, face on, as in chomp - but its jaws close on
  // `prey`'s tail instead (see savesWithTail): open wide, they snap shut
  // at TAIL_SNAP_AT - the screen shaking and flashing red - on the tail
  // (see TornTail), which hangs out of the corner of its mouth, wriggling
  // hard and dying down, the jaws holding it TAIL_HOLD_OPEN apart and
  // chewing on it, the head shaking it side to side. Fades in, then out
  // again; blocks clicks meanwhile. Resolves once it's gone.
  chompTail(hunter, prey) {
    const { animator } = this;
    const { head, rig, backdrop, flash, size, width, height, close } =
      this.openFace(hunter);
    const tail = new TornTail(prey, head.unit);
    tail.view.visible = false;
    head.hold(tail.view);

    return new Promise((resolve) => {
      let elapsed = 0;
      const onTick = (ticker) => {
        elapsed += ticker.deltaMS;
        const fade = Math.max(
          0,
          Math.min(
            1,
            elapsed / CHOMP_FADE_MS,
            (TAIL_CHOMP_MS - elapsed) / CHOMP_FADE_MS,
          ),
        );
        backdrop.alpha = BACKDROP_ALPHA * fade;
        rig.alpha = fade;
        const held = elapsed - TAIL_SNAP_AT;
        // Opening wide, then snapping shut on the tail - and chewing.
        let open;
        if (held < 0) {
          open = Math.sin((Math.PI / 2) * Math.min(1, elapsed / TAIL_SNAP_AT));
          open = open ** 0.7;
        } else {
          const snap = Math.min(1, held / 90);
          open =
            1 +
            (TAIL_HOLD_OPEN - 1) * snap -
            TAIL_CHEW * snap * Math.abs(Math.sin(held / 170));
        }
        const shaking = held >= 0 && held < SHAKE_MS ? 1 - held / SHAKE_MS : 0;
        flash.alpha = BITE_FLASH * shaking * fade;
        tail.view.visible = held >= 0;
        // Wriggling hard once caught, dying down.
        const wriggle = held >= 0 ? 0.35 + 0.65 * Math.exp(-held / 900) : 0;
        tail.update(Math.max(0, held), wriggle);
        const grow = 0.85 + 0.15 * (1 - (1 - Math.min(1, elapsed / 450)) ** 3);
        const jolt = 1 + 0.05 * shaking;
        rig.scale.set((size / head.unit) * grow * jolt);
        // Shaking the tail it holds side to side.
        const toss = held >= 0 ? TAIL_SHAKE * Math.sin(held / 120) : 0;
        rig.rotation = 0.025 * Math.sin(elapsed / 520) + toss;
        rig.position.set(
          width / 2 + size * SHAKE * shaking * Math.sin(elapsed * 0.9),
          height / 2 +
            size * 0.01 * Math.sin(elapsed / 380) +
            size * SHAKE * shaking * Math.cos(elapsed * 1.3),
        );
        head.update(open, elapsed, shaking);
        if (elapsed < TAIL_CHOMP_MS) return;
        animator.remove(onTick);
        tail.destroy();
        close();
        resolve();
      };
      animator.add(onTick);
    });
  }

  // A camouflaged lizard's face, face on, in the middle of the darkened
  // screen - as in chomp, only its jaws stay shut: it swells into view and
  // breathes, then fades smoothly to FACE_ALPHA of itself - blending into
  // the ground - and goes, the screen with it. The fade is of the face as
  // one flat picture (an AlphaFilter), so its layers don't show through
  // each other. Blocks clicks meanwhile. Resolves once it's gone.
  fadeFace(lizard) {
    const { animator } = this;
    const { head, rig, backdrop, size, width, height, close } =
      this.openFace(lizard);
    const flat = new AlphaFilter({ alpha: 1 });
    head.view.filters = [flat];
    const fadeEnds = FACE_HOLD_MS + FACE_FADE_MS;
    const total = fadeEnds + FACE_END_MS + CHOMP_FADE_MS;

    return new Promise((resolve) => {
      let elapsed = 0;
      const onTick = (ticker) => {
        elapsed += ticker.deltaMS;
        // The screen comes up at the start and goes at the end.
        const fade = Math.max(
          0,
          Math.min(
            1,
            elapsed / CHOMP_FADE_MS,
            (total - elapsed) / CHOMP_FADE_MS,
          ),
        );
        backdrop.alpha = BACKDROP_ALPHA * fade;
        rig.alpha = fade;
        // 1 whole .. FACE_ALPHA, eased both ways.
        const gone = Math.min(
          1,
          Math.max(0, (elapsed - FACE_HOLD_MS) / FACE_FADE_MS),
        );
        const eased = -(Math.cos(Math.PI * gone) - 1) / 2;
        flat.alpha = 1 - (1 - FACE_ALPHA) * eased;
        const grow = 0.85 + 0.15 * (1 - (1 - Math.min(1, elapsed / 450)) ** 3);
        rig.scale.set((size / head.unit) * grow);
        rig.rotation = 0.025 * Math.sin(elapsed / 520);
        rig.position.set(
          width / 2,
          height / 2 + size * 0.01 * Math.sin(elapsed / 380),
        );
        // Jaws shut all the way.
        head.update(0, elapsed, 0);
        if (elapsed < total) return;
        animator.remove(onTick);
        close();
        resolve();
      };
      animator.add(onTick);
    });
  }
}
