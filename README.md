# showdown-draft

A draft-box generator for Pokémon Showdown. Pick your settings, get a box of Pokémon with
full movesets (nature, EVs, ability, item, four moves), copy the paste into Showdown —
and share the box so the other player has it on their own device.

Generation is **random every time**: nothing about a box can be re-derived from the URL,
so two people pressing the same buttons never get the same box. A share link carries the
box itself — and from there the two of you diverge, because generating and re-rolling are
random on each device.

## Using it

Open **https://therobodavo.github.io/Showdown-App/** — there is nothing to install.

The page starts empty and never generates on its own. Opening a shared link shows the box
it carries straight away.

1. Choose the shape you want: one shared box, or one box per player.
2. Set how many Pokémon, format, target score.
3. Press **Generate**. Every press is a fresh roll — there is no seed to keep in step.
4. Press **Share Link** and send that link. Whoever opens it sees those exact Pokémon.
   Anything either of you generates or re-rolls from there is its own random draw.

**Import box** sits in each box header, left of **Copy box**, and reads a pasted
Showdown box back into *that* box — so a two-box draft can have each side pasted in
separately, and the other box is left untouched. The box is marked **imported** in its
header. It is the fallback for a draft too big for a link. Imported sets keep
species, item, ability, nature, EVs and moves, and are scored after the fact by
`src/scoring/score.ts` — the same arithmetic the generator uses, applied to moves that
were already chosen.

Each box starts **hidden** — so you can generate one for the other player without
spoiling it — with a **Show** / **Hide** toggle in the box header, next to the mon count.
While hidden the cards aren't rendered at all, not just covered up. This is per browser,
not part of the link: whoever opens the URL presses Show and sees their own box.
4. Use the **Copy box** button on each box for the Showdown paste, and **Copy challenge**
   for the `/challenge` command.

