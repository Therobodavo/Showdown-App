// Settings <-> URL. The URL is the whole share mechanism: if it isn't encoded
// here, the other player cannot reproduce the box.
import type { GimmickRange, Settings } from './data/types.ts';
import { randomSeed } from './rng.ts';

export const DEFAULT_SIZE = 10;
export const DEFAULT_TARGET = 55;
export const MIN_SIZE = 1;
export const MAX_SIZE = 60;

/** How many of each legendary class a box carries by default: at most one. */
export const LEGENDARY_DEFAULTS = {
  restricted: { min: 0, max: 1 },
  subLegendary: { min: 0, max: 1 },
  ultraBeast: { min: 0, max: 1 },
  mythical: { min: 0, max: 1 },
} as const;

/** The old `lg=0` switch turned off every legendary class at once. */
function legendaryAllowed(
  params: URLSearchParams,
  key: string,
  fallback: { min: number; max: number },
): { min: number; max: number } {
  const raw = params.get(key);
  if (raw === null) return { ...fallback };
  return raw === '0' ? { min: 0, max: 0 } : { ...fallback };
}

/** Defaults for `Settings.gimmicks`; the URL only writes what differs. */
export const GIMMICK_DEFAULTS = {
  mega: { min: 0, max: 1 },
  z: { min: 0, max: 1 },
  gmax: { min: 0, max: 1 },
  tera: { min: 0, max: 1 },
  total: { min: 0, max: 6 },
} as const;

