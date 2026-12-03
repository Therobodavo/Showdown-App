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
import { formatGeneration } from './format.ts';
import { numResistances, numWeaknesses } from './typechart.ts';
import { makeRng, randomSeed, type Rng } from '../rng.ts';
import type {
  Dataset,
  DraftBox,
  DraftMon,
  GimmickRange,
  LegendaryClass,
  Settings,
  SlotPlan,
  SpeciesData,
} from '../data/types.ts';

export const NATURE_CHART: readonly (readonly string[])[] = [
  ['Hardy', 'Lonely', 'Adamant', 'Naughty', 'Brave'],
  ['Bold', 'Docile', 'Impish', 'Lax', 'Relaxed'],
  ['Modest', 'Mild', 'Bashful', 'Rash', 'Quiet'],
  ['Calm', 'Gentle', 'Careful', 'Quirky', 'Sassy'],
  ['Timid', 'Hasty', 'Jolly', 'Naive', 'Serious'],
];

/** What the ladder forbids. Kept as plain predicates rather than the format's own
 *  types so the engine never pulls Showdown's dex into the main bundle: the
 *  caller builds one of these from the rule table (see `legal.ts`). */
export interface LegalityFilter {
  species(mon: SpeciesData, species: string): boolean;
  item(item: string): boolean;
  ability(ability: string): boolean;
  move(move: string): boolean;
  /** False for a ladder that bans unreleased Hidden Abilities (`-unreleased`). */
  hiddenAbilities: boolean;
}

interface SlotArgs {
  settings: Settings;
  dataset: Dataset;
  rng: Rng;
  usedSpecies: Set<string>;
  usedItems: Set<string>;
  blocked: Set<string>;
  itemList: string[];
  /** Every generic Z-Crystal, with the type of move it powers. */
  crystalList: Array<{ name: string; type: string }>;
  /** What this slot is meant to carry. */
  plan: SlotPlan;
  /** The species the ladder allows, filtered once per box. */
  pool: Array<[string, SpeciesData]>;
  /** What the ladder forbids, when generating for one. */
  filter?: LegalityFilter;
}

interface SpeciesPick {
  species: string;
  ability?: string;
}

export function calculateStat(base: number, ev: number, iv: number, nature: number, isHp: boolean): number {
  return Math.floor((base + iv / 2 + ev / 8 + (isHp ? 60 : 5)) * nature);
}

export function isBerry(item: string): boolean {
  return item.slice(-5) === 'Berry';
}

export function isConsumable(item: string, dataset: Dataset): boolean {
  return isBerry(item) || Boolean(dataset.scores.nonBerryConsumables[item]);
}

