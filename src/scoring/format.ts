// Showdown export + challenge string. Nothing here talks to Showdown; it produces
// text the player pastes, which is the only integration the site can honestly do.
import type { DraftBox, GimmickRange, LegendaryClass, Settings } from '../data/types.ts';
import { STAT_NAMES } from '../data/types.ts';
import formats from '../data/formats.json' with { type: 'json' };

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

/** What a ladder forces or forbids in the settings bar. Mirrored from the same
 *  rule table `clampSettings` reads, so a locked control and the generator can't
 *  disagree; the test suite keeps the two readings identical. */
export interface FormatLocks {
  /** Legendary classes this ladder bans outright. */
  banned: LegendaryClass[];
  /** A class's maximum, where the ladder caps it (VGC: two Restricted Legendaries). */
  caps: Partial<Record<LegendaryClass, number>>;
  /** The ladder has its own Item Clause, so the switch can't be turned off. */
  itemClause: boolean;
}

export const LEGENDARY_CLASSES: readonly LegendaryClass[] = [
  'restricted',
  'subLegendary',
  'ultraBeast',
  'mythical',
];

/** Turn off what the ladder forbids and cap what it limits. Shared by the
 *  settings bar (so the control shows the real value) and `legal.ts` (so the box
 *  can't be generated from a request the ladder would reject). */
export function clampToLocks(settings: Settings, locks: FormatLocks): Settings {
  const cap = (range: GimmickRange, max: number): GimmickRange => ({
    min: Math.min(range.min, max),
    max: Math.min(range.max, max),
  });
  const legendary = { ...settings.legendary };
  for (const cls of LEGENDARY_CLASSES) {
    const max = locks.banned.includes(cls) ? 0 : Math.min(settings.size, locks.caps[cls] ?? settings.size);
    legendary[cls] = cap(legendary[cls], max);
  }
  return { ...settings, itemClause: settings.itemClause || locks.itemClause, legendary };
}

/** A real Showdown ladder. `gen` is both the format's generation and the pool's. */
export interface ShowdownFormat {
  /** Stable key for the picker and the challenge; the URL only needs `gs`/`fmt`. */
  id: string;
  /** Exactly what the challenge has to name, e.g. `[Gen 9] Doubles OU`. */
  name: string;
  gen: number;
  doubles: boolean;
  /** The level this ladder plays at. The format decides it, so there is no
   *  separate level setting: 100 everywhere except the VGC ladder, which is 50. */
  level: number;
  /** This ladder's sets score below the tuned target band, so the band is not
   *  applied there. Listed in `SCORE_EXEMPT_FORMATS`. */
  forceSkipScore: boolean;
  /** Settings this ladder fixes. The UI locks them to these values. */
  locks: FormatLocks;
}

/** Every ladder the picker offers, built from `@pkmn/sim`'s pinned Showdown
 *  format table (`npm run data:formats`) — not a hand-written list, so the names
 *  are ones the validator knows and a challenge can actually open. */
/**
 * Ladders whose whole tier scores below the tuned target: no species in them can
 * reach `TARGET` ±10%, so the band would empty the box. Measured, not guessed — a
 * sweep of every offered ladder at target 55 leaves only this one failing (its
 * 98 allowed species top out near 50, while 55 asks for 49.5). Add an id here if
 * a ladder's ceiling drops below the band; the player can still switch the band
 * off for any ladder.
 */
const SCORE_EXEMPT_FORMATS = new Set(['gen2zu']);

const LEGENDARY_CLASS = new Set<string>(LEGENDARY_CLASSES);

/** `formats.json` stores the locks as plain strings and numbers; narrow them back
 *  to the classes and caps the code works with. */
function locksOf(raw: {
  banned: string[];
  caps: Record<string, number | undefined>;
  itemClause: boolean;
}): FormatLocks {
  const caps: Partial<Record<LegendaryClass, number>> = {};
  for (const [cls, max] of Object.entries(raw.caps)) {
    if (max !== undefined && LEGENDARY_CLASS.has(cls)) caps[cls as LegendaryClass] = max;
  }
  return {
    banned: raw.banned.filter((cls): cls is LegendaryClass => LEGENDARY_CLASS.has(cls)),
    caps,
    itemClause: raw.itemClause,
  };
}

export const SHOWDOWN_FORMATS: ShowdownFormat[] = formats.map((format) => ({
  ...format,
  locks: locksOf(format.locks),
  forceSkipScore: SCORE_EXEMPT_FORMATS.has(format.id),
}));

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
/** What the generation and game type alone name, ignoring a stored ladder id.
 *  This is also how a link made before the picker kept the id is read. */
export function impliedFormat(settings: Settings): ShowdownFormat {
  const formats = formatsForGen(formatGeneration(settings));
  return formats.find((format) => format.doubles === settings.doubles) ?? formats[0];
}

/** The ladder the settings name. The stored id wins, because a generation and a
 *  game type cannot tell ZU from OU. */
export function showdownFormat(settings: Settings): ShowdownFormat {
  return SHOWDOWN_FORMATS.find((format) => format.id === settings.formatId) ?? impliedFormat(settings);
}

/** True when the ±10% target band must not gate sets for these settings: the
 *  player switched it off, or the ladder is one whose ceiling is below the target. */
export function scoreSkipped(settings: Settings): boolean {
  return settings.skipScore || showdownFormat(settings).forceSkipScore;
}

/**
 * The challenge names the ladder and nothing else. The generator now guarantees
 * legality against that ladder's own rule table, so the old `! Obtainable`,
 * `+ Mythical` / `+ Restricted Legendary` relaxations are gone — and so is
 * `Flat Rules` on singles, which was only there to paper over unbanned picks.
 * What remains are the two settings the draft league plays with: a series and
 * open team sheets.
 */
export function challengeCommand(settings: Settings): string {
  const format = showdownFormat(settings);
  return `/challenge ${format.name} @@@ Best Of = 3, Force Open Team Sheets`;
}
