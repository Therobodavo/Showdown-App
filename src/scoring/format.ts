// Showdown export + challenge string. Nothing here talks to Showdown; it produces
// text the player pastes, which is the only integration the site can honestly do.
import type { DraftBox, Settings } from '../data/types.ts';
import { STAT_NAMES } from '../data/types.ts';

export function exportMon(mon: DraftBox['mons'][number]): string {
  const lines = [`${mon.species} @ ${mon.item}`, `Ability: ${mon.ability}`, 'Level: 50'];
  const evs = mon.evs
    .map((ev, index) => (ev > 0 ? `${ev} ${STAT_NAMES[index]}` : null))
    .filter((part): part is string => part !== null)
    .join(' / ');
  if (evs) lines.push(`EVs: ${evs}`);
  lines.push(`${mon.nature} Nature`);
  for (const move of mon.moves) lines.push(`- ${move}`);
  return lines.join('\n');
}

export function exportPaste(box: DraftBox): string {
  return box.mons.map(exportMon).join('\n\n');
}

/**
 * The two clauses the original could not honour are now conditional instead of
 * always disabled: unique items and unique species are guarantees of the
 * generator, so the ruleset only has to loosen them when the settings do.
 */
export function challengeCommand(settings: Settings): string {
  const base = settings.doubles ? '[Gen 6] VGC 2016' : '[Gen 6] Anything Goes';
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