export function bstOf(mon: SpeciesData): number {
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
  const formatGen = formatGeneration(settings);
  const usable = (item: string): boolean => {
    const meta = dataset.items?.[item];
    if (!meta) return true;
    // The challenge names one generation, so an item that generation can't obtain
    // would be rejected by it. Not optional: box and challenge have to match.
    // `gens` covers items released later than the generation they were added in.
    if (meta.gens ? !meta.gens.includes(formatGen) : meta.gen > formatGen) return false;
    // Gimmick items need their form/move pairing, which doesn't exist yet.
    // Mega stones, Z-Crystals and form items (plates, memories) only ever arrive on
    // the mon that needs them, so they never come out of the shuffle.
    if (meta.tags?.some((tag) => tag === 'mega' || tag === 'z' || tag === 'form')) return false;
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
  // Gen 1 has no held items at all, so its pool has an empty item list. Return a
  // bare set rather than drawing off the end and failing every attempt.
  if (itemList.length === 0) return '';
  // One draw, then walk forward to the first item that is allowed. Re-drawing
  // would consume a variable number of random numbers, and any change in that
  // count would shift every later slot's stream.
  const start = rng.int(itemList.length) - 1;
  for (let step = 0; step < itemList.length; step += 1) {
    const item = itemList[(start + step) % itemList.length];
    if (item === 'Eviolite' && !mon.hasEvos) continue;
    if (args.filter && !args.filter.item(item)) continue;
    if (settings.itemClause && usedItems.has(item)) continue;
    return item;
  }
  return itemList[start];
}

/** A Z-Crystal is only worth anything if the mon can power it, so prefer a type it
 *  already attacks with. One draw, like every other choice. */
function drawCrystal(args: SlotArgs, mon: SpeciesData): { name: string; type: string } | null {
  if (args.crystalList.length === 0) return null;
  const stab = args.crystalList.filter((crystal) => mon.types.includes(crystal.type));
  const options = stab.length > 0 ? stab : args.crystalList;
  return options[args.rng.int(options.length) - 1] ?? null;
}

/** Assigns each slot the gimmicks it must carry. Minimums are placed first (they
 *  are guarantees), then remaining slots are filled up to each maximum, with the
 *  total cap enforced throughout. */
function planGimmicks(
  settings: Settings,
  rng: Rng,
  available: {
    mega: boolean;
    z: boolean;
    gmax: boolean;
    tera: boolean;
    restricted: boolean;
    subLegendary: boolean;
    ultraBeast: boolean;
    mythical: boolean;
  },
): SlotPlan[] {
  const { mega, z, gmax, tera, total } = settings.gimmicks;
  const { legendary } = settings;

  // A range means "between min and max", so the count is drawn rather than filled
  // to the top — otherwise every box would carry the maximum of every gimmick.
  const roll = (range: GimmickRange): number => {
    const low = Math.min(range.min, range.max);
    return range.max <= low ? range.max : low + (rng.int(range.max - low + 1) - 1);
  };

  const entries: SlotPlan[] = [];
  const forms: Array<['mega' | 'z' | 'gmax', GimmickRange, boolean]> = [
    ['mega', mega, available.mega],
    ['z', z, available.z],
    ['gmax', gmax, available.gmax],
  ];
  for (const [tag, range, hasPool] of forms) {
    if (!hasPool) continue;
    for (let i = 0; i < roll(range); i += 1) entries.push({ form: tag, tera: false });
  }

  // Legendary classes are their own budget: a box can ask for one restricted
  // legend and two mythicals whatever it does with gimmicks.
  const legendEntries: LegendaryClass[] = [];
  const legendRanges: Array<[LegendaryClass, GimmickRange]> = [
    ['restricted', legendary.restricted],
    ['subLegendary', legendary.subLegendary],
    ['ultraBeast', legendary.ultraBeast],
    ['mythical', legendary.mythical],
  ];
  for (const [cls, range] of legendRanges) {
    if (!available[cls]) continue;
    for (let i = 0; i < roll(range); i += 1) legendEntries.push(cls);
  }
  if (available.tera) {
    for (let i = 0; i < roll(tera); i += 1) entries.push({ tera: true });
  }

  // Totals cap everything, and the minimum is topped up with whatever can exist.
  const cap = Math.min(total.max, settings.size);
  while (entries.length > cap) entries.pop();
  while (entries.length < Math.min(total.min, cap)) {
    if (available.tera) entries.push({ tera: true });
    else if (available.mega) entries.push({ form: 'mega', tera: false });
    else break;
  }

  const plans: SlotPlan[] = Array.from({ length: settings.size }, () => ({ tera: false }));
  const order = plans.map((_, index) => index);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = rng.int(i + 1) - 1;
    [order[i], order[j]] = [order[j], order[i]];
  }
  entries.forEach((entry, index) => {
    const slot = plans[order[index % order.length]];
    if (entry.form) slot.form = entry.form;
    else slot.tera = true;
  });

  // Legend slots prefer one without a gimmick form; stacking them would need a
  // species that satisfies both (a Mega Mewtwo and nothing else).
  for (const cls of legendEntries) {
    const slot = plans.find((plan) => !plan.form && !plan.legend) ?? plans.find((plan) => !plan.legend);
    if (!slot) break;
    slot.legend = cls;
  }

  return plans;
}

function pickTera(rng: Rng, mon: SpeciesData): string {
  return mon.types[rng.int(mon.types.length) - 1] ?? mon.types[0];
}

/** Every generic Z-Crystal, keyed by the type of move it powers. Z-Moves exist in
 *  Gen 7 only, so any other pool has no crystals to plan with. */
function buildCrystalList(dataset: Dataset, formatGen: number): Array<{ name: string; type: string }> {
  const list: Array<{ name: string; type: string }> = [];
  if (formatGen !== 7) return list;
  for (const [name, meta] of Object.entries(dataset.items ?? {})) {
    if (meta.gen <= formatGen && meta.tags?.includes('z') && meta.zType) list.push({ name, type: meta.zType });
  }
  list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return list;
}

