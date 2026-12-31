import { CutIcon } from '../cutPaper/CutIcon';
import { PresetPicker } from '../../presets/PresetPicker';
import type { SliderState } from '../state';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  NATURE_SAMPLE_CATALOG,
  natureSampleDefinition,
  isNatureSampleId,
} from '../../audio/natureSampleCatalog';
import type { EarthPageProps } from './EarthPage';
import {
  families,
  groups,
  filters,
  percent,
  source,
  visibleNature,
  type Field,
  type Source,
  type Group,
} from './earthStudioModel';
import type { EarthDualSliderRenderer, EarthPresetOption } from './components/EarthControls';
import { EarthArt } from './EarthArt';
import { NatureSliceViz } from './components/NatureSliceViz';
import { useVisibleInterval } from '../hooks/useVisibleInterval';
import { PresetRatingStars } from '../../presets/PresetRatingStars';
import type { EarthTextureDebugState } from '../../audio/engineSharedTypes';

type Bank = {
  read:(value:string)=>Promise<SliderState>;
  value: string;
  options: EarthPresetOption[];
  save: () => void;
  rate: (option: EarthPresetOption, rating: number) => void;
};
type Props = Pick<
  EarthPageProps,
  | 'state'
  | 'onSelectChange'
  | 'onParamChange'
  | 'sliderProps'
  | 'isRunning'
  | 'textureDebugAvailable'
  | 'getEarthTextureDebugState'
