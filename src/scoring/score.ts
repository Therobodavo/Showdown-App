// Scores a set that has already been decided.
//
// The generator scores moves *while* choosing them, so the arithmetic is spread
// through the selection loop in engine.ts. This is the same arithmetic applied
// after the fact: for a fixed species, nature, EVs, ability, item and move list it
// reproduces the numbers the generator would have shown. It exists so a pasted
// team can be scored without being regenerated, and so a share link does not have
// to carry numbers the recipient can work out.
//
// The one thing it cannot know is what the generator drew *before* substituting
// an item (a "Boosting Item" becomes a type booster, a Figy Berry becomes Iapapa).
// Those are handled explicitly below, and a test asserts that scoring every
// generated set reproduces the stored score exactly.
import { CONSTANTS } from './constants.ts';
import { numResistances, numWeaknesses } from './typechart.ts';
import {
  NATURE_CHART,
  bstOf,
  calculateStat,
  isBerry,
  isConsumable,
  scoreOfAbility,
  scoreOfMove,
} from './engine.ts';
import type { Dataset, DraftMon, ScoreBreakdown, Settings } from '../data/types.ts';

/** Nature name -> the per-stat multipliers in HP/Atk/Def/SpA/SpD/Spe order. */
function natureMods(nature: string): number[] {
  const mods = [1, 1, 1, 1, 1, 1];
  for (let row = 0; row < NATURE_CHART.length; row += 1) {
    const column = NATURE_CHART[row].indexOf(nature);
    if (column === -1) continue;
    // Row 0 is the +Atk nature and stat index 1 (HP is never affected), so the
    // stat is the row index plus one.
    if (row !== column) {
      mods[row + 1] = 1.1;
      mods[column + 1] = 0.9;
    }
    return mods;
  }
  return mods;
}

export interface ScoredSet {
  score: number;
  breakdown: ScoreBreakdown;
}

export function scoreSet(dataset: Dataset, settings: Settings, mon: DraftMon): ScoredSet {
  const data = dataset.species[mon.species];
  const { scores } = dataset;
  const chart = scores.typeChart;
  const doubles = settings.doubles;
  const target = settings.target;

  const type1 = data.types[0];
  const type2 = data.types[1] ?? '';
  const bst = bstOf(data);
  const weaknesses = numWeaknesses(chart, type1, type2);
  const resistances = numResistances(chart, type1, type2);

  const ability = mon.ability;
  const item = mon.item;
  const evs = mon.evs;
  const natureMod = natureMods(mon.nature);

  const abilityScore = scoreOfAbility(settings, dataset, ability) * CONSTANTS.ABILITY_MODIFIER;
  const abilityBoost = scores.abilityBoosts[ability];

  let attack = calculateStat(data.baseStats.atk, evs[1], 31, natureMod[1], false);
  let spatk = calculateStat(data.baseStats.spa, evs[3], 31, natureMod[3], false);

  const speedScore = ((data.baseStats.spe + evs[5] / 8) * natureMod[5]) / 15;
  const bulkMultiplier =
    (ability === 'Fur Coat' ? 2 : 1) * (item === 'Assault Vest' ? 1.5 : 1) * (item === 'Eviolite' ? 2.25 : 1);
  let bulkScore =
    ((data.baseStats.hp + evs[0] / 8) *
      Math.sqrt(
        (data.baseStats.def + evs[2] / 8) *
          natureMod[2] *
          (data.baseStats.spd + evs[4] / 8) *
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

  // --- item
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

    // Two items are drawn *before* substitution: a "Boosting Item" becomes the
    // type booster for the set's attacks, and a Figy Berry becomes Iapapa for a
    // nature that dislikes it. The generator scored the placeholder, so the
    // stored score reflects that; match it or every such set reads 2 points low.
    const boosters = new Set(Object.values(scores.boostingItems ?? {}));
    if (item === 'Iapapa Berry') itemScore = scores.itemScores['Figy Berry'] ?? scores.itemScores[item] ?? 0;
    else if (boosters.has(item)) itemScore = scores.itemScores['Boosting Item'] ?? scores.itemScores[item] ?? 0;
    else itemScore = scores.itemScores[item] ?? 0;

    if (item === 'Black Sludge' && (type1 === 'Poison' || type2 === 'Poison')) itemScore = 6;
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
    if (redundancies && (redundancies[type1] || redundancies[type2])) itemScore = 0;

    itemBoost = scores.itemBoosts[item];
  }

  // --- each chosen move scored on its own, exactly as the generator scores it
  const baseScores = new Map<string, number>();
  for (const moveName of mon.moves) {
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

      if (ability !== 'Rock Head' && ability !== 'Magic Guard' && moveData.recoil) multiplier *= 0.75;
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
    if (moveName === 'Hyperspace Fury' && mon.species !== 'Hoopa-Unbound') score = 0;

    baseScores.set(moveName, score);
  }

  // --- replay the penalties the selection loop applies against earlier picks
  const moveList: string[] = [];
  let moveScore = 0;
  let damagingMoveCount = 0;
  let hasPhysSetup = false;
  let hasSpecSetup = false;

  for (const moveName of mon.moves) {
    const moveData = dataset.moves[moveName];
    if (!moveData || !baseScores.has(moveName)) continue;
    let score = baseScores.get(moveName) ?? 0;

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
          score = moveData.type === 'Normal' ? 0 : score * CONSTANTS.REDUNDANT_TYPE_PENALTY;
        }
      }
    } else {
      for (const group of Object.values(scores.redundantMoves)) {
        if (!group[moveName]) continue;
        for (const chosen of moveList) if (group[chosen]) score = 0;
      }
    }

    moveList.push(moveName);
    if (moveData.category !== 'Status') {
      damagingMoveCount += 1;
      if (!scores.fixedDamageMoves[moveName]) {
        // Only the setup-duplication rule below depends on these flags.
      }
    }
    if ((moveName === 'Spit Up' || moveName === 'Swallow') && !moveList.includes('Stockpile')) score = 0;
    if (scores.physicalSetup[moveName]) {
      if (hasPhysSetup) score = 0;
      hasPhysSetup = true;
    }
    if (scores.specialSetup[moveName]) {
      if (hasSpecSetup) score = 0;
      hasSpecSetup = true;
    }
    if (itemBoosted.has(moveName)) {
      // The generator marks the item as having taken effect; only the item
      // validation uses it, not the numbers.
    }

    moveScore += score;
  }

  if (damagingMoveCount === 0) moveScore *= CONSTANTS.NO_ATTACKS_PENALTY;
  else if (damagingMoveCount === 1 && !doubles) moveScore *= CONSTANTS.ONE_ATTACK_PENALTY_SINGLES;

  if (item === 'Normal Gem') {
    for (const moveName of mon.moves) {
      const moveData = dataset.moves[moveName];
      if (moveData?.type === 'Normal' && moveData.category !== 'Status') itemScore = 2;
    }
  }

  let totalScore = statScore + abilityScore + itemScore + moveScore;
  if (mon.species === 'Ditto' && ability === 'Imposter') totalScore = target;

  return {
    score: totalScore,
    breakdown: { speed: speedScore, bulk: bulkScore, ability: abilityScore, item: itemScore, moves: moveScore },
  };
}
