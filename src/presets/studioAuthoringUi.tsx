import { studioOnly } from '../ui/creativeFx/studioSession';
import type { SliderState } from '../ui/state';
import type { PresetLevel } from './types';
import { studioAuthoringIssues, studioAuthoringOmissions, studioAuthoringNotice, projectStudioAuthoringData } from './studioAuthoringCompatibility';
import { presetValuesEqual } from './presetUtils';

export function studioAuthoringUiStatus(type: PresetLevel, scope: string | undefined, state: SliderState, enabled = studioOnly) {
  const data = state as unknown as Record<string, unknown>;
  const issues = enabled ? studioAuthoringIssues(type, scope, data) : [];
  const omissions = enabled && type === 'state' ? studioAuthoringOmissions(type, scope, data) : [];
  return {
    issues, omissions,
    blocked: issues.length > 0,
    message: issues.length ? studioAuthoringNotice(issues) : '',
    omissionMessage: omissions.length ? `Disabled Original FX will be left out of the new preset: ${omissions.join(', ')}. The stored original is unchanged.` : '',
  };
}

/** A passive notice, not a blocking playback action or a renderer conversion. */
export function StudioAuthoringStatus({ state, enabled = studioOnly }: {state: SliderState; enabled?: boolean}) {
  const status = studioAuthoringUiStatus('state', 'global', state, enabled);
  if (!status.blocked && !status.omissions.length) return null;
  return <div className="studio-authoring-status" role="status" aria-live="polite" aria-label="Preset saving compatibility">
    {status.blocked
      ? <><strong>Original FX · playback available.</strong> New saves require Studio setup or turning off Original FX: {status.issues.join(', ')}.</>
      : <><strong>Original FX off.</strong> New saves omit {status.omissions.join(', ')}.</>}
  </div>;
}

/** Only an already-sparse, explicitly off authored revision may compare in
 * the save projection. Ordinary historical Original recall stays exact. */
export function compareStudioAuthoringProjection(type: PresetLevel, scope: string | undefined, rawStored: Record<string, unknown> | null, _canonicalStored: Record<string, unknown>, current: Record<string, unknown>, enabled = studioOnly): [Record<string, unknown>, Record<string, unknown>] | null {
  if (!enabled || type !== 'state' || !rawStored) return null;
  if (studioAuthoringIssues(type, scope, rawStored).length || studioAuthoringIssues(type, scope, current).length) return null;
  const stored = projectStudioAuthoringData(type, scope, rawStored);
  if (!stored.omitted.length || !presetValuesEqual(stored.data, rawStored)) return null;
  // The saved exact authored projection already uses the caller’s optimized
  // extractor. Rehydrating it through DEFAULT_STATE can invent derived Pad
  // and Nature defaults that the same live extractor correctly omits.
  return [stored.data, projectStudioAuthoringData(type, scope, current).data];
}
