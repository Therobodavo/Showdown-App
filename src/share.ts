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
import { scoreSet } from './scoring/score.ts';
import type { Dataset, DraftBox, DraftMon, Settings } from './data/types.ts';

const VERSION = 'v4';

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

// Fixed-width base62 fields with no separators. Two characters hold 3,844
// entries, comfortably above the largest table (1,280 species with every
// generation loaded). Widths are what makes the separators unnecessary: every
// record is exactly MON_WIDTH characters.
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const MON_WIDTH = 24;
const EV_CHARS = 7;

function fixed(value: bigint, width: number): string {
  let out = '';
  let rest = value;
  for (let index = 0; index < width; index += 1) {
    out = ALPHABET[Number(rest % 62n)] + out;
    rest /= 62n;
  }
  return out;
}

function unfixed(text: string): bigint {
  let value = 0n;
  for (const char of text) {
    const digit = ALPHABET.indexOf(char);
    if (digit === -1) throw new Error('bad character');
    value = value * 62n + BigInt(digit);
  }
  return value;
}

/** Six EVs into one number. Each is a multiple of four, so EV/4 fits in 6 bits;
 *  six of those is 36 bits, which lands in seven base62 characters. */
function packEvs(evs: number[]): string {
  let value = 0n;
  for (const ev of evs) value = value * 64n + BigInt(Math.min(63, Math.round(ev / 4)));
  return fixed(value, EV_CHARS);
}

function unpackEvs(text: string): number[] | null {
  let value = unfixed(text);
  const evs = [0, 0, 0, 0, 0, 0];
  for (let index = 5; index >= 0; index -= 1) {
    evs[index] = Number(value % 64n) * 4;
    value /= 64n;
  }
  return evs;
}

function encodeMon(tables: Tables, mon: DraftMon): string {
  if (tables.species.length > 3844 || tables.items.length > 3844 || tables.abilities.length > 3844 || tables.moves.length > 3844) {
    throw new Error('a table no longer fits in two base62 characters');
  }
  const ability = tables.index.abilities.get(mon.ability) ?? 0;
  const item = mon.item ? (tables.index.items.get(mon.item) ?? -1) + 1 : 0;
  const tera = mon.tera ? TYPES.indexOf(mon.tera) + 1 : 0;
  const moves = mon.moves.slice(0, 4).map((move) => tables.index.moves.get(move) ?? 0);
  while (moves.length < 4) moves.push(0);

  return [
    fixed(BigInt(tables.index.species.get(mon.species) ?? 0), 2),
    fixed(BigInt(item), 2),
    fixed(BigInt(ability), 2),
    fixed(BigInt(Math.max(0, NATURES.indexOf(mon.nature))), 1),
    packEvs(mon.evs),
    fixed(BigInt(mon.moves.length), 1),
    ...moves.map((move) => fixed(BigInt(move), 2)),
    fixed(BigInt(tera), 1),
  ].join('');
}

/** The box, as the `b` parameter of a share link. */
export function encodeBoxes(boxes: DraftBox[], dataset: Dataset): string {
  const tables = buildTables(dataset);
  const body = boxes
    // `~`, `|` and `;` are the separators, so a label can't contain them.
    .map(
      (box) =>
        `${encodeURIComponent(box.label.replace(/[~|;]/g, ' '))}|${box.mons.map((mon) => encodeMon(tables, mon)).join('')}`,
    )
    .join('~');
  // Lengths travel with the link: appending to the data leaves a link valid,
  // while a table that has shrunk means indices no longer line up.
  // `-`, not `.`: `.` separates the payload's own header fields.
  const counts = [tables.species, tables.items, tables.moves, tables.abilities].map((names) => names.length).join('-');
  // No compression pass on top: the records are already dense base62, where a
  // generic compressor finds so little repetition that its header outweighs the
  // saving (2,000 characters of pack became 2,300 once compressed).
  return `${VERSION}.${counts}.${body}`;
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

  const body = packed;

  const boxes: DraftBox[] = [];
  for (const part of body.split('~')) {
    const bar = part.indexOf('|');
    if (bar === -1) return null;
    const label = decodeURIComponent(part.slice(0, bar));
    const rawMons = part.slice(bar + 1);
    // Records are fixed width, so a length that doesn't divide is a truncated
    // or hand-edited link — no separators to resynchronise on.
    if (rawMons.length === 0 || rawMons.length % MON_WIDTH !== 0) return null;

    const mons: DraftMon[] = [];
    for (let at = 0; at < rawMons.length; at += MON_WIDTH) {
      const raw = rawMons.slice(at, at + MON_WIDTH);
      let species: number, item: number, ability: number, nature: number, evs: number[], count: number, tera: number;
      let moveIds: number[];
      try {
        species = Number(unfixed(raw.slice(0, 2)));
        item = Number(unfixed(raw.slice(2, 4)));
        ability = Number(unfixed(raw.slice(4, 6)));
        nature = Number(unfixed(raw.slice(6, 7)));
        const evText = raw.slice(7, 7 + EV_CHARS);
        const unpacked = unpackEvs(evText);
        if (!unpacked) return null;
        evs = unpacked;
        count = Number(unfixed(raw.slice(14, 15)));
        moveIds = [0, 2, 4, 6].map((offset) => Number(unfixed(raw.slice(15 + offset, 17 + offset))));
        tera = Number(unfixed(raw.slice(23, 24)));
      } catch {
        return null;
      }

      const name = tables.species[species];
      const data = name ? dataset.species[name] : undefined;
      if (!name || !data) return null;

      // 1–4 moves: Ditto is forced to Transform alone.
      if (count < 1 || count > 4) return null;
      const moves = moveIds.slice(0, count).map((index) => tables.moves[index]);
      if (moves.some((move) => !move)) return null;
      if (ability >= tables.abilities.length) return null;
      if (item > tables.items.length) return null;

      const decoded: DraftMon = {
        species: name,
        baseSpecies: data.base,
        types: data.types,
        ability: tables.abilities[ability] ?? '',
        item: item > 0 ? tables.items[item - 1] : '',
        nature: NATURES[nature] ?? 'Hardy',
        evs,
        moves,
        tera: tera > 0 ? TYPES[tera - 1] : undefined,
        score: 0,
        breakdown: { speed: 0, bulk: 0, ability: 0, item: 0, moves: 0 },
        attempts: 0,
      };

      // Every number on the card is worked out here rather than carried.
      const scored = scoreSet(dataset, settings, decoded);
      decoded.breakdown = scored.breakdown;
      decoded.score = scored.score;
      mons.push(decoded);
    }
    if (mons.length === 0) return null;
    boxes.push({ label, mons, rejected: [] });
  }
  return boxes.length > 0 ? boxes : null;
}
