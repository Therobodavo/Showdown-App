// A share link carries the box itself: generation is random per device, so
// nothing about a box can be re-derived from settings.
//
// The payload stores *indices* into the data the recipient already has rather
// than names: a species is two characters instead of twelve, a move two instead
// of ten.
//
// ORDER MATTERS. The tables below are the data's own key order, and an index is
// meaningless without it. Never reorder or remove entries in the generated files
// — always append. Adding a batch of items or a new generation at the end keeps
// every existing link valid; inserting one in the middle silently shifts every
// index after it. The payload carries the table lengths so a link made against
// larger data is refused rather than decoded into the wrong Pokémon.
import LZString from 'lz-string';
import { scoreSet } from './scoring/score.ts';
import type { Dataset, DraftBox, DraftMon, Settings } from './data/types.ts';

const VERSION = 'v3';

const NATURES = [
  'Hardy', 'Lonely', 'Brave', 'Adamant', 'Naughty',
  'Bold', 'Docile', 'Relaxed', 'Impish', 'Lax',
  'Timid', 'Hasty', 'Serious', 'Jolly', 'Naive',
  'Modest', 'Mild', 'Quiet', 'Bashful', 'Rash',
  'Calm', 'Gentle', 'Sassy', 'Careful', 'Quirky',
];

const TYPES = [
  'Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison',
  'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark',
  'Steel', 'Fairy',
];

interface Tables {
  species: string[];
  items: string[];
  moves: string[];
  abilities: string[];
  index: Record<string, Map<string, number>>;
}

/** The data's own key order — see the note at the top of this file. Never sort
 *  here: sorting would make every link break the moment a name is inserted. */
function buildTables(dataset: Dataset): Tables {
  const abilities = Object.keys(dataset.scores.abilityScores);
  const known = new Set(abilities);
  for (const mon of Object.values(dataset.species)) {
    for (const ability of mon.abilities) if (ability && !known.has(ability)) {
      known.add(ability);
      abilities.push(ability);
    }
  }

  const species = Object.keys(dataset.species);
  const items = Object.keys(dataset.items ?? {});
  const moves = Object.keys(dataset.moves);

  const asMap = (names: string[]) => new Map(names.map((name, position) => [name, position]));
  return {
    species,
    items,
    moves,
    abilities,
    index: {
      species: asMap(species),
      items: asMap(items),
      moves: asMap(moves),
      abilities: asMap(abilities),
    },
  };
}

const position = (tables: Tables, kind: 'species' | 'items' | 'moves' | 'abilities', name: string): string => {
  const found = tables.index[kind].get(name);
  if (found === undefined) throw new Error(`${name} is not in the ${kind} table`);
  return found.toString(36);
};

/** Numbers go in base 36 at a tenth of their value: 53.7 is "ex7", not "53.7". */
const tenths = (value: number) => Math.round(value * 10).toString(36);
const tenthsBack = (value: string) => parseInt(value, 36) / 10;

function encodeMon(tables: Tables, mon: DraftMon): string {
  const ability = tables.index.abilities.get(mon.ability) ?? 0;
  const tera = mon.tera ? TYPES.indexOf(mon.tera) : -1;
  return [
    position(tables, 'species', mon.species),
    mon.item ? position(tables, 'items', mon.item) : '',
    ability.toString(36),
    // Nature is one of 25 fixed names, so it is one character.
    Math.max(0, NATURES.indexOf(mon.nature)).toString(36),
    // EVs are multiples of four, so they divide down exactly; two characters
    // each keeps the field a fixed width nothing can shift.
    mon.evs.map((ev) => Math.round(ev / 4).toString(36).padStart(2, '0')).join(''),
    mon.moves.map((move) => position(tables, 'moves', move)).join('>'),
    // Everything else in the breakdown is derivable from the set; the item
    // component is not, because a boost item can be drawn directly or swapped in
    // after scoring. That one number travels, the other four are worked out.
    tenths(mon.breakdown.item),
    tera >= 0 ? tera.toString(36) : '',
  ].join('|');
}