export function defaultSettings(): Settings {
  return {
    seed: randomSeed(),
    boxes: 1,
    size: DEFAULT_SIZE,
    doubles: true,
    target: DEFAULT_TARGET,
    fullyEvolvedOnly: false,
    itemClause: true,
    uniqueAcrossBoxes: true,
    strictItems: false,
    legendary: {
      restricted: { ...LEGENDARY_DEFAULTS.restricted },
      subLegendary: { ...LEGENDARY_DEFAULTS.subLegendary },
      ultraBeast: { ...LEGENDARY_DEFAULTS.ultraBeast },
      mythical: { ...LEGENDARY_DEFAULTS.mythical },
    },
    gimmicks: {
      mega: { min: 0, max: 1 },
      z: { min: 0, max: 1 },
      gmax: { min: 0, max: 1 },
      tera: { min: 0, max: 1 },
      total: { min: 0, max: 6 },
    },
    labels: ['', ''],
    run: 0,
    rerolls: [],
    gens: [...ALL_GENS],
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Gimmick allowances are `min:max` — `mg=1:2` means at least one Mega, at most
 *  two. A bare number is read as a maximum, which is what old links meant. */
function parseRange(raw: string | null, fallback: GimmickRange, size: number): GimmickRange {
  if (raw === null || raw.trim() === '') return { ...fallback };
  const [minRaw, maxRaw] = raw.split(':');
  const min = Number(minRaw);
  const max = maxRaw === undefined ? min : Number(maxRaw);
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { ...fallback };
  const low = clamp(Math.round(min), 0, size);
  const high = clamp(Math.round(max), 0, size);
  return { min: Math.min(low, high), max: high };
}

/** `gs=79` — generations 7 and 9. Missing means every generation. */
const ALL_GENS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

function parseGens(raw: string): number[] {
  const gens = [...new Set(raw.split('').map(Number))]
    .filter((gen) => Number.isInteger(gen) && gen >= 1 && gen <= 9)
    .sort((a, b) => a - b);
  return gens.length > 0 ? gens : [...ALL_GENS];
}

/** `r=1:19,4:2` — slot 1 re-rolled 19 times, slot 4 twice. */
function parseRerolls(raw: string): number[] {
  const counts: number[] = [];
  for (const part of raw.split(',')) {
    // An absent `r` arrives as '', and '' parses to slot 0 — skip it.
    if (part.trim() === '') continue;
    const [slotRaw, countRaw] = part.split(':');
    const slot = Number(slotRaw);
    const count = countRaw === undefined ? 1 : Number(countRaw);
    if (!Number.isInteger(slot) || slot < 0) continue;
    if (!Number.isInteger(count) || count < 1) continue;
    counts[slot] = Math.min(99, (counts[slot] ?? 0) + count);
  }
  return counts;
}

export function parseSettings(hash: string): Settings {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const number = (key: string, fallback: number): number => {
    const raw = params.get(key);
    if (raw === null || raw.trim() === '') return fallback;
    const value = Number(raw);
    return Number.isFinite(value) ? value : fallback;
  };
  const flag = (key: string, fallback: boolean): boolean => {
    const raw = params.get(key);
    return raw === null ? fallback : raw !== '0';
  };

  const seed = params.get('s')?.trim();
  const size = clamp(Math.round(number('n', DEFAULT_SIZE)), MIN_SIZE, MAX_SIZE);

  return {
    seed: seed && seed.length > 0 ? seed : randomSeed(),
    boxes: number('b', 1) >= 2 ? 2 : 1,
    size,
    doubles: params.get('fmt') !== 's',
    target: clamp(number('t', DEFAULT_TARGET), 40, 70),
    fullyEvolvedOnly: flag('fe', false),
    // `lg=0` predates the split into four classes and turns off the three that are
    // legendary; `my=0` was already just mythicals. A bare number parses as a
    // maximum, so old `rl=0` still means "none".
    legendary: {
      restricted: parseRange(params.get('rl'), legendaryAllowed(params, 'lg', LEGENDARY_DEFAULTS.restricted), size),
      subLegendary: parseRange(params.get('sl'), legendaryAllowed(params, 'lg', LEGENDARY_DEFAULTS.subLegendary), size),
      ultraBeast: parseRange(params.get('ub'), legendaryAllowed(params, 'lg', LEGENDARY_DEFAULTS.ultraBeast), size),
      mythical: parseRange(params.get('my'), LEGENDARY_DEFAULTS.mythical, size),
    },
    itemClause: flag('ic', true),
    uniqueAcrossBoxes: flag('uq', true),
    strictItems: flag('si', false),
    gimmicks: {
      mega: parseRange(params.get('mg'), GIMMICK_DEFAULTS.mega, size),
      z: parseRange(params.get('mz'), GIMMICK_DEFAULTS.z, size),
      gmax: parseRange(params.get('mx'), GIMMICK_DEFAULTS.gmax, size),
      tera: parseRange(params.get('mt'), GIMMICK_DEFAULTS.tera, size),
      total: parseRange(params.get('gt'), GIMMICK_DEFAULTS.total, size),
    },
    labels: [params.get('p1') ?? '', params.get('p2') ?? ''],
    run: Math.max(0, Math.round(number('g', 0))),
    rerolls: parseRerolls(params.get('r') ?? ''),
    gens: parseGens(params.get('gs') ?? ''),
  };
}

/** Only non-default values are written, so short links stay short. */
export function serializeSettings(settings: Settings): string {
  const params = new URLSearchParams();
  params.set('s', settings.seed);
  if (settings.boxes !== 1) params.set('b', String(settings.boxes));
  if (settings.size !== DEFAULT_SIZE) params.set('n', String(settings.size));
  if (!settings.doubles) params.set('fmt', 's');
  if (settings.target !== DEFAULT_TARGET) params.set('t', String(settings.target));
  if (settings.fullyEvolvedOnly) params.set('fe', '1');
  for (const [key, range, fallback] of [
    ['rl', settings.legendary.restricted, LEGENDARY_DEFAULTS.restricted],
    ['sl', settings.legendary.subLegendary, LEGENDARY_DEFAULTS.subLegendary],
    ['ub', settings.legendary.ultraBeast, LEGENDARY_DEFAULTS.ultraBeast],
    ['my', settings.legendary.mythical, LEGENDARY_DEFAULTS.mythical],
  ] as const) {
    if (range.min !== fallback.min || range.max !== fallback.max) {
      params.set(key, `${range.min}:${range.max}`);
    }
  }
  if (!settings.itemClause) params.set('ic', '0');
  if (!settings.uniqueAcrossBoxes) params.set('uq', '0');
  if (settings.strictItems) params.set('si', '1');
  for (const [key, range, fallback] of [
    ['mg', settings.gimmicks.mega, GIMMICK_DEFAULTS.mega],
    ['mz', settings.gimmicks.z, GIMMICK_DEFAULTS.z],
    ['mx', settings.gimmicks.gmax, GIMMICK_DEFAULTS.gmax],
    ['mt', settings.gimmicks.tera, GIMMICK_DEFAULTS.tera],
    ['gt', settings.gimmicks.total, GIMMICK_DEFAULTS.total],
  ] as const) {
    if (range.min !== fallback.min || range.max !== fallback.max) {
      params.set(key, `${range.min}:${range.max}`);
    }
  }
  if (settings.run > 0) params.set('g', String(settings.run));
  // A partial selection is the only thing worth writing: both "all" and "none"
  // mean every generation.
  if (settings.gens.length > 0 && settings.gens.length < ALL_GENS.length) {
    params.set('gs', settings.gens.join(''));
  }
  if (settings.labels[0].trim()) params.set('p1', settings.labels[0].trim());
  if (settings.labels[1].trim()) params.set('p2', settings.labels[1].trim());
  const rerollParts = settings.rerolls
    .map((count, slot) => (count > 0 ? `${slot}:${count}` : null))
    .filter((part): part is string => part !== null);
  if (rerollParts.length > 0) params.set('r', rerollParts.join(','));
  return params.toString();
}

export function shareUrl(settings: Settings): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#${serializeSettings(settings)}`;
}
