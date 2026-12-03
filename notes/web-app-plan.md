# Draft box: what to build

Planning doc. Written 2026-12-01 after reading and running `OwenThing/` end to end.

> **Status:** phase 1 (A + C + F-lite) is built — `npm run dev`. Legality is now real
> (§3.5): the format picker offers 76 ladders from Showdown's own format table and every
> box is checked with `@pkmn/sim`'s `TeamValidator`. Nature/EV generation is still the
> open weak spot. The plan below is kept as written apart from the notes added inline.

---

## 1. What exists today

`showdown-draft-data.lua` (892 lines) plus `scores.lua` (1,728 lines of hand-tuned
tables) and three data dumps from Showdown (species, moves, learnsets — 4.5 MB, pinned
to Gen 6: species ≤ #721, moves ≤ #621).

For each of 10 slots it picks a random species, then makes up to 1000 random attempts
at a set — random nature, random EV spread, random ability, random item — scores the
result, and keeps the first attempt that lands within ±10 % of `TARGET = 55`. A species
that never lands is blocked for the rest of the run. The output is a Showdown paste,
printed and pushed to the Windows clipboard via `clip.exe`.

The scoring is genuinely interesting work: STAB and type multipliers, weather synergy
(`weatherAdditions`), ability↔item interactions (Guts + Flame Orb, Sturdy + Focus Sash),
redundancy rules (no two Normal attacks, one sleep move, one recovery move), separate
singles rescoring, and a bulk score weighted by weaknesses and resistances.

It works. It is also a one-shot black box: you get a box, or you run it again and get a
different box, with no way to keep, share, tune or inspect it.

## 2. What the group actually does

1. **Generate** — run the script, get 10 mons, paste to clipboard.
2. **Distribute** — send the paste to the other player over Discord.
3. **Battle** — both paste into Showdown, challenge with a long ruleset string that
   disables item/species/obtainability clauses.

Everything the tool needs to be better is in that loop: step 1 is a CLI, step 2 is a
manual copy-paste with no memory, and step 3 has to turn rules *off* because the
generator can't guarantee them.

## 3. Verified weak spots (not opinions — from the code and one run)

| # | Finding | Where |
| --- | --- | --- |
| 1 | **Nature and EVs are random and unrelated to the moves.** The run I did produced `Dwebble @ Weakness Policy / Adamant / 140 SpA` with only physical moves. | `showdown-draft-data.lua` nature/EV block; `calculateStat` |
| 2 | EVs are `4 + 8n` (max 252) but the last stat is clamped to whatever remains of 508, so a spread can end on a non-multiple of 4 and get floored by Showdown. | ev-generation loop |
| 3 | **Items are sampled independently**, so two mons can hold the same item. This is why every challenge string carries `! Item Clause`. | `item = itemList[math.random(...)]` |
| 4 | Abilities are uniform random over up to three, so a hidden ability that does nothing gets the same chance as one the set was built around. | ability pick |
| 5 | **No seed.** `math.randomseed` is never called (Lua 5.4 auto-seeds), so a box cannot be reproduced, bookmarked or argued about. | driver |
| 6 | Search is rejection sampling, not optimization: first acceptable set wins; `best` is only kept for the "blocked" report. Attempts are burned, not improved on. | `while numLoops < 1000 and not found` |
| 7 | `weatherAdditions` only ever grows — it is never reset between picks, so late picks are increasingly likely to be weather abusers even if the box already has one. | pre-loop init + increment on accept |
| 8 | Latent crash: if no attempt ever sets `best`, `SHOW_REJECTED_SETS = true` dereferences `best.scores`. Guarded only by the flag defaulting to false. | blocked branch |
| 9 | Selection silently drops species that can't reach the target, so the pool skews toward generically-strong mons and never tells you what it rejected. | `blocked[species] = true` |
| 10 | Paste order comes from `pairs(draftPool)` — hash order, so the order changes between runs. Cosmetic but confusing when comparing exports. | export loop |

**Status of #7:** removed in the web port. The carry-over never reset, so late picks drifted
toward weather abusers — and it also made every slot depend on all the ones before it,
which is exactly what stopped a single slot from being re-rolled independently. Re-rolls
needed species and item selection to consume a fixed number of random draws per slot
(one draw, then a deterministic walk to the first available option) rather than re-drawing.

Worth saying plainly: none of these are reasons the tool is bad. They're the list of
things a UI makes cheap to fix, one at a time, without touching the tuned scoring.

## 4. Ideas, ordered by payoff

### A. The same tool, on the web (baseline)

Static page, port the scoring as-is, one Generate button, one Copy button, the matching
challenge command next to it. Kills the `lua54.exe` step and makes the tool a link.
This is a port, not a redesign — the tuned numbers move over unchanged.

### B. Sets that hold together

Derive nature and EVs from the chosen moves instead of rolling them: physical set →
Atk/Spe, special → SpA/Spe, support/bulk → HP/Def/SpD, with legal 252/4 spreads, then
re-score with real level-50 stats. Item-aware constraints (Assault Vest can't hold a
status move — the scorer already zeroes those; Choice items want four attacks).
This is the single biggest quality jump, and it's mostly deleting randomness.

### C. Boxes you can keep, share and edit

- Seeded generation, seed in the URL: `?seed=k7f2&target=55&mode=doubles`.
- **Re-roll one slot** while locking the other nine. On draft night this is the whole
  feature: nobody wants to reroll a box they like because one mon is a dud.
- Local history (`localStorage`) of past boxes with a timestamp, so "the box from last
  week" exists.
- Item clause toggle — and once it's on, the ruleset gets *stricter* instead of looser.

### D. The draft room

The actual reason to put this on the web rather than in a spreadsheet: a link that
opens the same box for everyone.

- Both players see the ten mons, each builds their six, both sides export a paste and
  the challenge command.
- Optional snake draft (ban 1 / pick 1 alternating) if you want it to be a real draft
  rather than a mirror box.
- No accounts, no server: state in the URL fragment. Long URLs are fine for Discord.

### E. Box-level thinking, not mon-level

The scorer already knows each mon's weaknesses and resistances (`numWeaknesses`,
`numResistances`) but only uses them inside one mon's bulk score. Lifting that to the
box is cheap and useful:

