// Reads Showdown team text back into boxes. This is the fallback for boxes too
// big to fit in a link (two boxes of 30 are ~2.8 KB, past what chat clients keep),
// and it accepts the exact text the Copy team button produces.
//
// Imported sets carry no score: scoring is computed while a set is *chosen*, so a
// pasted set is displayed as-is rather than given a number that wasn't earned by
// the generator's rules.
import { scoreSet } from './scoring/score.ts';
import type { Dataset, DraftBox, DraftMon, Settings } from './data/types.ts';

const STAT_INDEX: Record<string, number> = { HP: 0, Atk: 1, Def: 2, SpA: 3, SpD: 4, Spe: 5 };

export interface ImportResult {
  boxes: DraftBox[];
  /** Things that were dropped or guessed, so the UI can say so. */
  notes: string[];
}

/** `Charizard @ Charizardite X` -> species and item, with the Mega form resolved
 *  when the item is a stone. */
function resolveSpecies(
  dataset: Dataset,
  rawSpecies: string,
  item: string,
  stoneToForm: Map<string, string>,
): string | null {
  if (dataset.species[rawSpecies]) {
    const form = stoneToForm.get(item);
    // `Charizard @ Charizardite X` means Mega Charizard X when the data has it.
    if (form && dataset.species[form]?.base === rawSpecies) return form;
    return rawSpecies;
  }
  // Showdown also prints the bare base name for some formes.
  for (const name of Object.keys(dataset.species)) {
    if (dataset.species[name].base === rawSpecies) return name;
  }
  return null;
}

function parseEvs(line: string): number[] {
  const evs = [0, 0, 0, 0, 0, 0];
  for (const part of line.replace(/^EVs:\s*/i, '').split('/')) {
    const [amount, stat] = part.trim().split(/\s+/);
    const index = STAT_INDEX[stat ?? ''];
    const value = Number(amount);
    if (index !== undefined && Number.isFinite(value)) evs[index] = value;
  }
  return evs;
}

export function parsePaste(text: string, dataset: Dataset, settings: Settings): ImportResult {
  const notes: string[] = [];
  const stoneToForm = new Map<string, string>();
  for (const [name, data] of Object.entries(dataset.species)) {
    if (data.stone) stoneToForm.set(data.stone, name);
  }

  const boxes: DraftBox[] = [];
  const blocks = text.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);

  for (const block of blocks) {
    const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
    const header = lines[0] ?? '';
    const at = header.lastIndexOf(' @ ');
    const rawSpecies = (at === -1 ? header : header.slice(0, at)).trim();
    const item = at === -1 ? '' : header.slice(at + 3).trim();

    const species = resolveSpecies(dataset, rawSpecies, item, stoneToForm);
    if (!species) {
      notes.push(`Skipped "${rawSpecies}" — not in the loaded generations`);
      continue;
    }
    const data = dataset.species[species];

    let ability = lines.find((line) => /^Ability:/i.test(line))?.replace(/^Ability:\s*/i, '').trim();
    if (!ability) {
      ability = data.abilities.find(Boolean) ?? '';
      if (ability) notes.push(`${species}: no ability given, used ${ability}`);
    }

    const nature = lines.find((line) => /Natures?$/i.test(line))?.replace(/\s*Nature$/i, '').trim() ?? 'Hardy';
    const evLine = lines.find((line) => /^EVs:/i.test(line));
    const evs = evLine ? parseEvs(evLine) : [0, 0, 0, 0, 0, 0];
    const tera = lines.find((line) => /^Tera Type:/i.test(line))?.replace(/^Tera Type:\s*/i, '').trim();

    const moves: string[] = [];
    for (const line of lines) {
      if (!line.startsWith('- ')) continue;
      const move = line.slice(2).trim();
      if (dataset.moves[move]) moves.push(move);
      else notes.push(`${species}: dropped "${move}" — unknown move`);
    }
    if (moves.length === 0) {
      notes.push(`Skipped ${species} — no usable moves`);
      continue;
    }

    const mon: DraftMon = {
      species,
      baseSpecies: data.base,
      types: data.types,
      ability,
      item,
      nature,
      evs,
      moves,
      tera: tera && tera !== 'Stellar' ? tera : undefined,
      score: 0,
      breakdown: { speed: 0, bulk: 0, ability: 0, item: 0, moves: 0 },
      attempts: 0,
      imported: true,
    };
    // A pasted set is scored after the fact: same arithmetic, applied to moves
    // that were already chosen.
    const scored = scoreSet(dataset, settings, mon);
    mon.score = scored.score;
    mon.breakdown = scored.breakdown;

    boxes.push({ label: '', mons: [mon], rejected: [] });
  }

  // One box per `/n` block would be wrong: a paste is one team. Group everything
  // that parsed into a single box unless the caller splits it.
  if (boxes.length > 1) {
    return {
      boxes: [{ label: '', mons: boxes.flatMap((box) => box.mons), rejected: [] }],
      notes,
    };
  }
  return { boxes, notes };
}
