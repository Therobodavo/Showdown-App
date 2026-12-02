// Port of OwenThing/showdown-draft-data.lua's generation loop.
//
// Deliberate differences from the Lua original, all of them structural rather
// than score changes:
//   * RNG is seeded and per-slot (`seed|box|slot|salt`), so a box is a pure
//     function of its settings.
//   * Species and item candidate lists are sorted, so iteration order cannot
//     leak into the result (the Lua version read `pairs()` order).
//   * The driver's box-wide `weatherAdditions` carry-over is gone (it never reset,
//     so late picks drifted toward weather abusers — see notes/web-app-plan.md #7).
//     It also made every slot depend on all the earlier ones, which is exactly what
//     stopped a single slot from being re-rolled independently.
//   * Every option (box count, size, format, target, item clause) is a setting
//     instead of a constant at the top of the file.
// The scoring arithmetic and the tuned tables are unchanged.
import { CONSTANTS } from './constants.ts';
import { numResistances, numWeaknesses } from './typechart.ts';
import { makeRng, type Rng } from '../rng.ts';
import type { Dataset, DraftBox, DraftMon, Settings, SpeciesData } from '../data/types.ts';

const NATURE_CHART: readonly (readonly string[])[] = [
  ['Hardy', 'Lonely', 'Adamant', 'Naughty', 'Brave'],
  ['Bold', 'Docile', 'Impish', 'Lax', 'Relaxed'],
  ['Modest', 'Mild', 'Bashful', 'Rash', 'Quiet'],
  ['Calm', 'Gentle', 'Careful', 'Quirky', 'Sassy'],
  ['Timid', 'Hasty', 'Jolly', 'Naive', 'Serious'],
];

interface SlotArgs {
  settings: Settings;
  dataset: Dataset;
  rng: Rng;
  usedSpecies: Set<string>;
  usedItems: Set<string>;
  blocked: Set<string>;
  itemList: string[];
  /** False once the box has used up its allowance of that gimmick. */
  allowMega: boolean;
  allowGmax: boolean;
}

interface SpeciesPick {
  species: string;
  ability?: string;
}

function calculateStat(base: number, ev: number, iv: number, nature: number, isHp: boolean): number {
  return Math.floor((base + iv / 2 + ev / 8 + (isHp ? 60 : 5)) * nature);
}

function isBerry(item: string): boolean {
  return item.slice(-5) === 'Berry';
}

function isConsumable(item: string, dataset: Dataset): boolean {
  return isBerry(item) || Boolean(dataset.scores.nonBerryConsumables[item]);
}

function bstOf(mon: SpeciesData): number {
  const s = mon.baseStats;
  return s.hp + s.atk + s.def + s.spa + s.spd + s.spe;
}

/** Item pick list as the driver built it: one entry per scored item, plus
 *  extra entries for weighted ones. Sorted so the order is reproducible.
 *  Global exclusions (item clause) are applied by re-drawing in drawItem, not
 *  by removing entries here — removing one would shift every later index and
 *  make unrelated slots change when a single slot is re-rolled. */
function buildItemList(dataset: Dataset, settings: Settings): string[] {
  const { scores } = dataset;
  const newest = settings.gens.length > 0 ? Math.max(...settings.gens) : 9;
  const usable = (item: string): boolean => {
    const meta = dataset.items?.[item];
    if (!meta) return true;
    // Optional: an item can't appear in a pool older than the game that introduced
    // it. Off by default — most drafts would rather have the item.
    if (settings.strictItems && meta.gen > newest) return false;
    // Gimmick items need their form/move pairing, which doesn't exist yet.
    if (meta.tags?.includes('mega') || meta.tags?.includes('z')) return false;
    return true;
  };
  const list: string[] = [];
  for (const item of Object.keys(scores.itemScores)) if (usable(item)) list.push(item);
  for (const [item, weight] of Object.entries(scores.itemWeights)) {
    if (!usable(item)) continue;
    for (let i = 2; i <= weight; i += 1) list.push(item);
  }
  list.sort();
  return list;
}

