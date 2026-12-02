// Sprite URLs for the cards, from Pokémon Showdown's public sprite folder.
//
// Showdown names a sprite after the *base* species with the forme appended:
// Charizard-Mega-X is `charizard-megax`, Rattata-Alola is `rattata-alola`,
// Toxtricity-Low-Key is `toxtricity-lowkey`, while Mr. Mime is just `mrmime`.
// Flattening the whole name loses the hyphen that separates base from forme,
// which is why some formes came out with no picture.
//
// Finding the base needs the dataset: "Linoone-Galar" is only a forme if
// "Linoone" exists as a species, whereas "Nidoran-F" is its own species and
// must not be split. Callers pass a lookup for that.
//
// The list is ordered best guess first, ending with the plain base species, so
// a card can step through it on error and always end up showing something.

const SPRITE_ROOT = 'https://play.pokemonshowdown.com/sprites/dex';

/** Punctuation Showdown drops outright, keeping no separator behind it. */
const flat = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

export function spriteUrls(
  species: string,
  baseSpecies: string,
  isSpecies: (name: string) => boolean = () => false,
): string[] {
  // Longest hyphen-separated prefix that is itself a species, so a two-part
  // forme (Darmanitan-Galar-Zen) still resolves to Darmanitan-Galar.
  const parts = species.split('-');
  let base = species;
  for (let cut = parts.length - 1; cut >= 1; cut -= 1) {
    const candidate = parts.slice(0, cut).join('-');
    if (isSpecies(candidate)) {
      base = candidate;
      break;
    }
  }
  if (base === species && baseSpecies && species.startsWith(`${baseSpecies}-`)) base = baseSpecies;

  const forme = base !== species && species.startsWith(`${base}-`) ? species.slice(base.length + 1) : '';
  const ids = [
    // Showdown's own naming: base and forme flattened, joined by one hyphen.
    forme ? `${flat(base)}-${flat(forme)}` : flat(species),
    // Formes whose parts keep their hyphens.
    species.toLowerCase().replace(/['.:]/g, '').replace(/[\s_]+/g, '-'),
    flat(species),
    // Whatever happens, the base species has a picture.
    flat(base),
  ];
  return [...new Set(ids)].map((id) => `${SPRITE_ROOT}/${id}.png`);
}
