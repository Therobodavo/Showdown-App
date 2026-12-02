import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Dataset, Settings } from '../data/types.ts';
import { generate, generateBox } from './engine.ts';
import { exportPaste } from './format.ts';
import { numResistances, numWeaknesses, typeEffectiveness } from './typechart.ts';

function readJson<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8')) as T;
}

const dataset = readJson<Dataset>('gen6.json');
const fixture = readJson<{
  types: string[];
  single: Record<string, Record<string, number>>;
  defensive: Array<{ t1: string; t2: string; weak: number; resist: number }>;
}>('typechart-fixture.json');

const base: Settings = {
  seed: 'testseed',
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
  strictItems: false,
  gimmicks: {
    mega: { min: 0, max: 1 },
    z: { min: 0, max: 1 },
    gmax: { min: 0, max: 1 },
    tera: { min: 0, max: 1 },
    total: { min: 0, max: 6 },
  },
  labels: ['', ''],
  gens: [6],
  run: 0,
  rerolls: [],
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

test('a box is fully determined by its settings', () => {
  const first = generateBox(base, dataset, 0);
  const second = generateBox(base, dataset, 0);
  assert.deepEqual(second, first);
  assert.equal(first.mons.length, base.size);
});

test('generate steps to a new box without changing the seed', () => {
  const first = generateBox(base, dataset, 0);
  const second = generateBox({ ...base, run: 1 }, dataset, 0);
  assert.equal(first.mons.length, second.mons.length);
  assert.notDeepEqual(
    first.mons.map((mon) => mon.species),
    second.mons.map((mon) => mon.species),
  );
  // and it is still reproducible
  assert.deepEqual(generateBox({ ...base, run: 1 }, dataset, 0), second);
});

test('a different seed produces a different box', () => {
  const a = generateBox(base, dataset, 0);
  const b = generateBox({ ...base, seed: 'otherseed' }, dataset, 0);
  const signature = (box: typeof a) => box.mons.map((mon) => mon.species).sort().join(',');
  assert.notEqual(signature(a), signature(b));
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

function rerolled(slots: number[]): number[] {
  const counts = Array(base.size).fill(0);
  for (const slot of slots) counts[slot] += 1;
  return counts;
}

test('re-rolling a slot changes that mon and nothing else', () => {
  const before = generate(base, dataset)[0];
  for (let slot = 0; slot < base.size; slot += 1) {
    const after = generate({ ...base, rerolls: rerolled([slot]) }, dataset)[0];
    assert.notDeepEqual(after.mons[slot], before.mons[slot], 'the re-rolled slot should change');
    for (let i = 0; i < base.size; i += 1) {
      if (i === slot) continue;
      assert.deepEqual(after.mons[i], before.mons[i], `slot ${i} moved when slot ${slot} was re-rolled`);
    }
  }
});

test('each re-roll avoids what the box already holds', () => {
  const before = generate(base, dataset)[0];
  const after = generate({ ...base, rerolls: rerolled([2, 5, 2]) }, dataset)[0];
  const species = after.mons.map((mon) => mon.species);
  const items = after.mons.map((mon) => mon.item);
  assert.equal(new Set(species).size, species.length);
  assert.equal(new Set(items).size, items.length);
  // Only the re-rolled slots differ.
  for (let i = 0; i < base.size; i += 1) {
    if (i === 2 || i === 5) continue;
    assert.deepEqual(after.mons[i], before.mons[i], `slot ${i} moved`);
  }
});

test('replaying the same settings reproduces a re-rolled box', () => {
  const settings = { ...base, rerolls: rerolled([1, 4]) };
  assert.deepEqual(generate(settings, dataset), generate(settings, dataset));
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
  for (let run = 0; run < 8; run += 1) {
    const box = generateBox({ ...base, gens: [6], strictItems: true, gimmicks: noGimmicks, run }, withItems, 0);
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

  for (let run = 0; run < 20; run += 1) {
    const box = generateBox(
      {
        ...base,
        gens: [6],
        gimmicks: { ...base.gimmicks, mega: { min: 0, max: 1 }, gmax: { min: 0, max: 0 } },
        run,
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
  const ds = { ...dataset, items, scores: readJson<Dataset['scores']>('scoring.json') };
  const settings = {
    ...base,
    gimmicks: {
      mega: { min: 0, max: 0 },
      z: { min: 1, max: 1 },
      gmax: { min: 0, max: 0 },
      tera: { min: 0, max: 0 },
      total: { min: 0, max: 6 },
    },
  };

  let crystals = 0;
  for (let run = 0; run < 20; run += 1) {
    const box = generateBox({ ...settings, run }, ds, 0);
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
  const settings = {
    ...base,
    gimmicks: {
      mega: { min: 0, max: 0 },
      z: { min: 0, max: 0 },
      gmax: { min: 0, max: 0 },
      tera: { min: 1, max: 1 },
      total: { min: 0, max: 6 },
    },
  };
  const box = generateBox(settings, dataset, 0);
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