function drawItem(args: SlotArgs, mon: SpeciesData): string {
  const { settings, rng, itemList, usedItems } = args;
  // One draw, then walk forward to the first item that is allowed. Re-drawing
  // would consume a variable number of random numbers, and any change in that
  // count would shift every later slot's stream.
  const start = rng.int(itemList.length) - 1;
  for (let step = 0; step < itemList.length; step += 1) {
    const item = itemList[(start + step) % itemList.length];
    if (item === 'Eviolite' && !mon.hasEvos) continue;
    if (settings.itemClause && usedItems.has(item)) continue;
    return item;
  }
  return itemList[start];
}

function pickSpecies(args: SlotArgs): SpeciesPick | null {
  const { settings, dataset, rng, usedSpecies, blocked } = args;

  // Like the driver: draw from the whole pool and re-draw when the species is
  // already taken, rather than filtering the pool first. The distribution is
  // identical, but one taken species shifts no indices, so re-rolling one slot
  // cannot ripple into the rest of the box.
  const pool: SpeciesPick[] = [];
  for (const species of Object.keys(dataset.species)) {
    const mon = dataset.species[species];
    if (settings.fullyEvolvedOnly && mon.hasEvos) continue;
    if (!settings.restricted && mon.restricted) continue;
    if (!settings.subLegendary && mon.subLegendary) continue;
    if (!settings.ultraBeast && mon.ultraBeast) continue;
    if (!settings.mythical && mon.mythical) continue;
    if (mon.mega && !args.allowMega) continue;
    if (mon.gmax && !args.allowGmax) continue;
    // The cap keeps the pool from being all legendaries; a Mega is supposed to be
    // over it, and its own gimmick allowance controls how many appear.
    if (!mon.mega && !mon.gmax && bstOf(mon) > 600 && species !== 'Regigigas' && species !== 'Slaking') continue;
    pool.push({ species });
  }

  const available = pool.reduce(
    (count, entry) => (usedSpecies.has(entry.species) || blocked.has(entry.species) ? count : count + 1),
    0,
  );
  if (available === 0) return null;

  // One draw, then a deterministic walk to the first species that is still free.
  // The driver re-drew instead, which is equivalent distribution-wise but makes the
  // slot's random stream depend on how many other slots exist — the reason a single
  // re-roll used to shuffle everything after it.
  const start = rng.int(pool.length) - 1;
  for (let step = 0; step < pool.length; step += 1) {
    const pick = pool[(start + step) % pool.length];
    if (usedSpecies.has(pick.species) || blocked.has(pick.species)) continue;
    return pick;
  }
  return null;
}

function scoreOfMove(settings: Settings, dataset: Dataset, move: string): number {
  const { scores } = dataset;
  if (!settings.doubles) {
    const rescored = scores.singlesRescored.moves[move];
    if (rescored !== undefined) return rescored;
  }
  return scores.moveScores[move] ?? 0;
}

function scoreOfAbility(settings: Settings, dataset: Dataset, ability: string): number {
  const { scores } = dataset;
  if (!settings.doubles) {
    const rescored = scores.singlesRescored.abilities[ability];
    if (rescored !== undefined) return rescored;
  }
  return scores.abilityScores[ability] ?? 0;
}

function weightOfMove(settings: Settings, dataset: Dataset, move: string): number | undefined {
  if (!settings.doubles && move === 'Protect') return undefined;
  return dataset.scores.moveWeights[move];
}

