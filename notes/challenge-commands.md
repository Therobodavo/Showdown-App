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
- `[Gen 6]` is hardcoded in all four strings and matches the pinned data. Adding later
  generations means new strings and regenerated data.
