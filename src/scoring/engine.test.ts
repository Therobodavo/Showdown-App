import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Dataset, Settings } from '../data/types.ts';
import { generate, generateBox, reroll } from './engine.ts';
import { Dex } from '@pkmn/sim';
import { challengeCommand, exportPaste, scoreSkipped, showdownFormat, SHOWDOWN_FORMATS } from './format.ts';
import { parseSettings, serializeSettings } from '../config.ts';
import { clampSettings, formatRules, generateLegal, locksFromRules } from './legal.ts';
import { decodeBoxes, encodeBoxes } from '../share.ts';
import { parsePaste } from '../import.ts';
import { scoreSet } from './score.ts';
import { spriteUrls } from '../sprites.ts';
import { numResistances, numWeaknesses, typeEffectiveness } from './typechart.ts';

function readJson<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8')) as T;
}

const dataset = readJson<Dataset>('gen6.json');
const itemData = readJson<Dataset['items']>('items.json');

/** The built dataset for a generation, plus the shared scores/items (only Owen's
 *  Gen 6 dump carries its own scoring tables). */
function datasetFor(gen: number): Dataset {
  const raw = readJson<Dataset>(`gen${gen}.json`);
  return { ...raw, scores: raw.scores ?? dataset.scores, items: itemData };
}
const fixture = readJson<{
  types: string[];
  single: Record<string, Record<string, number>>;
  defensive: Array<{ t1: string; t2: string; weak: number; resist: number }>;
}>('typechart-fixture.json');

const base: Settings = {
  boxes: 1,
  size: 6,
  doubles: true,
  target: 55,
  fullyEvolvedOnly: false,
  legendary: {
    restricted: { min: 0, max: 1 },
    subLegendary: { min: 0, max: 1 },
    ultraBeast: { min: 0, max: 1 },
    mythical: { min: 0, max: 1 },
  },
  itemClause: true,
  uniqueAcrossBoxes: true,
  gimmicks: {
    mega: { min: 0, max: 1 },
    z: { min: 0, max: 1 },
    gmax: { min: 0, max: 1 },
    tera: { min: 0, max: 1 },
    total: { min: 0, max: 6 },
  },
  labels: ['', ''],
  formatId: '',
  skipScore: false,
  gens: [6],
};

test('type effectiveness matches the Lua implementation for all 18x18 pairs', () => {
  for (const moveType of fixture.types) {
    for (const defenderType of fixture.types) {
      assert.equal(
        typeEffectiveness(dataset.scores.typeChart, moveType, defenderType, ''),
        fixture.single[moveType][defenderType],
        `${moveType} attacking ${defenderType}`,
      );
    }
  }
});

test('weakness and resistance counts match the Lua implementation', () => {
  for (const row of fixture.defensive) {
    assert.equal(
      numWeaknesses(dataset.scores.typeChart, row.t1, row.t2),
      row.weak,
      `weaknesses for ${row.t1}/${row.t2 || '-'}`,
    );
    assert.equal(
      numResistances(dataset.scores.typeChart, row.t1, row.t2),
      row.resist,
      `resistances for ${row.t1}/${row.t2 || '-'}`,
    );
  }
});

const signature = (boxes: ReturnType<typeof generate>) =>
  boxes.flatMap((box) => box.mons.map((mon) => mon.species)).sort().join(',');

test('generating twice gives two different boxes', () => {
  // Deliberate: the same link in two hands must not build the same box.
  const first = generate(base, dataset);
  const second = generate(base, dataset);
  assert.equal(first[0].mons.length, base.size);
  assert.notEqual(signature(first), signature(second));
});

test('a share link restores the exact box it was made from', () => {
  // The real app loads the merged pool; item names come from it.
  const full = {
    ...dataset,
    items: readJson<Record<string, { gen: number; tags?: string[] }>>('items.json'),
    scores: readJson<Dataset['scores']>('scoring.json'),
  };
  const boxes = generate({ ...base, boxes: 2, size: 6 }, full);
  const restored = decodeBoxes(encodeBoxes(boxes, full), full, { ...base, boxes: 2, size: 6 });
  assert.ok(restored, 'payload should decode');
  const shape = (value: typeof boxes) =>
    value.map((box) =>
      box.mons.map((mon) => [mon.species, mon.item, mon.ability, mon.nature, mon.moves, mon.tera ?? '']),
    );
  assert.deepEqual(shape(restored as typeof boxes), shape(boxes));
  // EVs survive exactly; scores are stored at the one decimal the card shows.
  const shown = (value: typeof boxes) =>
    value.map((box) => box.mons.map((mon) => [mon.evs, mon.score.toFixed(1), mon.breakdown.moves.toFixed(1)]));
  assert.deepEqual(shown(restored as typeof boxes), shown(boxes));
  assert.deepEqual(restored?.[1].label, boxes[1].label);
  for (const box of restored ?? []) assert.equal(box.mons.length, 6);
});

