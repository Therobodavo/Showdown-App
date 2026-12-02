import { useEffect, useMemo, useState } from 'react';
import dataUrl from './data/gen6.json?url';
import type { Dataset, DraftBox, DraftMon, Settings } from './data/types.ts';
import { MAX_SIZE, MIN_SIZE, parseSettings, serializeSettings, shareUrl } from './config.ts';
import { generate } from './scoring/engine.ts';
import { challengeCommand, exportPaste } from './scoring/format.ts';
import { randomSeed } from './rng.ts';

const TYPE_COLORS: Record<string, string> = {
  Normal: '#9fa19f', Fire: '#e62829', Water: '#2980ef', Electric: '#fac000',
  Grass: '#3fa129', Ice: '#3fd8ff', Fighting: '#ff8000', Poison: '#9141cb',
  Ground: '#915121', Flying: '#81b9ef', Psychic: '#ef4179', Bug: '#91a119',
  Rock: '#afa981', Ghost: '#704170', Dragon: '#5060e1', Dark: '#624d4e',
  Steel: '#60a1b8', Fairy: '#ef70ef',
};

const SPOILER_KEY = 'draftbox.spoilerFree';

/** Hidden by default: generating a box for someone else shouldn't spoil it. */
function readSpoilerFree(): boolean {
  try {
    return window.localStorage.getItem(SPOILER_KEY) !== '0';
  } catch {
    return true;
  }
}

function spriteUrl(species: string): string {
  const id = species.toLowerCase().replace(/[^a-z0-9]/g, '');
  return `https://play.pokemonshowdown.com/sprites/dex/${id}.png`;
}

function useDataset() {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(dataUrl)
      .then((response) => response.json())
      .then((json) => {
        if (alive) setDataset(json as Dataset);
      })
      .catch((cause: unknown) => {
        if (alive) setError(String(cause));
      });
    return () => {
      alive = false;
    };
  }, []);
  return { dataset, error };
}

function CopyButton({ text, label, onCopied }: { text: string; label: string; onCopied: (msg: string) => void }) {
  return (
    <button
      type="button"
      className="copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          onCopied(`${label} copied`);
        } catch {
          onCopied('Copy failed — select the text instead');
        }
      }}
    >
      Copy {label}
    </button>
  );
}

function Toggle({ label, hint, checked, onChange }: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="toggle" title={hint}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/** Generation is a few hundred ms of arithmetic; wait for the user to stop
 *  fiddling before running it. */
function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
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

function MonCard({ mon, slot, onReroll, hidden }: {
  mon: DraftMon;
  slot: number;
  onReroll: (slot: number) => void;
  hidden: boolean;
}) {
  const [peeked, setPeeked] = useState(false);
  useEffect(() => setPeeked(false), [hidden, mon.species]);
  const masked = hidden && !peeked;

  return (
    <article className={masked ? 'card masked' : 'card'}>
      <header>
        <img src={spriteUrl(mon.species)} alt="" loading="lazy" onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }} />
        <div className="who">
          <h3>{mon.species}</h3>
          <div className="badges">
            {mon.types.map((type) => (
              <span key={type} className="badge" style={{ background: TYPE_COLORS[type] ?? '#666' }}>{type}</span>
            ))}
            <span className="item">@ {mon.item}</span>
          </div>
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

      {masked && (
        <button type="button" className="peek" onClick={() => setPeeked(true)}>
          hidden — click to peek
        </button>
      )}
    </article>
  );
}

