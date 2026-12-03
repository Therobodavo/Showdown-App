// Legality, from Showdown's own validator.
//
// A format's rule table is the exact set of bans its validator applies, so it is
// also what the generator filters candidates by — no hand-written banlist can
// drift from the real ladder. The validator still gets the last word: a box is
// only shown if every set in it passes `validateSet`, and when one doesn't the
// player sees Showdown's own wording for why.
import { Dex, TeamValidator, Teams } from '@pkmn/sim';
import type { Dataset, DraftBox, LegendaryClass, Settings, SpeciesData } from '../data/types.ts';
import { generate, reroll, type LegalityFilter } from './engine.ts';
import { clampToLocks, exportMon, type FormatLocks, type ShowdownFormat } from './format.ts';

/** Everything the generator needs to avoid offering an illegal pick. */
export interface FormatRules {
  /** Tier and class tags that are banned (`-tag:duber`, `-tag:mythical`, …). */
  bannedTags: Set<string>;
  /** Tags the format re-allows (`*tag:restrictedlegendary`). */
  allowedTags: Set<string>;
  bannedPokemon: Set<string>;
  bannedItems: Set<string>;
  bannedAbilities: Set<string>;
  bannedMoves: Set<string>;
  /** How many Restricted Legendaries a team may carry, when the format caps it. */
  maxRestricted: number | null;
  /** The ladder itself enforces Item Clause (Flat Rules and friends), so the box
   *  has to honour it whatever the setting says. */
  itemClauseRequired: boolean;
  /** False when the ladder bans unreleased Hidden Abilities (`-unreleased`). */
  hiddenAbilities: boolean;
}

export interface FormatLegality {
  format: ShowdownFormat;
  rules: FormatRules;
  /** Everything Showdown rejects for this box, one line per problem. */
  problems: string[];
}

/** Showdown compares names by id: lowercase, alphanumerics only. */
export function toId(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** The tags Showdown itself would attach to this species in this ladder. Tiers
 *  come first because most bans are written in those terms; the legendary classes
 *  are the rest of the vocabulary our data carries. */
function tagsOf(mon: SpeciesData, doubles: boolean): string[] {
  const tier = doubles ? (mon.doublesTier ?? mon.tier) : mon.tier;
  const tags: string[] = [];
  if (tier) tags.push(tier.toLowerCase());
  if (mon.restricted) tags.push('restrictedlegendary');
  if (mon.subLegendary) tags.push('sublegendary');
  if (mon.ultraBeast) tags.push('ultrabeast');
  if (mon.mythical) tags.push('mythical');
  return tags;
}

/** Reads the ladder's rule table. Keys are `-tag:x` / `-item:x` / `-ability:x` /
 *  `-move:x` / `-pokemon:x`, plus `*tag:x` for an explicit re-allow. */
export function formatRules(formatId: string): FormatRules {
  const table = Dex.formats.getRuleTable(Dex.formats.get(formatId));
  const rules: FormatRules = {
    bannedTags: new Set(),
    allowedTags: new Set(),
    bannedPokemon: new Set(),
    bannedItems: new Set(),
    bannedAbilities: new Set(),
    bannedMoves: new Set(),
    maxRestricted: null,
    itemClauseRequired: false,
    hiddenAbilities: true,
  };
  for (const key of table.keys()) {
    const [prefix, value] = key.includes(':') ? [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)] : [key, ''];
    if (prefix === '-tag') rules.bannedTags.add(value);
    else if (prefix === '*tag') rules.allowedTags.add(value);
    // `-basepokemon` is how a species ban is written so it covers every forme.
    else if (prefix === '-pokemon' || prefix === '-basepokemon') rules.bannedPokemon.add(value);
    else if (prefix === '-item') rules.bannedItems.add(value);
    else if (prefix === '-ability') rules.bannedAbilities.add(value);
    else if (prefix === '-move') rules.bannedMoves.add(value);
    else if (prefix === 'limitonerestricted') rules.maxRestricted = 1;
    else if (prefix === 'limittworestricted') rules.maxRestricted = 2;
    else if (prefix === 'itemclause') rules.itemClauseRequired = true;
    else if (key === '-unreleased') rules.hiddenAbilities = false;
  }
  return rules;
}

/** True when this species may appear in the ladder at all. */
export function speciesAllowed(rules: FormatRules, mon: SpeciesData, doubles: boolean): boolean {
  for (const tag of tagsOf(mon, doubles)) {
    if (rules.bannedTags.has(tag) && !rules.allowedTags.has(tag)) return false;
  }
  return true;
}

/** The filter the generator draws against: same rule table, expressed as plain
 *  predicates so the engine stays free of Showdown's dex. */