test('a share payload stays short enough to paste in a chat message', () => {
  const full = {
    ...dataset,
    items: readJson<Record<string, { gen: number; tags?: string[] }>>('items.json'),
    scores: readJson<Dataset['scores']>('scoring.json'),
  };
  // Discord truncates at 2000, so a single 30-mon box has to fit in that.
  const boxes = generate({ ...base, boxes: 1, size: 30 }, full);
  const payload = encodeBoxes(boxes, full);
  assert.ok(payload.length < 800, `payload is ${payload.length} chars`);

  const pair = generate({ ...base, boxes: 2, size: 10 }, full);
  assert.ok(encodeBoxes(pair, full).length < 600, 'two boxes of ten should stay small');

  // The ceiling that matters: Discord truncates at 2000, and two boxes of 30
  // is the largest draft the app offers.
  const biggest = generate({ ...base, boxes: 2, size: 30 }, full);
  assert.ok(encodeBoxes(biggest, full).length < 1600, 'two boxes of thirty must fit in a message');
});

test('splitting scores out of the link loses nothing', () => {
  const full = {
    ...dataset,
    items: readJson<Record<string, { gen: number; tags?: string[] }>>('items.json'),
    scores: readJson<Dataset['scores']>('scoring.json'),
  };
  const settings: Settings = { ...base, boxes: 2, size: 16 };
  // Several boxes, not one: a lone rare interaction (a Flame Orb that halves
  // Attack, say) is easy to miss in a single draw.
  for (let round = 0; round < 4; round += 1) {
    const boxes = generate(settings, full);
    const restored = decodeBoxes(encodeBoxes(boxes, full), full, settings);
    assert.ok(restored);
    const shape = (value: typeof boxes) =>
      value.map((box) =>
        box.mons.map((mon) => [
          mon.species,
          mon.item,
          mon.ability,
          mon.nature,
          mon.moves.join(','),
          mon.evs.join(','),
          mon.tera ?? '',
          mon.score.toFixed(2),
          [mon.breakdown.speed, mon.breakdown.bulk, mon.breakdown.ability, mon.breakdown.item, mon.breakdown.moves]
            .map((part) => part.toFixed(2))
            .join('/'),
        ]),
      );
    assert.deepEqual(shape(restored as typeof boxes), shape(boxes));
  }
});

test('scoring a finished set reproduces the generator', () => {
  const full = {
    ...dataset,
    items: readJson<Record<string, { gen: number; tags?: string[] }>>('items.json'),
    scores: readJson<Dataset['scores']>('scoring.json'),
  };
  let checked = 0;
  let exact = 0;
  const misses: string[] = [];
  for (let round = 0; round < 6; round += 1) {
    for (const box of generate({ ...base, boxes: 2, size: 8 }, full)) {
      for (const mon of box.mons) {
        checked += 1;
        const scored = scoreSet(full, base, mon);
        if (Math.abs(scored.score - mon.score) < 1e-9) exact += 1;
        else misses.push(`${mon.species} @ ${mon.item}: ${mon.score} vs ${scored.score}`);
      }
    }
  }
  assert.ok(checked > 50, `only ${checked} sets checked`);
  assert.deepEqual(misses.slice(0, 5), []);
  assert.equal(exact, checked);
});

test('a pasted team imports back to the same sets', () => {
  const full = {
    ...dataset,
    items: readJson<Record<string, { gen: number; tags?: string[] }>>('items.json'),
    scores: readJson<Dataset['scores']>('scoring.json'),
  };
  const [box] = generate({ ...base, size: 6 }, full, 'import-test');
  const { boxes: imported, notes } = parsePaste(exportPaste(box, 6), full, base);
  assert.deepEqual(notes, []);
  assert.equal(imported.length, 1);
  const shape = (mons: typeof box.mons) =>
    mons.map((mon) => [mon.species, mon.item, mon.ability, mon.nature, mon.evs, mon.moves, mon.tera ?? '']);
  assert.deepEqual(shape(imported[0].mons), shape(box.mons));
});

test('an appended data build keeps links working, a shrunk one does not', () => {
  const full = {
    ...dataset,
    items: readJson<Record<string, { gen: number; tags?: string[] }>>('items.json'),
    scores: readJson<Dataset['scores']>('scoring.json'),
  };
  const payload = encodeBoxes(generate(base, full), full);
  // Append-only edits leave every existing index alone.
  const grown = { ...full, moves: { ...full.moves, 'Brand New Move': Object.values(full.moves)[0] } };
  assert.ok(decodeBoxes(payload, grown, base), 'appending must not invalidate a link');
  const shrunk = { ...full, species: { ...full.species } };
  delete shrunk.species.Abra;
  assert.equal(decodeBoxes(payload, shrunk, base), null);
});