- Type coverage of the box: what it's weak to *in aggregate* (e.g. "4 of 10 are weak to
  Ice"), and whether it has an answer.
- Role coverage: at least one priority user, one speed-control option, one hazard setter
  — or an explicit warning that it doesn't.
- A matchup matrix between the two drafted teams once D exists: which of my mons beat
  which of yours. Pure client-side type math, genuinely useful for doubles prep.

### F. Let the tuning happen in the UI

Owen tuned ~30 constants by feel. Expose them (`TARGET`, redundancy penalty, weakness
penalty, the falloffs) as controls with the defaults from `scores.lua`, and show the
score **breakdown** per mon — the debug output he already prints (`Speed | Bulk |
Ability | Item | Moves`) as a hover card.

That turns "edit Lua, rerun, paste, squint" into a slider, and it's the feature Owen
himself would get the most out of, since the heuristics are his.

### G. Format packs

`[Gen 6] VGC 2016` doubles and `[Gen 6] Anything Goes` singles are the two presets
already encoded in `DOUBLES`/`SinglesRescored`. Later generations are a data
regeneration, not a rewrite (see §5), each with its own scoring constants.

**Built:** the format picker is the generation filter. A Showdown challenge names one
dex, so the selected ladder sets the species/item pool as well as the `/challenge`
string — a mixed-generation pool could never be played as one challenge. Gen 6 keeps
VGC 2016 / Anything Goes; other gens use the open ladders (Ubers or Anything Goes,
Doubles OU).

The chosen ladder is stored by id (`Settings.formatId`, URL `f`), because a generation
and game type cannot tell ZU from OU — without it every tier pick silently reopened as
OU. A ladder whose tier scores below the tuned target is marked score-exempt
(`SCORE_EXEMPT_FORMATS` in `src/scoring/format.ts`, today `[Gen 2] ZU`) so its box
builds without the ±10% band, and the player can switch the band off for any ladder
(**Ignore target score**, `ns=1`). With the band off a set still needs four moves, a
usable item and sane moves; the target keeps steering move choice.

### H. Later, only if it earns its place

- Theme boxes: monotype, weather, "no legendaries", gen-1 only. Trivial pool filters on
  top of the existing selection pool, and fun.
- Handicap: give the stronger player a box built to target 52 and the weaker 58. The
  target mechanism already exists; this is a second knob.
