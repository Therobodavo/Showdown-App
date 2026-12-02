# showdown-draft

A draft-box generator for Pokémon Showdown: it picks a pool of Pokémon, builds each one
a scored moveset (nature, EVs, ability, item, four moves), and exports a ready-to-paste
Showdown team — with the whole setup encoded in the URL so two people on different
devices get the identical box.

It started as a Lua script in [`OwenThing/`](OwenThing/) written by a friend. That
folder is kept verbatim as the behaviour baseline; this repo is the web version.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

```bash
npm run typecheck  # tsc --noEmit
npm test           # seeded generation + type-chart parity with the Lua
npm run build      # static site in dist/
npm run data       # regenerate src/data/gen6.json from OwenThing/
```

## What you can adjust

Every control is part of the link — change anything, copy the URL, and the other player
gets the same pool without being told which settings you used.

| Setting | URL param | Default |
| --- | --- | --- |
| Seed | `s` | random |
| One shared box / one box each | `b` | one box |
| Pokémon per box | `n` | 10 |
| Doubles / singles | `fmt=s` | doubles |
| Target score | `t` | 55 |
| Fully evolved only | `fe` | off |
| Unique items (item clause) | `ic=0` disables | on |
| Unique species across boxes | `uq=0` disables | on |
| Player names | `p1`, `p2` | empty |
| Per-slot re-rolls | `r` | none |

So "two boxes of 10, one each" is `#b=2&n=10`, and "one 30-mon pool to draft from" is
`#n=30`. Same generator, no code change.

Each box gives you the Showdown paste (copy button) and the matching `/challenge` string.
Unique items and unique species are guarantees of the generator, so those rules only
appear in the challenge string when you turn the corresponding setting off.

## Data

`src/data/gen6.json` is **generated**, not hand-written: `tools/extract-data.lua` runs
inside `OwenThing/` under the bundled `lua54.exe` and dumps the species, moves, learnsets
and the hand-tuned scoring tables to JSON (849 KB, ~107 KB gzipped). The same run writes
`typechart-fixture.json`, which `npm test` uses to assert the TypeScript port matches the
Lua's type maths for every pair. Gen 6, species ≤ 721, moves ≤ 621 — same pin as the
original.

## Layout

| Path | What it is |
| --- | --- |
| `OwenThing/` | The original Lua tool and its data dumps. Reference implementation, do not edit. |
| `src/scoring/engine.ts` | Port of the generation loop. Seeded, parameterised, no React. |
| `src/scoring/format.ts` | Showdown paste + `/challenge` string. |
| `tools/` | Data extraction (`extract-data.lua` + `build-data.mjs`). |
| `notes/web-app-plan.md` | Product/technical plan, including the list of known weaknesses. |
| `notes/challenge-commands.md` | The original ruleset strings and what each flag does. |
| `notes/sessions/` | Per-session working notes (gitignored). |
| `AGENTS.md` | Conventions for working in this repo. |

## Known gaps

- Nature and EVs are still rolled at random, unrelated to the chosen moves (this is the
  next change; it occasionally produces an Adamant special attacker).
- EVs can end on a non-multiple of 4 in the last stat, which Showdown floors.
- Legality is approximate: Gen 6 legal moves, but not event/obtainability rules, hence
  `! Obtainable` in every challenge string.
- No draft picking yet — the boxes are generated and shareable, but picking six from a
  shared pool is still a conversation.

## Running the original

Windows, from inside `OwenThing/`:

```bash
lua54.exe showdown-draft-data.lua
```
