import { studioNotice,studioPrompt } from '../ui/shared/studioPrompt';
import type { DualSliderConfigMap,DualSliderConfig } from '../ui/sliderSystem/dualConfigReducer';
// src/presets/PresetDropdown.tsx
// Phase 3 + 8 + 9 — Reusable preset dropdown with save/export/import/versioning/dirty flag.
import { StudioDialog } from '../ui/shared/StudioDialog';
import { patternPreview } from './previewPlan';
import { PresetPicker } from './PresetPicker';
import type { PresetVersionMetadata } from './types';
import { statePresetEntryToSavedPreset } from './statePresetRuntime';

import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import type { PresetLevel, PresetEntry, PresetRecoveryWarning, PresetSummary } from './types';
import { usePresets } from './usePresets';
import { exportPresetToFile, importPresetFromFile } from './fileIO';
import { getPresetStore } from './PresetStore';
import {independentStudioShareCopy} from './studioShare';
import {privateStudioCloudRequested} from '../cloud/config';
import { extractPresetVersionMetadata, isPresetCompatibleWithSlot, presetValuesEqual } from './presetUtils';
import { getPresetDisplayLabel } from './catalog';
import { getVersionData } from './codec';
import { PRESET_DELETE_ENABLED, SHARED_PRESET_TEST_MODE, canSharePresets, isLocalPresetStoreOverride, isSharedPresetCloudOnlyMode } from './sharedMode';
import { PresetRatingStars } from './PresetRatingStars';
import { PresetPoolPopup } from './PresetPoolPopup';
import { PresetTagEditor } from './PresetTagEditor';
import { usePresetPoolCandidates } from './PresetPoolContext';
import { PRESET_POOL_ICON, getPresetPoolLabel, type PresetPoolCandidate } from './presetPool';
import { DEFAULT_STATE, type SliderMode, type SliderState } from '../ui/state';
import type { UsePresetsOptions } from './usePresets';
import { getPresetCommandErrorMessage, getPresetCommandService } from './presetCommands';
import { compareStudioAuthoringProjection, studioAuthoringUiStatus } from './studioAuthoringUi';
import { studioAuthoringEnabled, studioAuthoringIssues, studioAuthoringOmissions } from './studioAuthoringCompatibility';

type PresetLoadResult = boolean | void | Promise<boolean | void>;

function surfacePresetMutationFailure(message: string): void {
  if (typeof window !== 'undefined' && typeof window.alert === 'function') {
    studioNotice(message);
  } else {
    console.warn(message);
  }
}

export interface PresetDropdownProps {
  includePreset?: (preset:PresetSummary)=>boolean;
  patternKind?: 'drum' | 'synth';
  previewScope?: string;
  saveOnly?: boolean;
  getSaveMetadata?: () => PresetVersionMetadata | undefined;
  onSaved?: (entry:PresetEntry)=>void;
  /** Preset level */
  level: PresetLevel;
  /** Scope — engine name for L1 (e.g. 'pad1', 'drumKick'), source for L2/L3 */
  scope?: string;
  /** Current slider state (used to extract params for saving) */
  state: SliderState;
  /** Currently loaded preset name (for display) */
  currentName?: string;
  loadedSceneIdentity?:{id:string;revision:number;editToken:string};
  /** Called when a preset is loaded */
  onLoad: (entry: PresetEntry, data: Record<string, unknown>) => PresetLoadResult;
  /** Keep companion selectors in sync after saves, imports, renames and removals. */
  onPresetNames?: (names: string[]) => void;
  /** Optional non-destructive audio preview for preset-pool audition buttons */
  onAudition?: (entry: PresetEntry, data: Record<string, unknown>) => void | Promise<void>;
  /** Called when state is updated after applying preset */
  onStateChange?: React.Dispatch<React.SetStateAction<SliderState>>;
  /** Optional: accent color for focus ring */
  accentColor?: string;
  /** Optional: additional CSS class */
  className?: string;
  /** Whether to show export/import buttons. Default: true */
  showFileButtons?: boolean;
  /** Identifies a specific loader when several share a page. */
  selectLabel?: string;
  /** Whether to show the save button. Default: true */
  showSaveButton?: boolean;
  /** Optional visible label for the save button. Defaults to a compact icon. */
  saveButtonLabel?: string;
  /** Optional title shown at the top of the save dialog. */
  saveDialogTitle?: string;
  /** Optional fallback name when saving without a selected preset. */
  defaultSaveName?: string;
  /** Options passed to usePresets (e.g. customExtract for composite presets) */
  presetOptions?: UsePresetsOptions;
  /** Compact mode — smaller font, less padding */
  compact?: boolean;
  /** Current non-single slider modes for this page, used when saving/restoring dual sliders */
  sliderModes?: Record<string, SliderMode>;
  /** Current dual slider ranges for this page, used when saving/restoring dual sliders */
  dualSliderRanges?: Record<string, { min: number; max: number }>;
  /** Metadata-only structured slider keys and exact shared A/B config. */
  behaviorKeys?: readonly string[];
  dualSliderConfigs?: DualSliderConfigMap<string>;
  /** Apply loaded dual slider metadata back into page state */
  onDualStateChange?: (
    relevantKeys: string[],
    dualRanges?: Record<string, { min: number; max: number }>,
    sliderModes?: Record<string, SliderMode>,
    dualSliderConfigs?: DualSliderConfigMap<string>,
  ) => void;
}

