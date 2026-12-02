# Project Rules

These rules apply to every Codebuff session in this project.

## What this repo is

A draft-box generator for Pokémon Showdown. It started as a single Lua script plus
generated data dumps (`OwenThing/`), written by a friend, that picks 10 Pokémon with
scored movesets and prints a Showdown paste. This repo is where it becomes a small
web app.

`OwenThing/` is the **reference implementation**. It stays untouched and runnable,
because every rebuild decision is measured against its output.

## Session Continuity (notes/sessions/)

Per-session note files, same convention as `E:/animetracker`:

**On session start:**
1. Check `notes/sessions/` for the most recent `.md` file and read it.
2. Create `notes/sessions/YYYY-MM-DD_HH-MM.md` using the current date/time.

**During the session:**
- Keep notes in that file — decisions, what was done, what is in progress, blockers.
- Don't transcribe the conversation; record what a future session needs to resume.

**On session end (important):**
- Finalize the note: what was accomplished, what is incomplete, concrete next steps.

`notes/sessions/` is gitignored (local working context). Everything else in `notes/`
is committed and should be kept current.

## Working with the User

- **Do exactly what is asked.** No extra features, refactors or "improvements" alongside
  the thing requested.
- **Never modify `OwenThing/`** unless explicitly asked. It is the behaviour baseline;
  changing it invalidates comparisons.
- **Read the code before answering questions.** Don't guess how a rule works — the
  scoring logic is subtle and spread across `scores.lua` and the driver.
- **The tuned numbers are deliberate.** `TARGET`, the penalties and the tables in
  `scores.lua` are hand-tuned by feel for one format. Port them faithfully and, if a
  change to behaviour is wanted, make it a switch/constant rather than quietly
  "fixing" the value.
- **Implement before discussing.** If a change is requested, make it. Present options
  only when the choice genuinely changes the design.
- **Don't restart or rebuild anything the user is running** (servers, dev servers);
  save files and say what changed.

## Project Conventions

- **TypeScript, `strict: true`.** No `any` in scoring code — the Lua version's
  implicit globals are exactly the class of bug we're escaping.
- **Client-only.** No server, no database, no accounts. State that must survive a
  reload goes in the URL (shareable) or `localStorage` (private). Anything that
  genuinely needs a backend is a decision for the user, not a default.
- **Seeded RNG only.** All generation goes through one seeded PRNG module. Never call
  `Math.random()` in a generation or scoring path — a box must be reproducible from
  its seed.
- **All tunable numbers in one place** (`src/scoring/constants.ts`), each with the
  original Lua global name in a comment. Sliders/URL params read from there; nothing
  else hardcodes a threshold.
- **Generated data is build output.** `src/data/*.json` comes from a script against
  `@pkmn/data`. Never hand-edit it; change the generator and re-run.
- **Exports must be paste-clean.** The copy button emits exactly what Showdown accepts:
  `Species @ Item` / `Ability:` / `Level:` / `EVs:` / `Nature` / `- Move`.

## After Every Code Change

1. `npm run typecheck` — must be clean.
2. `npm test` — the seeded-generation tests must pass.
3. If scoring changed: run the parity check against `OwenThing/` output for the same
   inputs and report the differences. Scoring drift is a finding, not noise — say so
   explicitly instead of adjusting the test.

## Architecture Notes

- **Static hosting** (GitHub Pages). The generator is pure arithmetic over a fixed
  dataset; it does not need a backend and should not grow one.
- **Data budget**: the dataset loads once and is cached. Species + moves + learnsets
  for one generation must stay in the low hundreds of KB gzipped. If a feature needs
  data we don't ship, fetch it lazily rather than growing the base bundle.
- **No in-browser battle simulation.** Showdown has no embeddable client — battles are
  server-side. "Integration" means: paste export, the `/challenge` command string, and
  deep links to `play.pokemonshowdown.com`. Do not claim more than that.
- **Legality is a scope decision, not an assumption.** The current tool dodges it by
  disabling item/species/obtainable clauses in the challenge string. If a feature
  requires real validation, that means `@pkmn/sim`'s TeamValidator — a deliberate,
  larger dependency.

## Files to Always Consider

- `notes/web-app-plan.md` — the product/tech plan; update it when the plan changes
- `notes/challenge-commands.md` — the exact Showdown ruleset strings
- `OwenThing/README.txt` — the friend's original run/challenge instructions
- `OwenThing/showdown-draft-data.lua` — generation loop (driver)
- `OwenThing/scores.lua` — the hand-tuned scoring tables
