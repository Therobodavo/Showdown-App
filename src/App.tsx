import { useEffect, useState } from 'react';
import { AVAILABLE_GENERATIONS, loadDataset } from './data/load.ts';
import type { Dataset, DraftBox, DraftMon, GimmickRange, Settings } from './data/types.ts';
import {
  GIMMICK_DEFAULTS,
  LEGENDARY_DEFAULTS,
  MAX_SIZE,
  MIN_SIZE,
  parseSettings,
  payloadFromHash,
  serializeSettings,
  shareUrl,
} from './config.ts';
import { reroll, type LegalityFilter } from './scoring/engine.ts';
import type { FormatRules } from './scoring/legal.ts';
import { parsePaste } from './import.ts';
import {
  SHOWDOWN_FORMATS,
  challengeCommand,
  exportPaste,
  clampToLocks,
  formatsForGen,
  scoreSkipped,
  showdownFormat,
  type ShowdownFormat,
} from './scoring/format.ts';
import { decodeBoxes } from './share.ts';
import { spriteUrls } from './sprites.ts';

const TYPE_COLORS: Record<string, string> = {
  Normal: '#9fa19f', Fire: '#e62829', Water: '#2980ef', Electric: '#fac000',
  Grass: '#3fa129', Ice: '#3fd8ff', Fighting: '#ff8000', Poison: '#9141cb',
  Ground: '#915121', Flying: '#81b9ef', Psychic: '#ef4179', Bug: '#91a119',
  Rock: '#afa981', Ghost: '#704170', Dragon: '#5060e1', Dark: '#624d4e',
  Steel: '#60a1b8', Fairy: '#ef70ef',
};

function useDataset(gens: number[]) {
  const key = gens.join(',');
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setError(null);
    // The format picker changes the pool's generation. Drop the old dex first, or
    // Generate would stay enabled and build a box from data the challenge no longer names.
    setDataset(null);
    loadDataset(key.split(',').map(Number))
      .then((loaded) => {
        if (alive) setDataset(loaded);
      })
      .catch((cause: unknown) => {
        if (alive) setError(String(cause));
      });
    return () => {
      alive = false;
    };
  }, [key]);
  return { dataset, error };
}

function CopyButton({
  text,
  label,
  buttonLabel,
  onCopied,
  disabled = false,
}: {
  text: string;
  label: string;
  /** Button text, when "Copy <label>" reads badly. The toast still uses `label`. */
  buttonLabel?: string;
  onCopied: (msg: string) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="copy"
      disabled={disabled || text === ''}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          // Chat clients truncate long messages, and a cut link decodes to nothing.
          onCopied(text.length > 1900 ? `${label} copied — long link, some chats truncate it` : `${label} copied`);
        } catch {
          onCopied('Copy failed — select the text instead');
        }
      }}
    >
      {buttonLabel ?? `Copy ${label}`}
    </button>
  );
}

