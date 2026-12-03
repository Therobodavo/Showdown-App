// The ladders the picker offers, taken from the same Showdown snapshot the
// validator uses (@pkmn/sim's pinned format table) instead of a hand-written list.
//
// Run: npm run data:formats
//
// Only "bring your own team" tier ladders are here: a draft box is ten sets you
// choose from, so random/Challenge Cup/Monotype/1v1 ladders have nothing to do
// with it, and formats whose mod this snapshot doesn't ship (Champions, National
// Dex) can't be validated, so they aren't offered.
import { Dex } from '@pkmn/sim';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outFile = path.join(root, 'src', 'data', 'formats.json');

const SINGLES = ['ou', 'uu', 'ru', 'nu', 'pu', 'zu', 'ubers', 'anythinggoes'];
const DOUBLES = ['doublesou', 'doublesuu'];
const ids = [];
for (let gen = 1; gen <= 9; gen += 1) {
  for (const tier of SINGLES) ids.push(`gen${gen}${tier}`);
  // Owen's box was built for VGC 2016, so it stays the gen-6 doubles default and
  // is offered ahead of the Smogon doubles ladders (the picker keeps this order).
  if (gen === 6) ids.push('gen6vgc2016');
  for (const tier of DOUBLES) ids.push(`gen${gen}${tier}`);
}

/** The legendary classes the pickers know, and the rule-table tag each is written
 *  as (`-tag:mythical`). */
const LEGEND_TAGS = {
  restricted: 'restrictedlegendary',
  subLegendary: 'sublegendary',
  ultraBeast: 'ultrabeast',
  mythical: 'mythical',
};
const LIMIT_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

/** What the ladder forces or forbids, so the settings bar can show the real value
 *  and lock it. The validator applies the same rules when a box is generated; the
 *  test suite checks these two readings stay identical. */
function locksFor(format) {
  const bannedTags = new Set();
  const allowedTags = new Set();
  let itemClause = false;
  let maxRestricted = null;
  for (const key of Dex.formats.getRuleTable(format).keys()) {
    const colon = key.indexOf(':');
    const prefix = colon === -1 ? key : key.slice(0, colon);
    const value = colon === -1 ? '' : key.slice(colon + 1);
    if (prefix === '-tag') bannedTags.add(value);
    else if (prefix === '*tag') allowedTags.add(value);
    else if (key === 'itemclause') itemClause = true;
    else {
      // `limitonerestricted` / `limittworestricted`.
      const limit = /^limit([a-z]+)restricted$/.exec(key);
      if (limit) maxRestricted = LIMIT_WORDS[limit[1]] ?? null;
    }
  }
  const banned = Object.entries(LEGEND_TAGS)
    .filter(([, tag]) => bannedTags.has(tag) && !allowedTags.has(tag))
    .map(([cls]) => cls);
  const caps = maxRestricted !== null && !banned.includes('restricted') ? { restricted: maxRestricted } : {};
  return { banned, caps, itemClause };
}

const formats = [];
for (const id of ids) {
  const format = Dex.formats.get(id);
  if (!format?.exists || !/^gen[1-9]$/.test(format.mod)) continue;
  formats.push({
    id,
    name: format.name,
    gen: Number(format.mod.slice(3)),
    doubles: format.gameType === 'doubles',
    // Flat Rules is the in-game VGC ruleset, which adjusts every set to level 50.
    level: (format.ruleset ?? []).includes('Flat Rules') ? 50 : 100,
    // Locked settings: a box can't ask for a mythical the ladder bans, or for a
    // third restricted legend under "Limit Two Restricted".
    locks: locksFor(format),
  });
}

writeFileSync(outFile, `${JSON.stringify(formats, null, 0)}\n`);
console.log(`wrote src/data/formats.json (${formats.length} ladders)`);
for (const format of formats) console.log(`  ${format.name}${format.doubles ? ' (doubles)' : ''}`);