function pickSpecies(args: SlotArgs): SpeciesPick | null {
  const { settings, dataset, rng, usedSpecies, blocked } = args;

  // Like the driver: draw from the whole pool and re-draw when the species is
  // already taken, rather than filtering the pool first. The distribution is
  // identical, but one taken species shifts no indices, so re-rolling one slot
  // cannot ripple into the rest of the box.
  const pool: SpeciesPick[] = [];
  for (const [species, mon] of args.pool) {
    if (settings.fullyEvolvedOnly && mon.hasEvos) continue;
    // Legendaries are planned per slot like gimmicks, so a minimum is a guarantee
    // and an unplanned slot never picks one by accident.
    const legend = args.plan.legend;
    if (legend === 'restricted') {
      if (!mon.restricted) continue;
    } else if (legend === 'subLegendary') {
      if (!mon.subLegendary) continue;
    } else if (legend === 'ultraBeast') {
      if (!mon.ultraBeast) continue;
    } else if (legend === 'mythical') {
      if (!mon.mythical) continue;
    } else if (mon.restricted || mon.subLegendary || mon.ultraBeast || mon.mythical) {
      continue;
    }
    // The slot's plan decides which kinds of mon can land here at all, so a
    // minimum is met by construction rather than by luck.
    const form = args.plan.form;
    if (form === 'mega') {
      if (!mon.mega) continue;
    } else if (form === 'gmax') {
      if (!mon.gmax) continue;
    } else if (mon.mega || mon.gmax) {
      continue;
    }
    // The cap keeps the pool from being all legendaries; a Mega is supposed to be
    // over it, and its own gimmick allowance controls how many appear.
    if (!mon.mega && !mon.gmax && bstOf(mon) > 600 && species !== 'Regigigas' && species !== 'Slaking') continue;
    pool.push({ species });
  }

  const available = pool.reduce(
    (count, entry) =>
      usedSpecies.has(familyOf(dataset, entry.species)) || blocked.has(entry.species) ? count : count + 1,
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
    // Two formes of one species are the same pick for a draft box: a box holding
    // Silvally must not also hold Silvally-Bug.
    if (usedSpecies.has(familyOf(dataset, pick.species)) || blocked.has(pick.species)) continue;
    return pick;
  }
  return null;
}

/** What holding `item` is worth to this mon. Kept in one place so a set that has
 *  already been decided scores the same as one mid-draw. */
export function itemScoreOf(dataset: Dataset, ability: string, item: string, type1: string, type2: string): number {
  const { scores } = dataset;
  if (ability === 'Klutz') return 0;

  let itemScore = scores.itemScores[item] ?? 0;
  if (item === 'Black Sludge' && (type1 === 'Poison' || type2 === 'Poison')) itemScore = 6;

  const abilityBoost = scores.abilityBoosts[ability];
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
  return itemScore;
}

export function scoreOfMove(settings: Settings, dataset: Dataset, move: string): number {
  const { scores } = dataset;
  if (!settings.doubles) {
    const rescored = scores.singlesRescored.moves[move];
    if (rescored !== undefined) return rescored;
  }
  return scores.moveScores[move] ?? 0;
}

export function scoreOfAbility(settings: Settings, dataset: Dataset, ability: string): number {
  const { scores } = dataset;
  if (!settings.doubles) {
    const rescored = scores.singlesRescored.abilities[ability];
    if (rescored !== undefined) return rescored;
  }
  return scores.abilityScores[ability] ?? 0;
}

/** Moves that do nothing unless the matching gimmick is switched on. Tera Blast
 *  is a Normal-type placeholder that only becomes a real attack by Terastallising,
 *  so with Tera off it is a wasted slot and has to score nothing — otherwise the
 *  learnset hands it out on merit of its 80 base power. */
