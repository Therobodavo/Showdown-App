// Shapes of the generated dataset (src/data/gen6.json, produced by
// tools/build-data.mjs) and of the settings that drive generation.

export interface SpeciesData {
  num: number;
  types: string[];
  abilities: [string, string, string];
  baseStats: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  hasEvos: boolean;
  /** Box legends like Mewtwo and Zacian. Absent when false. */
  restricted?: boolean;
  /** Lesser legends like Articuno and Heatran. Absent when false. */
  subLegendary?: boolean;
  /** Ultra Beasts. Absent when false. */
  ultraBeast?: boolean;
  /** Event-only mythicals like Mew and Jirachi. Absent when false. */
  mythical?: boolean;
  /** A Mega/Primal form: drafted as `base` holding `stone`. */
  mega?: boolean;
  /** A Gigantamax form: drafted as `base`, no item. */
  gmax?: boolean;
  /** The species that goes in the paste for a Mega or Gmax form. */
  base?: string;
  /** The Mega stone the form requires. */
  stone?: string;
  /** The held item this form requires (a plate, memory or mask). */
  item?: string;
  /** Base species; every forme shares it, so uniqueness counts by family. */
  family?: string;
}

export interface MoveData {
  type: string;
  category: 'Physical' | 'Special' | 'Status';
  basePower?: number;
  /** `1` means "never misses" in the original dump; some entries omit it entirely. */
  accuracy?: number | boolean;
  hasSecondary: boolean;
  contact: boolean;
  punch: boolean;
  bite: boolean;
  recoil: boolean;
  multihit: number;
  pulse: boolean;
  heal: boolean;
  priority: number;
  /** 0 = single target, 1 = all adjacent, 2 = all adjacent foes. */
  target: number;
  num: number;
}

export interface Scores {
  abilityScores: Record<string, number>;
  moveScores: Record<string, number>;
  itemScores: Record<string, number>;
  typeChart: Record<string, { damageTaken: Record<string, number> }>;
  boostingItems: Record<string, string>;
  abilityBoosts: Record<string, AbilityBoost>;
  itemBoosts: Record<string, Record<string, number>>;
  itemTypeRedundancies: Record<string, Record<string, boolean>>;
  nonBerryConsumables: Record<string, boolean>;
  physicalSetup: Record<string, boolean>;
  specialSetup: Record<string, boolean>;
  defensiveSetup: Record<string, boolean>;
  moveWeights: Record<string, number>;
  itemWeights: Record<string, number>;
  typeScores: Record<string, number[]>;
  redundantMoves: Record<string, Record<string, boolean>>;
  singlesBanlist: Record<string, boolean>;
  singlesRescored: {
    abilities: Record<string, number>;
    moves: Record<string, number>;
  };
  fixedDamageMoves: Record<string, boolean>;
  weatherSetters: Record<string, Record<string, boolean>>;
  weatherBenefiters: Record<string, Record<string, number>>;
}

export interface AbilityBoost {
  index?: number;
  boost?: number;
  category?: string;
  add?: number;
  Consumable?: number;
  Berry?: number;
  [itemName: string]: number | string | undefined;
}

export interface ItemData {
  /** The generation the item arrived in; a pool older than this can't use it. */
  gen: number;
  /** `mega` / `z` mark gimmick items, which need their matching form or move. */
  tags?: string[];
  /** For Z-Crystals: the type of damaging move it powers. */
  zType?: string;
}

export interface GimmickRange {
  min: number;
  max: number;
}

export interface GimmickSettings {
  mega: GimmickRange;
  z: GimmickRange;
  gmax: GimmickRange;
  tera: GimmickRange;
  /** Across all gimmicks in a box. */
  total: GimmickRange;
}

/** What one slot of a box is planned to carry. Decided before the slot is built,
 *  so a minimum is a guarantee rather than a hope. */
export type LegendaryClass = 'restricted' | 'subLegendary' | 'ultraBeast' | 'mythical';

export interface SlotPlan {
  form?: 'mega' | 'z' | 'gmax';
  legend?: LegendaryClass;
  tera: boolean;
}

export interface Dataset {
  source: string;
  species: Record<string, SpeciesData>;
  moves: Record<string, MoveData>;
  learnsets: Record<string, string[]>;
  scores: Scores;
  /** Curated competitive item pool, with the generation each item arrived in. */
  items?: Record<string, ItemData>;
}

/** Everything a box depends on. This is exactly what travels in the URL. */
export interface Settings {
  seed: string;
  /** How many boxes to generate (1 = one shared pool, 2 = one per player). */
  boxes: 1 | 2;
  /** Pokémon per box. */
  size: number;
  doubles: boolean;
  target: number;
  fullyEvolvedOnly: boolean;
  /** How many of each legendary class a box carries; `max: 0` means none. */
  legendary: {
    restricted: GimmickRange;
    subLegendary: GimmickRange;
    ultraBeast: GimmickRange;
    mythical: GimmickRange;
  };
  /** Never hand the same item to two mons in one box. */
  itemClause: boolean;
  /** Keep the two boxes free of duplicate species. */
  uniqueAcrossBoxes: boolean;
  /** Only hand out items that exist in the selected generations. Off by default,
   *  because a rental-box draft is more fun with the good item available. */
  strictItems: boolean;
  /** How many of each gimmick a box may/must carry. `max: 0` turns it off. */
  gimmicks: GimmickSettings;
  labels: [string, string];
  /** How many times "generate" has been pressed on this seed. Part of the RNG
   *  derivation, so the same seed steps through the same series of boxes. */
  run: number;
  /** How many times each slot has been re-rolled, indexed by slot. Replaying them
   *  reproduces the box without putting any Pokémon in the URL. */
  rerolls: number[];
  /** Which generations the pool may draw from. */
  gens: number[];
}

export interface ScoreBreakdown {
  speed: number;
  bulk: number;
  ability: number;
  item: number;
  moves: number;
}

export interface DraftMon {
  species: string;
  /** Set only for Mega/Gmax: the species the paste has to name (Charizard, not
   *  Charizard-Mega-X), because Showdown derives the form from the stone. */
  baseSpecies?: string;
  types: string[];
  ability: string;
  item: string;
  nature: string;
  /** HP, Atk, Def, SpA, SpD, Spe. */
  evs: number[];
  moves: string[];
  /** Terastallisation type, when the box allows it. */
  tera?: string;
  score: number;
  breakdown: ScoreBreakdown;
  attempts: number;
}

export interface DraftBox {
  label: string;
  mons: DraftMon[];
  /** Which gimmick each slot was planned to carry, so a re-roll keeps it. */
  plan?: SlotPlan[];
  /** Species that could not reach the target score and were skipped. */
  rejected: string[];
}

export const WEATHERS = ['sun', 'rain', 'sand', 'hail'] as const;
export const STAT_NAMES = ['HP', 'Atk', 'Def', 'SpA', 'SpD', 'Spe'] as const;
