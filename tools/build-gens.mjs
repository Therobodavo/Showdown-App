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

// The dex maps stones to the form they produce; invert it so each form knows the
// stone it needs. This covers Megas and Primals (Red Orb, Blue Orb).
const stoneForForm = {};
for (const item of Dex.items.all()) {
  // `megaStone` is a map of base species -> forme, so one stone can cover a split
  // Mega (Charizardite X -> Charizard-Mega-X).
  for (const forme of Object.values(item.megaStone ?? {})) stoneForForm[forme] = item.name;
}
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

// The raw learnset tables list a move's sources across every generation (`"9M"`,
// `"3L13"`, …). A format only allows what was obtainable in its own dex: a Gen 9
// ladder rejects a move whose only sources are Gen 7, and a Gen 3 ladder rejects a
// Gen 4 tutor move. Keeping only moves with a source in the format's generation is
// the conservative reading — it can drop a transfer-only option, never add an
// illegal one.
//
// `V` is a Virtual Console transfer, and a move whose only source is one forces the
// Hidden Ability (the validator enforces that), so from Gen 3 on it is dropped too:
// a random ability draw would otherwise make half of those sets illegal.
function learnedInGen(sources, gen) {
  return (sources ?? []).some((source) => {
    if (Number.parseInt(source, 10) !== gen) return false;
    if (gen >= 3 && source.charAt(1) === 'V') return false;
    return true;
  });
}

// A ladder's ban list names tiers (`-tag:duber`), so the tier has to be the tag
// Showdown uses. Parentheses mean "carried over from an earlier generation" — the
// validator still counts `(OU)` as OU, and banning OU in a lower tier has to catch
// it too.
function tierTag(tier) {
  if (!tier || tier === 'Illegal') return undefined;
  return tier.replace(/[()]/g, '');
}

// Tiers are what a ladder's `-tag:duber` style bans are keyed on, and the doubles
// ladder's tags differ from the singles ladder's, so both are kept.
function tierFlags(mon) {
  return {
    tier: tierTag(mon.tier),
    doublesTier: tierTag(mon.doublesTier),
  };
}

