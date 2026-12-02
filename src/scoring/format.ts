// Showdown export + challenge string. Nothing here talks to Showdown; it produces
// text the player pastes, which is the only integration the site can honestly do.
import type { DraftBox, Settings } from '../data/types.ts';
import { STAT_NAMES } from '../data/types.ts';

export function exportMon(mon: DraftBox['mons'][number], formatGen = 6): string {
  // Older formats don't have the later machinery: Gen 1 has no held items, and
  // Gens 1-2 have no abilities, natures or EVs. Those lines are omitted rather
  // than exported empty, so the paste stays legal for the format it names.
  // A Mega is pasted as its base species holding the stone — "Charizard @
  // Charizardite X", never "Charizard-Mega-X @ Charizardite X".
  const name = mon.baseSpecies ?? mon.species;
  const lines = [formatGen >= 2 && mon.item ? `${name} @ ${mon.item}` : name];
  if (formatGen >= 3 && mon.ability) lines.push(`Ability: ${mon.ability}`);
  lines.push('Level: 50');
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

/** `formatGen` is the oldest generation in the pool: the format a paste targets. */
export function exportPaste(box: DraftBox, formatGen = 6): string {
  return box.mons.map((mon) => exportMon(mon, formatGen)).join('\n\n');
}

export function formatGeneration(settings: Settings): number {
  const gens = settings.gens.length > 0 ? settings.gens : [6];
  return gens.includes(6) ? 6 : Math.min(...gens);
}

/**
 * The two clauses the original could not honour are now conditional instead of
 * always disabled: unique items and unique species are guarantees of the
 * generator, so the ruleset only has to loosen them when the settings do.
 */
export function challengeCommand(settings: Settings): string {
  // The challenge has to name one format. A pool containing Gen 6 uses the
  // original VGC 2016 / AG pairing; an older-only pool names its own generation,
  // for which OU is the one ladder that exists in every one of them.
  const formatGen = formatGeneration(settings);
  const base =
    formatGen === 6
      ? settings.doubles
        ? '[Gen 6] VGC 2016'
        : '[Gen 6] Anything Goes'
      : `[Gen ${formatGen}] OU`;
  const flags = [
    ...(settings.doubles ? [] : ['Flat Rules']),
    'Best Of = 3',
    '+ Mythical',
    '+ Restricted Legendary',
    ...(settings.itemClause ? [] : ['! Item Clause']),
    'Force Open Team Sheets',
    '! Obtainable',
  ];
  return `/challenge ${base} @@@ ${flags.join(', ')}`;
}
