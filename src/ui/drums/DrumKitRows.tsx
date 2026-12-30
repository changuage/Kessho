import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { DRUM_VOICES, DRUM_VOICE_ORDER } from '../../audio/drumVoiceConfig';
import type { UseEuclideanSequencerResult } from '../sequencer/useEuclideanSequencer';
import { SequencerOverview, type SequencerOverviewRow } from '../sequencer/SequencerOverview';
import { SequencerVariationRail, type SequencerVariationId } from '../sequencer/SequencerVariationRail';
import { SequencerSlider } from '../sequencer/SequencerSlider';
import { KIT_VARIATIONS, editPrintedHit, kitAt, kitStep, kitTriggers, selectKitVariation, setKitStep, type DrumKit, type DrumKits } from './drumKits';
import './DrumKitRows.css';

type Model = UseEuclideanSequencerResult['activeSeq'];
export type EditKit = (index: number, edit: (kit: DrumKit) => DrumKit) => void;

function targetMask(model: Model) {
  return DRUM_VOICE_ORDER.reduce((bits, voice, i) => model.sources[voice] ? bits | (1 << i) : bits, 0) || 2;
}

export function recordKitVoice(kit: DrumKit, model: Model, step: number, voice: number) {
  const sounding = kitStep(kit, step, !!model.trigger.pattern[step], targetMask(model));
  return setKitStep(kit, step, sounding | (1 << voice));
}

export function DrumKitRows({ kit, model, playhead, edit, onSelectVariation }: {
  kit: DrumKit; model: Model; playhead: number; edit: EditKit; onSelectVariation?: (id: SequencerVariationId) => void;
}) {
  const targets = targetMask(model);
  const print = kit.prints?.[kit.selected];
  const pattern = kitTriggers(kit, model.trigger.pattern);
  const alternate = !print && !!(targets & (targets - 1));
  const [detail, setDetail] = useState<{ step: number; role: number }>();
  const row = kit.variations[kit.selected] ?? {};
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const rows = grid.current?.children;
    if (!rows || playhead < 0) return;
    const active: Element[] = [];
    for (const voice of rows) {
      const button = voice.children[playhead + 1];
      if (!button) continue;
      button.setAttribute('aria-current', 'step');
      active.push(button);
    }
    return () => { for (const button of active) button.removeAttribute('aria-current'); };
  }, [playhead, kit, pattern.length]);
  const pinned = Object.keys(row).length;
  return <section className="drum-kit-rows" aria-label={model.name + ' voice steps'}>
    <SequencerVariationRail selectedVariation={kit.selected} maxSteps={64}
      variations={KIT_VARIATIONS.map(id => ({
        id, steps: kit.variations[id] ? kit.prints?.[id]?.cells.length ?? model.trigger.pattern.length : 0,
        hitCount: kit.variations[id] ? (kit.prints?.[id]?.cells ?? model.trigger.pattern).filter((trigger, step) =>
          kit.variations[id]?.[step] ?? (Array.isArray(trigger) ? trigger.length > 0 : trigger)).length : 0,
      }))}
      onSelectVariation={id => onSelectVariation ? onSelectVariation(id) : edit(model.id, prev => selectKitVariation(prev, id))} />
    <div className="drum-kit-setup">
      <strong>Voices</strong>
      {print && <span>{print.rate === 12 ? '1/8T' : '1/' + print.rate} · {print.cells.length} steps</span>}
      {alternate && <span>○ Alternate</span>}
      {print && <button type="button" className="sov-btn" aria-pressed={!!detail} onClick={() => {
        const first = print.cells.findIndex(cell => cell.length > 0);
        setDetail(detail || first < 0 ? undefined : { step: first, role: 0 });
      }}>{detail ? 'Done' : 'Edit hits'}</button>}
      {pinned > 0 && <button className="sov-btn" type="button" onClick={() => edit(model.id,
        prev => ({ ...prev, variations: { ...prev.variations, [prev.selected]: {} } }))}>Reset voice edits</button>}
    </div>
    <div ref={grid} className="drum-kit-steps" style={{ '--steps': pattern.length } as CSSProperties}>
      <VoiceGrid kit={kit} pattern={pattern} targets={targets} id={model.id} edit={edit} detail={!!detail} setDetail={setDetail} />
    </div>
    {print && detail && <PrintedHitEditor {...detail} kit={kit} id={model.id} edit={edit} />}
  </section>;
}