// An item is only usable in a generation it was obtainable in. `Enigma Berry`
// arrived in Gen 3 but was unreleased there, so its `gen` (3) is not enough: the
// generator needs the generations where the dex actually calls it standard.
function standardGens(name) {
  const gens = [];
  for (let gen = 1; gen <= 9; gen += 1) {
    const item = Dex.forGen(gen).items.get(name);
    if (item?.exists && !item.isNonstandard) gens.push(gen);
  }
  return gens;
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
let filtered = 0;
for (const name of Object.keys(gen6.species)) {
  const mon = gen6Dex.species.get(name);
  const draftable =
    mon && !mon.isNonstandard && !mon.battleOnly && mon.forme !== 'Gmax' && !/-Totem$/.test(name);
  if (!draftable) {
    delete gen6.species[name];
    delete gen6.learnsets[name];
    dropped += 1;
    continue;
  }

  // Owen's dump predates the tags, so they are added from the same source here.
  const requiredItem = mon.requiredItem ?? mon.requiredItems?.[0];
  const flags = {
    ...legendaryFlags(mon),
    ...tierFlags(mon),
    // Owen's dump has the modern ability list (Weezing carries Stench), which a
    // Gen 6 ladder rejects, so the generation's own list wins.
    abilities: [mon.abilities[0] ?? '', mon.abilities[1] ?? '', mon.abilities.H ?? ''],
    // Uniqueness counts families, and an item-form pastes as its base species with
    // the item that gives it its type.
    family: mon.baseSpecies !== mon.name ? mon.baseSpecies : undefined,
    item: requiredItem || undefined,
    base: requiredItem ? mon.baseSpecies : undefined,
  };
  const entry = gen6.species[name];
  if (Object.entries(flags).some(([key, value]) => entry[key] !== value)) {
    gen6.species[name] = { ...entry, ...flags };
    tagged += 1;
  }

  // Owen's dump predates the per-generation learnset filter, so it carries moves
  // from later games. Drop everything that Gen 6 itself could not teach.
  const sources = (await gen6Dex.learnsets.get(mon.name))?.learnset ?? {};
  const kept = (gen6.learnsets[name] ?? []).filter((moveName) => {
    const move = gen6Dex.moves.get(moveName);
    return Boolean(move) && learnedInGen(sources[move.id], 6);
  });
  if (kept.length !== (gen6.learnsets[name] ?? []).length) {
    gen6.learnsets[name] = kept;
    filtered += 1;
  }
}
// Owen's dump predates Mega Evolutions' forms entirely, and Gen 6 is where they
// live, so they're added here with the stone each one needs.
let megas = 0;
for (const mon of gen6Dex.species) {
  const stone = stoneForForm[mon.name];
  if (!stone || gen6.species[mon.name] || mon.isNonstandard) continue;

  gen6.species[mon.name] = {
    num: mon.num,
    types: [...mon.types],
    abilities: [mon.abilities[0] ?? '', mon.abilities[1] ?? '', mon.abilities.H ?? ''],
    baseStats: { ...mon.baseStats },
    hasEvos: false,
    ...legendaryFlags(mon),
    ...tierFlags(mon),
    mega: true,
    base: mon.battleOnly ?? mon.baseSpecies,
    stone,
  };

  const learnset = await gen6Dex.learnsets.get(mon.battleOnly ?? mon.baseSpecies);
  const moves = new Set();
  for (const id of Object.keys(learnset?.learnset ?? {})) {
    const move = gen6Dex.moves.get(id);
    if (move && gen6.scores.moveScores[move.name] !== undefined && learnedInGen(learnset.learnset[id], 6)) {
      moves.add(move.name);
    }
  }
  gen6.learnsets[mon.name] = [...moves].sort();
  megas += 1;
}

if (dropped > 0 || tagged > 0 || filtered > 0 || megas > 0) {
  writeFileSync(path.join(outDir, 'gen6.json'), JSON.stringify(gen6));
  console.log(
    `updated src/data/gen6.json: ${dropped} form(s) dropped, ${tagged} tagged, ` +
      `${filtered} learnset(s) pruned, ${megas} mega form(s) added`,
  );
}

const scores = mergeScores(gen6.scores, extra);

// Items: the pool is a curated list, not everything in the dex — the dex contains
// Potions, TMs and Poké Balls, none of which belong in a draft. Owen's 70 stay,
// items-extra.json adds the competitive entries introduced later, and each item
// carries the generation it arrived in so an older pool can't hand out a
// Booster Energy.
const itemExtras = JSON.parse(readFileSync(path.join(outDir, 'items-extra.json'), 'utf8')).items;
const items = {};
const dexItems = Dex.items;

for (const name of Object.keys(scores.itemScores)) {
  const gens = standardGens(name);
  items[name] = { gen: gens[0] ?? dexItems.get(name)?.gen ?? 6, ...(gens.length > 0 ? { gens } : {}) };
}
for (const [name, entry] of Object.entries(itemExtras)) {
  if (!dexItems.get(name)) {
    console.warn(`items-extra.json: "${name}" is not an item in the dex`);
    continue;
  }
  const gens = standardGens(name);
  scores.itemScores[name] = entry.score;
  items[name] = { gen: gens[0] ?? entry.gen, ...(gens.length > 0 ? { gens } : {}) };
}
// Mega stones only ever arrive on the mega they belong to, so they stay out of the
// general pool (the `mega` tag filters them out of drawItem). One score for all of
// them: a stone costs an item slot and buys a form whose own stats already count.
const stoneNames = [...new Set(Object.values(stoneForForm))];
for (const name of stoneNames) {
  const entry = dexItems.get(name);
  if (!entry) continue;
  const gens = standardGens(name);
  if (scores.itemScores[name] === undefined) scores.itemScores[name] = 4;
  items[name] = { gen: gens[0] ?? entry.gen ?? 6, ...(gens.length > 0 ? { gens } : {}), tags: ['mega'] };
}

// Z-Crystals: the generic ones name their type (Electrium Z -> Electric). The
// species-specific crystals (Mewnium, Pikanium and friends) are left out — they
// only work on one mon and would be dead items everywhere else.
const zTypes = {
  Normalium: 'Normal',
  Firium: 'Fire',
  Waterium: 'Water',
  Electrium: 'Electric',
  Grassium: 'Grass',
  Icium: 'Ice',
  Fightinium: 'Fighting',
  Poisonium: 'Poison',
  Groundium: 'Ground',
  Flyinium: 'Flying',
  Psychium: 'Psychic',
  Buginium: 'Bug',
  Rockium: 'Rock',
  Ghostium: 'Ghost',
  Dragonium: 'Dragon',
  Darkinium: 'Dark',
  Steelium: 'Steel',
  Fairium: 'Fairy',
};
for (const item of Dex.items.all()) {
  if (item.zMove !== true) continue;
  const type = zTypes[item.name.replace(/ Z$/, '')];
  if (!type) continue;
  if (scores.itemScores[item.name] === undefined) scores.itemScores[item.name] = 2;
  items[item.name] = { gen: 7, gens: [7], tags: ['z'], zType: type };
}

// A few items are assigned by the generator itself rather than drawn from the
// pool: a "Boosting Item" becomes the type booster for the mon's attacks, and a
// Figy Berry becomes Iapapa for a nature that dislikes it. Without an entry here
// they exist in boxes but not in the data, so a shared link can't name them.
for (const item of [...new Set([...Object.values(scores.boostingItems ?? {}), 'Iapapa Berry'])]) {
  if (!items[item]) {
    const gens = standardGens(item);
    items[item] = { gen: gens[0] ?? Dex.items.get(item)?.gen ?? 4, ...(gens.length > 0 ? { gens } : {}) };
  }
  if (scores.itemScores[item] === undefined) scores.itemScores[item] = 1;
}

// Items a form requires (plates, memories, masks) are never drawn at random — the
// form brings them — but they still need a score or the set fails validation.
for (const mon of Dex.species.all()) {
  const required = mon.requiredItem ?? mon.requiredItems?.[0];
  if (!required) continue;
  if (scores.itemScores[required] === undefined) scores.itemScores[required] = 2;
  if (!items[required]) {
    const gens = standardGens(required);
    items[required] = { gen: gens[0] ?? Dex.items.get(required)?.gen ?? 6, ...(gens.length > 0 ? { gens } : {}), tags: ['form'] };
  }
}

writeFileSync(path.join(outDir, 'items.json'), JSON.stringify(items));
console.log(`wrote src/data/items.json (${Object.keys(items).length} curated items)`);
writeFileSync(path.join(outDir, 'scoring.json'), JSON.stringify(scores));
console.log(
  `wrote src/data/scoring.json (${Object.keys(scores.moveScores).length} move scores, ` +
    `${Object.keys(scores.abilityScores).length} ability scores)`,
);

function encode(value) {
  return JSON.stringify(value);
}

// The four classes are separate settings, so they're separate flags. Only written
// when true, so the common case costs nothing.
function legendaryFlags(mon) {
  const tags = mon.tags ?? [];
  return {
    restricted: tags.includes('Restricted Legendary') || undefined,
    subLegendary: tags.includes('Sub-Legendary') || undefined,
    ultraBeast: tags.includes('Ultra Beast') || undefined,
    mythical: tags.includes('Mythical') || undefined,
  };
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

    const stone = stoneForForm[mon.name];
    const isMega = Boolean(stone);
    const isGmax = mon.forme === 'Gmax' || /-Gmax$/.test(mon.name);
    // Megas and Gmax are drafted only when their setting allows them; every other
    // in-battle form stays out entirely.
    if (!isMega && !isGmax) {
    // Forms you transform INTO mid-battle, not mons you draft: Megas, Primals and
    // Eternamax (battleOnly), Gmax (its own forme), and Totems. These come back
    // with the mechanics settings. Deliberately not `changesFrom`, which also
    // covers forms that are legitimately drafted — Landorus-Therian, Rotom-Wash,
    // the Silvally types, Calyrex-Shadow.
      if (mon.battleOnly) continue;
      if (/-Totem$/.test(mon.name)) continue;
    }
    // Forms that only exist while holding a specific item — Arceus plates,
    // Silvally memories, Giratina-Origin, Zacian-Crowned, Ogerpon's masks. The box
    // hands out random items, so the form and the item would contradict each
    // other. Rotom's appliances and the Calyrex fusions use key items, not held
    // ones, so they stay.
    // A form that only exists while holding a particular item (Silvally's
    // memories, Arceus' plates, Zacian-Crowned, Ogerpon's masks) is drafted as the
    // form with that item, exactly like a Mega. `item` forces the held item, so the
    // type and the item can never disagree.
    const requiredItem = mon.requiredItem ?? mon.requiredItems?.[0];

    species[mon.name] = {
      num: mon.num,
      types: [...mon.types],
      abilities: [mon.abilities[0] ?? '', mon.abilities[1] ?? '', mon.abilities.H ?? ''],
      baseStats: { ...mon.baseStats },
      hasEvos: Boolean(mon.evos?.length),
      ...legendaryFlags(mon),
      ...tierFlags(mon),
      // A Mega is drafted as its base species holding its stone; the form only
      // decides the stats. `base` is what the paste has to name.
      mega: isMega || undefined,
      gmax: isGmax || undefined,
      base: isMega || isGmax ? (mon.battleOnly ?? mon.changesFrom ?? mon.baseSpecies) : undefined,
      stone: stone || undefined,
      item: requiredItem || undefined,
      // The family is what uniqueness counts: Silvally and Silvally-Bug are the same
      // Pokémon, so a box may never hold both.
      family: mon.baseSpecies !== mon.name ? mon.baseSpecies : undefined,
      // An item-form pastes as its base species holding the item, the way a Mega
      // pastes as its base species holding the stone.
      base: requiredItem ? mon.baseSpecies : undefined,
    };

    pending += 1;
    // A Mega or Gmax form inherits the base species' learnset; asking the dex for
    // the forme's own name returns nothing.
    const learnFrom = isMega || isGmax ? (mon.battleOnly ?? mon.changesFrom ?? mon.baseSpecies) : mon.name;
    const learnset = await gen.learnsets.get(learnFrom);
    const names = new Set();
    for (const moveId of Object.keys(learnset?.learnset ?? {})) {
      const move = gen.moves.get(moveId);
      if (move && moves[move.name] && learnedInGen(learnset.learnset[moveId], num)) names.add(move.name);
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