export function legalityFilter(rules: FormatRules, doubles: boolean): LegalityFilter {
  return {
    species: (mon) => speciesAllowed(rules, mon, doubles),
    item: (item) => !rules.bannedItems.has(toId(item)),
    ability: (ability) => !rules.bannedAbilities.has(toId(ability)),
    move: (move) => !rules.bannedMoves.has(toId(move)),
    hiddenAbilities: rules.hiddenAbilities,
  };
}

/** Settings the ladder simply doesn't allow are turned off rather than left to
 *  fail generation: a VGC box can't ask for mythicals, and a "Limit Two Restricted"
 *  ladder can't hand out three. */
/** The locks `formats.json` carries, read from the live rule table instead. The
 *  built copy is what the settings bar can use without loading the validator; a
 *  test keeps the two readings in step. */
export function locksFromRules(rules: FormatRules): FormatLocks {
  const tags: Array<[LegendaryClass, string]> = [
    ['restricted', 'restrictedlegendary'],
    ['subLegendary', 'sublegendary'],
    ['ultraBeast', 'ultrabeast'],
    ['mythical', 'mythical'],
  ];
  const banned = tags
    .filter(([, tag]) => rules.bannedTags.has(tag) && !rules.allowedTags.has(tag))
    .map(([cls]) => cls);
  const caps: Partial<Record<LegendaryClass, number>> = {};
  if (!banned.includes('restricted') && rules.maxRestricted !== null) caps.restricted = rules.maxRestricted;
  return { banned, caps, itemClause: rules.itemClauseRequired };
}

/** Settings the ladder simply doesn't allow are turned off rather than left to
 *  fail generation: a VGC box can't ask for mythicals, and a "Limit Two Restricted"
 *  ladder can't hand out three. */
export function clampSettings(settings: Settings, rules: FormatRules): Settings {
  return clampToLocks(settings, locksFromRules(rules));
}

/** Showdown's complaints about one set, and which slot they belong to. */
export interface SlotProblem {
  index: number;
  species: string;
  problems: string[];
}

/** Every problem Showdown reports for this box, per slot. An empty list means the
 *  box is legal for the ladder as exported — the paste is validated, not the
 *  internal mon, so nothing can be legal here and illegal in what is copied. */
export function validateBox(formatId: string, box: DraftBox): SlotProblem[] {
  const format = Dex.formats.get(formatId);
  const validator = TeamValidator.get(format);
  // `Format.gen` is 0 on the named ladder — the dex is whatever the mod names — so
  // the paste has to be built for the mod's generation, not the format's.
  const gen = Dex.forFormat(format).gen;
  const level = (format.ruleset ?? []).includes('Flat Rules') ? 50 : 100;
  const found: SlotProblem[] = [];
  // `validateSet` only needs this to count clause limits across the team.
  const teamHas: Record<string, number> = {};

  for (const [index, mon] of box.mons.entries()) {
    const parsed = Teams.import(exportMon(mon, gen, level));
    const set = parsed?.[0];
    if (!set) {
      found.push({ index, species: mon.species, problems: [`${mon.species}: Showdown could not read the exported set`] });
      continue;
    }
    const issues = validator.validateSet(set, teamHas);
    if (issues?.length) found.push({ index, species: mon.species, problems: issues });
  }
  return found;
}

/**
 * Generates a box and asks Showdown about it. The rule table keeps the obvious
 * bans out of the draw, but a few things only the full validator knows — an
 * event-only move combination, a Virtual Console ability requirement — so a slot
 * it rejects is re-drawn (with everything else left alone) a couple of times.
 * Whatever is still wrong is returned as-is: the caller reports it, it is never
 * quietly dropped from the box.
 */
export function generateLegal(
  settings: Settings,
  dataset: Dataset,
  formatId: string,
  rules: FormatRules,
  seed?: string,
): { boxes: DraftBox[]; problems: string[][] } {
  const filter = legalityFilter(rules, settings.doubles);
  let boxes = generate(settings, dataset, seed, filter);

  for (let round = 0; round < 2; round += 1) {
    const rejected = boxes.flatMap((box, boxIndex) =>
      box.failure ? [] : validateBox(formatId, box).map((problem) => ({ boxIndex, slot: problem.index })),
    );
    if (rejected.length === 0) break;
    for (const { boxIndex, slot } of rejected) {
      boxes = reroll(settings, dataset, boxes, boxIndex, slot, filter) ?? boxes;
    }
  }

  return {
    boxes,
    problems: boxes.map((box) =>
      box.failure ? [] : validateBox(formatId, box).flatMap((problem) => problem.problems),
    ),
  };
}