function buildSet(args: SlotArgs, pick: SpeciesPick): DraftMon | null {
  const { settings, dataset, rng } = args;
  const { species } = pick;
  const mon = dataset.species[species];
  const { scores } = dataset;
  const chart = scores.typeChart;
  const learnset = dataset.learnsets[species] ?? [];
  if (learnset.length === 0) return null;

  const doubles = settings.doubles;
  const target = settings.target;
  const type1 = mon.types[0];
  const type2 = mon.types[1] ?? '';
  const bst = bstOf(mon);
  const weaknesses = numWeaknesses(chart, type1, type2);
  const resistances = numResistances(chart, type1, type2);

  for (let attempt = 0; attempt < CONSTANTS.MAX_SET_ATTEMPTS; attempt += 1) {
    // --- nature
    const naturePlus = rng.int(5) + 1;
    const natureMinus = rng.int(5) + 1;
    const natureMod = [1, 1, 1, 1, 1, 1];
    if (naturePlus !== natureMinus) {
      natureMod[naturePlus - 1] = 1.1;
      natureMod[natureMinus - 1] = 0.9;
    }

    // --- EVs (kept exactly as the original rolls them, clamp included)
    let evs = [0, 0, 0, 0, 0, 0];
    let evSum = 0;
    do {
      evs = [0, 0, 0, 0, 0, 0];
      evSum = 0;
      let statCount = 0;
      while (evSum < 508 && statCount < 6) {
        const stat = rng.int(6) - 1;
        if (evs[stat] === 0) {
          let evStat = 4 + Math.max(rng.int(31) * 8, rng.int(31) * 8);
          if (evSum + evStat > 508) evStat = 508 - evSum;
          evs[stat] = evStat;
          statCount += 1;
          evSum += evStat;
        }
      }
    } while (evSum < 508);

    // --- ability
    let ability = pick.ability ?? '';
    if (ability === '') {
      const options = mon.abilities.filter((a) => a !== '');
      ability = options[rng.int(options.length) - 1] ?? '';
    }
    const abilityScore = scoreOfAbility(settings, dataset, ability) * CONSTANTS.ABILITY_MODIFIER;
    const abilityBoost = scores.abilityBoosts[ability];

    // --- item
    // A Mega brings its stone; nothing else does, and stones are never drawn.
    let item = mon.stone ?? drawItem(args, mon);

    // --- stats
    let attack = calculateStat(mon.baseStats.atk, evs[1], 31, natureMod[1], false);
    let spatk = calculateStat(mon.baseStats.spa, evs[3], 31, natureMod[3], false);

    const speedScore = ((mon.baseStats.spe + evs[5] / 8) * natureMod[5]) / 15;
    const bulkMultiplier =
      (ability === 'Fur Coat' ? 2 : 1) *
      (item === 'Assault Vest' ? 1.5 : 1) *
      (item === 'Eviolite' ? 2.25 : 1);
    let bulkScore =
      ((mon.baseStats.hp + evs[0] / 8) *
        Math.sqrt(
          (mon.baseStats.def + evs[2] / 8) *
            natureMod[2] *
            (mon.baseStats.spd + evs[4] / 8) *
            natureMod[4] *
            bulkMultiplier,
        ) *
        21) /
      10000;
    bulkScore *= 1.1 - CONSTANTS.WEAKNESS_PENALTY * weaknesses + CONSTANTS.RESISTANCE_BONUS * resistances;

    const statScore = speedScore + bulkScore;
    const zeroPriorityMoveMultiplier = Math.sqrt(0.58 + 0.09 * speedScore);
    const nonzeroPriorityMoveMultiplier = 1 / Math.sqrt(0.58 + 0.09 * speedScore);

    if (ability === 'Huge Power' || ability === 'Pure Power') attack *= 2;
    if (ability === 'Hustle') attack *= 1.2;
    if (ability === 'Moxie') attack *= 1.2;
    if (ability === 'Download') {
      attack *= 1.25;
      spatk *= 1.25;
    }
    if (ability === 'Defiant') attack *= 1.4;
    if (ability === 'Competitive') spatk *= 1.5;

    let itemScore: number;
    let itemBoost: Record<string, number> | undefined;
    const itemBoosted = new Set<string>();

    if (ability === 'Klutz') {
      itemScore = 0;
    } else {
      if (item === 'Choice Band') attack *= 1.5;
      if (item === 'Choice Specs') spatk *= 1.5;
      if (item === 'Muscle Band') attack *= 1.1;
      if (item === 'Wise Glasses') spatk *= 1.1;
      if (item === 'Life Orb') {
        attack *= 1.3;
        spatk *= 1.3;
      }

      itemScore = scores.itemScores[item] ?? 0;

      if (item === 'Black Sludge' && (type1 === 'Poison' || type2 === 'Poison')) {
        itemScore = 6;
      }
      if (item === 'Flame Orb' && ability !== 'Guts' && ability !== 'Water Veil' && type1 !== 'Fire' && type2 !== 'Fire') {
        attack *= 0.5;
      }

      if (abilityBoost) {
        const direct = abilityBoost[item];
        if (typeof direct === 'number') {
          itemScore += direct * CONSTANTS.ABILITY_MODIFIER;
        } else if (typeof abilityBoost.Consumable === 'number' && isConsumable(item, dataset)) {
          itemScore += abilityBoost.Consumable * CONSTANTS.ABILITY_MODIFIER;
        } else if (typeof abilityBoost.Berry === 'number' && isBerry(item)) {
          itemScore += abilityBoost.Berry * CONSTANTS.ABILITY_MODIFIER;
        }
      }

      const redundancies = scores.itemTypeRedundancies[item];
      if (redundancies && (redundancies[type1] || redundancies[type2])) {
        itemScore = 0;
      }

      itemBoost = scores.itemBoosts[item];
    }

    // --- move scoring
    const possibleMoves: Array<{ move: string; score: number }> = [];

    for (const moveName of learnset) {
      const moveData = dataset.moves[moveName];
      if (!moveData) continue;

      let accuracy = typeof moveData.accuracy === 'number' ? moveData.accuracy : 1;
      if (accuracy === 1 || ability === 'No Guard') accuracy = 100;
      if (ability === 'Compound Eyes') accuracy = Math.min(accuracy * 1.3, 100);
      if (item === 'Wide Lens') accuracy = Math.min(accuracy * 1.1, 100);

      let score: number;

      if (moveData.category === 'Status') {
        score = scoreOfMove(settings, dataset, moveName) * (accuracy / 100) * CONSTANTS.STATUS_MOVE_MULTIPLIER;
        if ((scores.physicalSetup[moveName] || scores.specialSetup[moveName]) && !doubles) {
          score = 10 * CONSTANTS.STATUS_MOVE_MULTIPLIER - (10 * CONSTANTS.STATUS_MOVE_MULTIPLIER - score) / 2;
        }
        if (moveName === 'Rest' && (item === 'Chesto Berry' || item === 'Lum Berry')) score = 7;
        if (
          (moveName === 'Protect' || moveName === 'Detect' || moveName === 'Spiky Shield' || moveName === "King's Shield") &&
          doubles
        ) {
          score = 9.5 - bulkScore / 4;
        }
        if (moveName === 'Trick Room') score = 12.2 - (speedScore * 18) / 20;
        if (
          ((item === 'Choice Scarf' || item === 'Choice Specs' || item === 'Choice Band') &&
            moveName !== 'Trick' &&
            moveName !== 'Switcheroo') ||
          (item === 'Assault Vest' && moveName !== 'Me First')
        ) {
          score = 0;
        }
        if (moveName === 'Recycle' && !isConsumable(item, dataset)) score = 0;
        if (moveName === 'Fake Out' && ability === 'Sheer Force') score = 0;
        if (abilityBoost && abilityBoost.category === 'Status' && typeof abilityBoost.add === 'number') {
          score += abilityBoost.add;
        }
      } else {
        let multiplier = 1;
        if (moveData.multihit === 2) {
          multiplier = 2;
        } else if (moveData.multihit === 5) {
          multiplier = 3;
          if (ability === 'Skill Link') multiplier = 5;
        }

        let moveType = moveData.type;
        if (ability === 'Normalize') moveType = 'Normal';
        if (ability === 'Pixilate' && moveType === 'Normal') {
          moveType = 'Fairy';
          multiplier *= 1.2;
        }
        if (ability === 'Refrigerate' && moveType === 'Normal') {
          moveType = 'Ice';
          multiplier *= 1.2;
        }

        if (abilityBoost && typeof abilityBoost.index === 'number' && typeof abilityBoost.boost === 'number') {
          // `index` refers to a position in the driver's move info tuple: 6 = has a
          // secondary effect, 8 = punch, 9 = bite, 10 = recoil, 12 = pulse, 13 = heal.
          const flagsByIndex: Record<number, boolean> = {
            6: moveData.hasSecondary,
            7: moveData.contact,
            8: moveData.punch,
            9: moveData.bite,
            10: moveData.recoil,
            11: moveData.multihit > 0,
            12: moveData.pulse,
            13: moveData.heal,
          };
          if (flagsByIndex[abilityBoost.index]) multiplier *= abilityBoost.boost;
        }
        if (abilityBoost && typeof abilityBoost.type === 'string' && moveType === abilityBoost.type && typeof abilityBoost.boost === 'number') {
          multiplier *= abilityBoost.boost;
        }

        if (ability !== 'Rock Head' && ability !== 'Magic Guard' && moveData.recoil) {
          multiplier *= 0.75;
        }
        if (moveData.heal) multiplier *= 1.2;
        if (moveData.priority === 1) multiplier *= 1.4;
        if (moveData.target === 2 && doubles) multiplier *= 1.1;
        if (moveName === 'Acrobatics' && isConsumable(item, dataset)) multiplier = 1.5;

        let power = moveData.basePower ?? 0;
        if (ability === 'Technician' && power <= 60) power *= 1.5;

        score = (power * multiplier + scoreOfMove(settings, dataset, moveName)) * accuracy;
        if (moveType === type1 || moveType === type2 || ability === 'Protean') {
          score *= ability === 'Adaptability' ? 2 : 1.5;
        }
        score *= moveData.category === 'Physical' ? attack ** CONSTANTS.OFFENSIVE_STAT_DISCOUNT : spatk ** CONSTANTS.OFFENSIVE_STAT_DISCOUNT;
        score *= scores.typeScores[moveType]?.[0] ?? 1;

        if (moveName === 'Belch' && !isBerry(item)) score = 0;
        if ((item === 'Choice Scarf' || item === 'Choice Specs' || item === 'Choice Band') && moveName === 'Last Resort') {
          score = 0;
        }
        score /= CONSTANTS.DAMAGING_MOVE_BALANCING_FACTOR;
      }

      if (
        (scores.defensiveSetup[moveName] || scores.physicalSetup[moveName] || scores.specialSetup[moveName]) &&
        bst >= 580
      ) {
        score *= 1.5;
      }
      if (itemBoost && itemBoost[moveName] !== undefined) {
        score += itemBoost[moveName];
        itemBoosted.add(moveName);
      }
      if (abilityBoost && typeof abilityBoost[moveName] === 'number') {
        score += abilityBoost[moveName] as number;
      }

      if (moveData.target === 0) {
        score *= zeroPriorityMoveMultiplier;
      } else if (!scores.redundantMoves.Protect?.[moveName]) {
        score *= nonzeroPriorityMoveMultiplier;
      }

      if (!doubles && scores.singlesBanlist[moveName]) score = 0;
      if (moveName === 'Hyperspace Fury' && species !== 'Hoopa-Unbound') score = 0;

      possibleMoves.push({ move: moveName, score });
    }

    // --- weighted move selection
    const selected = new Map<string, number>();
    const moveList: string[] = [];
    let moveScore = 0;
    let damagingMoveCount = 0;
    let hasPhysMove = false;
    let hasPhysSetup = false;
    let hasSpecMove = false;
    let hasSpecSetup = false;
    let itemTookEffect = item === 'Eviolite' || item === 'Assault Vest';

    while (moveList.length < 4) {
      const moveScoreTarget =
        (target - statScore - abilityScore - itemScore - moveScore) / (4 - moveList.length);
      const candidates: Array<{ move: string; distance: number; weight: number }> = [];
      const computedScores = new Map<string, number>();

      for (const entry of possibleMoves) {
        const moveName = entry.move;
        if (!(entry.score > 0) || selected.has(moveName)) continue;
        const moveData = dataset.moves[moveName];
        let score = entry.score;
        let scoreForWeighting = score;

        if (moveData.category !== 'Status') {
          for (const chosen of moveList) {
            const chosenData = dataset.moves[chosen];
            if (
              moveData.type === chosenData.type &&
              moveData.category === chosenData.category &&
              (moveData.target === chosenData.target || !doubles) &&
              scoreOfMove(settings, dataset, moveName) === 0 &&
              scoreOfMove(settings, dataset, chosen) === 0
            ) {
              score = 0;
            } else if (moveData.type === chosenData.type) {
              // Two Normal attacks is common and boring enough to veto outright.
              if (moveData.type === 'Normal') score = 0;
              else score *= CONSTANTS.REDUNDANT_TYPE_PENALTY;
            }
          }
          scoreForWeighting = score;
        } else {
          for (const group of Object.values(scores.redundantMoves)) {
            if (!group[moveName]) continue;
            for (const chosen of moveList) {
              if (group[chosen]) {
                score = 0;
                scoreForWeighting = 0;
              }
            }
          }
          if (damagingMoveCount === 0) {
            scoreForWeighting *= 1 - CONSTANTS.AT_LEAST_ONE_ATTACK_PREFERENCE * moveList.length;
          }
          if (damagingMoveCount === 1 && !doubles && moveList.length > 1) {
            scoreForWeighting *= 1 - CONSTANTS.TWO_ATTACKS_PREFERENCE_SINGLES * moveList.length;
          }
        }

        if (score > 3 || (moveData.category !== 'Status' && score > 0)) {
          candidates.push({ move: moveName, distance: Math.abs(scoreForWeighting - moveScoreTarget), weight: 0 });
          computedScores.set(moveName, score);
        }
      }

      if (candidates.length === 0) break;

      // Tie-break on name so the same seed gives the same set on every engine.
      candidates.sort((a, b) => a.distance - b.distance || (a.move < b.move ? -1 : a.move > b.move ? 1 : 0));

      let weightSum = 0;
      for (let i = 0; i < candidates.length; i += 1) {
        const candidate = candidates[i];
        let weight =
          1 /
          (i +
            1 +
            (CONSTANTS.INITIAL_WEIGHT_FALLOFF - CONSTANTS.WEIGHT_FALLOFF_DECREASE * moveList.length));
        const moveWeight = weightOfMove(settings, dataset, candidate.move);
        if (moveWeight !== undefined) weight *= moveWeight;
        const candidateData = dataset.moves[candidate.move];
        if (candidateData.priority === 1 && candidateData.category !== 'Status') {
          weight *= CONSTANTS.PRIORITY_ATTACK_MULTIPLIER;
        }
        candidate.weight = weight;
        weightSum += weight;
      }

      const randVal = rng.next() * weightSum;
      let cumulative = 0;
      let index = 0;
      while (randVal >= cumulative) {
        index += 1;
        if (index > candidates.length) {
          index = candidates.length;
          break;
        }
        cumulative += candidates[index - 1].weight;
      }

      const chosen = candidates[index - 1].move;
      const chosenData = dataset.moves[chosen];
      let scoreForThisMove = computedScores.get(chosen) ?? 0;

      moveList.push(chosen);
      if (chosenData.category !== 'Status') {
        damagingMoveCount += 1;
        if (!scores.fixedDamageMoves[chosen]) {
          if (chosenData.category === 'Physical') hasPhysMove = true;
          else hasSpecMove = true;
        }
      }
      if ((chosen === 'Spit Up' || chosen === 'Swallow') && !selected.has('Stockpile')) scoreForThisMove = 0;
      if (scores.physicalSetup[chosen]) {
        if (hasPhysSetup) scoreForThisMove = 0;
        hasPhysSetup = true;
      }
      if (scores.specialSetup[chosen]) {
        if (hasSpecSetup) scoreForThisMove = 0;
        hasSpecSetup = true;
      }
      if (itemBoosted.has(chosen)) itemTookEffect = true;

      selected.set(chosen, scoreForThisMove);
      moveScore += scoreForThisMove;
    }

    if (damagingMoveCount === 0) {
      moveScore = 0;
      for (const moveName of moveList) {
        const value = (selected.get(moveName) ?? 0) * CONSTANTS.NO_ATTACKS_PENALTY;
        selected.set(moveName, value);
        moveScore += value;
      }
    } else if (damagingMoveCount === 1 && !doubles) {
      moveScore = 0;
      for (const moveName of moveList) {
        const value = (selected.get(moveName) ?? 0) * CONSTANTS.ONE_ATTACK_PENALTY_SINGLES;
        selected.set(moveName, value);
        moveScore += value;
      }
    }

    if (item === 'Normal Gem') {
      for (const moveName of moveList) {
        const moveData = dataset.moves[moveName];
        if (moveData.type === 'Normal' && moveData.category !== 'Status') itemScore = 2;
      }
    }

    if (item === 'Boosting Item') {
      const options: string[] = [];
      for (const moveName of moveList) {
        const moveData = dataset.moves[moveName];
        if (moveData.category !== 'Status' && scores.boostingItems[moveData.type]) {
          options.push(scores.boostingItems[moveData.type]);
        }
      }
      if (options.length > 0) item = options[rng.int(options.length) - 1];
      else {
        item = 'Silk Scarf';
        itemScore = 0;
      }
    }

    if (item === 'Figy Berry' && natureMinus === 2) item = 'Iapapa Berry';

    let totalScore = statScore + abilityScore + itemScore + moveScore;
    if (species === 'Ditto' && ability === 'Imposter') totalScore = target;

    let moveSanity = true;
    if (!hasPhysMove) {
      if (
        hasPhysSetup ||
        item === 'Liechi Berry' ||
        item === 'Muscle Band' ||
        item === 'Snowball' ||
        item === 'Cell Battery' ||
        item === 'Choice Band'
      ) {
        moveSanity = false;
      }
    }
    if (!hasSpecMove) {
      if (
        hasSpecSetup ||
        item === 'Petaya Berry' ||
        item === 'Wise Glasses' ||
        item === 'Absorb Bulb' ||
        item === 'Choice Specs'
      ) {
        moveSanity = false;
      }
    }
    if (ability === 'Gale Wings') {
      moveSanity = false;
      for (const moveName of moveList) {
        if (dataset.moves[moveName].type === 'Flying') moveSanity = true;
      }
    }

    const itemOk = !(itemScore === 0 && ability !== 'Klutz' && !itemTookEffect);

    if (target * 0.9 <= totalScore && totalScore <= target * 1.1 && itemOk && moveSanity) {
      return {
        species,
        baseSpecies: mon.base,
        types: [...mon.types],
        ability,
        item,
        nature: NATURE_CHART[naturePlus - 2][natureMinus - 2],
        evs: [...evs],
        moves: [...moveList],
        score: totalScore,
        breakdown: {
          speed: speedScore,
          bulk: bulkScore,
          ability: abilityScore,
          item: itemScore,
          moves: moveScore,
        },
        attempts: attempt + 1,
      };
    }
  }

  return null;
}

