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
  });
}

writeFileSync(outFile, `${JSON.stringify(formats, null, 0)}\n`);
console.log(`wrote src/data/formats.json (${formats.length} ladders)`);
for (const format of formats) console.log(`  ${format.name}${format.doubles ? ' (doubles)' : ''}`);
