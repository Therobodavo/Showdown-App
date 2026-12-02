# showdown-draft

A draft-box generator for Pokémon Showdown. Pick your settings, get a box of Pokémon with
full movesets (nature, EVs, ability, item, four moves), copy the paste into Showdown —
and send the same link to the other player so they get the identical box on their own
device.

## Using it

Open **https://therobodavo.github.io/Showdown-App/** — there is nothing to install.

The page starts empty and never generates on its own — not even when you open a shared
link. Press **generate** to build the box the link points at.

1. Choose the shape you want: one shared box, or one box per player.
2. Set how many Pokémon, format, target score.
3. Press **generate** for another box without changing the seed, or **randomize seed** to
   start a different series. Both are recorded in the link, so a specific box can be
   returned to (or sent) exactly.
4. Copy the link (or just the address bar) and send it. Whoever opens it sees the same
   box, the same settings, the same re-rolls.

Each box starts **hidden** — so you can generate one for the other player without
spoiling it — with a **Show** / **Hide** toggle in the box header, next to the mon count.
While hidden the cards aren't rendered at all, not just covered up. This is per browser,
not part of the link: whoever opens the URL presses Show and sees their own box.
4. Use the **Copy team** button on each box for the Showdown paste, and **Copy challenge**
   for the `/challenge` command.

If that URL 404s, GitHub Pages hasn't been enabled for the repo yet — see
[Publishing](#publishing).

## What you can adjust

Every control is part of the link. Settings take effect when you press **generate** (the
bar shows *settings changed* until you do), and the URL always describes the box that is
on screen — so a copied link reproduces exactly what you see.

| Setting | URL param | Default |
| --- | --- | --- |
| Seed | `s` | random |
| Generate count (same seed, next box) | `g` | 0 |
| One shared box / one box each | `b` | one shared box |
| Pokémon per box | `n` | 10 |
| Doubles / singles | `fmt=s` | doubles |
| Target score | `t` | 55 |
| Fully evolved only | `fe` | off |
| Unique items (item clause) | `ic=0` disables | on |
| Unique species across boxes | `uq=0` disables | on |
| Player names | `p1`, `p2` | empty |
| Re-rolls per slot, e.g. slot 1 re-rolled 19 times | `r=1:19` | none |

So "two boxes of 10, one each" is `#b=2&n=10`, and "one 30-mon pool to draft from" is
`#n=30`. Same generator, no code change.

Unique items and unique species are guarantees of the generator, so those two rules only
appear in the challenge string when you switch the setting off.

## Publishing

The site is static: `dist/` after `npm run build`, no server, no database. Pushing to
`main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which builds
it and publishes to GitHub Pages.

Two things about Pages worth knowing:

- If the repo is **private**, Pages needs a paid GitHub plan (Pro/Team). Public repos get
  Pages free. Making the repo public exposes `OwenThing/` — that's Owen's code, so it's
  his call.
- The workflow tries to enable Pages itself (`configure-pages` with `enablement: true`).
  If it can't, do it by hand once: **Settings → Pages → Build and deployment → Source:
  GitHub Actions**, then re-run the workflow.

## Why nothing runs locally

The site is a static bundle. `src/data/gen6.json` — every species, move, learnset and the
hand-tuned scoring table — is generated once and committed, so the browser has everything
it needs. `OwenThing/` is only the *source* of that data and of the scoring logic; the
website never executes Lua and doesn't depend on Owen's files at runtime.

`npm` is needed only if you're changing the generator itself:

```bash
npm install
npm run dev        # local preview at http://localhost:5173
npm run typecheck  # tsc --noEmit
npm test           # seeded generation + type-chart parity with the Lua
npm run build      # static site in dist/
npm run data       # regenerate src/data/*.json from OwenThing/
```

## Data

`src/data/gen6.json` is **generated, not hand-written**: `tools/extract-data.lua` runs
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
| `.github/workflows/deploy.yml` | Build + publish to GitHub Pages. |
| `notes/web-app-plan.md` | Product/technical plan, including the list of known weaknesses. |
| `notes/challenge-commands.md` | The original ruleset strings and what each flag does. |
| `notes/sessions/` | Per-session working notes (gitignored). |
| `AGENTS.md` | Conventions for working in this repo. |

## Known gaps

- Re-rolls are recorded as counts, not as Pokémon: `r=1:19` means "slot 1 has been
  re-rolled 19 times". Each one draws a new mon against what the box already holds and
  rewrites just that slot, so no other mon can change.
- The original's box-wide weather bias is deliberately gone: it never reset, so late picks
  drifted toward weather abusers, and it made every slot depend on the earlier ones.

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