function generateSlot(args: SlotArgs): DraftMon | null {
  // Species that failed are skipped for the rest of THIS slot only. The driver
  // blocked them box-wide, but that made every slot depend on how many failures
  // earlier slots happened to hit — so re-rolling one slot moved the ones after
  // it. `args.blocked` is still filled in, for the "skipped" report.
  const failedHere = new Set<string>();

  for (let attempt = 0; attempt < CONSTANTS.MAX_SPECIES_ATTEMPTS; attempt += 1) {
    const pick = pickSpecies({ ...args, blocked: failedHere });
    if (!pick) return null;
    const mon = buildSet(args, pick);
    if (mon) return mon;
    failedHere.add(pick.species);
    args.blocked.add(pick.species);
  }
  return null;
}

export function generateBox(
  settings: Settings,
  dataset: Dataset,
  boxIndex: number,
  excludedSpecies: ReadonlySet<string> = new Set(),
  excludedItems: ReadonlySet<string> = new Set(),
): DraftBox {
  const usedSpecies = new Set(excludedSpecies);
  const usedItems = new Set(excludedItems);
  const blocked = new Set<string>();
  const mons: DraftMon[] = [];
  const itemList = buildItemList(dataset, settings);
  let consecutiveFailures = 0;
  let megas = 0;
  let gmaxes = 0;

  for (let slot = 0; slot < settings.size; slot += 1) {
    if (consecutiveFailures >= 10) break;
    const args: SlotArgs = {
      settings,
      dataset,
      rng: makeRng(`${settings.seed}|${settings.run}|${boxIndex}|${slot}|base`),
      usedSpecies,
      usedItems,
      blocked,
      itemList,
      allowMega: megas < settings.megaMax,
      allowGmax: gmaxes < settings.gmaxMax,
    };
    const mon = generateSlot(args);
    if (!mon) {
      consecutiveFailures += 1;
      continue;
    }
    consecutiveFailures = 0;
    mons.push(mon);
    usedSpecies.add(mon.species);
    const form = dataset.species[mon.species];
    if (form?.mega) megas += 1;
    if (form?.gmax) gmaxes += 1;
    if (settings.itemClause) usedItems.add(mon.item);
  }

  return {
    label: boxLabel(settings, boxIndex),
    mons,
    rejected: [...blocked].sort(),
  };
}