test('a share link from a different data build is refused', () => {
  const full = {
    ...dataset,
    items: readJson<Record<string, { gen: number; tags?: string[] }>>('items.json'),
    scores: readJson<Dataset['scores']>('scoring.json'),
  };
  const payload = encodeBoxes(generate(base, full), full);
  // Same payload, one fewer species: the fingerprint no longer matches, so the
  // link must fail instead of resolving indices to the wrong Pokémon.
  const shrunk = { ...full, species: { ...full.species } };
  delete shrunk.species.Abra;
  assert.equal(decodeBoxes(payload, shrunk, base), null);
});

test('a damaged share link decodes to nothing rather than a half box', () => {
  const full = {
    ...dataset,
    items: readJson<Record<string, { gen: number; tags?: string[] }>>('items.json'),
    scores: readJson<Dataset['scores']>('scoring.json'),
  };
  const payload = encodeBoxes(generate(base, full), full);
  assert.equal(decodeBoxes('v9.nonsense', full, base), null);
  assert.equal(decodeBoxes(payload.slice(0, payload.length - 12), full, base), null);
});

test('every move and ability the data can reach has a score', () => {
  // A missing entry silently scores 0, which quietly removes status moves from
  // the pool and ranks an ability as worthless. This is the guard against that.
  const scoring = readJson<Dataset['scores']>('scoring.json');
  const unscoredMoves = new Set<string>();
  const unscoredAbilities = new Set<string>();

  for (const gen of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    const data = readJson<Dataset>(`gen${gen}.json`);
    for (const learnset of Object.values(data.learnsets)) {
      for (const move of learnset) if (!(move in scoring.moveScores)) unscoredMoves.add(move);
    }
    for (const mon of Object.values(data.species)) {
      for (const ability of mon.abilities) {
        if (ability && !(ability in scoring.abilityScores)) unscoredAbilities.add(ability);
      }
    }
  }

  assert.deepEqual([...unscoredMoves], []);
  assert.deepEqual([...unscoredAbilities], []);

  // Same guard for the item pool: an unscored item is silently rejected when a
  // set is validated, so a missing number makes the item vanish from boxes.
  const items = readJson<Record<string, unknown>>('items.json');
  const unscoredItems = Object.keys(items).filter((item) => !(item in scoring.itemScores));
  assert.deepEqual(unscoredItems, []);
});

test('every generated set is paste-shaped', () => {
  const box = generateBox(base, dataset, 0);
  const paste = exportPaste(box);
  for (const mon of box.mons) {
    assert.match(paste, new RegExp(`${mon.species.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} @ `));
    // Not necessarily four: Ditto is forced to exactly Transform, and a species can
    // run out of acceptable candidates. Showdown accepts 1-4 moves.
    assert.ok(mon.moves.length >= 1 && mon.moves.length <= 4, `${mon.species} has ${mon.moves.length} moves`);
    assert.ok(mon.evs.reduce((sum, ev) => sum + ev, 0) > 0);
    assert.ok(mon.evs.every((ev) => ev >= 0 && ev <= 252));
  }
});

test('re-rolling a slot changes that mon and nothing else', () => {
  const before = generate(base, dataset, 'reroll-test');
  for (let slot = 0; slot < base.size; slot += 1) {
    const after = reroll(base, dataset, before, 0, slot);
    assert.ok(after, `slot ${slot} should be replaceable`);
    assert.notDeepEqual(after[0].mons[slot], before[0].mons[slot], 'the re-rolled slot should change');
    for (let i = 0; i < base.size; i += 1) {
      if (i === slot) continue;
      assert.deepEqual(after[0].mons[i], before[0].mons[i], `slot ${i} moved when slot ${slot} was re-rolled`);
    }
  }
});

test('a re-roll avoids what the box already holds', () => {
  const settings = { ...base, size: 10 };
  const before = generate(settings, dataset, 'reroll-unique');
  const after = reroll(settings, dataset, before, 0, 2);
  assert.ok(after);
  const species = after[0].mons.map((mon) => mon.species);
  const items = after[0].mons.map((mon) => mon.item);
  assert.equal(new Set(species).size, species.length);
  assert.equal(new Set(items).size, items.length);
});

test('a re-roll never mutates the box it was given', () => {
  const before = generate(base, dataset, 'reroll-copy');
  const snapshot = structuredClone(before);
  reroll(base, dataset, before, 0, 0);
  assert.deepEqual(before, snapshot);
});