const dropdownStyles: Record<string, React.CSSProperties> = {
  container: {
    display: 'flex',
    alignItems: 'center',
    gap: '3px',
    minWidth: 0,
    width: '100%',
  },
  select: {
    flex: '1 1 13rem',
    minWidth: 0,
    fontSize: '0.75rem',
    background: 'rgba(0, 0, 0, 0.3)',
    color: '#ccc',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: '4px',
    padding: '3px 6px',
    cursor: 'pointer',
    colorScheme: 'dark' as const,
  },
  iconBtn: {
    background: 'none',
    border: '1px solid rgba(255, 255, 255, 0.12)',
    borderRadius: '4px',
    color: '#999',
    cursor: 'pointer',
    padding: '2px 5px',
    fontSize: '0.7rem',
    lineHeight: 1,
    transition: 'color 0.15s, border-color 0.15s',
    flexShrink: 0,
  },
  saveDialog: {
    position: 'fixed' as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    padding: '12px',
    background: 'rgba(0,0,0,0.6)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9999,
  },
  savePanel: {
    background: '#171615',
    border: '1px solid rgba(255,255,255,0.15)',
    borderRadius: '8px',
    padding: '16px',
    width: 'min(400px, calc(100vw - 24px))',
    minWidth: 'min(280px, calc(100vw - 24px))',
    maxWidth: 'calc(100vw - 24px)',
    maxHeight: 'min(80dvh, 560px)',
    overflowY: 'auto' as const,
    boxSizing: 'border-box' as const,
  },
  input: {
    width: '100%',
    padding: '8px',
    borderRadius: '4px',
    border: '1px solid rgba(255,255,255,0.2)',
    background: 'rgba(0,0,0,0.3)',
    color: 'white',
    fontSize: '0.85rem',
    marginBottom: '8px',
    boxSizing: 'border-box' as const,
  },
  dialogBtn: {
    padding: '6px 16px',
    borderRadius: '4px',
    border: '1px solid rgba(244,237,228,0.12)',
    cursor: 'pointer',
    fontSize: '0.8rem',
    fontWeight: 700,
    marginRight: '8px',
  },
};

function normalizePresetName(name: string): string {
  return name.trim().toLowerCase();
}

function dedupePresetSummaries(presets: PresetSummary[]): PresetSummary[] {
  const byKey = new Map<string, PresetSummary>();
  for (const preset of presets) {
    const key = normalizePresetName(preset.name);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, preset);
      continue;
    }
    const existingRank = existing.library === 'cloud' ? 3 : existing.library === 'user' ? 2 : 1;
    const presetRank = preset.library === 'cloud' ? 3 : preset.library === 'user' ? 2 : 1;
    if (presetRank > existingRank || (presetRank === existingRank && (preset.updatedAt ?? 0) > (existing.updatedAt ?? 0))) {
      byKey.set(key, preset);
    }
  }
  return Array.from(byKey.values());
}

function formatRecoveryWarning(warnings: PresetRecoveryWarning[]): string {
  if (warnings.length === 0) return '';
  const slots = [...new Set(warnings.map(warning => warning.slot).filter(Boolean))].slice(0, 4);
  const slotText = slots.length > 0 ? ` (${slots.join(', ')}${warnings.length > slots.length ? ', ...' : ''})` : '';
  return `This preset was partially recovered${slotText}. Diagnostic preview only; repair from verified source data before saving.`;
}

