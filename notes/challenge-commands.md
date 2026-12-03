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
items and gimmicks are filtered to it, and the challenge names it. The ladders are the
open ones, because a generated box can carry restricted legends and Megas over the 600
BST cap.

| Pool | Singles | Doubles |
| --- | --- | --- |
| Gen 1 | `[Gen 1] Ubers` | — (no doubles) |
| Gen 2 | `[Gen 2] Ubers` | — (no doubles) |
| Gen 3 | `[Gen 3] Ubers` | `[Gen 3] Doubles OU` |
| Gen 4 | `[Gen 4] Anything Goes` | `[Gen 4] Doubles OU` |
| Gen 5 | `[Gen 5] Ubers` | `[Gen 5] Doubles OU` |
| Gen 6 | `[Gen 6] Anything Goes` | `[Gen 6] VGC 2016` |
| Gen 7 | `[Gen 7] Anything Goes` | `[Gen 7] Doubles OU` |
| Gen 8 | `[Gen 8] Anything Goes` | `[Gen 8] Doubles OU` |
| Gen 9 | `[Gen 9] Anything Goes` | `[Gen 9] Doubles OU` |

Flags are conditional on the settings, not fixed:

- `Flat Rules` on singles only.
- `+ Mythical` / `+ Restricted Legendary` only when that class's range can draft one.
- `! Item Clause` only when unique items is switched off.
- `! Species Clause` never: family uniqueness is a generator guarantee, so a team drawn
  from a box always passes it.
- `Best Of = 3`, `Force Open Team Sheets`, `! Obtainable` always.

Level is not a flag. Each format records the level it plays at, and the paste follows it
(`Level: 50` for VGC 2016, `Level: 100` for every other ladder). A level picker would only
let a paste contradict the format it names.

Gen 1-2 have no doubles ladder, so a doubles setting falls back to the singles format.
Z-Moves are planned in Gen 7 only, Gmax only where the pool has Gmax formes (Gen 8),
Tera only in Gen 9, and item/move legality always follows the format's generation.
