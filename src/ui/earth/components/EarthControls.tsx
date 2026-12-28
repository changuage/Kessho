import React from 'react';
import { useSliderHelp } from '../../SliderHelpOverlay';
import type { SliderState } from '../../state';
import { PaperEarthGlyph } from './PaperEarthPlot';

export type EarthDualSliderOptions = {
  format?: (v: number) => string;
  logarithmic?: boolean;
  max?: number;
};

export type EarthDualSliderRenderer = (
  key: keyof SliderState,
  label: string,
  fillColor: string,
  opts?: EarthDualSliderOptions,
) => React.ReactNode;

export type EarthPresetOption = {
  value: string;
  label: string;
  library: 'stock' | 'user' | 'cloud';
  stockIndex?: number;
  presetName?: string;
  rating?: number;
};

type EarthCardProps = {
  cardId: string;
  title: string;
  accent: string;
  expandedCards: Set<string>;
  onToggleCard?: (id: string) => void;
  enabled?: boolean;
  onToggleEnabled?: () => void;
  enableTitle?: string;
  subtitle?: string;
  children: React.ReactNode;
};

export function EarthCard({
  cardId,
  title,
  accent,
  expandedCards,
  onToggleCard,
  enabled,
  onToggleEnabled,
  enableTitle,
  subtitle,
  children,
}: EarthCardProps) {
  const expanded = expandedCards.has(cardId);
  const clickable = typeof onToggleCard === 'function';
  return (
    <div
      className={`earth-card${expanded ? ' expanded' : ''}`}
      style={{ '--sc': accent } as React.CSSProperties}
    >
      <div className="earth-card-header cp-earth-card-title">
        <PaperEarthGlyph className="cp-earth-card-glyph" family={cardId==='water'?'Water':cardId.startsWith('nature')?'Nature':'Insects'}/><h2 className="ec-name">{title}</h2>
        {onToggleEnabled?<button type="button" className="cp-earth-card-enable" onClick={onToggleEnabled} title={enableTitle} aria-label={enableTitle} aria-pressed={enabled}>{enabled?'On':'Off'}</button>:enabled!==undefined?<span className="cp-earth-card-enable">{enabled?'On':'Off'}</span>:null}
        {clickable&&<button type="button" className="ec-disclosure" aria-expanded={expanded} aria-label={`${expanded?'Collapse':'Expand'} ${title}`} onClick={()=>onToggleCard(cardId)}>{expanded?'⌄':'›'}</button>}
      </div>
      {subtitle&&<div className="cp-earth-sound-meta">{subtitle}</div>}
      {expanded && <div className="earth-card-body">{children}</div>}
    </div>
  );
}

export function EarthPresetOptions({ options }: { options: EarthPresetOption[] }) {
  const sorted = [...options].sort((left, right) => left.label.localeCompare(right.label));

  return (
    <>
      {sorted.map((option) => (
        <option key={`${option.library}:${option.value}`} value={option.value}>
          {option.label}
        </option>
      ))}
    </>
  );
}

type ParamSliderProps = {
  paramKey: keyof SliderState;
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  labelColor?: string;
};

export function ParamSlider({
  paramKey,
  label,
  value,
  min = 0,
  max = 1,
  step = 0.01,
  onChange,
  format,
  labelColor,
}: ParamSliderProps) {
  const { announceSlider } = useSliderHelp();
  const announceHelp = () => announceSlider(String(paramKey), { label });
  const pct = ((value - min) / (max - min)) * 100;

  return (
    <div className="param-row" onMouseEnter={announceHelp} onPointerDown={announceHelp}>
      <span
        className="param-label"
        style={labelColor ? { color: labelColor } : undefined}
      >
        {label}
      </span>
      <input
        className="param-slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          announceHelp();
          onChange(Number(e.target.value));
        }}
        onFocus={announceHelp}
        style={{
          background: `linear-gradient(to right, rgba(165,196,212,0.5) 0%, rgba(165,196,212,0.5) ${pct}%, rgba(255,255,255,0.15) ${pct}%, rgba(255,255,255,0.15) 100%)`,
        }}
      />
      <span className="param-value">
        {format ? format(value) : value.toFixed(2)}
      </span>
    </div>
  );
}
