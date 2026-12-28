import { PresetRatingStars } from '../../../presets/PresetRatingStars';
import type { SliderState } from '../../state';
import { PaperEarthPlot } from './PaperEarthPlot';
import {
  EarthCard,
  EarthDualSliderRenderer,
  EarthPresetOption,
  EarthPresetOptions,
} from './EarthControls';

type InsectsScope = 'insects1' | 'insects2';

type InsectsCardProps = {
  scope: InsectsScope;
  state: SliderState;
  title: string;
  accent: string;
  selectedPreset: string;
  presetOptions: EarthPresetOption[];
  expandedCards: Set<string>;
  onToggleCard?: (id: string) => void;
  onPresetLoad: (scope: InsectsScope, value: string) => void;
  onPresetSave: (scope: InsectsScope) => void;
  onPresetRate?: (scope: InsectsScope, option: EarthPresetOption, rating: number) => void;
  ds: EarthDualSliderRenderer;
  enabled?: boolean;
  onToggleEnabled?: () => void;
  engineName?: string;
};

export function InsectsCard({
  scope,
  state,
  title,
  accent,
  selectedPreset,
  presetOptions,
  expandedCards,
  onToggleCard,
  onPresetLoad,
  onPresetSave,
  onPresetRate,
  ds,
  enabled,
  onToggleEnabled,
  engineName,
}: InsectsCardProps) {
  const prefix = scope === 'insects1' ? 'insects' : 'insects2';
  const selectedOption = presetOptions.find(option => option.value === selectedPreset);

  return (
    <EarthCard
      cardId={scope}
      title={title}
      accent={accent}
      expandedCards={expandedCards}
      onToggleCard={onToggleCard}
      enabled={enabled}
      onToggleEnabled={onToggleEnabled}
      enableTitle={enabled ? `Disable ${title}` : `Enable ${title}`}
      subtitle={engineName}
    >
      <PaperEarthPlot kind="insects" density={Number(state[`${prefix}Density` as keyof SliderState])} intensity={Number(state[`${prefix}Level` as keyof SliderState])} tone={Number(state[`${prefix}Temperature` as keyof SliderState])} accent="#ae8743" active={Boolean(enabled)}/>
      <div className="earth-preset-bar">
        <select
          className="earth-select earth-preset-select"
          value={selectedPreset}
          onChange={(e) => onPresetLoad(scope, e.target.value)}
        >
          <EarthPresetOptions options={presetOptions} />
        </select>
        {selectedOption && onPresetRate && (
          <PresetRatingStars
            value={selectedOption.rating ?? 0}
            onChange={(rating) => onPresetRate(scope, selectedOption, rating)}
            color={accent}
            size="0.55rem"
          />
        )}
        <button
          type="button"
          className="earth-preset-save"
          onClick={() => onPresetSave(scope)}
          title={`Save the current ${title} engine state as an L1 preset`}
        >
          <svg width="1em" height="1em" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d="M2.5 2.5h8.25L13.5 5.25v8.25a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z" />
            <path d="M5 2.5v4h5.5v-4M4.5 14.5v-4h7v4" />
          </svg>
        </button>
      </div>

      {ds(`${prefix}Density` as keyof SliderState, 'Density', accentToFill(accent))}
      {ds(`${prefix}Temperature` as keyof SliderState, 'Temperature', accentToFill(accent))}
      {ds(`${prefix}Distance` as keyof SliderState, 'Distance', accentToFill(accent))}
      <details className="cp-earth-more"><summary>More sound controls</summary>
      {ds(`${prefix}Proximity` as keyof SliderState, 'Proximity', accentToFill(accent))}
      {ds(`${prefix}Antiphony` as keyof SliderState, 'Antiphony', accentToFill(accent))}
      {ds(`${prefix}ClickRate` as keyof SliderState, 'Click Rate', accentToFill(accent))}
      {ds(`${prefix}Motion` as keyof SliderState, 'Motion', accentToFill(accent))}</details>
    </EarthCard>
  );
}

function accentToFill(accent: string): string {
  if (accent === '#2ecc71') return 'rgba(46,204,113,0.5)';
  if (accent === '#27ae60') return 'rgba(39,174,96,0.5)';
  return accent;
}