- Results tracking (needs storage, so it's a real decision).

## 5. Technical shape

**Static single-page app, GitHub Pages.** The generator is arithmetic over a fixed
dataset — no server, no accounts, no database, nothing to keep alive. Deploy is
`git push`.

**Data from `@pkmn/data`, not the Lua dumps.** `@pkmn/data` (part of
[pkmn/ps](https://github.com/pkmn/ps)) exposes species, moves, learnsets, type
effectiveness and stat calculation per generation, including Gen 6
(`gens.get(6).stats.calc(...)`, `learnsets.canLearn(...)`). A build script dumps what
the tool needs into one compact JSON per generation. That replaces 4.5 MB of generated
Lua with a bundle in the low hundreds of KB gzipped, and makes Gen 7/8/9 a config change
rather than a fork.

Tradeoffs to know:
- `@pkmn/dex` bundled directly is simpler (no build step) but ships a much larger API
  surface than we use: ~344 KB of data without learnsets, ~475 KB for learnsets alone.
- `@pkmn/sim` is what you'd need for *real* legality validation (`TeamValidator`).
  **Adopted** (2026-12-02). Measured cost: a 6.5 MB chunk, 1.0 MB gzipped, code-split
  behind the first Generate press; the app shell stays at ~66 KB gzipped. In exchange the
  challenge strings lose every relaxation flag, the format list is generated from the
  same snapshot (`src/data/formats.json`) instead of hand-written, and a set the ladder
  rejects is re-drawn or reported in Showdown's own words.
- Getting the validator to pass also exposed a data bug: every `genN.json` contained moves
  from *every* generation, so old-gen boxes were full of illegal transfer moves. The learnset
  build now keeps only moves with a source in that generation (and drops Virtual Console-only
  ones, which force a Hidden Ability).

**Port fidelity.** The hand-tuned heuristics are the value here and a naive port will
drift silently. Cheap insurance: a scratch Lua script that prints `typeEffectiveness` /
`numWeaknesses` for every type pair (no need to modify `OwenThing/`), and a test that
asserts the TypeScript port matches for all 18×18 pairs. Beyond that, compare generated
boxes for similar seeds and report differences instead of assuming they're bugs.

**Suggested stack:** Vite + TypeScript + React (state for the box/slots is genuinely
component-shaped), no CSS framework. Scoring in plain TS modules with no React
imports so it can be tested in isolation.

## 6. Honest limits

- **Showdown cannot be embedded.** It has no iframe/embed client; battles are run
  server-side. "Tying the tool and Showdown together" realistically means the paste,
  the challenge string on a copy button, and a link that opens Showdown in a new tab.
  Anything more would need Showdown's own login/ladder APIs and would be fragile.
- **Legality is per set, not per team.** A draft box is ten sets, so each one is validated
  against the ladder; team-level limits (VGC 2016's "Limit Two Restricted") are applied by
  clamping the setting to the box rather than by validating a team of six that doesn't
  exist yet. Champions/National Dex ladders can't be offered at all: the npm snapshot ships
  no mod for them, and an unvalidatable format is out of scope.
- **Sprites are Nintendo/Game Freak IP.** Linking Showdown's sprite CDN is standard
  practice in fan tools but is not licensed; worth knowing before making this public.
- **The friend's tool is the spec.** Every behavioural change should be a visible
  toggle, or you lose the ability to say "this is the same generator, on the web".

## 7. Recommended order

**Phase 1 — port, and make it shareable.** A + C (seed + URL) + the copy buttons.
Outcome: a link that produces a box, for anyone, with no install. Low risk, replaces the
CLI, and validates that the scoring ports faithfully before anything is redesigned.

**Phase 2 — fix the sets.** B (nature/EVs from moves, item clause) + F (score breakdown,
tuning controls). Outcome: pastes that are legal by construction and coherent, and a
tuning loop Owen can actually use.

**Phase 3 — the draft room.** D + E. Outcome: the two-player flow moves into the site:
shared box, picks, both pastes, matchup view.

Phase 3 is what makes it a *product* rather than a port, but it's worthless if the box
quality in phase 2 is still noisy — hence the order.

## 8. Decisions needed

1. **Draft shape:** mirror box (both pick from the same ten) or snake draft
   (bans/picks)? Changes the UI and the URL state model.
2. **Formats:** Gen 6 doubles + Gen 6 singles only, or invest in Gen 9 now? Gen 9 is
   nearly free with `@pkmn/data`, but its scoring constants would need retuning.
3. **Repo:** public or private? It contains Owen's original code and hand-tuned tables —
   his call, not ours. (The Showdown data is MIT; the heuristics are his.)
4. **Stack check:** agree with plain static TypeScript, or would you rather keep
   everything in the same Python/Flask mould as `animetracker`? Static is my
   recommendation — this has no data to store and no reason to run a server.