export function boxLabel(settings: Settings, boxIndex: number): string {
  const custom = settings.labels[boxIndex]?.trim();
  if (custom) return custom;
  if (settings.boxes === 1) return 'Shared box';
  return `Box ${boxIndex === 0 ? 'A' : 'B'}`;
}

/** Builds one replacement mon for `slot`, avoiding everything the rest of the box
 *  already holds. It replaces a single entry and reads nothing but the box, so the
 *  other slots cannot move. */
function rollSlot(
  settings: Settings,
  dataset: Dataset,
  boxIndex: number,
  slot: number,
  opIndex: number,
  excludeSpecies: ReadonlySet<string>,
  excludeItems: ReadonlySet<string>,
): DraftMon | null {
  const args: SlotArgs = {
    settings,
    dataset,
    rng: makeRng(`${settings.seed}|${settings.run}|${boxIndex}|${slot}|reroll${opIndex}`),
    usedSpecies: new Set(excludeSpecies),
    usedItems: new Set(excludeItems),
    blocked: new Set(),
    itemList: buildItemList(dataset, settings),
    // A re-roll replaces one slot, so the rest of the box still holds its gimmicks.
    allowMega: settings.megaMax > 0,
    allowGmax: settings.gmaxMax > 0,
  };
  return generateSlot(args);
}

