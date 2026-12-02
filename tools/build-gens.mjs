// Builds src/data/gen*.json from @pkmn/data, so nothing the site ships depends on
// OwenThing/. The hand-tuned scoring tables are the one thing taken from the
// original work: they were extracted once into src/data/scoring.json.
//
// Run: npm run data:gens
import { Dex } from '@pkmn/dex';
import { Generations } from '@pkmn/data';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'src', 'data');
mkdirSync(outDir, { recursive: true });

const gens = new Generations(Dex);
// Gen 6 keeps its original extraction (src/data/gen6.json); the rest are built here.
const GENERATIONS = [1, 2, 3, 4, 5, 7, 8, 9];

// Scoring tables come from the Gen 6 dataset once, then are shared by every gen.
// scoring-extra.json is the hand-authored half: scores for everything introduced
// after Gen 6, written to Owen's scale because it had no entry and scored 0.
const gen6 = JSON.parse(readFileSync(path.join(outDir, 'gen6.json'), 'utf8'));
const extra = JSON.parse(readFileSync(path.join(outDir, 'scoring-extra.json'), 'utf8'));

function toSet(list) {
  return Object.fromEntries((list ?? []).map((key) => [key, true]));
}

function mergeScores(base, more) {
  const merged = { ...base };
  merged.moveScores = { ...base.moveScores, ...more.moveScores };
  merged.abilityScores = { ...base.abilityScores, ...more.abilityScores };
  merged.abilityBoosts = { ...base.abilityBoosts, ...more.abilityBoosts };
  for (const key of ['physicalSetup', 'specialSetup', 'defensiveSetup', 'fixedDamageMoves']) {
    merged[key] = { ...base[key], ...toSet(more[key]) };
  }
  merged.redundantMoves = { ...base.redundantMoves };
  for (const [category, list] of Object.entries(more.redundantMoves ?? {})) {
    merged.redundantMoves[category] = { ...(base.redundantMoves[category] ?? {}), ...toSet(list) };
  }
  for (const key of ['weatherSetters', 'weatherBenefiters']) {
    merged[key] = { ...base[key] };
    for (const [weather, entries] of Object.entries(more[key] ?? {})) {
      merged[key][weather] = { ...(base[key][weather] ?? {}), ...entries };
    }
  }
  return merged;
}

// Owen's Gen 6 extraction predates these rules and still contains a form like
// Giratina-Origin, which only exists while holding the Griseous Orb. Apply the
// same filter so every generation means the same thing by "a mon you can draft".
const gen6Dex = gens.get(6);
let dropped = 0;
let tagged = 0;
for (const name of Object.keys(gen6.species)) {
  const mon = gen6Dex.species.get(name);
  const draftable =
    mon &&
    !mon.isNonstandard &&
    !mon.battleOnly &&
    mon.forme !== 'Gmax' &&
    !/-Totem$/.test(name) &&
    !mon.requiredItem &&
    !mon.requiredItems?.length;
  if (!draftable) {
    delete gen6.species[name];
    delete gen6.learnsets[name];
    dropped += 1;
    continue;
  }

  // Owen's dump predates the tags, so they are added from the same source here.
  const legendary = legendaryOf(mon) || undefined;
  const mythical = mythicalOf(mon) || undefined;
  if (gen6.species[name].legendary !== legendary || gen6.species[name].mythical !== mythical) {
    gen6.species[name] = { ...gen6.species[name], legendary, mythical };
    tagged += 1;
  }
}
if (dropped > 0 || tagged > 0) {
  writeFileSync(path.join(outDir, 'gen6.json'), JSON.stringify(gen6));
  console.log(`updated src/data/gen6.json: ${dropped} form(s) dropped, ${tagged} species tagged`);
}

const scores = mergeScores(gen6.scores, extra);
writeFileSync(path.join(outDir, 'scoring.json'), JSON.stringify(scores));
console.log(
  `wrote src/data/scoring.json (${Object.keys(scores.moveScores).length} move scores, ` +
    `${Object.keys(scores.abilityScores).length} ability scores)`,
);

function encode(value) {
  return JSON.stringify(value);
}