export function gimmickAllowsMove(settings: Settings, move: string): boolean {
  if (move === 'Tera Blast') return settings.gimmicks.tera.max > 0 && formatGeneration(settings) >= 9;
  return true;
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
    // --- Tera type (one of its own types, so it is always a legal choice)
    const tera = args.plan.tera ? pickTera(rng, mon) : undefined;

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
      // A ladder can ban an ability outright (Shadow Tag, Commander, Sand Veil) or
      // ban unreleased Hidden Abilities. Gen 1-2 have no abilities at all, which is
      // not a failure; a species whose every ability is banned is.
      const known = mon.abilities.filter((a) => a !== '');
      const options = mon.abilities.filter(
        (option, index) =>
          option !== '' &&
          (!args.filter || (args.filter.ability(option) && !(index === 2 && !args.filter.hiddenAbilities))),
      );
      if (known.length > 0 && options.length === 0) continue;
      ability = options.length > 0 ? (options[rng.int(options.length) - 1] ?? '') : '';
    }
    const abilityScore = scoreOfAbility(settings, dataset, ability) * CONSTANTS.ABILITY_MODIFIER;
    const abilityBoost = scores.abilityBoosts[ability];

    // --- item
    // A Mega brings its stone; a Z slot gets a crystal it can actually power;
    // everything else draws from the normal pool. Stones and crystals are never
    // drawn at random.
    let item: string;
    let crystal: { name: string; type: string } | null = null;
    if (mon.stone ?? mon.item) {
      // A Mega brings its stone; an item-form (Silvally's memory, Arceus' plate)
      // brings the item its type depends on.
      item = (mon.stone ?? mon.item)!;
    } else if (args.plan.form === 'z') {
      crystal = drawCrystal(args, mon);
      if (!crystal) continue;
      item = crystal.name;
    } else {
      item = drawItem(args, mon);
    }

    const drawnItem = item;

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
      // Banned moves are dropped before scoring, not scored to zero: a ladder that
      // forbids Swagger should not let it eat a slot and skew the rest of the set.
      if (args.filter && !args.filter.move(moveName)) continue;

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
      if (!gimmickAllowsMove(settings, moveName)) score = 0;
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
      let candidates: Array<{ move: string; distance: number; weight: number }> = [];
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

      // A Z-Crystal is dead weight unless a move of its type is in the set, so until
      // one is chosen every pick is restricted to that type.
      if (crystal) {
        const powered = moveList.some((chosen) => {
          const data = dataset.moves[chosen];
          return data && data.category !== 'Status' && data.type === crystal.type;
        });
        if (!powered) {
          candidates = candidates.filter((entry) => {
            const data = dataset.moves[entry.move];
            return data && data.category !== 'Status' && data.type === crystal.type;
          });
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

    // The item can be swapped after it was scored (a "Boosting Item" becomes a
    // type booster, a Figy Berry becomes Iapapa). Score what the mon ends up
    // holding, so the number and the item can never disagree — and so a saved or
    // pasted set can be scored again without knowing what was drawn first.
    if (item !== drawnItem) itemScore = itemScoreOf(dataset, ability, item, type1, type2);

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

    // Ditto/Imposter is forced to Transform and skips the score check, so a crystal
    // can survive to here unpowered; reject it explicitly.
    if (
      crystal &&
      !moveList.some((chosen) => {
        const data = dataset.moves[chosen];
        return data && data.category !== 'Status' && data.type === crystal.type;
      })
    ) {
      continue;
    }

    // A bare set is only a failure when an item was on offer; Gen 1 hands out none.
    const itemOk = item === '' || !(itemScore === 0 && ability !== 'Klutz' && !itemTookEffect);

    // With the score off the band is not applied, but a set still has to be a
    // complete, sane one: four moves (a one-move set is not a moveset), a usable
    // item, and no setup move it cannot use. The target keeps guiding move choice.
    const inBand = settings.skipScore || (target * 0.9 <= totalScore && totalScore <= target * 1.1);
    const complete = !settings.skipScore || moveList.length === 4;
    if (inBand && complete && itemOk && moveSanity) {
      return {
        species,
        baseSpecies: mon.base,
        tera,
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

/** Why a slot could not be filled. A box with a hole in it isn't a draft box, so
 *  generation is abandoned and this is what the player sees instead. */
function failureReason(
  settings: Settings,
  plan: SlotPlan[],
  allSpecies: SpeciesData[],
  blocked: ReadonlySet<string>,
  built: number,
): string {
  const wanted = (test: (slot: SlotPlan) => boolean): number => plan.filter(test).length;
  const shortfalls: string[] = [];
  const short = (asked: number, have: number, one: string, many: string): void => {
    if (asked > have) {
      shortfalls.push(
        `${asked} slot${asked === 1 ? '' : 's'} asked for ${asked === 1 ? one : many} but the pool has ${have}`,
      );
    }
  };
  short(
    wanted((slot) => slot.legend === 'restricted'),
    allSpecies.filter((mon) => mon.restricted).length,
    'a restricted legend',
    'restricted legends',
  );
  short(
    wanted((slot) => slot.legend === 'subLegendary'),
    allSpecies.filter((mon) => mon.subLegendary).length,
    'a sub-legendary',
    'sub-legendaries',
  );
  short(
    wanted((slot) => slot.legend === 'ultraBeast'),
    allSpecies.filter((mon) => mon.ultraBeast).length,
    'an Ultra Beast',
    'Ultra Beasts',
  );
  short(
    wanted((slot) => slot.legend === 'mythical'),
    allSpecies.filter((mon) => mon.mythical).length,
    'a mythical',
    'mythicals',
  );
  short(wanted((slot) => slot.form === 'mega'), allSpecies.filter((mon) => mon.mega).length, 'a Mega', 'Megas');
  short(
    wanted((slot) => slot.form === 'gmax'),
    allSpecies.filter((mon) => mon.gmax).length,
    'a Gmax form',
    'Gmax forms',
  );

  const missed = settings.skipScore
    ? 'a complete set could not be built'
    : `no set reached ${settings.target} ±10%`;
  const skipped = [...blocked].slice(0, 8).join(', ');
  const parts = [
    `only ${built} of ${settings.size} slots could be filled`,
    ...shortfalls,
    blocked.size > 0
      ? `${blocked.size} species were tried and skipped because ${missed}${
          skipped ? ` (${skipped}${blocked.size > 8 ? ', …' : ''})` : ''
        }`
      : `the pool ran out of species after ${built} slot${built === 1 ? '' : 's'}, since a box never repeats a species`,
  ];
  return `${parts.join('; ')}.`;
}

export function generateBox(
  settings: Settings,
  dataset: Dataset,
  boxIndex: number,
  excludedSpecies: ReadonlySet<string> = new Set(),
  excludedItems: ReadonlySet<string> = new Set(),
  seed: string = randomSeed(),
  filter?: LegalityFilter,
): DraftBox {
  const usedSpecies = new Set(excludedSpecies);
  const usedItems = new Set(excludedItems);
  const blocked = new Set<string>();
  const mons: DraftMon[] = [];
  const itemList = buildItemList(dataset, settings);
  const formatGen = formatGeneration(settings);
  const crystalList = buildCrystalList(dataset, formatGen);
  // A plan can only ask for what the pool can supply: a Gen 6 box has no Gmax
  // formes, so those slots would burn attempts and shrink the box. The ladder's
  // bans are applied here too, so a VGC box never plans a mythical it can't have.
  const pool = Object.entries(dataset.species).filter(([name, mon]) => !filter || filter.species(mon, name));
  const allSpecies = pool.map(([, mon]) => mon);
  const available = {
    mega: allSpecies.some((mon) => mon.mega),
    gmax: allSpecies.some((mon) => mon.gmax),
    z: crystalList.length > 0,
    // Terastallising is a Gen 9 mechanic; an older format has no use for it.
    tera: formatGen >= 9,
    restricted: allSpecies.some((mon) => mon.restricted),
    subLegendary: allSpecies.some((mon) => mon.subLegendary),
    ultraBeast: allSpecies.some((mon) => mon.ultraBeast),
    mythical: allSpecies.some((mon) => mon.mythical),
  };
  const plan = planGimmicks(
    settings,
    makeRng(`${seed}|${boxIndex}|plan`),
    available,
  );
  for (let slot = 0; slot < settings.size; slot += 1) {
    const args: SlotArgs = {
      settings,
      dataset,
      rng: makeRng(`${seed}|${boxIndex}|${slot}|base`),
      usedSpecies,
      usedItems,
      blocked,
      itemList,
      crystalList,
      plan: plan[slot] ?? { tera: false },
      pool,
      filter,
    };
    // If what the slot was planned to carry can't be built (no Gmax formes in this
    // generation, every mythical already taken), fall back to a plain slot rather
    // than leaving a hole in the box.
    const planned = Boolean(args.plan.form || args.plan.tera || args.plan.legend);
    const mon = generateSlot(args) ?? (planned ? generateSlot({ ...args, plan: { tera: false } }) : null);
    if (!mon) {
      // A box with a hole in it is not a draft box: abandon it and say what ran
      // out, instead of handing back something that can't field a team.
      return {
        label: boxLabel(settings, boxIndex),
        mons: [],
        plan,
        rejected: [...blocked].sort(),
        failure: {
          reason: failureReason(settings, plan, allSpecies, blocked, mons.length),
          requested: settings.size,
          built: mons.length,
        },
      };
    }
    mons.push(mon);
    usedSpecies.add(familyOf(dataset, mon.species));
    if (settings.itemClause && mon.item) usedItems.add(mon.item);
  }

  return {
    label: boxLabel(settings, boxIndex),
    mons,
    plan,
    rejected: [...blocked].sort(),
  };
}

/** The identity uniqueness uses: every forme of a species shares its family. */
function familyOf(dataset: Dataset, species: string): string {
  return dataset.species[species]?.family ?? species;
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
  attempt: number,
  excludeSpecies: ReadonlySet<string>,
  excludeItems: ReadonlySet<string>,
  plan: SlotPlan = { tera: false },
  seed: string = randomSeed(),
  filter?: LegalityFilter,
): DraftMon | null {
  const args: SlotArgs = {
    settings,
    dataset,
    rng: makeRng(`${seed}|${boxIndex}|${slot}|reroll${attempt}`),
    usedSpecies: new Set(excludeSpecies),
    usedItems: new Set(excludeItems),
    blocked: new Set(),
    itemList: buildItemList(dataset, settings),
    crystalList: buildCrystalList(dataset, formatGeneration(settings)),
    // The re-rolled slot keeps the gimmick it was planned to carry.
    plan,
    pool: Object.entries(dataset.species).filter(([name, mon]) => !filter || filter.species(mon, name)),
    filter,
  };
  return generateSlot(args);
}

/** Replaces one mon in a box that already exists. Nothing is replayed — the new
 *  mon is drawn fresh, so two people holding the same link diverge the moment
 *  either of them re-rolls. Returns null when no replacement can be found, in
 *  which case the box is left exactly as it was. */
export function reroll(
  settings: Settings,
  dataset: Dataset,
  boxes: DraftBox[],
  boxIndex: number,
  slot: number,
  filter?: LegalityFilter,
): DraftBox[] | null {
  const box = boxes[boxIndex];
  if (!box || slot >= box.mons.length) return null;

  const excludeSpecies = new Set<string>();
  const excludeItems = new Set<string>();
  const seed = randomSeed();
  for (const [index, other] of boxes.entries()) {
    for (const mon of other.mons) {
      if (index === boxIndex && mon === box.mons[slot]) continue;
      // A mon in the other box only blocks this one when boxes share their pool.
      if (index !== boxIndex && !settings.uniqueAcrossBoxes) continue;
      excludeSpecies.add(familyOf(dataset, mon.species));
      if (index === boxIndex && settings.itemClause) excludeItems.add(mon.item);
    }
  }

  const planned = box.plan?.[slot] ?? { tera: false };
  let replacement: DraftMon | null = null;
  for (let attempt = 1; attempt <= 6 && !replacement; attempt += 1) {
    replacement =
      rollSlot(settings, dataset, boxIndex, slot, attempt, excludeSpecies, excludeItems, planned, seed, filter) ??
      // The gimmick couldn't be rebuilt (no matching mon or move left), so fall
      // back to a plain slot rather than leaving the old mon in place.
      rollSlot(settings, dataset, boxIndex, slot, attempt + 500, excludeSpecies, excludeItems, { tera: false }, seed, filter);
  }
  if (!replacement) return null;

  return boxes.map((current, index) =>
    index === boxIndex
      ? { ...current, mons: current.mons.map((mon, i) => (i === slot ? (replacement as DraftMon) : mon)) }
      : current,
  );
}

/** Generates every box the settings ask for. */
/** Generates every box the settings ask for. The seed is a local detail: it is
 *  fresh on every call and never leaves the page, so two people pressing the
 *  same button get different boxes. */
export function generate(
  settings: Settings,
  dataset: Dataset,
  seed: string = randomSeed(),
  filter?: LegalityFilter,
): DraftBox[] {
  const boxes: DraftBox[] = [];
  for (let i = 0; i < settings.boxes; i += 1) {
    const excludedSpecies = new Set<string>();
    if (settings.uniqueAcrossBoxes) {
      for (const box of boxes) {
        for (const mon of box.mons) excludedSpecies.add(familyOf(dataset, mon.species));
      }
    }
    boxes.push(generateBox(settings, dataset, i, excludedSpecies, new Set(), seed, filter));
  }
  return boxes;
}