test('item clause never gives two mons the same item', () => {
  const box = generateBox({ ...base, size: 12 }, dataset, 0);
  const items = box.mons.map((mon) => mon.item);
  assert.equal(new Set(items).size, items.length);
});

test('two boxes do not share species when uniqueness is on', () => {
  const boxes = generate({ ...base, boxes: 2, size: 8 }, dataset);
  const species = boxes.flatMap((box) => box.mons.map((mon) => mon.species));
  assert.equal(new Set(species).size, species.length);
});

test('two formes of one species are one pick', () => {
  const [a, b] = generate({ ...base, size: 12, boxes: 2, gens: [7, 9], uniqueAcrossBoxes: true }, dataset);
  const seen = new Map<string, string>();
  for (const mon of [...a.mons, ...b.mons]) {
    const family = dataset.species[mon.species]?.family ?? mon.species;
    assert.equal(seen.has(family), false, `${mon.species} repeats ${seen.get(family)}`);
    seen.set(family, mon.species);
  }
  // The pool really does carry forme families, so the assertion above has teeth.
  assert.ok(Object.values(dataset.species).some((mon) => mon.family));
});

test('item-forms always hold the item their type depends on', () => {
  const none = { min: 0, max: 0 };
  const [box] = generate(
    {
      ...base,
      size: 30,
      gens: [7, 9],
      legendary: { restricted: { min: 0, max: 3 }, subLegendary: none, ultraBeast: none, mythical: { min: 0, max: 3 } },
    },
    dataset,
  );
  const forms = box.mons.filter((mon) => dataset.species[mon.species]?.item);
  for (const mon of forms) {
    assert.equal(mon.item, dataset.species[mon.species].item, `${mon.species} must bring its own item`);
  }
  // And no unplanned mon ever picks one up from the shuffle.
  for (const mon of box.mons) {
    const meta = dataset.items?.[mon.item];
    if (meta?.tags?.includes('form')) {
      assert.ok(dataset.species[mon.species]?.item === mon.item, `${mon.item} on a mon that has no use for it`);
    }
  }
});

test('legendary classes are planned, and off means none', () => {
  const none = { min: 0, max: 0 };
  const [box] = generate(
    { ...base, size: 20, legendary: { restricted: none, subLegendary: none, ultraBeast: none, mythical: none } },
    dataset,
  );
  assert.equal(box.mons.length, 20);
  for (const mon of box.mons) {
    const data = dataset.species[mon.species];
    assert.equal(
      Boolean(data.restricted || data.subLegendary || data.ultraBeast || data.mythical),
      false,
      `${mon.species} is a legendary of some class`,
    );
  }

  // A minimum is a guarantee: exactly one mythical has to appear.
  const [one] = generate(
    {
      ...base,
      size: 20,
      legendary: { restricted: none, subLegendary: none, ultraBeast: none, mythical: { min: 1, max: 1 } },
    },
    dataset,
  );
  const mythicals = one.mons.filter((mon) => dataset.species[mon.species]?.mythical);
  assert.equal(mythicals.length, 1);
});

test('a pool never hands out an item from a newer generation', () => {
  const items = readJson<Record<string, { gen: number }>>('items.json');
  const withItems = { ...dataset, items };
  const modern = Object.entries(items).filter(([, meta]) => meta.gen > 6).map(([name]) => name);
  assert.ok(modern.length > 0, 'expected some post-Gen 6 items in items.json');

  // Gimmicks off: a Z-Crystal is gen 7 and would otherwise be planned into a
  // Gen 6 box, which is a separate rule from the item pool's own gating.
  const noGimmicks = { mega: { min: 0, max: 0 }, z: { min: 0, max: 0 }, gmax: { min: 0, max: 0 }, tera: { min: 0, max: 0 }, total: { min: 0, max: 0 } };
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const box = generateBox({ ...base, gens: [6], gimmicks: noGimmicks }, withItems, 0);
    for (const mon of box.mons) {
      assert.equal(modern.includes(mon.item), false, `${mon.item} is newer than Gen 6`);
    }
  }
});

test('megas stay within the allowance and keep their stone', () => {
  const items = readJson<Record<string, { gen: number; tags?: string[] }>>('items.json');
  // Stones only score in the merged table, so the pool must be built from it —
  // Gen 6's own `scores` predates them and a 0 would reject every mega.
  const withItems = { ...dataset, items, scores: readJson<Dataset['scores']>('scoring.json') };
  let seen = 0;

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const box = generateBox(
      {
        ...base,
        gens: [6],
        gimmicks: { ...base.gimmicks, mega: { min: 0, max: 1 }, gmax: { min: 0, max: 0 } },
      },
      withItems,
      0,
    );
    const megas = box.mons.filter((mon) => dataset.species[mon.species]?.mega);
    assert.ok(megas.length <= 1, 'more megas than the allowance');
    seen += megas.length;
    for (const mega of megas) {
      const form = dataset.species[mega.species];
      assert.equal(mega.item, form.stone, 'the stone should follow the form');
      assert.equal(mega.baseSpecies, form.base, 'the paste needs the base species');
    }
  }

  assert.ok(seen > 0, 'expected at least one mega across 20 boxes');
});