If that URL 404s, GitHub Pages hasn't been enabled for the repo yet — see
[Publishing](#publishing).

## What you can adjust

Settings take effect when you press **generate** (the bar shows *settings changed* until
you do). They ride in the link for convenience, but they never determine the box — the
only thing that does is the payload the share button writes.

| Setting | URL param | Default |
| --- | --- | --- |
| The shared box itself | `b` | absent |
| One shared box / one box each | `bx` | one shared box |
| Pokémon per box | `n` | 10 |
| Showdown format (its generation is also the pool) | `f` (ladder id), `gs` (generation), `fmt=s` (singles) | `[Gen 9] Doubles OU` |
| Target score | `t` | 55 |
| Ignore target score | `ns=1` | off |
| Fully evolved only | `fe` | off |
| Unique items (item clause) | `ic=0` disables | on |
| Unique species across boxes | `uq=1` enables | off |
| Player names | `p1`, `p2` | empty |
| Legendary classes, as `min:max` (`rl` restricted, `sl` sub-legendary, `ub` Ultra Beast, `my` mythical) | `rl=1:2&my=0:0` | `0:0` each — all off |
| Gimmick allowances, as `min:max` (`mg` Mega, `mz` Z-Moves, `mx` Gmax, `mt` Tera, `gt` total) | `mg=1:1&gt=1:3` | `0:0` each — all off |

The format *is* the pool. A Showdown challenge names one generation's dex, so picking
`[Gen 6] VGC 2016` drafts only Gen 6 species and items and puts the same format under
every box. There is no separate generation tick-list that can fall out of step with the
challenge. Links made before the format picker (which could tick several generations,
e.g. `gs=79`) open as the newest ticked generation.

The picker offers 76 real ladders (OU/UU/RU/NU/PU/ZU/Ubers/Anything Goes per generation,
the doubles ladders where they exist, and VGC 2016), built from `@pkmn/sim`'s pinned
Showdown format table rather than a hand-written list.

The picker keeps the exact ladder, not just its generation and game type: the id
rides in `f`, so choosing ZU or UU no longer reopens as OU. A ladder whose whole tier
scores below the target is marked **score-exempt** and generates without the ±10% band;
`[Gen 2] ZU` is the only one today. The **Ignore target score** switch turns the band
off for any ladder — sets still have to be four moves, hold a usable item and make
sense, they just don't have to land within 10% of the target.

**A box is validated, not just filtered.** The ladder's own rule table keeps banned
tiers, species, abilities, items and moves out of the draw, and every set is then checked
with Showdown's `TeamValidator` on the exact paste the Copy button writes. A set it
rejects is re-drawn once or twice; anything still wrong replaces the box with Showdown's
own explanation instead of a partial box. That also means settings can't fight the
format: a control the ladder requires is locked to the value it allows, so a banned
mythical shows as off and a Restricted Legendary cap of two is what the field offers.
Only requirements lock — a ladder that merely permits something leaves that setting
alone.

Pressing **generate** the first time downloads the validator (a separate ~1.0 MB gzipped
chunk, cached after that); the page itself stays at ~66 KB of JavaScript plus the one
generation's data.

So "two boxes of 10, one each" is `#bx=2&n=10`, and "one 30-mon pool to draft from" is
`#n=30`. Same generator, no code change. A link without `b` just carries settings: it
opens to an empty page, and whatever gets generated there is random.

Unique items and unique species are guarantees of the generator — a box either keeps to
them or it doesn't — so neither clause is negotiated in the challenge string any more.
Species are always unique within a box (formes share a family), and a ladder whose own
ruleset has an Item Clause forces the setting on rather than letting the box contradict
the ladder.

The paste's `Level:` line follows the ladder — 50 for `[Gen 6] VGC 2016`, 100 everywhere
else — so a set is never exported five levels down in a level-100 format.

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

The site is a static bundle. `src/data/` — every species, move, learnset and the
hand-tuned scoring table — is generated and committed, so the browser has everything it
needs. `OwenThing/` is not part of the build and is ignored by git: the site must keep
working if that folder is deleted.

`npm` is needed only if you're changing the generator itself:

```bash
npm install
npm run dev        # local preview at http://localhost:5173
npm run typecheck  # tsc --noEmit
npm test           # seeded generation + type-chart parity with the Lua
npm run build      # static site in dist/
npm run data:gens  # regenerate src/data/gen1-9.json from @pkmn/data
npm run data:formats  # regenerate src/data/formats.json from @pkmn/sim
```

## Data

Everything is **generated, not hand-written**, and every generation ships as its own
asset so a visit only downloads the ones selected:

| File | Source | Size |
| --- | --- | --- |
| `src/data/formats.json` | `tools/build-formats.mjs` from `@pkmn/sim`'s format table | 7 KB |
| `src/data/gen6.json` | Owen's Lua dumps, one-off extraction (species ≤ 721, moves ≤ 621), pruned and tagged by `build-gens.mjs` | 877 KB / 110 KB gz |
| `src/data/gen1-5.json`, `gen7-9.json` | `tools/build-gens.mjs` from `@pkmn/data` | 0.1–1.0 MB / 11–112 KB gz each |
| `src/data/scoring-extra.json` | **hand-authored**: scores for the 205 moves and 111 abilities added after Gen 6 | 12 KB |
| `src/data/scoring.json` | the two merged: Owen's Gen 6 tables plus the extra scores | 32 KB |

`typechart-fixture.json` is from the same Gen 6 extraction; `npm test` uses it to assert
the TypeScript port matches the Lua's type maths for every pair.

Scores for content added after Gen 6 were authored by hand in `scoring-extra.json`, on
Owen's scale (setup 4–10, Protect clones 2, hazards 2–3, recovery 6, pivots 10, drawback
attacks negative). Damaging moves are mostly 0 because base power already carries their
value; a non-zero number means the move does something power cannot express. A test fails
if any move or ability reachable from a learnset has no score.

Items total 250 curated entries: Owen's 70 Gen 6 ones, 19 modern ones authored in
`items-extra.json` (Booster Energy, Covert Cloak, Loaded Dice), 93 Mega stones, 18
Z-Crystals and 50 form items.

