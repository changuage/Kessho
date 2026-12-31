import { useEffect, useMemo } from 'react';
import { productEngine } from '../audio/product/ProductEngineProxy';
import {
  filterDawOutputRoutingConfigForSources,
  saveDawOutputDeviceSelection,
  saveDawOutputRoutingConfig,
  sanitizeDawOutputDeviceSelection,
  sanitizeDawOutputRoutingConfig,
  type DawOutputDeviceSelection,
  type DawOutputRoutingConfig,
  type DawOutputSourceId,
} from '../audio/dawOutputRouting';
import { getActiveDawOutputSourceIds } from '../ui/routing';
import type { SliderState } from '../ui/state';

interface ProductDawOutputSyncOptions {
  productRuntimeCore: boolean;
  state: SliderState;
  dawOutputRouting: DawOutputRoutingConfig;
  dawOutputDevice: DawOutputDeviceSelection;
}

export function useProductDawOutputSync({
  productRuntimeCore,
  state,
  dawOutputRouting,
  dawOutputDevice,
}: ProductDawOutputSyncOptions): void {
  const productRuntimeActive = productRuntimeCore;
  // The registry owns source-enable predicates, including Earth family
  // masters and new slots. Compare its resulting stable ID list rather than
  // duplicating a field dependency list that silently becomes stale.
  const activeSourceKey = productRuntimeActive ? getActiveDawOutputSourceIds(state).join('|') : '';
  const activeDawOutputSources = useMemo(
    () => activeSourceKey ? activeSourceKey.split('|') as DawOutputSourceId[] : [],
    [activeSourceKey],
  );

  useEffect(() => {
    const config = sanitizeDawOutputRoutingConfig(dawOutputRouting);
    saveDawOutputRoutingConfig(config);
    if (!productRuntimeActive) return;
    productEngine.setDawOutputRouting(filterDawOutputRoutingConfigForSources(config, activeDawOutputSources));
  }, [activeDawOutputSources, dawOutputRouting, productRuntimeActive]);

  useEffect(() => {
    const selection = sanitizeDawOutputDeviceSelection(dawOutputDevice);
    saveDawOutputDeviceSelection(selection);
    if (!productRuntimeActive) return;
    void productEngine.setDawOutputDeviceId(selection.deviceId || null).catch((error: unknown) => {
      console.warn('DAW output device selection failed:', error);
    });
  }, [dawOutputDevice, productRuntimeActive]);
}