export const PresetDropdown: React.FC<PresetDropdownProps> = ({
  level,
  includePreset, patternKind, previewScope, saveOnly, getSaveMetadata, onSaved,
  scope,
  state,
  currentName,
  loadedSceneIdentity,
  onLoad,
  onPresetNames,
  onAudition,
  onStateChange,
  accentColor,
  className,
  showFileButtons = true,
  selectLabel,
  showSaveButton = true,
  saveButtonLabel,
  saveDialogTitle,
  defaultSaveName,
  presetOptions,
  compact = false,
  sliderModes,
  dualSliderRanges,
  behaviorKeys,dualSliderConfigs,
  onDualStateChange,
}) => {
  const { presets, save, load, loadById, remove, rename, refresh, extract, apply, updateMetadata } = usePresets(level, scope, presetOptions);
  const [saveVersion,setSaveVersion] = useState(false);
  const [confirmDelete,setConfirmDelete] = useState(false);
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const authoring = studioAuthoringUiStatus(level, scope, state);
  const [showPoolPopup, setShowPoolPopup] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveNote, setSaveNote] = useState('');
  const [saveTags, setSaveTags] = useState<string[]>([]);
  const privateGraphMode=privateStudioCloudRequested()&&!isLocalPresetStoreOverride();
  const shareEnabled = canSharePresets();
  const sharedCloudOnly = isSharedPresetCloudOnlyMode();
  const [savePublic, setSavePublic] = useState(sharedCloudOnly);
  const [selectedName, setSelectedName] = useState(currentName || '');
  const [loadedEntry, setLoadedEntry] = useState<PresetEntry | null>(null);
  const [playbackOnlyImport, setPlaybackOnlyImport] = useState(false);
  const [loadedData, setLoadedData] = useState<Record<string, unknown> | null>(null);
  const [localRatings, setLocalRatings] = useState<Record<string, number>>({});
  const loadRequestIdRef = useRef(0);
  const dedupedPresets = useMemo(() => privateGraphMode?presets:dedupePresetSummaries(presets), [presets,privateGraphMode]);
  const sortedPresets = useMemo(
    () => dedupedPresets.filter(p=>!includePreset || includePreset(p)).sort((left, right) => left.name.localeCompare(right.name)),
    [dedupedPresets,includePreset],
  );
  useEffect(() => { onPresetNames?.(sortedPresets.map(p => p.name)); }, [onPresetNames, sortedPresets]);
  const poolCandidates = useMemo<PresetPoolCandidate[]>(() => sortedPresets.map(preset => ({
    id: preset.id ?? preset.remoteId ?? preset.name,
    name: preset.name,
    library: preset.library,
    tags: preset.tags,
    aliases: [preset.remoteId, preset.name].filter((value): value is string => Boolean(value)),
    subtitle: preset.creator,
    updatedAt: preset.updatedAt,
    rating: localRatings[preset.name] ?? preset.rating,
  })), [localRatings, sortedPresets]);
  const selectedPresetSummary = useMemo<PresetSummary | null>(() => {
    // An unsaved legacy share file must never borrow a same-name catalog row.
    if (!selectedName || playbackOnlyImport) return null;
    const id=loadedEntry?.remoteId??loadedEntry?.id??loadedSceneIdentity?.id;const exact=id&&sortedPresets.find(p=>(p.remoteId??p.id)===id&&p.name===selectedName);
    if(exact)return exact;const matches=sortedPresets.filter(p=>p.name===selectedName);
    return matches.length===1?matches[0]!:null;
  }, [playbackOnlyImport,sortedPresets, selectedName,loadedEntry,loadedSceneIdentity]);
  const pickerIdentity=(p:PresetSummary)=>privateGraphMode?(p.remoteId??p.id??p.name):p.name;
  const writableSelection=!!selectedPresetSummary&&(selectedPresetSummary.library==='user'||(selectedPresetSummary.remoteId??selectedPresetSummary.id)?.startsWith('studio-v3:'));
  const selectedPoolKeepIds = useMemo(() => {
    if (selectedPresetSummary) {
      return [selectedPresetSummary.id, selectedPresetSummary.remoteId, selectedPresetSummary.name]
        .filter((value): value is string => Boolean(value));
    }
    return selectedName ? [selectedName] : [];
  }, [selectedName, selectedPresetSummary]);
  const {
    poolKey,
    poolIds,
    filteredCandidates: filteredPoolCandidates,
    setPoolIds,
    resetPoolIds,
  } = usePresetPoolCandidates(level, scope, poolCandidates, selectedPoolKeepIds);
  const visiblePresets = useMemo(() => {
    if (!poolKey) return sortedPresets;
    const visibleNames = new Set(filteredPoolCandidates.map(candidate => candidate.name));
    return sortedPresets.filter(preset => visibleNames.has(preset.name));
  }, [filteredPoolCandidates, poolKey, sortedPresets]);
  const tagSuggestions = useMemo(() => {
    const tags = new Set<string>();
    for (const preset of sortedPresets) {
      for (const tag of preset.tags ?? []) tags.add(tag);
    }
    return [...tags].sort((left, right) => left.localeCompare(right));
  }, [sortedPresets]);
  const recoveryMessage = useMemo(
    () => formatRecoveryWarning(loadedEntry?.recoveryWarnings ?? []),
    [loadedEntry],
  );
  const canChangeVisibility = shareEnabled && !sharedCloudOnly && selectedPresetSummary?.library !== 'stock';
  const isSelectedPresetPublic = selectedPresetSummary?.visibility === 'public';
  const canRenameSelectedPreset = Boolean(
    selectedName
    && selectedPresetSummary
    && (privateGraphMode?writableSelection:SHARED_PRESET_TEST_MODE || selectedPresetSummary.library !== 'stock'),
  );

  const canonicalizeLoadedData = useCallback((data: Record<string, unknown>) => {
    return presetOptions?.customCanonicalize?.(data) ?? extract(apply(DEFAULT_STATE, data));
  }, [apply, extract, presetOptions]);

  const applyLoadedData = useCallback((data: Record<string, unknown>) => {
    onStateChange?.((currentState) => apply(currentState, data));
  }, [apply, onStateChange]);

  // Dirty detection: compare current state params against last loaded version
  const isDirty = useMemo(() => {
    if (!loadedEntry || !loadedData) return false;
    const currentParams = extract(state);
    const projected = compareStudioAuthoringProjection(level, scope, getVersionData(loadedEntry), loadedData, currentParams);
    const [savedParams, currentComparison] = projected ?? [loadedData, currentParams];
    const keys = new Set([...Object.keys(savedParams), ...Object.keys(currentComparison)]);
    for (const key of keys) {
      if (!presetValuesEqual(savedParams[key], currentComparison[key])) {
        return true;
      }
    }
    return false;
  }, [level, scope, loadedEntry, loadedData, state, extract]);

  useEffect(() => {
    setSelectedName(currentName || '');
    // The project can also change through Snowflake, Journey or the other slot.
    if (loadedEntry && loadedEntry.name !== currentName) {
      setPlaybackOnlyImport(false);
      setLoadedEntry(null);
      setLoadedData(null);
    }
  }, [currentName]);

  const getSelectedVersion = useCallback((entry: PresetEntry, version?: number) => (
    entry.versions.find(v => v.v === (version ?? entry.currentVersion))
    ?? null
  ), []);

  const extractCurrentDualMetadata = useCallback((data: Record<string, unknown>) => {
    const relevantKeys = new Set([...Object.keys(data),...(behaviorKeys??[])]);
    const nextDualRanges: Record<string, { min: number; max: number }> = {};
    const nextSliderModes: Record<string, SliderMode> = {};

    if (dualSliderRanges) {
      for (const [key, range] of Object.entries(dualSliderRanges)) {
        if (relevantKeys.has(key)) {
          nextDualRanges[key] = { min: range.min, max: range.max };
        }
      }
    }

    if (sliderModes) {
      for (const [key, mode] of Object.entries(sliderModes)) {
        if (mode !== 'single' && relevantKeys.has(key)) {
          nextSliderModes[key] = mode;
        }
      }
    }

    const configs: Record<string,DualSliderConfig>={};
    for(const [key,config] of Object.entries(dualSliderConfigs??{}))if(relevantKeys.has(key)&&config)configs[key]=config;
    return {
      dualSliderConfigs:Object.keys(configs).length?configs:undefined,
      dualRanges: Object.keys(nextDualRanges).length > 0 ? nextDualRanges : undefined,
      sliderModes: Object.keys(nextSliderModes).length > 0 ? nextSliderModes : undefined,
    };
  }, [dualSliderRanges, sliderModes,behaviorKeys,dualSliderConfigs]);

  const applyPresetEntry = useCallback(async (
    entry: PresetEntry,
    requestId: number,
    commitSelection: boolean,
  ): Promise<boolean> => {
    const version = getSelectedVersion(entry);
    if (!version) return false;

    const versionData = getVersionData(entry);
    if (requestId !== loadRequestIdRef.current) return false;
    if (!versionData) return false;

    const didLoad = await onLoad(entry, versionData);
    if (requestId !== loadRequestIdRef.current) return false;
    if (didLoad === false) {
      if (commitSelection) setSelectedName(currentName ?? '');
      return false;
    }

    if (commitSelection) {
      setPlaybackOnlyImport(false);
      setSelectedName(entry.name);
      setLoadedEntry(entry);
      setLoadedData(canonicalizeLoadedData(versionData));
    }
    applyLoadedData(versionData);
    onDualStateChange?.(
      [...Object.keys(versionData),...(behaviorKeys??[])],
      version.dualRanges,
      version.sliderModes as Record<string, SliderMode> | undefined,
      behaviorKeys?version.dualSliderConfigs:undefined,
    );
    return true;
  }, [applyLoadedData, canonicalizeLoadedData, currentName, getSelectedVersion, onDualStateChange, onLoad,behaviorKeys]);

  const resolvePresetCandidateEntry = useCallback(async (candidate: PresetPoolCandidate): Promise<PresetEntry | null> => {
    const byId = await loadById(candidate.id);
    if (byId && isPresetCompatibleWithSlot(byId, level, scope)) return byId;
    if(privateGraphMode&&candidate.id!==candidate.name)return null;
    return load(candidate.name);
  }, [level, load, loadById, scope,privateGraphMode]);

  const exactPickerEntry=async(key:string):Promise<PresetEntry|null>=>{
    if(!privateGraphMode)return load(key);
    const matches=sortedPresets.filter(p=>pickerIdentity(p)===key);if(matches.length!==1)throw new Error('Choose the exact preset identity.');
    const summary=matches[0]!,id=summary.remoteId??summary.id;return id?loadById(id):load(summary.name);
  };
  const handleSelect = async (identity:string) => {
    const requestId = ++loadRequestIdRef.current;
    const entry = await exactPickerEntry(identity);
    if (!entry || requestId !== loadRequestIdRef.current) return false;
    return applyPresetEntry(entry,requestId,true);
  };
  const readPreview = async (identity:string) => {
    const raw = await exactPickerEntry(identity);
    if (!raw) throw new Error('Preset unavailable.');
    const entry = presetOptions?.resolveEntry?.(raw) ?? raw;
    if (level === 'state') {
      const resolved = statePresetEntryToSavedPreset(entry);
      if (!resolved) throw new Error('State unavailable.');
      return resolved.state;
    }
    const data = getVersionData(entry);
    if (!data) throw new Error('No playable version.');
    const base = {...DEFAULT_STATE,sequencerMasterBPM:state.sequencerMasterBPM,phraseLength:state.phraseLength,
      transportPrimaryClock:state.transportPrimaryClock,transportBarsPerPhrase:state.transportBarsPerPhrase,
      transportBeatsPerBar:state.transportBeatsPerBar};
    if (patternKind) return patternPreview(base,data,patternKind);
    if (scope==='degradeDrift' || scope==='degradeErosion') base.textureModel=state.textureModel;
    return apply(base,data);
  };

  const handlePoolAudition = useCallback(async (candidate: PresetPoolCandidate) => {
    if (!onAudition) return;
    const requestId = ++loadRequestIdRef.current;
    const entry = await resolvePresetCandidateEntry(candidate);
    if (requestId !== loadRequestIdRef.current || !entry) return;
    const versionData = getVersionData(entry);
    if (!versionData) return;
    await onAudition(entry, versionData);
  }, [onAudition, resolvePresetCandidateEntry]);

  const handlePoolLoad = useCallback(async (candidate: PresetPoolCandidate) => {
    const requestId = ++loadRequestIdRef.current;
    const entry = await resolvePresetCandidateEntry(candidate);
    if (requestId !== loadRequestIdRef.current || !entry) return;
    const loaded = await applyPresetEntry(entry, requestId, true);
    if (loaded) setShowPoolPopup(false);
  }, [applyPresetEntry, resolvePresetCandidateEntry]);

  const handlePoolDelete = useCallback(async (candidate: PresetPoolCandidate): Promise<boolean> => {
    const entry = await resolvePresetCandidateEntry(candidate);
    if (!entry) return false;
    const removed = await remove(entry.name);
    if (!removed) {
      surfacePresetMutationFailure(`Preset "${entry.name}" could not be deleted.`);
      return false;
    }
    if (selectedName === entry.name) {
      setSelectedName('');
      setLoadedEntry(null);
      setLoadedData(null);
    }
    return true;
  }, [remove, resolvePresetCandidateEntry, selectedName]);

  const handlePoolRate = useCallback(async (candidate: PresetPoolCandidate, rating: number) => {
    const entry = await resolvePresetCandidateEntry(candidate);
    if (!entry) return;
    const previousRating = localRatings[entry.name];
    setLocalRatings(prev => ({ ...prev, [entry.name]: rating }));
    try {
      const updated = await updateMetadata(entry.name, { rating });
      if (!updated) throw new Error(`Rating for preset "${entry.name}" was not updated.`);
    } catch (ratingError) {
      setLocalRatings(prev => {
        const next = { ...prev };
        if (previousRating === undefined) delete next[entry.name];
        else next[entry.name] = previousRating;
        return next;
      });
      surfacePresetMutationFailure(getPresetCommandErrorMessage(ratingError));
      throw ratingError;
    }
  }, [localRatings, resolvePresetCandidateEntry, updateMetadata]);

  // Open save dialog
  const handleSaveClick = useCallback(() => {
    setSaveVersion(false);
    setSaveName(selectedName ? selectedName+' copy' : defaultSaveName || `My ${scope || level} preset`);
    setSaveNote('');
    setSaveTags(selectedPresetSummary?.tags ?? loadedEntry?.tags ?? []);
    setSavePublic(shareEnabled&&(sharedCloudOnly || selectedPresetSummary?.visibility === 'public'));
    setSaveError('');
    setShowSaveDialog(true);
  }, [defaultSaveName, selectedName, scope, level, selectedPresetSummary, loadedEntry, sharedCloudOnly,shareEnabled]);

  // Confirm save
  const handleSaveConfirm = useCallback(async () => {
    if (saveBusy || !saveName.trim()) return;
    if (authoring.blocked) { setSaveError(authoring.message); return; }
    const conflict = presets.find(p=>normalizePresetName(p.name)===normalizePresetName(saveName));
    if (saveVersion ? !conflict || !writableSelection || conflict.name !== selectedName : !!conflict) {
      setSaveError(saveVersion ? 'Choose a preset you own.' : 'That name is taken. Choose a different name for the copy.');
      return;
    }
    setSaveError('');
    setSaveBusy(true);
    try {
      const version = loadedEntry ? getSelectedVersion(loadedEntry) : null;
      const trimmedName = saveName.trim();
      const currentDualMetadata = extractCurrentDualMetadata(extract(state));
      const preservedMetadata = extractPresetVersionMetadata(version);
      const mergedMetadata = {
        ...(preservedMetadata || {}),
        ...(currentDualMetadata.dualRanges ? { dualRanges: currentDualMetadata.dualRanges } : {}),
        ...(currentDualMetadata.sliderModes ? { sliderModes: currentDualMetadata.sliderModes } : {}),
        ...(currentDualMetadata.dualSliderConfigs?{dualSliderConfigs:currentDualMetadata.dualSliderConfigs}:{}),
      };
      if (!currentDualMetadata.dualRanges) delete mergedMetadata.dualRanges;
      if (!currentDualMetadata.sliderModes) delete mergedMetadata.sliderModes;
      if(dualSliderConfigs&&!currentDualMetadata.dualSliderConfigs)delete mergedMetadata.dualSliderConfigs;
      const visibility = shareEnabled && (sharedCloudOnly || savePublic) ? 'public' : 'private';
      Object.assign(mergedMetadata,getSaveMetadata?.());
      const savedEntry = await save(
        trimmedName,
        state,
        saveNote.trim() || undefined,
        saveTags,
        Object.keys(mergedMetadata).length > 0 ? mergedMetadata : undefined,
        { visibility },
        privateGraphMode?(saveVersion?{targetId:selectedPresetSummary?.remoteId??selectedPresetSummary?.id,expectedVersion:loadedEntry?.currentVersion??loadedSceneIdentity?.revision??selectedPresetSummary?.currentVersion,expectedEditToken:loadedEntry?.updatedAtRevision??loadedSceneIdentity?.editToken??selectedPresetSummary?.updatedAtRevision}:{createOnly:true}):undefined,
      );
      if (!savedEntry) {
        setSaveError(`Preset "${trimmedName}" was not saved.`);
        return;
      }
      onSaved?.(savedEntry);
      setPlaybackOnlyImport(false);
      setLoadedEntry(savedEntry);
      const verData = getVersionData(savedEntry);
      setLoadedData(verData ? canonicalizeLoadedData(verData) : null);
      setSelectedName(savedEntry.name);
      setShowSaveDialog(false);
    } catch (error) {
      setSaveError(getPresetCommandErrorMessage(error));
    } finally {
      setSaveBusy(false);
    }
  }, [authoring.blocked,authoring.message,saveVersion,saveBusy,selectedName,presets,onSaved,getSaveMetadata,saveName, saveNote, saveTags, savePublic, shareEnabled, sharedCloudOnly, state, save, loadedEntry, getSelectedVersion, extractCurrentDualMetadata, extract, canonicalizeLoadedData,dualSliderConfigs,privateGraphMode,writableSelection,selectedPresetSummary,loadedSceneIdentity]);

  const handleRenameConfirm = useCallback(async () => {
    if (!canRenameSelectedPreset || !selectedName) return;
    const trimmedName = saveName.trim();
    if (!trimmedName || trimmedName === selectedName) return;

    setSaveError('');
    setSaveBusy(true);
    try {
      const renamedEntry = await rename(selectedName, trimmedName, { tags: saveTags });
      if (!renamedEntry) {
        setSaveError(`Preset "${selectedName}" was not renamed.`);
        return;
      }
      onSaved?.(renamedEntry);
      setLoadedEntry(renamedEntry);
      const verData = getVersionData(renamedEntry);
      setLoadedData(verData ? canonicalizeLoadedData(verData) : null);
      setSelectedName(renamedEntry.name);
      setSaveName(renamedEntry.name);
      setShowSaveDialog(false);
    } catch (error) {
      setSaveError(getPresetCommandErrorMessage(error));
    } finally {
      setSaveBusy(false);
    }
  }, [onSaved, canRenameSelectedPreset, selectedName, saveName, saveTags, rename, canonicalizeLoadedData]);

  // Export current preset
  const handleExport = useCallback(async () => {
    if (!selectedName) return;
    const selectedId=selectedPresetSummary?.remoteId??selectedPresetSummary?.id;const entry=playbackOnlyImport?loadedEntry:privateGraphMode?(loadedEntry?.name===selectedName?loadedEntry:selectedId?await loadById(selectedId):null):await load(selectedName);
    if (entry) {
      await exportPresetToFile(entry);
    }
  }, [selectedName, load,loadById,selectedPresetSummary,privateGraphMode,loadedEntry,playbackOnlyImport]);

  // Import preset from file
  const handleImport = useCallback(async () => {
    if (saveBusy) return;
    const requestId = ++loadRequestIdRef.current;
    let entry: PresetEntry | null;
    try {
      entry = await importPresetFromFile();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The selected preset file is incompatible with this version.';
      if (typeof window !== 'undefined' && typeof window.alert === 'function') {
        studioNotice(message);
      } else {
        console.warn(message);
      }
      return;
    }
    if (!entry) return;

    if (!isPresetCompatibleWithSlot(entry, level, scope)) {
      const message = `Imported preset "${entry.name}" is not compatible with this ${level} slot${scope ? ` (${scope})` : ''}.`;
      if (typeof window !== 'undefined' && typeof window.alert === 'function') {
        studioNotice(message);
      } else {
        console.warn(message);
      }
      return;
    }

    setSaveBusy(true);
    setSaveError('');
    const store = getPresetStore();
    try {
      let importedEntry:PresetEntry;
      let transientOriginal = false;
      const originalScope=entry.scope??entry.engine??entry.source;
      const originalData=getVersionData(entry);
      if(studioAuthoringEnabled && originalData && (studioAuthoringIssues(entry.type,originalScope,originalData).length>0 || studioAuthoringOmissions(entry.type,originalScope,originalData).length>0)) {
        // A loose historical file may be played on either backend, without
        // creating or appending a legacy revision. Full backup restore is a
        // different, explicit archive operation and remains unchanged.
        transientOriginal=true;
        importedEntry=independentStudioShareCopy(entry);
      }else if(privateGraphMode){
        const copy=independentStudioShareCopy(entry);let name=copy.name;
        const selected=copy.versions[0]!,metadata=extractPresetVersionMetadata(selected);
        const copyScope=copy.scope??copy.engine??copy.source;
        if(presets.some(p=>normalizePresetName(p.name)===normalizePresetName(name))){const choice=await studioPrompt('A preset with this name exists. Save the independently materialized sound as a new private copy.',name+' copy','Save copy');if(!choice)return;name=choice.trim();}
        importedEntry=(await getPresetCommandService(store).save({type:copy.type,scope:copyScope,name,data:selected.data,metadata,note:selected.note,tags:copy.tags,identity:{creator:copy.creator,description:copy.description,visibility:'private'},createOnly:true})).entry;
      }else importedEntry=await getPresetCommandService(store).importEntry(entry);
      const [savedEntry] = await Promise.all([
        Promise.resolve(importedEntry),
        transientOriginal ? Promise.resolve() : refresh(),
      ]);
      if (requestId !== loadRequestIdRef.current) return;
      const selectedEntry = savedEntry ?? entry;
      const selectedVersion = getSelectedVersion(selectedEntry);
      if (!selectedVersion) return;
      const versionData = getVersionData(selectedEntry);
      if (requestId !== loadRequestIdRef.current) return;
      if (!versionData) return;
      const didLoad = await onLoad(selectedEntry, versionData);
      if (requestId !== loadRequestIdRef.current) return;
      if (didLoad === false) {
        setSelectedName(currentName ?? '');
        return;
      }

      setPlaybackOnlyImport(transientOriginal);
      setSelectedName(selectedEntry.name);
      setLoadedEntry(selectedEntry);
      setLoadedData(canonicalizeLoadedData(versionData));
      applyLoadedData(versionData);
      onDualStateChange?.(
        [...Object.keys(versionData),...(behaviorKeys??[])],
        selectedVersion.dualRanges,
        selectedVersion.sliderModes as Record<string, SliderMode> | undefined,
        behaviorKeys?selectedVersion.dualSliderConfigs:undefined,
      );
    } catch (error) {
      const message = getPresetCommandErrorMessage(error);
      setSaveError(message);
      if (typeof window !== 'undefined' && typeof window.alert === 'function') studioNotice(message);
      else console.warn(message);
    } finally {
      setSaveBusy(false);
    }
  }, [saveBusy, refresh, getSelectedVersion, onLoad, onDualStateChange, canonicalizeLoadedData, applyLoadedData, currentName,behaviorKeys,privateGraphMode,presets]);

  // Delete selected preset
  const handleDelete = useCallback(async () => {
    setConfirmDelete(false);
    if (!PRESET_DELETE_ENABLED) return;
    if (!selectedName) return;
    const entry = await load(selectedName);
    if (!entry) return;
    if (!SHARED_PRESET_TEST_MODE && (entry.library === 'stock' || entry.author === 'factory')) return;
    const removed = await remove(selectedName);
    if (!removed) {
      surfacePresetMutationFailure(`Preset "${selectedName}" could not be deleted.`);
      return;
    }
    setSelectedName('');
    setLoadedEntry(null);
    setLoadedData(null);
  }, [selectedName, load, remove]);

  const handleToggleVisibility = useCallback(async () => {
    if (SHARED_PRESET_TEST_MODE) return;
    if (!selectedName) return;
    const entry = await load(selectedName);
    if (!entry) return;

    const visibility = entry.visibility === 'public' ? 'private' : 'public';
    try {
      const updated = await updateMetadata(selectedName, { visibility });
      if (!updated) {
        surfacePresetMutationFailure(`Visibility for preset "${selectedName}" was not updated.`);
        return;
      }
      setLoadedEntry({ ...entry, visibility });
    } catch (error) {
      surfacePresetMutationFailure(getPresetCommandErrorMessage(error));
    }
  }, [selectedName, load, updateMetadata]);

  const handleRate = useCallback(async (name: string, rating: number) => {
    const previousRating = localRatings[name];
    setLocalRatings(prev => ({ ...prev, [name]: rating }));
    try {
      const updated = await updateMetadata(name, { rating });
      if (!updated) throw new Error(`Rating for preset "${name}" was not updated.`);
    } catch (ratingError) {
      setLocalRatings(prev => {
        const next = { ...prev };
        if (previousRating === undefined) delete next[name];
        else next[name] = previousRating;
        return next;
      });
      surfacePresetMutationFailure(getPresetCommandErrorMessage(ratingError));
    }
  }, [localRatings, updateMetadata]);

  const scopeLabel = level==='state' ? 'Composition' : (scope || level).replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./, c=>c.toUpperCase());
  return (
    <>
      <div className={`studio-presets ${className??''}`} style={dropdownStyles.container}>
        {isDirty && (
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: '#c99136',
              flexShrink: 0,
            }}
            title="Modified — params differ from loaded preset"
          />
        )}
        {playbackOnlyImport && <small role="status" title="This Original file was loaded for playback and has not been saved to your library.">Original file · playback only</small>}
        {recoveryMessage && (
          <span
            style={{
              color: '#d5a642',
              fontSize: compact ? '0.64rem' : '0.68rem',
              fontWeight: 700,
              lineHeight: 1,
              flexShrink: 0,
            }}
            title={recoveryMessage}
            aria-label={recoveryMessage}
          >
            Recovered
          </span>
        )}
        {!saveOnly && <PresetPicker current={playbackOnlyImport?undefined:selectedPresetSummary?pickerIdentity(selectedPresetSummary):selectedName} label={selectLabel}
          tab={{label:scopeLabel,scope:previewScope??scope??level,items:visiblePresets.map(p=>({...p,id:pickerIdentity(p),name:getPresetDisplayLabel(p)})),
            read:readPreview,load:handleSelect}}
          tools={<>
        {selectedPresetSummary && (
          <PresetRatingStars
            value={localRatings[selectedPresetSummary.name] ?? selectedPresetSummary.rating ?? 0}
            onChange={(rating) => { void handleRate(selectedPresetSummary.name, rating); }}
            color={accentColor}
            size={compact ? '0.62rem' : '0.68rem'}
            hitSize={compact ? '0.95rem' : '1.05rem'}
            style={{ gap: 0 }}
          />
        )}

        {showFileButtons && (
          <>
            <button
              onClick={handleExport}
              style={dropdownStyles.iconBtn}
              title="Export preset to file"
              onMouseEnter={e => { e.currentTarget.style.color = '#ddd'; }}
              onMouseLeave={e => { e.currentTarget.style.color = '#999'; }}
            >
              Export
            </button>
            <button
              onClick={handleImport}
              disabled={saveBusy}
              style={dropdownStyles.iconBtn}
              title="Import preset from file"
              onMouseEnter={e => { e.currentTarget.style.color = '#ddd'; }}
              onMouseLeave={e => { e.currentTarget.style.color = '#999'; }}
            >
              Import
            </button>
          </>
        )}

        {selectedPresetSummary && canChangeVisibility && (
          <button
            onClick={handleToggleVisibility}
            style={{ ...dropdownStyles.iconBtn, color: isSelectedPresetPublic ? '#5f8f5f' : '#8a7a52' }}
            title={isSelectedPresetPublic ? 'Make preset private' : 'Make preset public'}
            onMouseEnter={e => { e.currentTarget.style.color = isSelectedPresetPublic ? '#8fd18f' : '#d5b06a'; }}
            onMouseLeave={e => { e.currentTarget.style.color = isSelectedPresetPublic ? '#5f8f5f' : '#8a7a52'; }}
          >
            {isSelectedPresetPublic ? 'Pub' : 'Pvt'}
          </button>
        )}

        {PRESET_DELETE_ENABLED && selectedName && selectedPresetSummary && (privateGraphMode?writableSelection:SHARED_PRESET_TEST_MODE || selectedPresetSummary.library !== 'stock') && (
          <button
            onClick={()=>setConfirmDelete(true)}
            style={{ ...dropdownStyles.iconBtn, color: '#664444' }}
            title="Delete preset"
            onMouseEnter={e => { e.currentTarget.style.color = '#ff6666'; }}
            onMouseLeave={e => { e.currentTarget.style.color = '#664444'; }}
          >
            Delete
          </button>
        )}
          </>} />}
        {showSaveButton && (
          <button
            type="button"
            onClick={handleSaveClick}
            title={saveButtonLabel ?? 'Save '+scopeLabel}
            aria-label={'Save '+scopeLabel}
            className="studio-save"
          >
              <svg width="1em" height="1em" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                <path d="M2.5 2.5h8.25L13.5 5.25v8.25a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z" />
                <path d="M5 2.5v4h5.5v-4M4.5 14.5v-4h7v4" />
              </svg>
          </button>
        )}

        {!saveOnly && poolKey && poolCandidates.length > 0 && (
          <button
            type="button"
            onClick={() => setShowPoolPopup(true)}
            style={{
              ...dropdownStyles.iconBtn,
              color: poolIds.length > 0 ? accentColor ?? '#B8E0FF' : '#8a7a52',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: compact ? 24 : 26,
              height: compact ? 24 : 26,
              padding: 0,
              fontSize: compact ? '0.78rem' : '0.86rem',
              minHeight: compact ? 24 : 26,
            }}
            title={`Edit ${getPresetPoolLabel(poolKey)} preset pool`}
            aria-label={`Edit ${getPresetPoolLabel(poolKey)} preset pool`}
          >
            {PRESET_POOL_ICON}
          </button>
        )}


      </div>

      {poolKey && (
        <PresetPoolPopup
          open={showPoolPopup}
          title={`Preset Pool: ${getPresetPoolLabel(poolKey)}`}
          candidates={poolCandidates}
          poolIds={poolIds}
          accentColor={accentColor}
          onChange={setPoolIds}
          onReset={resetPoolIds}
          onClose={() => setShowPoolPopup(false)}
          onAudition={onAudition ? handlePoolAudition : undefined}
          onLoad={handlePoolLoad}
          onDelete={handlePoolDelete}
          onRate={handlePoolRate}
        />
      )}

      {confirmDelete && <StudioDialog label="Delete preset" onClose={()=>setConfirmDelete(false)}>
        <p>Delete “{selectedName}”?</p>
        <button type="button" onClick={()=>setConfirmDelete(false)}>Cancel</button>
        <button type="button" onClick={handleDelete}>Delete</button>
      </StudioDialog>}
      {showSaveDialog && (
        <StudioDialog label={'Save '+scopeLabel} className="studio-save-sheet" onClose={()=>{if(!saveBusy)setShowSaveDialog(false);}}>
          <div>
            <strong>{saveDialogTitle ?? 'Save '+scopeLabel}</strong>
            <p>{level==='state'?'Sounds, patterns, effects and routing':level==='kit'?scopeLabel+' settings and modulation':scopeLabel+' settings only'}</p>
            {authoring.blocked && <p role="alert" className="studio-save-compatibility">{authoring.message}</p>}
            {authoring.omissionMessage && <p role="status" className="studio-save-compatibility">{authoring.omissionMessage}</p>}
            {writableSelection && <div className="studio-library-top">
              <button type="button" aria-pressed={!saveVersion} onClick={()=>{setSaveVersion(false);setSaveError('');setSaveName(selectedName+' copy');}}>New copy</button>
              <button type="button" aria-pressed={saveVersion} onClick={()=>{setSaveVersion(true);setSaveError('');setSaveName(selectedName);}}>New version</button>
            </div>}
            <input
              type="text"
              aria-label="Preset name" readOnly={saveVersion}
              value={saveName}
              onChange={e => setSaveName(e.target.value)}
              placeholder="Preset name"
              style={dropdownStyles.input}
              autoFocus
              onKeyDown={e => { if (e.key === 'Enter') handleSaveConfirm(); if (e.key === 'Escape' && !saveBusy) setShowSaveDialog(false); }}
            />
            <input
              type="text"
              aria-label="Version note"
              value={saveNote}
              onChange={e => setSaveNote(e.target.value)}
              placeholder="Version note (optional)"
              style={{ ...dropdownStyles.input, fontSize: '0.8rem' }}
              onKeyDown={e => { if (e.key === 'Enter') handleSaveConfirm(); if (e.key === 'Escape' && !saveBusy) setShowSaveDialog(false); }}
            />
            <PresetTagEditor
              value={saveTags}
              onChange={setSaveTags}
              suggestions={tagSuggestions}
              accentColor={accentColor}
            />
            {!shareEnabled ? (
              <div style={{ fontSize: '0.8rem', color: '#999', marginTop: 4 }}>{privateGraphMode?'Private Studio library; publication is disabled.':'Saved on this device.'}</div>
            ) : sharedCloudOnly ? (
              <div style={{ fontSize: '0.8rem', color: '#999', marginTop: 4 }}>
                Shared testing mode: saves are public for everyone.
              </div>
            ) : (
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: '#999', cursor: 'pointer', marginTop: 4 }}>
                <input
                  type="checkbox"
                  checked={savePublic}
                  onChange={e => setSavePublic(e.target.checked)}
                  style={{ accentColor: accentColor || '#2a5a8a' }}
                />
                Share publicly
              </label>
            )}
            {saveError && (
              <div role="alert" style={{ color: '#e59a9a', fontSize: '0.72rem', marginTop: 6 }}>
                {saveError}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
              <button
                disabled={saveBusy} onClick={() => setShowSaveDialog(false)}
                style={{
                  ...dropdownStyles.dialogBtn,
                  background: 'rgba(255,255,255,0.05)',
                  borderColor: 'rgba(244,237,228,0.12)',
                  color: 'rgba(244,237,228,0.66)',
                }}
              >
                Cancel
              </button>
              {canRenameSelectedPreset && (
                <button
                  onClick={handleRenameConfirm}
                  disabled={saveBusy || !saveName.trim() || saveName.trim() === selectedName}
                  style={{
                    ...dropdownStyles.dialogBtn,
                    background: saveName.trim() && saveName.trim() !== selectedName
                      ? 'rgba(214,178,111,0.14)'
                      : 'rgba(255,255,255,0.04)',
                    borderColor: saveName.trim() && saveName.trim() !== selectedName
                      ? 'rgba(214,178,111,0.34)'
                      : 'rgba(255,255,255,0.08)',
                    color: saveName.trim() && saveName.trim() !== selectedName
                      ? '#d6b26f'
                      : 'rgba(244,237,228,0.32)',
                  }}
                  title="Rename the selected preset without changing its preset ID"
                >
                  Rename
                </button>
              )}
              <button
                onClick={handleSaveConfirm}
                disabled={saveBusy || authoring.blocked || !saveName.trim()}
                style={{
                  ...dropdownStyles.dialogBtn,
                  background: 'rgba(184,224,255,0.14)',
                  borderColor: 'rgba(184,224,255,0.34)',
                  color: '#B8E0FF',
                }}
              >
                {saveBusy ? 'Saving…' : saveVersion ? 'Save version' : 'Save copy'}
              </button>
            </div>
          </div>
        </StudioDialog>
      )}
    </>
  );
};