Three kinds of item never come out of the shuffle. Stones and crystals are slotted by a
plan; **form items** — plates, memories, masks, orbs — belong to a species that only
exists while holding one. `Silvally-Bug`, `Arceus-Fire`, `Zacian-Crowned` and
`Ogerpon-Wellspring` are drafted as that form and bring their item, so the type and the
held item can never disagree. That is why `Silvally` and `Silvally-Bug @ Bug Memory` are
two entries in the pool rather than one mon with a random item: handing a memory to a
plain Silvally would silently change its type.

## Layout

| Path | What it is |
| --- | --- |
| `OwenThing/` | The original Lua tool. Git-ignored reference only; nothing builds from it. |
| `src/scoring/engine.ts` | Port of the generation loop. Seeded, parameterised, no React. |
| `src/scoring/format.ts` | Showdown paste + `/challenge` string + the format catalog. |
| `src/scoring/legal.ts` | Showdown's rule table as a generator filter, plus `TeamValidator` as the final check. Loaded on demand. |
| `tools/` | Data generation: `build-gens.mjs` (gens 1–9 from `@pkmn/data`), `build-formats.mjs` (the ladder list) and the Gen 6 extraction. |
| `.github/workflows/deploy.yml` | Build + publish to GitHub Pages. |
| `notes/web-app-plan.md` | Product/technical plan, including the list of known weaknesses. |
| `notes/challenge-commands.md` | The original ruleset strings and what each flag does. |
| `notes/sessions/` | Per-session working notes (gitignored). |
| `AGENTS.md` | Conventions for working in this repo. |

## Known gaps

- A re-roll draws a new mon against what the box already holds and rewrites just that
  slot, so no other mon can change. It is a fresh random draw, not a replay, so it is
  never reproducible — if you want to keep a box, share it before re-rolling.
- A share payload stores *indices* into the data rather than names and carries no score
  at all (every component is recomputed from the set). Each mon is a fixed 24-character
  record: two base62 characters per index (3,844 entries per table), one each for nature
  and Tera, four for the moves, and seven for all six EVs packed into a single number.
  Because the records are fixed width there are no separators between them, and because
  base62 leaves a general compressor nothing to find, nothing is compressed on top — an
  earlier `lz-string` pass made a 2,000-character pack 2,300.
- Real sizes: ~170 characters for one 6-mon box, ~320 for two, ~510 for two boxes of 10,
  ~745 for a single 30-mon box and ~1,470 for two boxes of 30 — comfortably inside
  Discord's 2,000-character limit.
- Those indices only mean anything against the same data order, so the generated files
  are **append-only**: never reorder or remove an entry, always add to the end. A link
  made against larger data is refused (it carries the table lengths) rather than decoded
  into the wrong Pokémon.
- The original's box-wide weather bias is deliberately gone: it never reset, so late picks
  drifted toward weather abusers, and it made every slot depend on the earlier ones.

- Nature and EVs are still rolled at random, unrelated to the chosen moves (this is the
  next change; it occasionally produces an Adamant special attacker).
- EVs can end on a non-multiple of 4 in the last stat, which Showdown floors.
- Legality is enforced per set with Showdown's validator, against the exported paste. A
  draft box is 10 sets and the player picks the six in Showdown, so team-level limits
  (for example VGC 2016's "Limit Two Restricted") are applied to the whole box by
  clamping the setting, rather than validated as one six-mon team.
- `[Gen 2] ZU` is marked score-exempt. Its rule table bans every
  tier above ZU, leaving 98 species whose best sets score about 45–50, while 55 asks for
  49.5 or better. It is exempt from the band, so a full box builds without moving the
  tuned target; the band still applies to every other ladder.
- Champions and National Dex ladders are not offered: `@pkmn/sim`'s snapshot ships mods
  only for gens 1–9, so a box for them could not be validated. Showdown's live site has
  more formats than that snapshot.
- No draft picking yet — the boxes are generated and shareable, but picking six from a
  shared pool is still a conversation.

## Running the original

Windows, from inside `OwenThing/`:

```bash
lua54.exe showdown-draft-data.lua
```