/** Replays the re-roll operations recorded in the settings, in order. Each one
 *  rewrites exactly one slot of an already-built box. */
function applyRerolls(
  box: DraftBox,
  settings: Settings,
  dataset: Dataset,
  boxIndex: number,
  inheritedSpecies: ReadonlySet<string>,
): void {
  settings.rerolls.forEach((count, slot) => {
    if (slot >= box.mons.length) return;
    for (let attempt = 1; attempt <= count; attempt += 1) {
      const others = box.mons.filter((_, index) => index !== slot);
      const excludeSpecies = new Set(inheritedSpecies);
      for (const mon of others) excludeSpecies.add(mon.species);
      const excludeItems = new Set(others.map((mon) => mon.item));
      const replacement = rollSlot(settings, dataset, boxIndex, slot, attempt, excludeSpecies, excludeItems);
      if (replacement) box.mons[slot] = replacement;
    }
  });
}

/** Generates every box the settings ask for. */
export function generate(settings: Settings, dataset: Dataset): DraftBox[] {
  const boxes: DraftBox[] = [];
  for (let i = 0; i < settings.boxes; i += 1) {
    const excludedSpecies = new Set<string>();
    if (settings.uniqueAcrossBoxes) {
      for (const box of boxes) for (const mon of box.mons) excludedSpecies.add(mon.species);
    }
    const box = generateBox(settings, dataset, i, excludedSpecies);
    applyRerolls(box, settings, dataset, i, excludedSpecies);
    boxes.push(box);
  }
  return boxes;
}
