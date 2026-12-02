// Loads the generations the settings ask for and merges them into one dataset.
//
// Each generation is a separate JSON asset fetched on demand, so selecting only
// Gen 6 downloads only Gen 6. Gen 6 wins for anything it already contains: a
// Kanto mon keeps its Gen 6 learnset rather than picking up Gen 9 moves.
import type { Dataset, MoveData, Scores, SpeciesData } from './types.ts';
import gen1Url from './gen1.json?url';
import gen2Url from './gen2.json?url';
import gen3Url from './gen3.json?url';
import gen4Url from './gen4.json?url';
import gen5Url from './gen5.json?url';
import gen6Url from './gen6.json?url';
import gen7Url from './gen7.json?url';
import gen8Url from './gen8.json?url';
import gen9Url from './gen9.json?url';
import itemsUrl from './items.json?url';
import scoringUrl from './scoring.json?url';

export const AVAILABLE_GENERATIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

const GEN_URLS: Record<number, string> = {
  1: gen1Url,
  2: gen2Url,
  3: gen3Url,
  4: gen4Url,
  5: gen5Url,
  6: gen6Url,
  7: gen7Url,
  8: gen8Url,
  9: gen9Url,
};

interface GenData {
  species: Record<string, SpeciesData>;
  moves: Record<string, MoveData>;
  learnsets: Record<string, string[]>;
}

const genCache = new Map<number, Promise<GenData>>();
let scoringCache: Promise<Scores> | null = null;
let itemsCache: Promise<Dataset['items']> | null = null;

function loadItems(): Promise<Dataset['items']> {
  if (!itemsCache) {
    itemsCache = fetch(itemsUrl).then((response) => response.json() as Promise<Dataset['items']>);
  }
  return itemsCache;
}

function loadGen(gen: number): Promise<GenData> {
  const url = GEN_URLS[gen];
  if (!url) return Promise.reject(new Error(`Generation ${gen} isn't available`));
  let promise = genCache.get(gen);
  if (!promise) {
    promise = fetch(url).then((response) => response.json() as Promise<GenData>);
    genCache.set(gen, promise);
  }
  return promise;
}

function loadScoring(): Promise<Scores> {
  if (!scoringCache) {
    scoringCache = fetch(scoringUrl).then((response) => response.json() as Promise<Scores>);
  }
  return scoringCache;
}

export async function loadDataset(gens: readonly number[]): Promise<Dataset> {
  // No generations ticked means "all of them", not "none".
  const picked = [...new Set(gens)].sort((a, b) => a - b);
  const wanted = picked.length === 0 ? [...AVAILABLE_GENERATIONS] : picked;

  const [scores, items, ...loaded] = await Promise.all([
    loadScoring(),
    loadItems(),
    ...wanted.map(loadGen),
  ]);

  const species: Record<string, SpeciesData> = {};
  const moves: Record<string, MoveData> = {};
  const learnsets: Record<string, string[]> = {};

  for (const data of loaded) {
    for (const [name, entry] of Object.entries(data.species)) {
      if (!species[name]) species[name] = entry;
    }
    for (const [name, entry] of Object.entries(data.moves)) {
      if (!moves[name]) moves[name] = entry;
    }
    for (const [name, entry] of Object.entries(data.learnsets)) {
      if (!learnsets[name]) learnsets[name] = entry;
    }
  }

  return {
    source: `generations ${wanted.join(', ')}`,
    species,
    moves,
    learnsets,
    scores,
    items,
  };
}