function legendaryOf(mon) {
  const tags = mon.tags ?? [];
  // Ultra Beasts sit with the legends in practice: no evolution, no breeding, one
  // per run. Paradox mons are not included — they breed and evolve normally.
  return (
    tags.includes('Restricted Legendary') || tags.includes('Sub-Legendary') || tags.includes('Ultra Beast')
  );
}

function mythicalOf(mon) {
  return (mon.tags ?? []).includes('Mythical');
}

for (const num of GENERATIONS) {
  const gen = gens.get(num);

  const moves = {};
  for (const move of gen.moves) {
    if (move.isNonstandard) continue;
    if (!move.name || !move.type || !move.category) continue;
    const multihit = Array.isArray(move.multihit) ? move.multihit[move.multihit.length - 1] : (move.multihit ?? 0);
    moves[move.name] = {
      type: move.type,
      category: move.category,
      basePower: move.basePower ?? 0,
      // `1` is the original dump's code for "never misses".
      accuracy: move.accuracy === true ? 1 : (move.accuracy ?? 1),
      hasSecondary: Boolean(move.secondary),
      contact: Boolean(move.flags?.contact),
      punch: Boolean(move.flags?.punch),
      bite: Boolean(move.flags?.bite),
      recoil: Boolean(move.recoil || move.hasCrashDamage),
      multihit,
      pulse: Boolean(move.flags?.pulse),
      heal: Boolean(move.flags?.heal),
      priority: move.priority ?? 0,
      target: move.target === 'allAdjacentFoes' ? 2 : move.target === 'allAdjacent' ? 1 : 0,
      num: move.num,
    };
  }

  // Cosmetic variants (Pikachu-Hoenn, Vivillon patterns) and battle-only formes
  // (Megas, Gmax) are separate entries in the dex but not separate mons to draft.
  const cosmetic = new Set();
  for (const mon of gen.species) {
    for (const forme of mon.cosmeticFormes ?? []) cosmetic.add(forme);
  }

  const species = {};
  const learnsets = {};
  let pending = 0;

  for (const mon of gen.species) {
    if (mon.isNonstandard) continue;
    if (!mon.name || !mon.types?.length || mon.num <= 0) continue;
    if (cosmetic.has(mon.name)) continue;
    // Forms you transform INTO mid-battle, not mons you draft: Megas, Primals and
    // Eternamax (battleOnly), Gmax (its own forme), and Totems. These come back
    // with the mechanics settings. Deliberately not `changesFrom`, which also
    // covers forms that are legitimately drafted — Landorus-Therian, Rotom-Wash,
    // the Silvally types, Calyrex-Shadow.
    if (mon.battleOnly) continue;
    if (mon.forme === 'Gmax') continue;
    if (/-Totem$/.test(mon.name)) continue;
    // Forms that only exist while holding a specific item — Arceus plates,
    // Silvally memories, Giratina-Origin, Zacian-Crowned, Ogerpon's masks. The box
    // hands out random items, so the form and the item would contradict each
    // other. Rotom's appliances and the Calyrex fusions use key items, not held
    // ones, so they stay.
    if (mon.requiredItem || mon.requiredItems?.length) continue;

    species[mon.name] = {
      num: mon.num,
      types: [...mon.types],
      abilities: [mon.abilities[0] ?? '', mon.abilities[1] ?? '', mon.abilities.H ?? ''],
      baseStats: { ...mon.baseStats },
      hasEvos: Boolean(mon.evos?.length),
      // Only written when true, so the common case costs nothing.
      legendary: legendaryOf(mon) || undefined,
      mythical: mythicalOf(mon) || undefined,
    };

    pending += 1;
    const learnset = await gen.learnsets.get(mon.name);
    const names = new Set();
    for (const moveId of Object.keys(learnset?.learnset ?? {})) {
      const move = gen.moves.get(moveId);
      if (move && moves[move.name]) names.add(move.name);
    }
    learnsets[mon.name] = [...names].sort();
  }

  const payload = { gen: num, species, moves, learnsets };
  const file = path.join(outDir, `gen${num}.json`);
  writeFileSync(file, encode(payload));
  const kb = (statSync(file).size / 1024).toFixed(0);
  console.log(
    `wrote src/data/gen${num}.json: ${pending} species, ${Object.keys(moves).length} moves, ${kb} KB`,
  );
}