/** The box, as the `b` parameter of a share link. */
export function encodeBoxes(boxes: DraftBox[], dataset: Dataset): string {
  const tables = buildTables(dataset);
  const body = boxes
    // `~`, `|` and `;` are the separators, so a label can't contain them.
    .map(
      (box) =>
        `${encodeURIComponent(box.label.replace(/[~|;]/g, ' '))}|${box.mons.map((mon) => encodeMon(tables, mon)).join(';')}`,
    )
    .join('~');
  // Lengths travel with the link: appending to the data leaves a link valid,
  // while a table that has shrunk means indices no longer line up.
  // `-`, not `.`: `.` separates the payload's own header fields.
  const counts = [tables.species, tables.items, tables.moves, tables.abilities].map((names) => names.length).join('-');
  return `${VERSION}.${counts}.${LZString.compressToEncodedURIComponent(body)}`;
}

/** Reads a link back. Returns null for anything unexpected — a stale payload, a
 *  different data build, a truncated link — rather than a half-built box. */
export function decodeBoxes(payload: string, dataset: Dataset, settings: Settings): DraftBox[] | null {
  const [version, counts, ...rest] = payload.split('.');
  const packed = rest.join('.');
  if (version !== VERSION || !counts || !packed) return null;

  const tables = buildTables(dataset);
  const expected = counts.split('-').map(Number);
  const actual = [tables.species, tables.items, tables.moves, tables.abilities].map((names) => names.length);
  if (expected.length !== 4 || expected.some((size, index) => !Number.isFinite(size) || actual[index] < size)) {
    return null;
  }

  const body = LZString.decompressFromEncodedURIComponent(packed);
  if (!body) return null;

  const boxes: DraftBox[] = [];
  for (const part of body.split('~')) {
    // The label is followed by the mons, and the mons are full of `|` too, so
    // split on the first one only.
    const bar = part.indexOf('|');
    if (bar === -1) return null;
    const label = decodeURIComponent(part.slice(0, bar));
    const rawMons = part.slice(bar + 1);

    const mons: DraftMon[] = [];
    for (const raw of rawMons.split(';')) {
      const [sp, item, ability, nature, evs, moveIds, itemScore, tera] = raw.split('|');
      const species = tables.species[parseInt(sp, 36)];
      if (!species) return null;
      const data = dataset.species[species];

      const evValues = (evs ?? '').match(/.{2}/g)?.map((pair) => parseInt(pair, 36) * 4);
      if (!evValues || evValues.length !== 6) return null;

      const moves = (moveIds ?? '').split('>').map((index) => tables.moves[parseInt(index, 36)]);
      // 1–4 moves: Ditto is forced to Transform alone.
      if (moves.length === 0 || moves.length > 4 || moves.some((move) => !move)) return null;

      const teraIndex = tera ? parseInt(tera, 36) : -1;
      const decoded: DraftMon = {
        species,
        baseSpecies: data.base,
        types: data.types,
        ability: tables.abilities[parseInt(ability ?? '0', 36)] ?? '',
        item: item ? (tables.items[parseInt(item, 36)] ?? '') : '',
        nature: NATURES[parseInt(nature ?? '0', 36)] ?? 'Hardy',
        evs: evValues,
        moves,
        tera: teraIndex >= 0 ? TYPES[teraIndex] : undefined,
        score: 0,
        breakdown: { speed: 0, bulk: 0, ability: 0, item: 0, moves: 0 },
        attempts: 0,
      };

      // Score the set locally, keeping the one component the link had to carry.
      const scored = scoreSet(dataset, settings, decoded);
      const breakdown = { ...scored.breakdown, item: tenthsBack(itemScore ?? '0') };
      decoded.breakdown = breakdown;
      decoded.score =
        decoded.species === 'Ditto' && decoded.ability === 'Imposter'
          ? settings.target
          : breakdown.speed + breakdown.bulk + breakdown.ability + breakdown.item + breakdown.moves;
      mons.push(decoded);
    }
    if (mons.length === 0) return null;
    boxes.push({ label, mons, rejected: [] });
  }
  return boxes.length > 0 ? boxes : null;
}
