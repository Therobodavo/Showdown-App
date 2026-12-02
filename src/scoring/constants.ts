// Every tunable number the generator uses, with the original Lua global name so
// the two can be compared line by line. Nothing else in src/ hardcodes these.
export const CONSTANTS = {
  /** TARGET — the total score a set aims for; also a per-request setting. */
  TARGET: 55,
  /** DAMAGING_MOVE_BALANCING_FACTOR */
  DAMAGING_MOVE_BALANCING_FACTOR: 180_000,
  /** OFFENSIVE_STAT_DISCOUNT */
  OFFENSIVE_STAT_DISCOUNT: 1.0,
  /** STATUS_MOVE_MULTIPLIER */
  STATUS_MOVE_MULTIPLIER: 1.1,
  /** REDUNDANT_TYPE_PENALTY */
  REDUNDANT_TYPE_PENALTY: 0.2,
  /** ABILITY_MODIFIER */
  ABILITY_MODIFIER: 0.5,
  /** NO_ATTACKS_PENALTY */
  NO_ATTACKS_PENALTY: 0.7,
  /** ONE_ATTACK_PENALTY_SINGLES */
  ONE_ATTACK_PENALTY_SINGLES: 0.85,
  /** WEAKNESS_PENALTY */
  WEAKNESS_PENALTY: 0.08,
  /** RESISTANCE_BONUS */
  RESISTANCE_BONUS: 0.04,
  /** INITIAL_WEIGHT_FALLOFF */
  INITIAL_WEIGHT_FALLOFF: 12,
  /** WEIGHT_FALLOFF_DECREASE */
  WEIGHT_FALLOFF_DECREASE: 3,
  /** AT_LEAST_ONE_ATTACK_PREFERENCE */
  AT_LEAST_ONE_ATTACK_PREFERENCE: 0.2,
  /** TWO_ATTACKS_PREFERENCE_SINGLES */
  TWO_ATTACKS_PREFERENCE_SINGLES: 0.1,
  /** PRIORITY_ATTACK_MULTIPLIER */
  PRIORITY_ATTACK_MULTIPLIER: 3,
  /** The driver's `numLoops < 1000` cap on set attempts per species. */
  MAX_SET_ATTEMPTS: 1000,
  /** Guard so a box can never spin forever when every species gets blocked. */
  MAX_SPECIES_ATTEMPTS: 400,
} as const;