test('a Z-Crystal always comes with a move of its type', () => {
  const items = readJson<Record<string, { gen: number; tags?: string[]; zType?: string }>>('items.json');
  // Z-Moves are a Gen 7 mechanic; the pool has to be Gen 7 for the slot to exist.
  const ds = {
    ...readJson<Dataset>('gen7.json'),
    items,
    scores: readJson<Dataset['scores']>('scoring.json'),
  };
  const settings = {
    ...base,
    gens: [7],
    gimmicks: {
      mega: { min: 0, max: 0 },
      z: { min: 1, max: 1 },
      gmax: { min: 0, max: 0 },
      tera: { min: 0, max: 0 },
      total: { min: 0, max: 6 },
    },
  };

  let crystals = 0;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const box = generateBox(settings, ds, 0);
    for (const mon of box.mons) {
      const meta = items[mon.item];
      if (!meta?.tags?.includes('z')) continue;
      crystals += 1;
      const powered = mon.moves.some((move) => {
        const data = ds.moves[move];
        return data && data.category !== 'Status' && data.type === meta.zType;
      });
      assert.ok(powered, `${mon.species} holds ${mon.item} with no ${meta.zType} move`);
    }
  }
  assert.ok(crystals > 0, 'expected at least one Z-Crystal across 20 boxes');
});

test('a Terastal slot gets one of its own types', () => {
  // Tera is a Gen 9 mechanic, so the pool has to be Gen 9 for the slot to exist.
  const settings = {
    ...base,
    gens: [9],
    gimmicks: {
      mega: { min: 0, max: 0 },
      z: { min: 0, max: 0 },
      gmax: { min: 0, max: 0 },
      tera: { min: 1, max: 1 },
      total: { min: 0, max: 6 },
    },
  };
  const ds = {
    ...readJson<Dataset>('gen9.json'),
    items: readJson<Record<string, { gen: number }>>('items.json'),
    scores: readJson<Dataset['scores']>('scoring.json'),
  };
  const box = generateBox(settings, ds, 0);
  const withTera = box.mons.filter((mon) => mon.tera);
  assert.equal(withTera.length, 1);
  assert.ok(withTera[0].types.includes(withTera[0].tera ?? ''), 'Tera type should be a type it has');
});

test('the total gimmick allowance caps the whole box', () => {
  const items = readJson<Record<string, { gen: number; tags?: string[] }>>('items.json');
  const ds = { ...dataset, items, scores: readJson<Dataset['scores']>('scoring.json') };
  const box = generateBox(
    {
      ...base,
      size: 12,
      gimmicks: {
        mega: { min: 0, max: 2 },
        z: { min: 0, max: 2 },
        gmax: { min: 0, max: 2 },
        tera: { min: 0, max: 2 },
        total: { min: 0, max: 1 },
      },
    },
    ds,
    0,
  );

  const gimmicked = box.mons.filter((mon) => {
    const form = dataset.species[mon.species];
    return Boolean(form?.mega || form?.gmax || mon.tera || items[mon.item]?.tags?.includes('z'));
  });
  assert.ok(gimmicked.length <= 1, `${gimmicked.length} gimmick slots, expected at most 1`);
});

test('boxes keep the requested size', () => {
  const boxes = generate({ ...base, boxes: 2, size: 5 }, dataset);
  assert.deepEqual(
    boxes.map((box) => box.mons.length),
    [5, 5],
  );
});

test('sprites are looked up by base plus forme, not by flattening the name', () => {
  // Every generation, not just the one this suite drafts from: the formes worth
  // checking are mostly from later gens.
  const names = new Set<string>();
  for (let gen = 1; gen <= 9; gen += 1) {
    for (const name of Object.keys(readJson<Dataset>(`gen${gen}.json`).species)) names.add(name);
  }
  const first = (species: string) =>
    spriteUrls(species, dataset.species[species]?.base ?? species, (name) => names.has(name))[0]
      .split('/')
      .pop();

  // Confirmed against the sprite folder: formes keep the hyphen between base and
  // forme, while names that only look hyphenated stay flat.
  assert.equal(first('Charizard-Mega-X'), 'charizard-megax.png');
  assert.equal(first('Rattata-Alola'), 'rattata-alola.png');
  assert.equal(first('Toxtricity-Low-Key'), 'toxtricity-lowkey.png');
  assert.equal(first('Linoone-Galar'), 'linoone-galar.png');
  assert.equal(first('Zacian-Crowned'), 'zacian-crowned.png');
  assert.equal(first('Mr. Mime'), 'mrmime.png');
  assert.equal(first('Ho-Oh'), 'hooh.png');
  assert.equal(first('Nidoran-F'), 'nidoranf.png');
  assert.equal(first("Farfetch'd"), 'farfetchd.png');

  // Every species ends its fallback chain at something that exists.
  const linoone = spriteUrls('Linoone-Galar', 'Linoone-Galar', (name) => names.has(name));
  assert.equal(linoone[linoone.length - 1].split('/').pop(), 'linoone.png');
});

