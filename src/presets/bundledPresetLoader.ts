import { migrateLegacyWavesPreset } from '../audio/natureSlots';
import { SYNTH_EUCLIDEAN_LANE_COUNT } from '../audio/sequencerLaneCounts';
import type { ClockDivision } from '../audio/drumSeqTypes';
import {
  type SerializedStepOverrides,
  type SerializedSubLaneState,
  type SliderMode,
  type SliderState,
} from '../ui/state';
import { getVersionData } from './codec';
import { decodeCurrentPresetEntry } from './currentPresetSchema';
import { extractPresetVersionMetadata } from './presetUtils';
import { enforceProductCorePresetBoundaryState } from './productCorePresetBoundary';
import type { RoutingMuteGroupsState } from '../ui/routing/routingMuteGroups';
import type {
  EvolveConfig,
  PitchSettings,
} from '../ui/sequencer/useEuclideanSequencer';
import type { SavedPresetSource } from './savedPresetSource';
import type { PresetPoolMetadata, PresetVersionMetadata } from './types';
import {
  normalizeSynthSequenceVariationBanks,
  type SynthSequenceVariationBanks,
} from '../ui/sequencer/synthSequenceVariations';
import { sanitizePresetParameterBehaviorMetadata } from './versionMetadataHelpers';
import { canonicalizeStoredPresetEntry } from './storedPresetCompatibility';
import { completeCanonicalPresetState } from './presetStateCompatibility';
import { migrateSynthRandomPresetRecord } from './synthRandomMigration';
import type { DualSliderConfig } from '../ui/sliderSystem/dualConfigReducer';

const BUNDLED_PRESET_FALLBACK_FILES = [
  'Ethereal_Ambient.json',
  'Dark_Textures.json',
  'Bright_Bells.json',
  'StringWaves.json',
  'ZoneOut1.json',
  'Gamelantest.json',
];

export interface BundledSavedPreset {
  studioVersionId?: string; // Exact immutable private V3 scene revision
  studioEditToken?:string;
  id?: string;
  name: string;
  timestamp: string;
  state: SliderState;
  source?: SavedPresetSource;
  deferred?: boolean;
  tags?: string[];
  familyId?: string;
  familyName?: string;
  variantId?: string;
  variantName?: string;
  variantRank?: number;
  versionCount?: number;
  currentVersion?: number;
  routingMuteGroups?: RoutingMuteGroupsState;
  dualRanges?: Record<string, { min: number; max: number }>;
  sliderModes?: Record<string, SliderMode>;
  dualSliderConfigs?: Partial<Record<string, DualSliderConfig>>;
  drumEvolveConfigs?: EvolveConfig[];
  synthEvolveConfigs?: EvolveConfig[];
  drumStepOverrides?: SerializedStepOverrides;
  synthStepOverrides?: SerializedStepOverrides;
  drumClockDivs?: ClockDivision[];
  synthClockDivs?: ClockDivision[];
  drumSwings?: number[];
  synthSwings?: number[];
  drumLinked?: boolean[];
  synthLinked?: boolean[];
  drumSubLaneStates?: Record<string, SerializedSubLaneState>[];
  synthSubLaneStates?: Record<string, SerializedSubLaneState>[];
  drumPitchSettings?: PitchSettings[];
  synthPitchSettings?: PitchSettings[];
  synthSequenceVariationBanks?: SynthSequenceVariationBanks;
  presetPool?: PresetPoolMetadata;
}

// In-memory edits can leave sparse config maps. Both file formats pass
// through sanitizePresetParameterBehaviorMetadata before crossing this boundary.
interface DecodedBundle extends BundledSavedPreset {
  dualSliderConfigs?: PresetVersionMetadata['dualSliderConfigs'];
}

