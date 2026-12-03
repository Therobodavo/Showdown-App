// Settings <-> URL. The URL is the whole share mechanism: if it isn't encoded
// here, the other player cannot reproduce the box.
import type { Dataset, DraftBox, GimmickRange, Settings } from './data/types.ts';
import { encodeBoxes } from './share.ts';
import { clampToLocks, impliedFormat, showdownFormat } from './scoring/format.ts';

export const DEFAULT_SIZE = 10;
/** Newest generation, so the default box and the default challenge describe the
 *  same dex. Gen 6 is still one pick away in the format menu. */
export const DEFAULT_GEN = 9;
export const DEFAULT_TARGET = 55;
export const MIN_SIZE = 1;
export const MAX_SIZE = 60;

/** How many of each legendary class a box carries by default: none. Owen's own
 *  challenge line allows `+ Mythical, + Restricted Legendary`, so allowing one of
 *  each was the old default, but a box nobody configured shouldn't hand out box
 *  legends either. */
export const LEGENDARY_DEFAULTS = {
  restricted: { min: 0, max: 0 },
  subLegendary: { min: 0, max: 0 },
  ultraBeast: { min: 0, max: 0 },
  mythical: { min: 0, max: 0 },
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

/** Defaults for `Settings.gimmicks`; the URL only writes what differs. All off:
 *  a plain draft shouldn't hand out Megas or Z-Crystals unless asked. */
export const GIMMICK_DEFAULTS = {
  mega: { min: 0, max: 0 },
  z: { min: 0, max: 0 },
  gmax: { min: 0, max: 0 },
  tera: { min: 0, max: 0 },
  total: { min: 0, max: 0 },
} as const;

export function defaultSettings(): Settings {
  return {
    boxes: 1,
    size: DEFAULT_SIZE,
    doubles: true,
    target: DEFAULT_TARGET,
    fullyEvolvedOnly: false,
    itemClause: true,
    uniqueAcrossBoxes: false,
    legendary: {
      restricted: { ...LEGENDARY_DEFAULTS.restricted },
      subLegendary: { ...LEGENDARY_DEFAULTS.subLegendary },
      ultraBeast: { ...LEGENDARY_DEFAULTS.ultraBeast },
      mythical: { ...LEGENDARY_DEFAULTS.mythical },
    },
    gimmicks: {
      mega: { ...GIMMICK_DEFAULTS.mega },
      z: { ...GIMMICK_DEFAULTS.z },
      gmax: { ...GIMMICK_DEFAULTS.gmax },
      tera: { ...GIMMICK_DEFAULTS.tera },
      total: { ...GIMMICK_DEFAULTS.total },
    },
    labels: ['', ''],
    formatId: '',
    skipScore: false,
    gens: [DEFAULT_GEN],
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

/** `gs=6` — the format's generation, which is also the pool's. Older links could
 *  tick several (`gs=79`); those never had a playable challenge, so they open as
 *  the newest ticked generation. Missing means the default generation. */
function parseGen(raw: string | null): number {
  const gens = [...(raw ?? '')]
    .map(Number)
    .filter((gen) => Number.isInteger(gen) && gen >= 1 && gen <= 9);
  return gens.length > 0 ? Math.max(...gens) : DEFAULT_GEN;
}

/** A share link carries the box in `b`; everything else is just the settings the
 *  link was generated with. */
export function payloadFromHash(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const payload = params.get('b');
  // Links made before sharing carried boxes used `b` for the box count (`b=2`),
  // so anything without the version prefix is not a payload.
  return payload && /^v\d+\./.test(payload) ? payload : null;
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

  const size = clamp(Math.round(number('n', DEFAULT_SIZE)), MIN_SIZE, MAX_SIZE);

  const settings: Settings = {
    // `b` is the share payload now, so the box count moved to `bx`.
    boxes: number('bx', 1) >= 2 ? 2 : 1,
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
    uniqueAcrossBoxes: flag('uq', false),
    gimmicks: {
      mega: parseRange(params.get('mg'), GIMMICK_DEFAULTS.mega, size),
      z: parseRange(params.get('mz'), GIMMICK_DEFAULTS.z, size),
      gmax: parseRange(params.get('mx'), GIMMICK_DEFAULTS.gmax, size),
      tera: parseRange(params.get('mt'), GIMMICK_DEFAULTS.tera, size),
      total: parseRange(params.get('gt'), GIMMICK_DEFAULTS.total, size),
    },
    labels: [params.get('p1') ?? '', params.get('p2') ?? ''],
    // `f` is the ladder id. Older links only carry its generation and game type.
    formatId: params.get('f') ?? '',
    skipScore: flag('ns', false),
    gens: [parseGen(params.get('gs'))],
  };
  return normalizeSettings(settings);
}

/** One format, one dex. Settings can arrive from an old link, a hand-edited URL or
 *  a test and describe a pool the challenge can't name; this is where that is
 *  resolved, so a generated box and its challenge can never disagree. */
export function normalizeSettings(settings: Settings): Settings {
  const format = showdownFormat(settings);
  // Show what the ladder requires rather than a stale request: a link asking for
  // two mythicals in VGC opens with them off, and the control shows zero.
  return clampToLocks(
    { ...settings, formatId: format.id, gens: [format.gen], doubles: format.doubles },
    format.locks,
  );
}

/** Only non-default values are written, so short links stay short. */
export function serializeSettings(settings: Settings): string {
  const params = new URLSearchParams();
  if (settings.boxes !== 1) params.set('bx', String(settings.boxes));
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
  if (settings.uniqueAcrossBoxes) params.set('uq', '1');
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
  // The pool is one generation now. Leave the default out so short links stay short.
  if (settings.gens.length > 0 && !(settings.gens.length === 1 && settings.gens[0] === DEFAULT_GEN)) {
    params.set('gs', String(Math.max(...settings.gens)));
  }
  if (settings.labels[0].trim()) params.set('p1', settings.labels[0].trim());
  if (settings.labels[1].trim()) params.set('p2', settings.labels[1].trim());
  // ZU, UU and Anything Goes share a generation and game type with OU, so the
  // ladder id has to travel whenever gen + doubles alone would name another one.
  if (settings.formatId && settings.formatId !== impliedFormat(settings).id) {
    params.set('f', settings.formatId);
  }
  // A score-exempt ladder implies this, so only a switch the player flipped is
  // written; old links simply resolve it from the ladder.
  if (settings.skipScore && !showdownFormat(settings).forceSkipScore) params.set('ns', '1');
  return params.toString();
}

/** A link to this exact box. The settings ride along so the recipient sees the
 *  same shape and filters, but the box itself is in `b` — nothing about it is
 *  re-derived, so generating or re-rolling on either device can't match it. */
export function shareUrl(settings: Settings, boxes: DraftBox[], dataset: Dataset): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  const params = new URLSearchParams(serializeSettings(settings));
  params.set('b', encodeBoxes(boxes, dataset));
  return `${base}#${params.toString()}`;
}
