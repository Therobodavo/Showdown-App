# Showdown challenge commands

Copied from `OwenThing/README.txt`. These are the strings a player pastes into the
Showdown lobby to start a match with the generated box.

## Doubles (default)

```
/challenge [Gen 6] VGC 2016 @@@ Best Of = 3, + Mythical, + Restricted Legendary, ! Item Clause, Force Open Team Sheets, ! Obtainable, ! Species Clause
```

## Doubles, closed team sheets

```
/challenge [Gen 6] VGC 2016 @@@ Best Of = 3, + Mythical, + Restricted Legendary, ! Item Clause, ! Obtainable, ! Species Clause
```

## Singles (bring 6, pick per battle)

```
/challenge [Gen 6] Anything Goes @@@ Flat Rules, Best Of = 3, + Mythical, + Restricted Legendary, ! Item Clause, Force Open Team Sheets, ! Obtainable, ! Species Clause
```

## Singles 6v6

```
/challenge [Gen 6] Anything Goes @@@ Best Of = 3, + Mythical, + Restricted Legendary, Force Open Team Sheets, ! Obtainable
```

## What the flags do

| Flag | Effect | Why it is here |
| --- | --- | --- |
| `Best Of = 3` | First to 2 wins. | Series instead of one game. |
| `+ Mythical` | Unbans mythical Pokémon. | The pool includes them (species ≤ #721). |
| `+ Restricted Legendary` | Unbans box legendaries. | The generator's only BST guard is "≤ 600 unless Regigigas/Slaking", so it can pick them. |
| `! Item Clause` | Allows the same item on multiple Pokémon. | **The generator can hand two mons the same item.** Enforcing item clause in the tool would let this be dropped. |
| `Force Open Team Sheets` | Both sides see each other's sets. | Draft format; nothing is hidden. |
| `! Obtainable` | Skips in-game obtainability checks. | The tool uses Gen 6 *legal moves* only, not event/dream-world availability. |
| `! Species Clause` | Allows duplicate species across a team. | Only relevant when both players draft from the same box. |

Notes for whoever builds the web version:

- Showdown has no embeddable client or challenge URL. The realistic "integration" is
  the exported paste plus this command string on a copy button, optionally with a
  `play.pokemonshowdown.com` link that opens in a new tab.
- If the tool guarantees unique items, `! Item Clause` can be removed and the ruleset
  becomes stricter than the current one — a real upgrade, not just convenience.
- The four strings above are the reference. The app derives the command from the
  format picker instead of hardcoding `[Gen 6]`; see the table below.

## What the app emits now

The format picker owns the generation: the box drafts from that generation's dex, its
items and gimmicks are filtered to it, and the challenge names it. The list itself comes
from `@pkmn/sim`'s pinned Showdown format table (`npm run data:formats`), so every name
is a ladder the validator knows — no hand-written catalogue to drift.

76 ladders: OU/UU/RU/NU/PU/ZU/Ubers/Anything Goes for each generation where they exist,
Doubles OU/UU where they exist, and `[Gen 6] VGC 2016` (the gen-6 doubles default, as in
the original). Gen 1-2 have no doubles ladder, so a doubles setting falls back to that
generation's first singles ladder.

**The command is now just the ladder plus the league's own two settings:**

```
/challenge [Gen 9] Doubles OU @@@ Best Of = 3, Force Open Team Sheets
```

Every relaxation flag above is gone, because the box is checked against the ladder with
Showdown's own `TeamValidator`:

| Old flag | Why it went |
| --- | --- |
| `! Obtainable` | Learnsets are pruned to the format's own generation and each set is validated, so obtainability is real. |
| `+ Mythical` / `+ Restricted Legendary` | The ladder's ban list is enforced; a setting that asks for a banned class is clamped off. |
| `! Item Clause` | Duplicate items are a generator setting, and a ladder with its own Item Clause forces it on. |
| `! Species Clause` | Never needed: family uniqueness is a generator guarantee. |
| `Flat Rules` | No longer forced on singles; VGC 2016 carries it in the ladder itself. |

Level is not a flag. Each format records the level it plays at, and the paste follows it
(`Level: 50` for VGC 2016, `Level: 100` for every other ladder). A level picker would only
let a paste contradict the format it names.

Z-Moves are planned in Gen 7 only, Gmax only where the pool has Gmax formes (Gen 8),
Tera only in Gen 9, and item/move legality always follows the format's generation.

Not offered: Champions and National Dex ladders. Their data lives in Showdown's repo
(`data/mods/champions/`) but no npm package ships that mod, so a box for them could not
be validated — and this tool only offers formats it can prove.