function Toggle({ label, hint, checked, disabled = false, onChange }: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  /** Locked to the value this ladder requires; the box can't ask otherwise. */
  disabled?: boolean;
}) {
  return (
    <label className="toggle" title={hint}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

function FormatPicker({ settings, onChange }: {
  settings: Settings;
  onChange: (format: ShowdownFormat) => void;
}) {
  // The format is the generation: a Showdown challenge names one dex, so one
  // generation is both what the box draws from and what the command says.
  return (
    <select
      className="format-select"
      value={showdownFormat(settings).id}
      onChange={(event) => {
        const next = SHOWDOWN_FORMATS.find((format) => format.id === event.target.value);
        if (next) onChange({ ...next });
      }}
    >
      {AVAILABLE_GENERATIONS.map((gen) => (
        <optgroup key={gen} label={`Gen ${gen}`}>
          {formatsForGen(gen).map((format) => (
            <option key={format.id} value={format.id}>
              {format.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function GimmickRow({ label, hint, range, advanced, locked, onChange }: {
  label: string;
  hint: string;
  range: GimmickRange;
  advanced: boolean;
  /** Set when the ladder fixes this setting: `banned` locks it off, `max` caps it. */
  locked?: { banned: boolean; max?: number };
  onChange: (range: GimmickRange) => void;
}) {
  const enabled = range.max > 0;
  return (
    <div className="gimmick-row">
      <Toggle
        label={label}
        hint={locked?.banned ? `${hint} — banned in this format` : hint}
        disabled={locked?.banned}
        checked={enabled}
        onChange={(on) =>
          onChange(on ? { min: Math.min(range.min, 1), max: Math.max(range.max, 1) } : { min: 0, max: 0 })
        }
      />
      {locked?.banned ? (
        <span className="range-hint">banned here</span>
      ) : advanced ? (
        <span className="range-inputs">
          <NumberField
            value={range.min}
            min={0}
            max={range.max}
            onChange={(min) => onChange({ ...range, min })}
          />
          <span className="range-sep">to</span>
          <NumberField
            value={range.max}
            min={0}
            max={locked?.max ?? 12}
            onChange={(max) => onChange({ max, min: Math.min(range.min, max) })}
          />
        </span>
      ) : (
        enabled && <span className="range-hint">{range.min > 0 ? `${range.min}–${range.max}` : `up to ${range.max}`}</span>
      )}
    </div>
  );
}

function FiltersMenu({ settings, update }: {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const format = showdownFormat(settings);
  const locks = format.locks;
  const hasLocks = locks.banned.length > 0 || Object.keys(locks.caps).length > 0 || locks.itemClause;
  // How far the filters have moved from their defaults, so the closed button says
  // something useful instead of always looking the same.
  const flags: Array<[boolean, boolean]> = [
    [settings.itemClause, true],
    [settings.uniqueAcrossBoxes, false],
    [settings.fullyEvolvedOnly, false],
    [settings.skipScore, false],
  ];
  const ranges: Array<[GimmickRange, GimmickRange]> = [
    [settings.legendary.restricted, LEGENDARY_DEFAULTS.restricted],
    [settings.legendary.subLegendary, LEGENDARY_DEFAULTS.subLegendary],
    [settings.legendary.ultraBeast, LEGENDARY_DEFAULTS.ultraBeast],
    [settings.legendary.mythical, LEGENDARY_DEFAULTS.mythical],
    [settings.gimmicks.mega, GIMMICK_DEFAULTS.mega],
    [settings.gimmicks.z, GIMMICK_DEFAULTS.z],
    [settings.gimmicks.gmax, GIMMICK_DEFAULTS.gmax],
    [settings.gimmicks.tera, GIMMICK_DEFAULTS.tera],
    [settings.gimmicks.total, GIMMICK_DEFAULTS.total],
  ];
  const changed =
    flags.filter(([value, initial]) => value !== initial).length +
    ranges.filter(([range, initial]) => range.min !== initial.min || range.max !== initial.max).length;

  return (
    <div className="group">
      <span className="group-label">Filters</span>
      <div className="dropdown">
        <button type="button" className="dropdown-button" onClick={() => setOpen((was) => !was)}>
          {changed === 0 ? 'Defaults' : `${changed} changed`} <span className="caret">▾</span>
        </button>
        {open && (
          <>
            <div className="dropdown-backdrop" onClick={() => setOpen(false)} />
            <div className="dropdown-menu filters">
              {hasLocks && <p className="dropdown-hint">{format.name} fixes the locked settings.</p>}
              {/* One switch for the whole panel: it reveals ranges on both the
                  legendary classes below it and the gimmicks further down, so it
                  belongs above both of them rather than tucked into one section. */}
              <div className="filters-head">
                <p className="filter-section">Box rules</p>
                <button
                  type="button"
                  className="advanced-toggle"
                  onClick={() => setAdvanced((was) => !was)}
                >
                  {advanced ? 'simple' : 'advanced'}
                </button>
              </div>
              <Toggle
                label="Unique items"
                hint="Never give two mons in a box the same item (lets the ruleset keep Item Clause)"
                checked={settings.itemClause}
                disabled={locks.itemClause}
                onChange={(itemClause) => update({ itemClause })}
              />
              <Toggle
                label="Unique species across boxes"
                checked={settings.uniqueAcrossBoxes}
                onChange={(uniqueAcrossBoxes) => update({ uniqueAcrossBoxes })}
              />
              <Toggle
                label="Fully evolved only"
                checked={settings.fullyEvolvedOnly}
                onChange={(fullyEvolvedOnly) => update({ fullyEvolvedOnly })}
              />
              <Toggle
                label="Ignore target score"
                hint="Build the best complete set a species can, instead of only sets inside the target's ±10% band"
                checked={settings.skipScore}
                onChange={(skipScore) => update({ skipScore })}
              />
              <p className="filter-section">Legendary classes</p>
              <GimmickRow
                label="Restricted legends"
                hint="Box legends: Mewtwo, Rayquaza, Zacian, Koraidon"
                range={settings.legendary.restricted}
                locked={{ banned: locks.banned.includes('restricted'), max: locks.caps.restricted }}
                advanced={advanced}
                onChange={(restricted) => update({ legendary: { ...settings.legendary, restricted } })}
              />
              <GimmickRow
                label="Sub-legendaries"
                hint="Lesser legends: the birds, the lake trio, Heatran, Landorus"
                range={settings.legendary.subLegendary}
                locked={{ banned: locks.banned.includes('subLegendary'), max: locks.caps.subLegendary }}
                advanced={advanced}
                onChange={(subLegendary) => update({ legendary: { ...settings.legendary, subLegendary } })}
              />
              <GimmickRow
                label="Ultra Beasts"
                hint="Nihilego, Buzzwole, Xurkitree and the rest"
                range={settings.legendary.ultraBeast}
                locked={{ banned: locks.banned.includes('ultraBeast'), max: locks.caps.ultraBeast }}
                advanced={advanced}
                onChange={(ultraBeast) => update({ legendary: { ...settings.legendary, ultraBeast } })}
              />
              <GimmickRow
                label="Mythicals"
                hint="Event-only mons: Mew, Jirachi, Arceus, Zarude"
                range={settings.legendary.mythical}
                locked={{ banned: locks.banned.includes('mythical'), max: locks.caps.mythical }}
                advanced={advanced}
                onChange={(mythical) => update({ legendary: { ...settings.legendary, mythical } })}
              />

              <p className="filter-section">Gimmicks</p>
              <GimmickRow
                label="Mega Evolution"
                hint="Drafted as the base species holding its Mega stone. Only one can Mega Evolve per battle."
                range={settings.gimmicks.mega}
                advanced={advanced}
                onChange={(mega) => update({ gimmicks: { ...settings.gimmicks, mega } })}
              />
              <GimmickRow
                label="Z-Moves"
                hint="A Z-Crystal, always paired with a damaging move of its type."
                range={settings.gimmicks.z}
                advanced={advanced}
                onChange={(z) => update({ gimmicks: { ...settings.gimmicks, z } })}
              />
              <GimmickRow
                label="Gigantamax"
                hint="Allow Gmax formes as picks. Every mon can Dynamax, so this is only the roster."
                range={settings.gimmicks.gmax}
                advanced={advanced}
                onChange={(gmax) => update({ gimmicks: { ...settings.gimmicks, gmax } })}
              />
              <GimmickRow
                label="Terastal"
                hint="Give a slot a Tera type, printed on the set and in the paste."
                range={settings.gimmicks.tera}
                advanced={advanced}
                onChange={(tera) => update({ gimmicks: { ...settings.gimmicks, tera } })}
              />
              {advanced && (
                <GimmickRow
                  label="Total gimmicks"
                  hint="How many gimmick-carrying slots a box has, across all four kinds."
                  range={settings.gimmicks.total}
                  advanced
                  onChange={(total) => update({ gimmicks: { ...settings.gimmicks, total } })}
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function NumberField({ value, min, max, onChange }: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return (
    <input
      type="number"
      className="number"
      min={min}
      max={max}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
        const parsed = Number(event.target.value);
        if (Number.isFinite(parsed) && parsed >= min && parsed <= max) onChange(Math.round(parsed));
      }}
      onBlur={() => setDraft(String(value))}
    />
  );
}

function MonCard({ mon, slot, onReroll, isSpecies }: {
  mon: DraftMon;
  slot: number;
  onReroll: (slot: number) => void;
  isSpecies: (name: string) => boolean;
}) {
  // Walk the candidate sprite names on error rather than showing a broken image:
  // a forme with no sprite of its own falls back to its base species.
  const sprites = spriteUrls(mon.species, mon.baseSpecies ?? mon.species, isSpecies);
  const [attempt, setAttempt] = useState(0);
  return (
    <article className="card">
      <header>
        <img
          src={sprites[Math.min(attempt, sprites.length - 1)]}
          alt=""
          loading="lazy"
          style={{ visibility: attempt >= sprites.length ? 'hidden' : undefined }}
          onError={() => setAttempt((current) => current + 1)}
        />
        <div className="who">
          <h3>{mon.species}</h3>
          <div className="badges">
            {mon.types.map((type) => (
              <span key={type} className="badge" style={{ background: TYPE_COLORS[type] ?? '#666' }}>{type}</span>
            ))}
          </div>
          {/* Always on its own line, so the item is never cut off to keep the
              cards the same height. */}
          <div className="item">
            <span className="held">{mon.item ? `@ ${mon.item}` : 'No item'}</span>
          </div>
          {mon.tera && <div className="tera-line">Tera type: {mon.tera}</div>}
        </div>
        <div className="score" title="Total score, target ±10%">{mon.score.toFixed(1)}</div>
      </header>

      <dl className="stats">
        <dt>Ability</dt><dd>{mon.ability}</dd>
        <dt>Nature</dt><dd>{mon.nature}</dd>
        <dt>EVs</dt>
        <dd>
          {mon.evs
            .map((ev, index) => (ev > 0 ? `${ev} ${['HP', 'Atk', 'Def', 'SpA', 'SpD', 'Spe'][index]}` : null))
            .filter(Boolean)
            .join(' / ')}
        </dd>
      </dl>

      <ul className="moves">
        {mon.moves.map((move, index) => (
          <li key={`${move}-${index}`}>{move}</li>
        ))}
      </ul>

      <footer>
        <span className="breakdown" title="speed / bulk / ability / item / moves">
          {mon.breakdown.speed.toFixed(1)} · {mon.breakdown.bulk.toFixed(1)} · {mon.breakdown.ability.toFixed(1)} ·{' '}
          {mon.breakdown.item.toFixed(1)} · {mon.breakdown.moves.toFixed(1)}
        </span>
        <button type="button" className="reroll" onClick={() => onReroll(slot)} title="Re-roll this slot in every box">
          re-roll
        </button>
      </footer>
    </article>
  );
}

/** Showdown has no way to receive a team through a URL: the teambuilder takes it
 *  from the clipboard. So a button can do everything except the paste — copy the
 *  text, open the right page, and leave one Ctrl+V to the player. */
const SHOWDOWN = 'https://play.pokemonshowdown.com';

function OpenInShowdown({ text, label, url, buttonLabel }: {
  text: string;
  label: string;
  url: string;
  buttonLabel: string;
}) {
  const [status, setStatus] = useState<string | null>(null);
  return (
    <button
      type="button"
      className="copy"
      title={status ?? 'Copy, then open Showdown'}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setStatus(`${label} copied`);
        } catch {
          setStatus('Copy failed');
        }
        window.open(url, '_blank', 'noopener');
      }}
    >
      {buttonLabel}
    </button>
  );
}

function BoxPanel({ box, settings, onCopied, onReroll, onImport, isSpecies }: {
  box: DraftBox;
  settings: Settings;
  onCopied: (msg: string) => void;
  onReroll: (slot: number) => void;
  onImport: () => void;
  isSpecies: (name: string) => boolean;
}) {
  // Hidden until asked for, and genuinely unmounted while hidden: a box you
  // generated for the other player shouldn't be readable in the page source.
  const [visible, setVisible] = useState(false);
  // The paste and the challenge must describe the same battle, including level.
  const format = showdownFormat(settings);

  return (
    <section className="box">
      <header>
        <h2>{box.label}</h2>
        {box.mons.some((mon) => mon.imported) && <span className="imported-badge">imported</span>}
        <span className="count">{box.mons.length} mon{box.mons.length === 1 ? '' : 's'}</span>
        <button type="button" className="showhide" onClick={() => setVisible((current) => !current)}>
          {visible ? 'Hide' : 'Show'}
        </button>
        <div className="actions">
          {/* Importing belongs to one box, not the page: a two-box draft needs
              each player's paste goes into its own box. */}
          <button type="button" className="ghost" onClick={onImport}>
            Import box
          </button>
          <CopyButton text={exportPaste(box, format.gen, format.level)} label="box" onCopied={onCopied} />
          <OpenInShowdown
            text={exportPaste(box, format.gen, format.level)}
            label="box"
            url={`${SHOWDOWN}/teambuilder`}
            buttonLabel="Open in Showdown"
          />
        </div>
      </header>

      {visible ? (
        <>
          <div className="grid">
            {box.mons.map((mon, index) => (
              <MonCard key={`${mon.species}-${index}`} mon={mon} slot={index} onReroll={onReroll} isSpecies={isSpecies} />
            ))}
          </div>

          {box.rejected.length > 0 && (
            <details className="rejected">
              <summary>
                {box.rejected.length} species{' '}
                {settings.skipScore ? 'could not build a usable set' : "couldn't reach the target"} and were
                skipped
              </summary>
              <p>{box.rejected.join(', ')}</p>
            </details>
          )}
        </>
      ) : (
        <p className="hidden-note">Contents hidden.</p>
      )}

      <div className="challenge">
        <code>{challengeCommand(settings)}</code>
        <CopyButton text={challengeCommand(settings)} label="challenge" onCopied={onCopied} />
        {/* A challenge is pasted into Showdown's chat; there is no link that opens
            the challenge window directly. */}
        <OpenInShowdown
          text={challengeCommand(settings)}
          label="challenge command"
          url={SHOWDOWN}
          buttonLabel="Challenge"
        />
      </div>
    </section>
  );
}

export default function App() {
  // Read once: the payload is what the link carried, and it stays in the URL only
  // until the visitor does something that produces a box of their own.
  const [initial] = useState(() => window.location.hash);
  const [settings, setSettings] = useState<Settings>(() => parseSettings(initial));
  const [shared] = useState<string | null>(() => payloadFromHash(initial));
  const { dataset, error } = useDataset(settings.gens);
  const [toast, setToast] = useState<string | null>(null);
  const [payload, setPayload] = useState<string | null>(shared);
  const [importTarget, setImportTarget] = useState<number | null>(null);
  const [importText, setImportText] = useState('');

  const update = (patch: Partial<Settings>) => setSettings((current) => ({ ...current, ...patch }));

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const [generated, setGenerated] = useState<{ settings: Settings; boxes: DraftBox[] } | null>(null);
  // Showdown's rules for the ladder on screen, loaded with it. Kept for re-rolls
  // so a replacement mon is drawn subject to the same bans as the box was.
  const [legal, setLegal] = useState<{ formatId: string; rules: FormatRules; filter: LegalityFilter } | null>(null);
  const [checking, setChecking] = useState(false);

  // A share link already contains the box, so show it straight away instead of
  // making the recipient press generate and wonder whether they got the same one.
  useEffect(() => {
    if (!dataset || !shared || generated) return;
    const boxes = decodeBoxes(shared, dataset, settings);
    if (boxes) setGenerated({ settings, boxes });
  }, [dataset, shared, generated, settings]);

  const regenerate = async () => {
    if (!dataset) return;
    // A shared box can't be generated again — it only exists in the link — so
    // replacing it is worth a question rather than a click you can't undo.
    if (payload && generated && !window.confirm('Generate a new random box? This replaces the shared box from the link.')) {
      return;
    }
    setPayload(null);
    setChecking(true);
    try {
      // Loaded on the first press, so a visitor who never generates doesn't pay
      // for the validator. The chunk is cached after that.
      const showdown = await import('./scoring/legal.ts');
      const format = showdownFormat(settings);
      const rules = showdown.formatRules(format.id);
      // The ladder has the last word on settings: a box can't ask for mythicals a
      // VGC ladder bans, or for a third restricted legend it doesn't allow.
      const fitted = showdown.clampSettings(settings, rules);
      // A ladder whose sets cannot reach the target generates with the band off;
      // the switch can turn it off for any ladder. Kept with the box so re-rolls
      // draw under the same rule.
      const boxSettings = { ...fitted, skipScore: scoreSkipped({ ...fitted, formatId: format.id }) };
      const filter = showdown.legalityFilter(rules, format.doubles);
      const { boxes: built, problems } = showdown.generateLegal(boxSettings, dataset, format.id, rules);
      // Showdown's own verdict on the exported paste. A slot it rejects is re-drawn
      // by generateLegal; anything still wrong is reported with its wording, never
      // trimmed out of the box and never silently patched.
      const boxes = built.map((box, index) => {
        if (box.failure || problems[index].length === 0) return box;
        return {
          ...box,
          mons: [],
          failure: {
            reason: `Showdown rejected this box for ${format.name}: ${problems[index].join('; ')}`,
            requested: fitted.size,
            built: box.mons.length,
          },
        };
      });
      setLegal({ formatId: format.id, rules, filter });
      if (serializeSettings(fitted) !== serializeSettings(settings)) setSettings(fitted);
      // Every press is a fresh roll: nothing about the box is derivable from the URL.
      setGenerated({ settings: boxSettings, boxes });
    } finally {
      setChecking(false);
    }
  };

  const dirty = generated !== null && serializeSettings(generated.settings) !== serializeSettings(settings);
  // A score-exempt ladder shows the target as off before anything is generated.
  const boxFormat = showdownFormat(settings);
  const scoreOff = scoreSkipped(settings);

  // A shared payload stays in the address bar while it is what's on screen, so the
  // link can be passed on. Once the visitor makes a box of their own, the payload is
  // dropped from the bar: the address must never claim to be a box it isn't.
  useEffect(() => {
    if (payload !== null) return;
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (!params.has('b')) return;
    params.delete('b');
    const hash = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash ? `#${hash}` : ''}`);
  }, [payload]);

  // A re-roll draws a brand new mon for that slot in every box. It is not replayed
  // from a seed, so two people holding the same link diverge the moment either of
  // them re-rolls — which is the point.
  const rerollSlot = (slot: number) => {
    if (!dataset || !generated) return;
    const format = showdownFormat(generated.settings);
    const filter = legal?.formatId === format.id ? legal.filter : undefined;
    let boxes = generated.boxes;
    for (let index = 0; index < boxes.length; index += 1) {
      boxes = reroll(generated.settings, dataset, boxes, index, slot, filter) ?? boxes;
    }
    setPayload(null);
    setGenerated({ ...generated, boxes });
  };

  // The import is the fallback for a box too big for a link: it reads the same
  // text the Copy box button writes, so a 60-mon draft can travel as a paste.
  // It fills the box it was opened from and leaves the other one alone, so the
  // two sides of a two-box draft can be pasted in separately.
  const runImport = () => {
    if (!dataset || !generated || importTarget === null) return;
    const { boxes, notes } = parsePaste(importText, dataset, generated.settings);
    const imported = boxes[0];
    if (!imported || imported.mons.length === 0) {
      setToast('Nothing imported — no sets could be read');
      return;
    }
    const target = importTarget;
    setPayload(null);
    setGenerated({
      ...generated,
      boxes: generated.boxes.map((box, index) =>
        index === target ? { ...box, mons: imported.mons, rejected: [] } : box,
      ),
    });
    setImportTarget(null);
    setImportText('');
    const count = imported.mons.length;
    setToast(
      notes.length > 0
        ? `Imported ${count} set${count === 1 ? '' : 's'} (${notes.length} note${notes.length === 1 ? '' : 's'})`
        : `Imported ${count} set${count === 1 ? '' : 's'} into ${generated.boxes[target].label}`,
    );
  };

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>Draft box</h1>
          <p className="sub">Scored movesets · every press is a fresh box · share links carry the box itself</p>
        </div>
        <div className="actions">
          <button
            type="button"
            className="primary"
            disabled={!dataset || checking}
            title={dirty ? 'Settings changed since this box was generated' : undefined}
            onClick={regenerate}
          >
            Generate
            {dirty && <span className="dot" aria-hidden="true" />}
          </button>
          {/* Shares the box on screen. The link carries the box itself, so the
              recipient sees exactly these Pokémon — and nothing they generate or
              re-roll from there can match it. */}
          <CopyButton
            text={generated && dataset ? shareUrl(generated.settings, generated.boxes, dataset) : ''}
            label="share link"
            buttonLabel="Share Link"
            onCopied={setToast}
            // A failed box has no contents to share, and half a draft is not a link.
            disabled={!generated || generated.boxes.some((box) => box.failure)}
          />
        </div>
      </header>

      <section className="settings">
        <div className="group">
          <span className="group-label">Boxes</span>
          <div className="segmented">
            <button type="button" className={settings.boxes === 1 ? 'on' : ''} onClick={() => update({ boxes: 1 })}>
              One shared box
            </button>
            <button type="button" className={settings.boxes === 2 ? 'on' : ''} onClick={() => update({ boxes: 2 })}>
              One box each
            </button>
          </div>
        </div>

        <div className="group">
          <span className="group-label">Pokémon per box</span>
          <NumberField value={settings.size} min={MIN_SIZE} max={MAX_SIZE} onChange={(size) => update({ size })} />
        </div>

        <div className="group">
          <span className="group-label">Format</span>
          <FormatPicker
            settings={settings}
            onChange={(format) =>
              update(
                clampToLocks(
                  { ...settings, formatId: format.id, gens: [format.gen], doubles: format.doubles },
                  format.locks,
                ),
              )
            }
          />
        </div>

        <div className="group">
          <span className="group-label">Target score {scoreOff ? 'off' : settings.target}</span>
          <input
            type="range"
            min={45}
            max={65}
            step={1}
            value={settings.target}
            disabled={scoreOff}
            onChange={(event) => update({ target: Number(event.target.value) })}
          />
        </div>

        {boxFormat.forceSkipScore && (
          <p className="range-hint">
            {boxFormat.name} can&apos;t reach the target score, so sets aren&apos;t filtered by it here.
          </p>
        )}

        <FiltersMenu settings={settings} update={update} />

        {settings.boxes === 2 && (
          <div className="group labels">
            <span className="group-label">Names</span>
            <input
              placeholder="Player 1"
              value={settings.labels[0]}
              onChange={(event) => update({ labels: [event.target.value, settings.labels[1]] })}
            />
            <input
              placeholder="Player 2"
              value={settings.labels[1]}
              onChange={(event) => update({ labels: [settings.labels[0], event.target.value] })}
            />
          </div>
        )}
      </section>

      {error && <p className="error">Could not load the dataset: {error}</p>}
      {!dataset && !error && <p className="loading">Loading Pokémon data…</p>}
      {checking && <p className="loading">Checking the box against {showdownFormat(settings).name}…</p>}

      {dataset && !generated && (
        <p className="empty">
          Click <strong>Generate</strong> to create a box. Set the shape above first — or, if someone sent you a
          link, press Generate to build the box it points at.
        </p>
      )}

      {/* Each box is rendered with the settings it was generated from, so the
          challenge string always matches what is on screen. A box that could not be
          completed shows why instead of a partial box. */}
      {generated?.boxes.map((box, index) =>
        box.failure ? (
          <section className="box" key={index}>
            <header>
              <h2>{box.label}</h2>
              <span className="count">
                {box.failure.built} of {box.failure.requested}
              </span>
            </header>
            <p className="error">
              Couldn&apos;t build this box: {box.failure.reason} Change the target score, the box size or
              the format, then generate again.
            </p>
          </section>
        ) : (
          <BoxPanel
            key={index}
            box={box}
            settings={generated.settings}
            onCopied={setToast}
            onReroll={rerollSlot}
            onImport={() => setImportTarget(index)}
            isSpecies={(name) => Boolean(dataset?.species[name])}
          />
        ),
      )}

      <footer className="note">
        <p>
          Every press of generate is a fresh roll — two people never get the same box by accident. Sharing
          sends the exact box itself, and from there you both diverge: generating and re-rolling are always
          random. Sets are generated by the original scoring rules; nature and EVs are still random too, so
          some spreads are odd (next thing to fix).
        </p>
      </footer>

      {importTarget !== null && generated && (
        <div className="modal" role="dialog" aria-label="Import a box">
          <div className="modal-body">
            <h2>Import into {generated.boxes[importTarget]?.label ?? 'this box'}</h2>
            <p className="hint">
              Paste Showdown text — the same text the Copy box button writes. It replaces the
              contents of this box and leaves the other one alone. Imported sets keep their species,
              item, ability, nature, EVs and moves, and are scored the same way as a generated set.
            </p>
            <textarea
              value={importText}
              onChange={(event) => setImportText(event.target.value)}
              placeholder={'Charizard @ Leftovers\nAbility: Blaze\nEVs: 252 SpA / 4 SpD / 252 Spe\nTimid Nature\n- Flamethrower\n- Roost'}
              spellCheck={false}
            />
            <div className="modal-actions">
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  setImportTarget(null);
                  setImportText('');
                }}
              >
                cancel
              </button>
              <button type="button" className="primary" disabled={!importText.trim()} onClick={runImport}>
                import
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