> & {
  ds: EarthDualSliderRenderer;
  kit: ReactNode;
  water: Bank & { select: (v: string) => void; load: (v: string, slot: 'A' | 'B') => void };
  insects: [Bank & { load: (v: string) => void }, Bank & { load: (v: string) => void }];
};
const mixer = ['Level', 'Reverb', 'Delay A', 'Delay B', 'Granular'];
const pigments = ['ink', 'plum', 'blue', 'gold', 'rust'];
const number = (i: number) => String(i < 6 ? i + 1 : (i % 2) + 1).padStart(2, '0');
function Power({ on, name, toggle }: { on: boolean; name: string; toggle: () => void }) {
  return (
    <button
      type="button"
      className="power"
      role="switch"
      aria-checked={on}
      aria-label={name}
      title={(on ? 'Mute ' : 'Enable ') + name}
      onClick={toggle}
    >
      <i />
    </button>
  );
}
function Menu({
  value,
  label,
  change,
  children,
  compact,
}: {
  value: string;
  label: string;
  change: (v: string) => void;
  children: ReactNode;
  compact?: boolean;
}) {
  return (
    <span className={'menu ' + (compact ? 'compact' : '')} title={label}>
      <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
        {children}
      </select>
      <svg viewBox="0 0 12 7" width="10" height="6" aria-hidden="true">
        <path d="M1 1L6 5.5 11 1" stroke="currentColor" strokeWidth="1.7" fill="none" />
      </svg>
    </span>
  );
}
function EarthPicker({bank,label,current=bank.value,load}:{bank:Bank;label:string;current?:string;load:(value:string)=>void}) {
  return <PresetPicker current={current} tab={{label,scope:'earthKit',load,read:bank.read,
    items:bank.options.map(o=>({id:o.value,name:o.label,library:o.library}))}}/>;
}
function Save({ bank }: { bank: Bank }) {
  const item = bank.options.find((o) => o.value === bank.value);
  return (
    <div className="line saveEngine">
      {item && (
        <PresetRatingStars value={item.rating ?? 0} onChange={(r) => bank.rate(item, r)} color="var(--a)" />
      )}
      <button type="button" className="studio-save" aria-label="Save preset" title="Save preset" onClick={bank.save}>
        <svg width="17" height="17" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M2.5 2.5h8.25L13.5 5.25v8.25h-11Z M5 2.5v4h5.5v-4M4.5 13.5v-4h7v4" />
        </svg>
      </button>
    </div>
  );
}
function Activity({
  slot,
  label,
  get,
  isRunning,
}: {
  slot: 1 | 2;
  label: string;
  get: Props['getEarthTextureDebugState'];
  isRunning: boolean;
}) {
  const [open, setOpen] = useState(false);
  // The worklet labels the first two telemetry indices with their legacy names.
  const key = slot === 1 ? 'waves' : 'birds';
  const [snapshot, setSnapshot] = useState<EarthTextureDebugState[typeof key]>(null);
  useVisibleInterval(() => setSnapshot(get()[key]), 180, { enabled: open && isRunning });
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Slice activity</summary>
      {open && <NatureSliceViz label={label} accent="#648d79" snapshot={isRunning ? snapshot : null} />}
    </details>
  );
}
export function EarthStudio({
  state: s,
  ds,
  kit,
  water,
  insects,
  onSelectChange: select,
  onParamChange: change,
  sliderProps,
  getEarthTextureDebugState,
  textureDebugAvailable,
  isRunning,
}: Props) {
  const rows = groups.flat().map((i) => source(s, i));
  const [focus, setFocus] = useState(() => rows.findIndex((r) => s[r.enabled] && s[families[r.g].master]));
  const last = useRef(focus);
  const [mobile, setMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width:930px)').matches,
  );
  const panel = useRef<HTMLDialogElement>(null),
    left = useRef<HTMLElement>(null);
  const row = source(s, focus),
    family = families[row.g],
    shared = focus === -1;
  const artProps = { state: s, sliderProps, onParamChange: change };
  useEffect(() => {
    const q = window.matchMedia('(max-width:930px)'),
      onChange = () => setMobile(q.matches);
    q.addEventListener('change', onChange);
    return () => q.removeEventListener('change', onChange);
  }, []);
  // Clamp both visible slots after preset recall as well as manual reassignment.
  useEffect(() => {
    for (const k of visibleNature) {
      const max = natureSampleDefinition(s[k.sampleIdKey], k.slot).durationSeconds;
      if (s[k.sliceDurationKey] > max) select(k.sliceDurationKey, max);
    }
  }, [s.nature1SampleId, s.nature2SampleId, s.nature1SliceDuration, s.nature2SliceDuration, select]);
  function pick(i: number) {
    if (i >= 0) last.current = i;
    setFocus(i);
    if (mobile && panel.current) {
      if (!panel.current.open) panel.current.showModal();
      panel.current.scrollTop = 0;
    }
    if (left.current) left.current.scrollTop = 0;
  }
  function toggleMaster(g: Group) {
    const f = families[g];
    if (
      !s[f.master] &&
      !groups[g].some((i) => s[rows[i]!.enabled]) &&
      !(g === 1 && (s.nature3Enabled || s.nature4Enabled))
    ) {
      toggle(rows[groups[g][0]]!);
      return;
    }
    select(f.master, !s[f.master]);
  }
  function toggle(r: Source) {
    const f = families[r.g];
    const turnOn = !s[r.enabled];
    select(r.enabled, turnOn);
    if (turnOn) {
      if (!s[f.master]) select(f.master, true);
      if (s[r.level] <= 0.0001) change(r.level, 0.5);
      if (s[f.mix[0]] <= 0.0001) change(f.mix[0], 0.65);
    }
  }
  function assignment(i: number, compact = false) {
    const r = rows[i]!;
    if (r.slot) {
      const slot = r.slot;
      return (
        <Menu
          compact={compact}
          label={'Nature ' + number(i) + ' sample'}
          value={r.sample.id}
          change={(id) => {
            if (!isNatureSampleId(id)) return;
            select(slot.sampleIdKey, id);
            const max = natureSampleDefinition(id, slot.slot).durationSeconds;
            if (s[slot.sliceDurationKey] > max) select(slot.sliceDurationKey, max);
            const sp = sliderProps(slot.sliceDurationKey);
            if (sp.dualRange && sp.dualRange.max > max)
              sp.onDualRangeChange?.(slot.sliceDurationKey, Math.min(sp.dualRange.min, max), max);
          }}
        >
          {NATURE_SAMPLE_CATALOG.map((a) => (
            <option key={a.id} value={a.id}>
              {a.displayName}
            </option>
          ))}
        </Menu>
      );
    }
    const bank = insects[i === 8 ? 0 : 1];
    return (
      <EarthPicker bank={bank} label={'Insects '+number(i)} load={bank.load}/>
    );
  }
  const render = (m: Field, kind = 'full') => (
    <div key={m.key} className={'param ' + kind}>
      {ds(m.key, m.label, 'var(--a)', m)}
    </div>
  );
  const controls = (list: Field[]) => list.map((m) => render(m));
  function header(g: Group) {
    const f = families[g],
      ids = groups[g];
    return (
      <div className="familyHead">
        <div className="familyTitle"><CutIcon id={f.name.toLowerCase()} size={20}/>
          <Power name={f.name + ' family'} on={s[f.master]} toggle={() => toggleMaster(g)} />
          {g === 0 ? (
            <button type="button" className={'waterName ' + (shared ? 'sel' : '')} onClick={() => pick(-1)}>
              Water
            </button>
          ) : (
            <h2>{f.name}</h2>
          )}
        </div>
        <EarthArt {...artProps} mini i={ids[0]} />
        {g === 0 ? (
          <button type="button" className="presetsLink" aria-pressed={shared} onClick={() => pick(-1)}>
            Presets &amp; morph ↗
          </button>
        ) : (
          <span className="count">
            {s[f.master]
              ? ids.filter((i) => s[rows[i]!.enabled]).length +
                ' / ' +
                ids.length +
                (g === 1 ? ' slots' : ' voices')
              : 'Muted'}
          </span>
        )}
      </div>
    );
  }
  function sourceRow(i: number) {
    const r = rows[i]!,
      live = s[r.enabled] && s[families[r.g].master];
    const primary = r.fields[i === 5 || r.g === 1 ? 1 : 0]!;
    const title = (i < 6 ? '' : families[r.g].name + ' ' + number(i) + ' ') + r.name;
    return (
      <div
        className={'source ' + (live ? '' : 'off ') + (i === focus ? 'current' : '')}
        role="group"
        aria-label={title}
        key={i}
      >
        <div className="identity">
          <Power on={s[r.enabled]} name={title} toggle={() => toggle(r)} />
          <button
            type="button"
            className="sourceName"
            title={'Edit ' + title}
            aria-label={'Edit ' + title}
            aria-pressed={focus === i}
            onClick={() => pick(i)}
          >
            {i >= 6 && <b>{number(i)}</b>}
            <span>{r.name}</span>
          </button>
          {i >= 6 && assignment(i, true)}
        </div>
        {live && (
          <>
            {render({ key: r.level, label: 'Level', format: percent }, 'mini')}
            {render({ ...primary, label: r.g === 1 ? 'Density' : i === 3 ? 'Wind' : primary.label }, 'mini')}
          </>
        )}
      </div>
    );
  }
  const enabled = s[row.enabled];
  const editor = (
    <div key={focus} className="editor" style={{ '--a': family.color } as CSSProperties}>
      <div className="line crumb">
        <span>
          {family.name} /{' '}
          {shared ? 'Family' : (focus < 6 ? 'Layer ' : focus < 8 ? 'Sample ' : 'Voice ') + number(focus)}
        </span>
        <button type="button" className="done" onClick={() => panel.current?.close()}>
          Done ✓
        </button>
      </div>
      <div className="line leftTitle">
        <h1>{row.name}</h1>
        <div className="badge">
          <Power
            name={row.name + ' editor'}
            on={enabled}
            toggle={() => (shared ? toggleMaster(0) : toggle(row))}
          />
          {enabled ? 'On' : 'Off'}
        </div>
      </div>
      {!s[family.master] && !shared && (
        <button type="button" className="mutebtn" onClick={() => toggleMaster(row.g)}>
          Unmute {family.name}
        </button>
      )}
      {focus >= 6 && (
        <div className="line choice">
          <span>{row.slot ? 'Sample' : 'Preset'}</span>
          {assignment(focus)}
        </div>
      )}
      {shared && (
        <section className="waterPresets" aria-label="Water presets and morph">
          <div className="presetPair">
            {(['A', 'B'] as const).map((slot) => (
              <div key={slot}>
                <span>Preset {slot}</span>
                <EarthPicker bank={water} label={'Water preset '+slot}
                  current={String(s[slot==='A'?'waterMorphA':'waterMorphB'])} load={v=>water.load(v,slot)}/>
              </div>
            ))}
          </div>
          {render({ key: 'waterMorph', label: 'Morph', format: percent }, 'blend')}
        </section>
      )}
      <EarthArt {...artProps} i={focus} />
      {!shared && render({ key: row.level, label: 'Level', format: percent })}
      {row.slot ? (
        <>
          {controls(row.fields.slice(0, 2))}
          <div className="line choice">
            <span>Filter</span>
            <Menu
              label="Filter type"
              value={s[row.slot.filterTypeKey]}
              change={(x) => {
                const type = filters.find((t) => t === x);
                if (type && row.slot) select(row.slot.filterTypeKey, type);
              }}
            >
              {filters.map((t) => (
                <option key={t} value={t}>
                  {t[0]!.toUpperCase() + t.slice(1)}
                </option>
              ))}
            </Menu>
          </div>
          {controls(row.fields.slice(2))}
          {textureDebugAvailable && (
            <Activity
              slot={focus === 6 ? 1 : 2}
              label={row.name}
              get={getEarthTextureDebugState}
              isRunning={isRunning}
            />
          )}
        </>
      ) : row.g === 2 ? (
        <>
          {controls(row.fields)}
          <Save bank={insects[focus === 8 ? 0 : 1]} />
        </>
      ) : (
        <>
          {controls(row.fields.slice(0, shared ? 2 : focus === 5 ? 4 : 3))}
          {(shared || row.fields.length > 3) && (
            <details>
              <summary>
                {shared ? 'Density return' : focus === 5 ? 'Foam, proximity & tone' : 'More controls'}
              </summary>
              {controls(row.fields.slice(shared ? 2 : focus === 5 ? 4 : 3))}
            </details>
          )}
          {shared && (
            <details>
              <summary>Water preset library</summary>
              <div className="line library">
                <EarthPicker bank={water} label="Water" load={water.select}/>
                {(['A', 'B'] as const).map((slot) => (
                  <button
                    type="button"
                    key={slot}
                    title={'Load into ' + slot}
                    onClick={() => water.load(water.value, slot)}
                  >
                    {slot}
                  </button>
                ))}
              </div>
              <Save bank={water} />
            </details>
          )}
        </>
      )}
      {shared && last.current >= 0 && (
        <div className="linkbar">
          <button type="button" onClick={() => pick(last.current)}>
            ← Back to {rows[last.current]?.name}
          </button>
        </div>
      )}
    </div>
  );
  return (
    <div className={'earth-studio' + (isRunning ? ' moving' : '')}>
      <div className="work">
        {mobile ? (
          <dialog ref={panel} className="phone" aria-label="Edit Earth sound">
            {editor}
          </dialog>
        ) : (
          <aside ref={left}>{editor}</aside>
        )}
        <div className="board">
          {families.map((f, j) => {
            const g = j as Group;
            return (
              <section
                className={'family g' + g + (s[f.master] ? '' : ' muted')}
                aria-label={f.name}
                key={f.name}
                style={{ '--a': f.color } as CSSProperties}
              >
                {header(g)}
                <div className="sourceList">{groups[g].map(sourceRow)}</div>
              </section>
            );
          })}
          <section className="matrix" aria-label="Earth level and sends">
            <div className="line">
              <h2>Level &amp; sends</h2>
              <span className="sub">Shared by family</span>
            </div>
            <div className="mix head">
              <span>Source</span>
              {mixer.map((m, j) => (
                <span key={m} style={{ '--d': 'var(--' + pigments[j] + ')' } as CSSProperties}>
                  <i />
                  {m}
                </span>
              ))}
            </div>
            {families.map((f, j) => (
              <div
                key={f.name}
                className={'mix ' + (s[f.master] ? '' : 'muted')}
                style={{ '--a': f.color } as CSSProperties}
                role="group"
                aria-label={f.name + ' sends'}
              >
                <div className="bus">
                  <Power on={s[f.master]} name={f.name + ' bus'} toggle={() => toggleMaster(j as Group)} />
                  {f.name}
                </div>
                {f.mix.map((key, c) => (
                  <div
                    key={key}
                    className="dest"
                    style={{ '--d': 'var(--' + pigments[c] + ')' } as CSSProperties}
                  >
                    {render({ key, label: mixer[c]!, format: percent }, 'mixRail')}
                  </div>
                ))}
              </div>
            ))}
          </section>
          <div className="kitbar">
            <strong>Earth kit</strong>
            {kit}
          </div>
        </div>
      </div>
    </div>
  );
}