function BoxPanel({ box, settings, onCopied, onReroll, hidden }: {
  box: DraftBox;
  settings: Settings;
  onCopied: (msg: string) => void;
  onReroll: (slot: number) => void;
  hidden: boolean;
}) {
  return (
    <section className="box">
      <header>
        <h2>{box.label}</h2>
        <span className="count">{box.mons.length} mon{box.mons.length === 1 ? '' : 's'}</span>
        <div className="actions">
          <CopyButton text={exportPaste(box)} label="team" onCopied={onCopied} />
        </div>
      </header>

      <div className="grid">
        {box.mons.map((mon, index) => (
          <MonCard
            key={`${mon.species}-${index}`}
            mon={mon}
            slot={index}
            onReroll={onReroll}
            hidden={hidden}
          />
        ))}
      </div>

      {!hidden && box.rejected.length > 0 && (
        <details className="rejected">
          <summary>{box.rejected.length} species couldn&apos;t reach the target and were skipped</summary>
          <p>{box.rejected.join(', ')}</p>
        </details>
      )}

      <div className="challenge">
        <code>{challengeCommand(settings)}</code>
        <CopyButton text={challengeCommand(settings)} label="challenge" onCopied={onCopied} />
      </div>
    </section>
  );
}

export default function App() {
  const { dataset, error } = useDataset();
  const [settings, setSettings] = useState<Settings>(() => parseSettings(window.location.hash));
  const [toast, setToast] = useState<string | null>(null);
  const [spoilerFree, setSpoilerFree] = useState(readSpoilerFree);

  useEffect(() => {
    try {
      window.localStorage.setItem(SPOILER_KEY, spoilerFree ? '1' : '0');
    } catch {
      // Private browsing: the preference just won't persist.
    }
  }, [spoilerFree]);

  const update = (patch: Partial<Settings>) => setSettings((current) => ({ ...current, ...patch }));

  useEffect(() => {
    const hash = `#${serializeSettings(settings)}`;
    if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
  }, [settings]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const generationSettings = useDebounced(settings, 220);
  const boxes = useMemo(
    () => (dataset ? generate(generationSettings, dataset) : []),
    [dataset, generationSettings],
  );

  const reroll = (slot: number) => {
    setSettings((current) => {
      const salts = [...current.salts];
      while (salts.length <= slot) salts.push(0);
      salts[slot] += 1;
      return { ...current, salts };
    });
  };

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>Draft box</h1>
          <p className="sub">Gen 6 · scored movesets · the whole setup lives in the URL</p>
        </div>
        <div className="actions">
          <label className="seed">
            seed
            <input
              value={settings.seed}
              onChange={(event) => update({ seed: event.target.value })}
              spellCheck={false}
            />
          </label>
          <button type="button" className="ghost" onClick={() => update({ seed: randomSeed() })}>new seed</button>
          <button type="button" className="ghost" onClick={() => setSpoilerFree(!spoilerFree)}>
            {spoilerFree ? 'show contents' : 'hide contents'}
          </button>
          <CopyButton text={shareUrl(settings)} label="link" onCopied={setToast} />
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
          <div className="segmented">
            <button type="button" className={settings.doubles ? 'on' : ''} onClick={() => update({ doubles: true })}>
              Doubles
            </button>
            <button type="button" className={!settings.doubles ? 'on' : ''} onClick={() => update({ doubles: false })}>
              Singles
            </button>
          </div>
        </div>

        <div className="group">
          <span className="group-label">Target score {settings.target}</span>
          <input
            type="range"
            min={45}
            max={65}
            step={1}
            value={settings.target}
            onChange={(event) => update({ target: Number(event.target.value) })}
          />
        </div>

        <div className="group toggles">
          <Toggle
            label="Unique items"
            hint="Never give two mons in a box the same item (lets the ruleset keep Item Clause)"
            checked={settings.itemClause}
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
        </div>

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
      {!dataset && !error && <p className="loading">Loading Gen 6 data…</p>}

      {spoilerFree && boxes.length > 0 && (
        <p className="hint">
          Contents are hidden so you can generate a box without seeing it. Click a card to peek — the person who
          opens the link sees everything, since this is a local preference.
        </p>
      )}

      {boxes.map((box) => (
        <BoxPanel
          key={box.label}
          box={box}
          settings={settings}
          onCopied={setToast}
          onReroll={reroll}
          hidden={spoilerFree}
        />
      ))}

      <footer className="note">
        <p>
          Same link, same box — settings, seed and re-rolls are all in the URL. Sets are generated by the
          original scoring rules; nature and EVs are still random, so some spreads are odd (next thing to fix).
        </p>
      </footer>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
