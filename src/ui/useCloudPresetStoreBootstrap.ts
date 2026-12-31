import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import { privateStudioCloudRequested } from '../cloud/config';
import type { AuthenticatedPresetStore } from '../presets/studioCloudBootstrap';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { IPresetStore } from '../presets/PresetStore';
import type { PresetEntry } from '../presets/types';

type AutoStartPresetSource = 'prefetch' | 'load';

type UseCloudPresetStoreBootstrapOptions<TSavedPreset> = {
  cloudEnabled: boolean;
  defaultAutoStartPresetName: string;
  shouldInitializeCloudPresetStore: boolean;
  cloudPresetAllowed: boolean;
  entryToSavedPreset: (entry: PresetEntry, freshness?: 'highest') => TSavedPreset | null;
  onCloudAutoStartPreset: (preset: TSavedPreset | null, source: AutoStartPresetSource) => void;
};

type CloudPresetStoreBootstrap<TSavedPreset> = {
  cloudPresetStoreReadyPromiseRef: MutableRefObject<Promise<void>>;
  loadCloudAutoStartPreset: () => Promise<TSavedPreset | null>;
  loadCloudAutoStartPresetStrict: () => Promise<TSavedPreset>;
};

type CachedCloudAutoStartPreset<TSavedPreset> = {
  preset: TSavedPreset | null;
  entryName: string | null;
};


