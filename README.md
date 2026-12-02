# showdown-draft

A draft-box generator for Pokémon Showdown: it picks a pool of Pokémon, builds each one
a scored moveset (nature, EVs, ability, item, four moves), and exports a ready-to-paste
Showdown team.

Today that is a Lua script in [`OwenThing/`](OwenThing/) written by a friend. This repo
is where it becomes a small web app so a group can generate a box, share it, and draft
from it without anyone running a `.exe`.

**Status:** planning. Nothing is built yet — see
[`notes/web-app-plan.md`](notes/web-app-plan.md) for what is proposed and
[`notes/sessions/`](notes/sessions/) for working notes.

## Running the original tool

Windows, from inside `OwenThing/`:

```bash
lua54.exe showdown-draft-data.lua
```

It prints 10 sets and copies the same text to the clipboard. Tuning lives at the top of
`showdown-draft-data.lua` (`NUMBER_OF_MONS`, `TARGET`, `DOUBLES`, `FULLY_EVOLVED_ONLY`)
and in the tables in `scores.lua`.

Data is generated from Showdown's own files and pinned to **Gen 6**: species up to #721,
moves up to #621. `learnsets.lua` is 3.7 MB of that.

## The format

Each player pastes the box (or their picks) into Showdown, then challenges with a
ruleset string. Exact strings are in
[`notes/challenge-commands.md`](notes/challenge-commands.md) — e.g. doubles:

```
/challenge [Gen 6] VGC 2016 @@@ Best Of = 3, + Mythical, + Restricted Legendary, ! Item Clause, Force Open Team Sheets, ! Obtainable, ! Species Clause
```

Those `!` flags are disabled because the generator cannot guarantee item clause,
obtainability or species clause. Closing that gap is one of the reasons to rebuild (see
the plan).

## Layout

| Path | What it is |
| --- | --- |
| `OwenThing/` | The original Lua tool and its data dumps. Reference implementation, do not edit. |
| `notes/web-app-plan.md` | Proposed product + technical plan. |
| `notes/challenge-commands.md` | Showdown ruleset strings and what each flag does. |
| `notes/sessions/` | Per-session working notes (gitignored). |
| `AGENTS.md` | Conventions for working in this repo. |