// Only the playhead moves at clock speed. The seven rows can contain
// 448 controls, so keep the grid mounted between edits.
const VoiceGrid = memo(function VoiceGrid({ kit, pattern, targets, id, edit, detail, setDetail }: {
  kit: DrumKit; pattern: readonly boolean[]; targets: number; id: number; edit: EditKit;
  detail: boolean; setDetail: (value: { step: number; role: number }) => void;
}) {
  const print = kit.prints?.[kit.selected];
  const alternate = !print && !!(targets & (targets - 1));
  const row = kit.variations[kit.selected] ?? {};
  return <>
      {DRUM_VOICE_ORDER.map((voice, index) => {
        const label = DRUM_VOICES[voice].label;
        const bit = 1 << index;
        return <div key={voice} className="drum-kit-voice" role="group" aria-label={label + ' steps'}>
          <span>{label}</span>
          {pattern.map((trigger, step) => {
            const on = (kitStep(kit, step, trigger, targets) & bit) !== 0;
            const hit = print?.cells[step]?.find(value => value.voices & bit);
            const summary = hit?.every && !hit.probability ? hit.every + ':' + hit.every
              : hit && hit.probability < 1 ? Math.round(hit.probability * 100) + '%' : hit?.ratchet === 2 ? 'Ⅱ' : '●';
            const mixed = row[step] == null && alternate && on;
            return <button type="button" key={step} aria-label={label + ' step ' + (step + 1)}
              aria-pressed={mixed ? 'mixed' : on}
              title={hit ? 'Velocity ' + Math.round(hit.velocity * 100) + '% · Nudge ' + Math.round(hit.nudge * 100) + '%'
                : mixed ? 'Alternates with other targets' : 'Shift-click to restore this step'}
              style={on && hit ? { opacity: .35 + .65 * hit.velocity * Math.max(hit.probability, hit.fillProbability) } : undefined}
              onClick={event => {
                const reset = event.shiftKey;
                if (hit && detail && !reset) {
                  setDetail({ step, role: print!.cells[step]!.indexOf(hit) });
                  return;
                }
                edit(id, prev => setKitStep(prev, step, reset ? null : kitStep(prev, step, trigger, targets) ^ bit));
              }}>{mixed ? '○' : on ? summary : ''}</button>;
          })}
        </div>;
      })}
  </>;
}, (a, b) => a.kit === b.kit && a.id === b.id && a.edit === b.edit && a.detail === b.detail &&
  a.targets === b.targets && a.pattern.length === b.pattern.length && a.pattern.every((hit, i) => hit === b.pattern[i]));

function PrintedHitEditor({ kit, step, role, edit, id }: {
  kit: DrumKit; step: number; role: number; edit: EditKit; id: number;
}) {
  const hit = kit.prints?.[kit.selected]?.cells[step]?.[role];
  if (!hit) return null;
  const set = (patch: Partial<typeof hit>) => edit(id, prev => editPrintedHit(prev, step, role, patch));
  const label = DRUM_VOICE_ORDER.filter((_, n) => hit.voices & (1 << n)).map(v => DRUM_VOICES[v].label).join(' + ');
  return <section className="drum-print-editor" aria-label="Printed hit">
    <div className="drum-kit-setup">
      <strong>{label} · Step {step + 1}</strong>
      <label>Ratchet <select value={hit.ratchet} onChange={event => set({ ratchet: +event.target.value })}>
        <option value="1">1</option><option value="2">2</option>
      </select></label>
      <label>Condition <select value={hit.every} onChange={event => set({ every: +event.target.value })}>
        <option value="0">Always</option>{[2, 4, 8].map(n => <option key={n} value={n}>{n}:{n}</option>)}
      </select></label>
    </div>
    <SequencerSlider label="Expression" min={0} max={1} step={.01} value={hit.velocity} onChange={velocity => set({ velocity })} />
    <SequencerSlider label="Nudge" min={-.5} max={.775} step={.005} value={hit.nudge} onChange={nudge => set({ nudge })} />
    <SequencerSlider label="Probability" min={0} max={1} step={.01} value={hit.probability} onChange={probability => set({ probability })} />
    {hit.every > 0 && <SequencerSlider label="Fill probability" min={0} max={1} step={.01} value={hit.fillProbability}
      onChange={fillProbability => set({ fillProbability })} />}
  </section>;
}