export function useCloudPresetStoreBootstrap<TSavedPreset>({
  cloudEnabled,
  defaultAutoStartPresetName,
  shouldInitializeCloudPresetStore,
  cloudPresetAllowed,
  entryToSavedPreset,
  onCloudAutoStartPreset,
}: UseCloudPresetStoreBootstrapOptions<TSavedPreset>): CloudPresetStoreBootstrap<TSavedPreset> {
  const cloudPresetStoreRef = useRef<AuthenticatedPresetStore | null>(null);
  const authOwnerRef=useRef<string|null>(null);
  const authGenerationRef=useRef(0);
  const authSubscriptionRef=useRef<{unsubscribe():void}|null>(null);
  const clientRef=useRef<SupabaseClient|null>(null);
  const replaceHybridRef=useRef<(()=>void)|null>(null);
  const cloudAutoStartStoreInitPromiseRef = useRef<Promise<IPresetStore | null> | null>(null);
  const cloudAutoStartPresetInFlightRef = useRef<Promise<CachedCloudAutoStartPreset<TSavedPreset>> | null>(null);
  const cloudAutoStartLoadLogRef = useRef<string | null>(null);
  const cloudPresetStoreReadyRef = useRef(!cloudPresetAllowed);
  const cloudPresetStoreReadyResolveRef = useRef<(() => void) | null>(null);
  const cloudPresetStoreReadyPromiseRef = useRef<Promise<void> | null>(null);

  if (cloudPresetStoreReadyPromiseRef.current === null) {
    cloudPresetStoreReadyPromiseRef.current = cloudPresetStoreReadyRef.current
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          cloudPresetStoreReadyResolveRef.current = resolve;
        });
  }

  const markCloudPresetStoreReady = useCallback(() => {
    if (cloudPresetStoreReadyRef.current) return;
    cloudPresetStoreReadyRef.current = true;
    cloudPresetStoreReadyResolveRef.current?.();
    cloudPresetStoreReadyResolveRef.current = null;
  }, []);

  const ensureCloudAutoStartPresetStore = useCallback(async (): Promise<IPresetStore | null> => {
    if (!cloudPresetAllowed) return null;
    if (cloudPresetStoreRef.current) return cloudPresetStoreRef.current;
    if (!cloudAutoStartStoreInitPromiseRef.current) {
      cloudAutoStartStoreInitPromiseRef.current=(async()=>{
        const {ensureCloudAnonymousSession,getSupabase}=await import('../cloud/supabase');
        const {createAuthenticatedPresetStore}=await import('../presets/studioCloudBootstrap');
        const client=getSupabase();if(!client)return null;clientRef.current=client;
        const store=await createAuthenticatedPresetStore(client);
        const setOwner=(id:string|null,anonymous=false)=>{
          store.setUserId(id,anonymous);
          if(authOwnerRef.current!==id){authOwnerRef.current=id;authGenerationRef.current++;cloudAutoStartPresetInFlightRef.current=null;cloudAutoStartLoadLogRef.current=null;replaceHybridRef.current?.();}
        };
        const session=await ensureCloudAnonymousSession(client);setOwner(session?.id??null,session?.isAnonymous??false);
        authSubscriptionRef.current?.unsubscribe();authSubscriptionRef.current=client.auth.onAuthStateChange((_event,next)=>{setOwner(next?.user.id??null,next?.user.is_anonymous??false);}).data.subscription;
        cloudPresetStoreRef.current=store;return store;
      })().catch(error=>{cloudAutoStartStoreInitPromiseRef.current=null;throw error;});
    }
    return cloudAutoStartStoreInitPromiseRef.current;
  },[cloudPresetAllowed]);

  const readCloudAutoStartPreset = useCallback(async (): Promise<CachedCloudAutoStartPreset<TSavedPreset>> => {
    if(!cloudEnabled||!cloudPresetAllowed)return {preset:null,entryName:null};
    const store=await ensureCloudAutoStartPresetStore();if(!store)return {preset:null,entryName:null};
    const client=clientRef.current;if(!client)throw new Error('Cloud session unavailable');
    const initial=await client.auth.getSession();const owner=initial.data.session?.user.id??null;
    const generation=authGenerationRef.current;
    if(owner!==authOwnerRef.current)throw new Error('Authenticated preset session changed');
    if(cloudAutoStartPresetInFlightRef.current)return cloudAutoStartPresetInFlightRef.current;
    const request=(async()=>{
      const entry=await store.load('state',defaultAutoStartPresetName,'global');
      const current=await client.auth.getSession();
      if(authGenerationRef.current!==generation||(current.data.session?.user.id??null)!==owner)throw new Error('Authenticated preset session changed');
      return {preset:entry?entryToSavedPreset(entry,'highest'):null,entryName:entry?.name??null};
    })().finally(()=>{if(cloudAutoStartPresetInFlightRef.current===request)cloudAutoStartPresetInFlightRef.current=null;});
    cloudAutoStartPresetInFlightRef.current=request;return request;
  },[cloudEnabled,cloudPresetAllowed,defaultAutoStartPresetName,ensureCloudAutoStartPresetStore,entryToSavedPreset]);

  useEffect(()=>{
    if(!shouldInitializeCloudPresetStore){markCloudPresetStoreReady();return;}
    let cancelled=false;
    void(async()=>{
      try{
        const {LocalStoragePresetStore,HybridPresetStore,setPresetStore}=await import('../presets');
        const cloud=await ensureCloudAutoStartPresetStore();if(cancelled)return;
        if(!cloud){markCloudPresetStoreReady();return;}
        const local=new LocalStoragePresetStore();
        // New owner generation replaces the observable store so stale catalog
        // summaries can't survive a sign-out into another owner's session.
        replaceHybridRef.current=()=>{if(!cancelled)setPresetStore(new HybridPresetStore(local,cloud,privateStudioCloudRequested()));};
        replaceHybridRef.current();markCloudPresetStoreReady();
      }catch(error){if(!cancelled){markCloudPresetStoreReady();console.warn('Cloud preset store initialization failed:',error);}}
    })();
    return()=>{cancelled=true;replaceHybridRef.current=null;};
  },[markCloudPresetStoreReady,shouldInitializeCloudPresetStore,ensureCloudAutoStartPresetStore]);
  useEffect(()=>()=>{authSubscriptionRef.current?.unsubscribe();authSubscriptionRef.current=null;authGenerationRef.current++;cloudAutoStartPresetInFlightRef.current=null;},[]);

  const loadCloudAutoStartPresetStrict = useCallback(async (): Promise<TSavedPreset> => {
    const { preset, entryName } = await readCloudAutoStartPreset();
    if (!preset) {
      throw new Error(`Cloud preset "${defaultAutoStartPresetName}" is unavailable.`);
    }

    onCloudAutoStartPreset(preset, 'load');
    const logKey = entryName ?? presetNameForLog(preset) ?? defaultAutoStartPresetName;
    if (cloudAutoStartLoadLogRef.current !== logKey) {
      cloudAutoStartLoadLogRef.current = logKey;
      console.log(`[App] Loaded latest cloud auto-start preset: ${logKey}`);
    }

    return preset;
  }, [
    defaultAutoStartPresetName,
    onCloudAutoStartPreset,
    readCloudAutoStartPreset,
  ]);

  const loadCloudAutoStartPreset = useCallback(async (): Promise<TSavedPreset | null> => {
    try {
      return await loadCloudAutoStartPresetStrict();
    } catch (error) {
      console.warn('Failed to load latest cloud auto-start preset:', error);
      return null;
    }
  }, [
    loadCloudAutoStartPresetStrict,
  ]);

  return {
    cloudPresetStoreReadyPromiseRef: cloudPresetStoreReadyPromiseRef as MutableRefObject<Promise<void>>,
    loadCloudAutoStartPreset,
    loadCloudAutoStartPresetStrict,
  };
}

function presetNameForLog(preset: unknown): string | null {
  if (!preset || typeof preset !== 'object' || !('name' in preset)) return null;
  const value = (preset as { name?: unknown }).name;
  return typeof value === 'string' ? value : null;
}

