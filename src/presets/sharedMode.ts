import { isCloudEnabled, privateStudioCloudRequested } from '../cloud/config';

// Temporary shared preset testing mode.
// When enabled, presets use the cloud store as the single source of truth,
// and all saves are public.

// Studio saves live on this device. Do not grant the cloud curator's
// overwrite/delete privileges to users browsing the bundled stock bank.
export const SHARED_PRESET_TEST_MODE = import.meta.env?.VITE_KESSHO_CREATIVE_FX_PREVIEW !== 'true' && !privateStudioCloudRequested();

// Shared mode still needs manual cleanup while the preset library is curated
// by one maintainer.
export const PRESET_DELETE_ENABLED = true;

/** The private creative-FX Preview intentionally runs its own local library.
 * Treat the bare Preview URL like the familiar explicit localPresets route,
 * without changing the normal production web/cloud selection. */
export function shouldUseLocalPresetLibrary(search: string, creativePreview: boolean, explicitStudioCloud=false): boolean {
  return (creativePreview && !explicitStudioCloud) || new URLSearchParams(search).get('localPresets') === '1';
}

export function isLocalPresetStoreOverride(): boolean {
  return typeof window !== 'undefined' && shouldUseLocalPresetLibrary(
    window.location.search, import.meta.env?.VITE_KESSHO_CREATIVE_FX_PREVIEW === 'true', privateStudioCloudRequested(),
  );
}

export function canSharePresets(): boolean {
  return !privateStudioCloudRequested() && !isLocalPresetStoreOverride() && isCloudEnabled();
}

export function isSharedPresetCloudOnlyMode(): boolean {
  return SHARED_PRESET_TEST_MODE && canSharePresets();
}