test('a move that needs a gimmick never appears when that gimmick is off', () => {
  // Tera Blast is a Normal-type placeholder: legal to learn, useless without
  // Terastallising, and it carries enough base power to be picked on merit.
  const full = {
    ...readJson<Dataset>('gen9.json'),
    items: readJson<Record<string, { gen: number; tags?: string[] }>>('items.json'),
    scores: readJson<Dataset['scores']>('scoring.json'),
  };
  const off = {
    ...base,
    size: 30,
    gens: [9],
    gimmicks: {
      mega: { min: 0, max: 0 },
      z: { min: 0, max: 0 },
      gmax: { min: 0, max: 0 },
      tera: { min: 0, max: 0 },
      total: { min: 0, max: 0 },
    },
  };

  for (const box of generate(off, full)) {
    for (const mon of box.mons) {
      assert.ok(!mon.moves.includes('Tera Blast'), `${mon.species} kept Tera Blast with Tera off`);
    }
  }

  // With Tera allowed it is legal again: the rule follows the setting rather
  // than banning the move outright.
  const on = {
    ...off,
    gimmicks: { ...off.gimmicks, tera: { min: 0, max: 6 }, total: { min: 0, max: 6 } },
  };
  let seen = false;
  for (let run = 0; run < 4 && !seen; run += 1) {
    for (const box of generate(on, full)) {
      for (const mon of box.mons) if (mon.moves.includes('Tera Blast')) seen = true;
    }
  }
  assert.ok(seen, 'Tera Blast never appears even with Tera switched on');
});

test('the challenge names the format the pool is built for', () => {
  assert.match(
    challengeCommand({ ...base, gens: [9], doubles: true }),
    /^\/challenge \[Gen 9\] Doubles OU @@@ /,
  );
  // Gen 6 doubles keeps Owen's preset; the pool is Gen 6, so the dex matches.
  assert.match(
    challengeCommand({ ...base, gens: [6], doubles: true }),
    /^\/challenge \[Gen 6\] VGC 2016 @@@ /,
  );
  assert.match(
    challengeCommand({ ...base, gens: [6], doubles: false }),
    /^\/challenge \[Gen 6\] OU @@@ /,
  );
});

test('every ladder offered is a real Showdown format with the same name', () => {
  for (const format of SHOWDOWN_FORMATS) {
    const real = Dex.formats.get(format.id);
    assert.equal(real.exists, true, `${format.id} is not a Showdown format`);
    assert.equal(real.name, format.name, format.id);
    assert.equal(real.gameType === 'doubles', format.doubles, format.id);
    // The pool and the challenge have to name the same dex.
    assert.equal(Number(real.mod.slice(3)), format.gen, format.id);
  }
});

test('a generated box passes Showdown\u2019s validator for the ladder it names', () => {
  // One ladder per generation, doubles where the generation has one, plus the two
  // that used to produce banned picks (Gen 3 ban list, Gen 8 Shadow Tag).
  const ladders: Array<[number, string]> = [
    [1, 'gen1ubers'],
    [2, 'gen2ou'],
    [3, 'gen3doublesou'],
    [6, 'gen6vgc2016'],
    [7, 'gen7doublesou'],
    [8, 'gen8doublesou'],
    [9, 'gen9doublesou'],
    [9, 'gen9uu'],
  ];
  for (const [gen, id] of ladders) {
    const rules = formatRules(id);
    const settings = clampSettings(
      { ...base, gens: [gen], doubles: Dex.formats.get(id).gameType === 'doubles' },
      rules,
    );
    const { boxes, problems } = generateLegal(settings, datasetFor(gen), id, rules, `legal|${id}`);
    assert.equal(boxes[0].mons.length, settings.size, `${id}: ${boxes[0].failure?.reason ?? 'short box'}`);
    assert.deepEqual(problems[0], [], `${id} is not legal`);
  }
});

