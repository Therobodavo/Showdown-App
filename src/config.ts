// Settings <-> URL. The URL is the whole share mechanism: if it isn't encoded
// here, the other player cannot reproduce the box.
import type { Settings } from './data/types.ts';
import { randomSeed } from './rng.ts';

export const DEFAULT_SIZE = 10;
export const DEFAULT_TARGET = 55;
export const MIN_SIZE = 1;
export const MAX_SIZE = 60;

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
    labels: ['', ''],
    run: 0,
    salts: [],
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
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

  return {
    seed: seed && seed.length > 0 ? seed : randomSeed(),
    boxes: number('b', 1) >= 2 ? 2 : 1,
    size: clamp(Math.round(number('n', DEFAULT_SIZE)), MIN_SIZE, MAX_SIZE),
    doubles: params.get('fmt') !== 's',
    target: clamp(number('t', DEFAULT_TARGET), 40, 70),
    fullyEvolvedOnly: flag('fe', false),
    itemClause: flag('ic', true),
    uniqueAcrossBoxes: flag('uq', true),
    labels: [params.get('p1') ?? '', params.get('p2') ?? ''],
    run: Math.max(0, Math.round(number('g', 0))),
    salts: (params.get('r') ?? '')
      .split(',')
      .filter((part) => part.trim() !== '')
      .map((part) => Math.max(0, Math.round(Number(part)) || 0)),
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
  if (!settings.itemClause) params.set('ic', '0');
  if (!settings.uniqueAcrossBoxes) params.set('uq', '0');
  if (settings.run > 0) params.set('g', String(settings.run));
  if (settings.labels[0].trim()) params.set('p1', settings.labels[0].trim());
  if (settings.labels[1].trim()) params.set('p2', settings.labels[1].trim());
  const salts = settings.salts.slice(0, settings.size);
  if (salts.some((salt) => salt !== 0)) params.set('r', salts.join(','));
  return params.toString();
}

export function shareUrl(settings: Settings): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#${serializeSettings(settings)}`;
}