function bundledPresetFromFileData(
  data: Record<string, unknown>,
  fallbackName: string,
  source: SavedPresetSource,
): DecodedBundle {
  // The direct-file Point Clouds generator emits the already materialized
  // SavedPreset shape. Keep that shape as the canonical local asset so the
  // regular browser build can use the exact same snapshot without contacting
  // Supabase or rebuilding a V2 graph from an export envelope.
  if (
    typeof data.name === 'string'
    && typeof data.timestamp === 'string'
    && data.state
    && typeof data.state === 'object'
    && !Array.isArray(data.state)
    && !data.type
    && !data.versions
  ) {
    const migratedData = migrateSynthRandomPresetRecord(data);
    migrateLegacyWavesPreset({ ...migratedData, state: migratedData.state as Record<string, unknown> });
    const metadata = { ...migratedData } as Record<string, unknown>;
    delete metadata.state;
    delete metadata.timestamp;
    const directState = enforceProductCorePresetBoundaryState(completeCanonicalPresetState(migratedData.state as SliderState));
    const directStateRecord = directState as unknown as Record<string, unknown>;
    if (Object.prototype.hasOwnProperty.call(metadata, 'synthSequenceVariationBanks')) {
      try {
        directStateRecord.synthSequenceVariationBanks = normalizeSynthSequenceVariationBanks(metadata.synthSequenceVariationBanks, SYNTH_EUCLIDEAN_LANE_COUNT);
      } catch {
        // Keep the canonical state when a bundled metadata bank is malformed.
      }
    } else {
      try {
        directStateRecord.synthSequenceVariationBanks = normalizeSynthSequenceVariationBanks(
          directStateRecord.synthSequenceVariationBanks,
          SYNTH_EUCLIDEAN_LANE_COUNT,
        );
      } catch {
        directStateRecord.synthSequenceVariationBanks = completeCanonicalPresetState({}).synthSequenceVariationBanks;
      }
    }
    delete metadata.name;
    const behavior = sanitizePresetParameterBehaviorMetadata(metadata as PresetVersionMetadata);
    if (behavior.sliderModes) metadata.sliderModes = behavior.sliderModes;
    else delete metadata.sliderModes;
    if (behavior.dualRanges) metadata.dualRanges = behavior.dualRanges;
    else delete metadata.dualRanges;
    if (behavior.dualSliderConfigs) metadata.dualSliderConfigs = behavior.dualSliderConfigs;
    else delete metadata.dualSliderConfigs;
    return {
      ...metadata,
      id: typeof data.id === 'string' ? data.id : undefined,
      name: data.name,
      timestamp: new Date(data.timestamp).toISOString(),
      state: directState,
      source,
    } as DecodedBundle;
  }

  const rawEntry = data.kesshoPreset === true && data.entry ? data.entry : data;
  const entry = decodeCurrentPresetEntry(canonicalizeStoredPresetEntry(rawEntry));
  if (entry.type !== 'state') {
    throw new Error(`Bundled preset ${fallbackName} is not a state preset`);
  }
  const version = entry.versions.find(candidate => candidate.v === entry.currentVersion);
  const versionData = version ? getVersionData(entry, version.v) : null;
  if (!version || !versionData) throw new Error(`Bundled preset ${fallbackName} has no current version`);
  const metadata = extractPresetVersionMetadata(version) ?? {};
  const behavior = sanitizePresetParameterBehaviorMetadata(metadata);
  if (behavior.sliderModes) metadata.sliderModes = behavior.sliderModes;
  else delete metadata.sliderModes;
  if (behavior.dualRanges) metadata.dualRanges = behavior.dualRanges;
  else delete metadata.dualRanges;
  if (behavior.dualSliderConfigs) metadata.dualSliderConfigs = behavior.dualSliderConfigs;
  else delete metadata.dualSliderConfigs;
  const restoredState = enforceProductCorePresetBoundaryState(completeCanonicalPresetState(versionData));
  const restoredStateRecord = restoredState as unknown as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(metadata, 'synthSequenceVariationBanks')) {
    try {
      restoredStateRecord.synthSequenceVariationBanks = normalizeSynthSequenceVariationBanks(metadata.synthSequenceVariationBanks, SYNTH_EUCLIDEAN_LANE_COUNT);
    } catch {
      // Preserve the staged state when optional authored variation content is invalid.
    }
  } else {
    try {
      restoredStateRecord.synthSequenceVariationBanks = normalizeSynthSequenceVariationBanks(
        restoredStateRecord.synthSequenceVariationBanks,
        SYNTH_EUCLIDEAN_LANE_COUNT,
      );
    } catch {
      restoredStateRecord.synthSequenceVariationBanks = completeCanonicalPresetState({}).synthSequenceVariationBanks;
    }
  }
  return {
    id: entry.id,
    name: entry.name,
    timestamp: new Date(version.timestamp).toISOString(),
    state: restoredState,
    ...metadata,
    source,
    tags: entry.tags,
    familyId: entry.familyId,
    familyName: entry.familyName,
    variantId: entry.variantId,
    variantName: entry.variantName,
    variantRank: entry.variantRank,
    versionCount: entry.versions.length,
    currentVersion: entry.currentVersion,
  } as DecodedBundle;
}

async function loadBundledPresetFiles(files: readonly string[]): Promise<DecodedBundle[]> {
  const presets: DecodedBundle[] = [];
  for (const file of files) {
    try {
      const response = await fetch(`/presets/${file}`);
      if (response.ok) {
        const data = await response.json();
        presets.push(bundledPresetFromFileData(data, file.replace('.json', ''), 'bundled'));
      }
    } catch {
      // Missing or invalid bundled files should not block offline/local presets.
    }
  }
  return presets;
}

export async function loadPresetsFromFolder(): Promise<DecodedBundle[]> {
  const presets: DecodedBundle[] = [];
  try {
    const manifestResponse = await fetch('/presets/manifest.json');
    if (!manifestResponse.ok) {
      console.warn('No preset manifest found, trying known files...');
      return loadBundledPresetFiles(BUNDLED_PRESET_FALLBACK_FILES);
    }

    const manifest = await manifestResponse.json();
    const files = Array.isArray(manifest.files) ? manifest.files : [];
    if (files.length === 0) {
      return loadBundledPresetFiles(BUNDLED_PRESET_FALLBACK_FILES);
    }

    for (const file of files) {
      try {
        const response = await fetch(`/presets/${file}`);
        if (response.ok) {
          const data = await response.json();
          presets.push(bundledPresetFromFileData(data, file.replace('.json', ''), 'bundled'));
        }
      } catch (error) {
        console.warn(`Failed to load preset ${file}:`, error);
      }
    }
  } catch (error) {
    console.warn('Failed to load presets:', error);
  }
  return presets;
}