export function DrumKitOverview({ seq, kits, edit, toggleEnabled, record, chainLane, notice }: {
  notice: (index: number) => ReactNode;
  seq: UseEuclideanSequencerResult; kits: DrumKits; edit: EditKit;
  toggleEnabled: (index: number) => void; record: () => void; chainLane: number | null;
}) {
  const open = (index: number) => { seq.setActiveTab(index); seq.setViewMode('part'); };
  const solo = seq.sequencerModels.some(model => model.solo);
  const rows: SequencerOverviewRow[] = seq.sequencerModels.map((model, index) => {
    const kit = kitAt(kits, index);
    const targets = targetMask(model);
    const groove = kit.mode === 'groove' ? kit.groove : undefined;
    const triggers = kitTriggers(kit, model.trigger.pattern);
    const pattern = triggers.map((hit, step) => !!kitStep(kit, step, hit, targets));
    const voices = groove ? groove.roles.reduce((bits, r) => bits | r.voices, 0) : triggers.reduce((mask, hit, step) => mask | kitStep(kit, step, hit, targets), 0);
    const labels = DRUM_VOICE_ORDER.filter((_, i) => voices & (1 << i)).map(voice => DRUM_VOICES[voice].label);
    return {
      index, partId: index + 1, name: model.name, color: model.color, enabled: !!seq.getParam(index, 'Enabled'),
      dimmed: solo && !model.solo || chainLane != null && chainLane !== index, solo: model.solo,
      type: 'euclid', randomMode: 'notes', sound: '', extraRoutes: 0,
      generator: !!groove,
      kitSetup: <div className="drum-kit-setup"><strong>{groove ? 'Groove' : 'Steps'}</strong>
        <span>{groove ? groove.rate === 12 ? '1/8T' : '1/' + groove.rate : model.clockDiv}</span><span>{labels.join(', ') || 'Rest'}</span></div>,
      variation: groove ? null : { value: kit.selected, options: KIT_VARIATIONS, chained: false },
      steps: groove ? null : { pattern, probability: kit.prints?.[kit.selected] ? undefined : model.trigger.probability,
        playhead: seq.playheads[index] ?? -1 },
      macro: groove ? <SequencerSlider label="Master density" value={groove.density} min={0} max={2} step={.01}
        onChange={density => edit(index, prev => ({ ...prev, groove: { ...groove, density } }))} /> : null,
      printStrip: notice(index),
    };
  });
  return <SequencerOverview rows={rows} showActivity={false} soundOptions={[]} printDisabled={false}
    onOpen={open} onToggleEnabled={toggleEnabled} onToggleSolo={index => seq.toggleSolo(index)}
    onSound={() => {}} onType={() => {}} onRandomMode={() => {}}
    onVariation={(index, id) => edit(index, prev => selectKitVariation(prev, id as SequencerVariationId))}
    onPrint={index => {
      open(index);
      if (kitAt(kits, index).mode !== 'groove') record();
      else requestAnimationFrame(() => document.querySelector<HTMLSelectElement>('.groove select[aria-label="Print mode"]')?.focus());
    }}
    onSetProbability={seq.setStepProbability}
    onStep={(index, step) => {
      const model = seq.sequencerModels[index]!;
      const targets = targetMask(model);
      edit(index, kit => setKitStep(kit, step, kitStep(kit, step, !!model.trigger.pattern[step], targets) ? 0 : targets));
    }} />;
}