test('the ladder\u2019s ban list keeps banned picks out of the box', () => {
  // [Gen 3] Doubles OU bans Swagger and Quick Claw; both used to appear.
  const rules = formatRules('gen3doublesou');
  const settings = clampSettings({ ...base, size: 6, gens: [3], doubles: true }, rules);
  const { boxes } = generateLegal(settings, datasetFor(3), 'gen3doublesou', rules, 'bans|gen3doublesou');
  for (const mon of boxes[0].mons) {
    assert.notEqual(mon.item, 'Quick Claw', `${mon.species} holds a banned item`);
    assert.ok(!mon.moves.includes('Swagger'), `${mon.species} has a banned move`);
  }
});

test('a ladder\u2019s own bans turn the conflicting settings off', () => {
  const vgc = formatRules('gen6vgc2016');
  const fitted = clampSettings(
    {
      ...base,
      gens: [6],
      doubles: true,
      legendary: { ...base.legendary, mythical: { min: 1, max: 2 }, restricted: { min: 0, max: 5 } },
    },
    vgc,
  );
  // Flat Rules bans mythicals, and the ladder allows two Restricted Legendaries.
  assert.deepEqual(fitted.legendary.mythical, { min: 0, max: 0 });
  assert.equal(fitted.legendary.restricted.max, 2);
});

test('the paste level matches the ladder the format names', () => {
  const [box] = generate({ ...base, size: 6 }, dataset, 'level-test');
  // VGC 2016 is played at 50; every other ladder we offer is level 100, where a
  // level-50 paste would be a handicap.
  const vgc = showdownFormat({ ...base, gens: [6], doubles: true });
  assert.equal(vgc.level, 50);
  assert.match(exportPaste(box, vgc.gen, vgc.level), /^Level: 50$/m);

  const ou = showdownFormat({ ...base, gens: [9], doubles: true });
  assert.equal(ou.level, 100);
  assert.match(exportPaste(box, ou.gen, ou.level), /^Level: 100$/m);
});

test('a Gen 1 pool builds a full box without held items', () => {
  // RBY has no held items, so its item pool is empty. That used to fail every
  // set's item check: the box came back empty after ~50s of futile attempts.
  const ds = {
    ...readJson<Dataset>('gen1.json'),
    items: readJson<Record<string, { gen: number }>>('items.json'),
    scores: readJson<Dataset['scores']>('scoring.json'),
  };
  const [box] = generate({ ...base, size: 6, gens: [1], doubles: false }, ds, 'gen1-box');
  assert.equal(box.mons.length, 6);
  for (const mon of box.mons) assert.equal(mon.item, '', `${mon.species} should hold nothing in Gen 1`);
  // The paste omits the item line instead of printing a bare "@".
  assert.ok(!exportPaste(box, 1, 100).includes(' @ '));
});

test('a box that cannot be filled fails loudly instead of returning a short team', () => {
  // Two species cannot fill a four-mon box, because a box never repeats a species.
  const gen1 = readJson<Dataset>('gen1.json');
  const keep = ['Dragonite', 'Snorlax'];
  const ds: Dataset = {
    ...gen1,
    species: Object.fromEntries(keep.map((name) => [name, gen1.species[name]])),
    learnsets: Object.fromEntries(keep.map((name) => [name, gen1.learnsets[name]])),
    items: readJson<Record<string, { gen: number }>>('items.json'),
    scores: readJson<Dataset['scores']>('scoring.json'),
  };
  const [box] = generate({ ...base, size: 4, gens: [1], doubles: false }, ds, 'short-box');
  assert.equal(box.mons.length, 0, 'a partial box must not be handed back as a team');
  assert.ok(box.failure, 'the box should carry a failure reason');
  assert.equal(box.failure.requested, 4);
  assert.ok(box.failure.built < 4);
  assert.match(box.failure.reason, /^only \d+ of 4 slots could be filled/);
});

test('a generation with no doubles ladder falls back to singles', () => {
  const format = showdownFormat({ ...base, gens: [1], doubles: true });
  assert.equal(format.gen, 1);
  assert.equal(format.doubles, false);
  assert.equal(format.name, '[Gen 1] OU');
});

test('the challenge leaves legality to the ladder instead of relaxing it', () => {
  // The box is now validated against the format, so there is nothing to negotiate:
  // no `! Obtainable`, no `+ Mythical` / `+ Restricted Legendary`, and no forced
  // `Flat Rules`. Only the draft league's own two battle settings remain.
  const command = challengeCommand({ ...base, gens: [9], doubles: false });
  assert.match(command, /^\/challenge \[Gen 9\] OU @@@ Best Of = 3, Force Open Team Sheets$/);
  for (const flag of ['! Obtainable', '+ Mythical', '+ Restricted Legendary', 'Flat Rules', '! Item Clause']) {
    assert.ok(!command.includes(flag), `${flag} should not be in the challenge`);
  }
});

