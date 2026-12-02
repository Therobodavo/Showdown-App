// Sharing used to mean sharing a seed, which made two people who pressed the same
// buttons end up with the same box. Generation is deliberately random per device
// now, so the only way to hand someone the exact box on screen is to put the box
// itself in the link. Names travel as ids (no spaces, lowercase) to keep it short.
import LZString from 'lz-string';
import type { Dataset, DraftBox, DraftMon } from './data/types.ts';

const VERSION = 'v1';

const id = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** id -> canonical name, so a link restores "Mr. Mime", not "mrmime". */
function byId(record: Record<string, unknown> | undefined): Map<string, string> {
  const map = new Map<string, string>();
  for (const name of Object.keys(record ?? {})) map.set(id(name), name);
  return map;
}

function title(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

// Numbers go in base 36 at a tenth of their value: a score of 53.7 is "ex7"
// rather than "53.7", and 148 EVs are "15" rather than "148".
const tenths = (value: number) => Math.round(value * 10).toString(36);
const tenthsBack = (value: string) => parseInt(value, 36) / 10;

/** Four characters identify most moves. A token starting with a capital is a
 *  prefix ("Haze"); a lowercase token is the move id itself ("haze"). Prefixes
 *  are only used when they are unambiguous, and decoding fails rather than
 *  guesses, so a renamed move can never silently become another one. */
function movePrefixes(dataset: Dataset): Map<string, string[]> {
  const byPrefix = new Map<string, string[]>();
  for (const name of Object.keys(dataset.moves)) {
    const key = id(name).slice(0, 4);
    if (key.length < 4) continue;
    const list = byPrefix.get(key) ?? [];
    list.push(name);
    byPrefix.set(key, list);
  }
  return byPrefix;
}

function encodeMoves(dataset: Dataset, moves: string[]): string {
  const byPrefix = movePrefixes(dataset);
  return moves
    .map((move) => {
      const key = id(move);
      const prefix = key.slice(0, 4);
      const candidates = byPrefix.get(prefix) ?? [];
      const unique = candidates.length === 1 && id(candidates[0]) === key;
      return unique ? key.charAt(0).toUpperCase() + key.slice(1, 4) : key;
    })
    .join('>');
}

function decodeMoves(dataset: Dataset, raw: string): string[] | null {
  const byPrefix = movePrefixes(dataset);
  const moveById = byId(dataset.moves);
  const out: string[] = [];
  for (const token of raw.split('>')) {
    if (/^[A-Z]/.test(token)) {
      const candidates = byPrefix.get(token.toLowerCase()) ?? [];
      if (candidates.length !== 1) return null;
      out.push(candidates[0]);
    } else {
      const move = moveById.get(token);
      if (!move) return null;
      out.push(move);
    }
  }
  return out;
}

function encodeMon(dataset: Dataset, mon: DraftMon): string {
  const breakdown = [mon.breakdown.speed, mon.breakdown.bulk, mon.breakdown.ability, mon.breakdown.item, mon.breakdown.moves];
  return [
    id(mon.species),
    mon.item ? id(mon.item) : '',
    id(mon.ability),
    id(mon.nature),
    // EVs are always multiples of four, so they divide down without loss.
    mon.evs.map((ev) => Math.round(ev / 4).toString(36)).join('/'),
    encodeMoves(dataset, mon.moves),
    tenths(mon.score),
    breakdown.map(tenths).join('/'),
    mon.tera ? id(mon.tera) : '',
  ].join('|');
}

/** The box, as the `b` parameter of a share link. */
export function encodeBoxes(boxes: DraftBox[], dataset: Dataset): string {
  const body = boxes
    // `~`, `|` and `;` are the separators, so a label can't contain them.
    .map(
      (box) =>
        `${encodeURIComponent(box.label.replace(/[~|;]/g, ' '))}|${box.mons.map((mon) => encodeMon(dataset, mon)).join(';')}`,
    )
    .join('~');
  return `${VERSION}.${LZString.compressToEncodedURIComponent(body)}`;
}

/** Reads a link back. Returns null for anything unexpected, so a stale or edited
 *  link shows nothing rather than a half-built box. */
export function decodeBoxes(payload: string, dataset: Dataset): DraftBox[] | null {
  const dot = payload.indexOf('.');
  if (dot === -1 || payload.slice(0, dot) !== VERSION) return null;
  const body = LZString.decompressFromEncodedURIComponent(payload.slice(dot + 1));
  if (!body) return null;

  const speciesById = byId(dataset.species);
  // Items live in items.json, but the scoring table also carries every canonical
  // name, so a link still restores "Pecha Berry" from a bare generation file.
  const itemById = byId(dataset.items);
  for (const [key, value] of byId(dataset.scores.itemScores)) if (!itemById.has(key)) itemById.set(key, value);
  const abilityById = byId(dataset.scores.abilityScores);

  const boxes: DraftBox[] = [];
  for (const part of body.split('~')) {
    // The label is followed by the mons, and the mons are full of `|` too, so
    // split on the first one only.
    const bar = part.indexOf('|');
    if (bar === -1) return null;
    const rawLabel = part.slice(0, bar);
    const rawMons = part.slice(bar + 1);

    const mons: DraftMon[] = [];
    for (const raw of rawMons.split(';')) {
      const [sp, item, ability, nature, evs, moveIds, score, breakdown, tera] = raw.split('|');
      const species = speciesById.get(sp);
      if (!species) return null;
      const data = dataset.species[species];
      // 1–4 moves: Ditto is forced to Transform alone.
      const moves = decodeMoves(dataset, moveIds ?? '');
      if (!moves || moves.length === 0 || moves.length > 4) return null;
      const evValues = (evs ?? '').split('/').map((value) => parseInt(value, 36) * 4);
      if (evValues.length !== 6 || evValues.some((value) => !Number.isFinite(value))) return null;
      const numbers = (breakdown ?? '').split('/').map(tenthsBack);
      if (numbers.length !== 5 || numbers.some((value) => !Number.isFinite(value))) return null;

      mons.push({
        species,
        baseSpecies: data.base,
        types: data.types,
        ability: (ability && abilityById.get(ability)) || title(ability ?? ''),
        item: (item && itemById.get(item)) || (item ? title(item) : ''),
        nature: title(nature ?? ''),
        evs: evValues,
        moves,
        tera: tera ? title(tera) : undefined,
        score: tenthsBack(score ?? '0'),
        breakdown: {
          speed: numbers[0],
          bulk: numbers[1],
          ability: numbers[2],
          item: numbers[3],
          moves: numbers[4],
        },
        attempts: 0,
      });
    }
    if (mons.length === 0) return null;
    boxes.push({ label: decodeURIComponent(rawLabel), mons, rejected: [] });
  }
  return boxes.length > 0 ? boxes : null;
}
