// Type math, ported from scores.lua. `damageTaken` codes come straight from the
// dump: 0 = neutral, 1 = weak, 2 = resists, 3 = immune.
import type { Scores } from '../data/types.ts';

const MULTIPLIERS: Record<number, number> = { 0: 1, 1: 2, 2: 0.5, 3: 0 };

export type TypeChart = Scores['typeChart'];

export function typeEffectiveness(
  chart: TypeChart,
  moveType: string,
  type1: string,
  type2: string,
): number {
  const a = MULTIPLIERS[chart[type1]?.damageTaken[moveType] ?? 0] ?? 1;
  if (type2 === '') return a;
  const b = MULTIPLIERS[chart[type2]?.damageTaken[moveType] ?? 0] ?? 1;
  return a * b;
}

export function numWeaknesses(chart: TypeChart, type1: string, type2: string): number {
  let count = 0;
  for (const moveType of Object.keys(chart[type1]?.damageTaken ?? {})) {
    const eff = typeEffectiveness(chart, moveType, type1, type2);
    if (eff === 2) count += 1;
    else if (eff === 4) count += 1.5;
  }
  return count;
}

export function numResistances(chart: TypeChart, type1: string, type2: string): number {
  let count = 0;
  for (const moveType of Object.keys(chart[type1]?.damageTaken ?? {})) {
    const eff = typeEffectiveness(chart, moveType, type1, type2);
    if (eff === 0.5) count += 1;
    else if (eff < 0.5) count += 1.5;
  }
  return count;
}