test('the ladder the picker chose is kept, not just its generation', () => {
  // Gen + game type alone always resolve to the first singles ladder (OU), which
  // used to make every tier pick silently reopen as OU.
  assert.equal(showdownFormat({ ...base, formatId: 'gen2zu', gens: [2], doubles: false }).name, '[Gen 2] ZU');
  assert.equal(showdownFormat({ ...base, formatId: '', gens: [2], doubles: false }).name, '[Gen 2] OU');

  // The id rides in the link, so a shared settings link reopens the same ladder.
  const restored = parseSettings(`#${serializeSettings({ ...base, formatId: 'gen9uu', gens: [9], doubles: false })}`);
  assert.equal(restored.formatId, 'gen9uu');
  assert.equal(restored.doubles, false);
});

test('the built locks match the live rule table, so the bar cannot lie', () => {
  for (const format of SHOWDOWN_FORMATS) {
    const live = locksFromRules(formatRules(format.id));
    assert.deepEqual(
      { ...live, banned: [...live.banned].sort() },
      { ...format.locks, banned: [...format.locks.banned].sort() },
      format.id,
    );
  }
});

test('a ladder that requires a setting shows and locks it, not the stale request', () => {
  // VGC 2016 bans mythicals, caps Restricted Legendaries at two and keeps its own
  // Item Clause. A link asking for more opens with the required values instead.
  const vgc = parseSettings('#f=gen6vgc2016&my=1:2&rl=0:5&ic=0');
  assert.deepEqual(vgc.legendary.mythical, { min: 0, max: 0 });
  assert.deepEqual(vgc.legendary.restricted, { min: 0, max: 2 });
  assert.equal(vgc.itemClause, true);

  // A ladder that only *allows* a class does not touch the request: unrestricted
  // choices stay unlocked.
  const open = parseSettings('#f=gen9doublesou&my=1:2&rl=0:5');
  assert.deepEqual(open.legendary.mythical, { min: 1, max: 2 });
  assert.deepEqual(open.legendary.restricted, { min: 0, max: 5 });
  assert.deepEqual(open.gimmicks.mega, { min: 0, max: 0 });
});

test('a low-ceiling ladder is score-exempt, and the switch works everywhere', () => {
  assert.equal(showdownFormat({ ...base, formatId: 'gen2zu', gens: [2], doubles: false }).forceSkipScore, true);
  assert.equal(
    showdownFormat({ ...base, formatId: 'gen9doublesou', gens: [9], doubles: true }).forceSkipScore,
    false,
  );
  assert.equal(scoreSkipped({ ...base, formatId: 'gen2zu', gens: [2], doubles: false, skipScore: false }), true);
  assert.equal(
    scoreSkipped({ ...base, formatId: 'gen9doublesou', gens: [9], doubles: true, skipScore: true }),
    true,
  );
  assert.equal(
    scoreSkipped({ ...base, formatId: 'gen9doublesou', gens: [9], doubles: true, skipScore: false }),
    false,
  );

  // The switch rides in the link; a ladder's own exemption is derivable, so it isn't.
  const withSwitch = parseSettings(
    `#${serializeSettings({ ...base, formatId: 'gen9doublesou', gens: [9], doubles: true, skipScore: true })}`,
  );
  assert.equal(withSwitch.skipScore, true);
  assert.equal(parseSettings(`#${serializeSettings({ ...base, formatId: 'gen2zu', gens: [2], doubles: false })}`).skipScore, false);
});

test('an exempt ladder fills a ten-mon box with the score band off', () => {
  const rules = formatRules('gen2zu');
  const settings = clampSettings(
    { ...base, size: 10, formatId: 'gen2zu', gens: [2], doubles: false, skipScore: true },
    rules,
  );
  const { boxes, problems } = generateLegal(settings, datasetFor(2), 'gen2zu', rules, 'score|gen2zu');
  assert.equal(boxes[0].mons.length, 10, boxes[0].failure?.reason);
  assert.deepEqual(problems[0], [], 'the exempt box still has to be legal');
  // The band really is off: sets under 55 - 10% are accepted.
  assert.ok(
    boxes[0].mons.some((mon) => mon.score < 49.5),
    'every set still cleared the target band',
  );
  for (const mon of boxes[0].mons) assert.equal(mon.moves.length, 4, `${mon.species} is not a full moveset`);
});

test('a Terastal slot only exists in a Gen 9 pool', () => {
  const [box] = generate(
    { ...base, gens: [6], gimmicks: { ...base.gimmicks, tera: { min: 1, max: 1 } } },
    dataset,
  );
  assert.equal(box.mons.filter((mon) => mon.tera).length, 0);
});
