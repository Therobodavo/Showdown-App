// Showdown export + challenge string. Nothing here talks to Showdown; it produces
// text the player pastes, which is the only integration the site can honestly do.
import type { DraftBox, Settings } from '../data/types.ts';
import { STAT_NAMES } from '../data/types.ts';

export function exportMon(mon: DraftBox['mons'][number], formatGen = 6, level = 100): string {
  // Older formats don't have the later machinery: Gen 1 has no held items, and
  // Gens 1-2 have no abilities, natures or EVs. Those lines are omitted rather
  // than exported empty, so the paste stays legal for the format it names.
  // A Mega is pasted as its base species holding the stone — "Charizard @
  // Charizardite X", never "Charizard-Mega-X @ Charizardite X".
  // The level comes from the ladder (VGC is 50, the rest 100): a set exported at
  // 50 into a level-100 ladder fights five levels down for no reason.
  const name = mon.baseSpecies ?? mon.species;
  const lines = [formatGen >= 2 && mon.item ? `${name} @ ${mon.item}` : name];
  if (formatGen >= 3 && mon.ability) lines.push(`Ability: ${mon.ability}`);
  lines.push(`Level: ${level}`);
  if (mon.tera) lines.push(`Tera Type: ${mon.tera}`);
  if (formatGen >= 3) {
    const evs = mon.evs
      .map((ev, index) => (ev > 0 ? `${ev} ${STAT_NAMES[index]}` : null))
      .filter((part): part is string => part !== null)
      .join(' / ');
    if (evs) lines.push(`EVs: ${evs}`);
    lines.push(`${mon.nature} Nature`);
  }
  for (const move of mon.moves) lines.push(`- ${move}`);
  return lines.join('\n');
}

/** `formatGen` is the generation the challenge names, which is also the pool's
 *  generation: the paste and the format have to describe the same dex. */
export function exportPaste(box: DraftBox, formatGen = 6, level = 100): string {
  return box.mons.map((mon) => exportMon(mon, formatGen, level)).join('\n\n');
}

/** A real Showdown ladder. `gen` is both the format's generation and the pool's. */
export interface ShowdownFormat {
  /** Stable key for the picker; the URL only needs `gs` and `fmt`. */
  id: string;
  /** Exactly what the challenge has to name, e.g. `[Gen 9] Doubles OU`. */
  name: string;
  gen: number;
  doubles: boolean;
  /** The level this ladder plays at. The format decides it, so there is no
   *  separate level setting: 100 everywhere except VGC 2016, which is 50. */
  level: number;
}

/** The singles ladder with no bans, so a generated box (it can carry restricted
 *  legends and Megas over the 600 BST cap) is playable as shown. Anything Goes
 *  exists for Gen 4 and 6-9; the rest use Ubers, which is the closest open tier. */
function singlesFormat(gen: number): string {
  return gen === 4 || gen >= 6 ? `[Gen ${gen}] Anything Goes` : `[Gen ${gen}] Ubers`;
}

/** Doubles arrived in Gen 3. Gen 6 keeps Owen's VGC 2016 preset; the others use
 *  the standing Doubles OU ladder. */
function doublesFormat(gen: number): { name: string; level: number } | null {
  if (gen <= 2) return null;
  return gen === 6
    ? { name: '[Gen 6] VGC 2016', level: 50 }
    : { name: `[Gen ${gen}] Doubles OU`, level: 100 };
}

/** Every ladder the picker offers, in generation order. */
export const SHOWDOWN_FORMATS: ShowdownFormat[] = Array.from({ length: 9 }, (_, index) => index + 1).flatMap(
  (gen) => {
    const singles: ShowdownFormat = {
      id: `gen${gen}singles`,
      name: singlesFormat(gen),
      gen,
      doubles: false,
      level: 100,
    };
    const doubles = doublesFormat(gen);
    return doubles === null
      ? [singles]
      : [
          singles,
          {
            id: gen === 6 ? 'gen6vgc2016' : `gen${gen}doubles`,
            name: doubles.name,
            gen,
            doubles: true,
            level: doubles.level,
          },
        ];
  },
);

export function formatsForGen(gen: number): ShowdownFormat[] {
  return SHOWDOWN_FORMATS.filter((format) => format.gen === gen);
}

/** The pool generation. The format picker always leaves one selected generation,
 *  because a Showdown format's dex is one generation: a mixed pool could never be
 *  played as a single challenge. */
export function formatGeneration(settings: Settings): number {
  const gens = settings.gens.length > 0 ? settings.gens : [9];
  return Math.max(...gens);
}

/** The ladder the settings name. A generation with no doubles ladder (Gen 1-2)
 *  falls back to its singles format rather than naming a format that doesn't exist. */
export function showdownFormat(settings: Settings): ShowdownFormat {
  const formats = formatsForGen(formatGeneration(settings));
  return formats.find((format) => format.doubles === settings.doubles) ?? formats[0];
}

/**
 * The clauses the original could not honour are conditional instead of always
 * disabled: unique items and unique species are guarantees of the generator, so
 * the ruleset only has to loosen them when the settings do. The legendary flags
 * only appear when the settings can actually draft one.
 */
export function challengeCommand(settings: Settings): string {
  const format = showdownFormat(settings);
  const flags = [
    ...(format.doubles ? [] : ['Flat Rules']),
    'Best Of = 3',
    ...(settings.legendary.mythical.max > 0 ? ['+ Mythical'] : []),
    ...(settings.legendary.restricted.max > 0 ? ['+ Restricted Legendary'] : []),
    ...(settings.itemClause ? [] : ['! Item Clause']),
    'Force Open Team Sheets',
    '! Obtainable',
  ];
  return `/challenge ${format.name} @@@ ${flags.join(', ')}`;
}
