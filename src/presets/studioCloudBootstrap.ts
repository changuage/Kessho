import type { SupabaseClient } from '@supabase/supabase-js';
import type { IPresetStore } from './PresetStore';
import { privateStudioCloudRequested } from '../cloud/config';
export interface AuthenticatedPresetStore extends IPresetStore {setUserId(userId:string|null,anonymous?:boolean):void}
export async function createAuthenticatedPresetStore(client:SupabaseClient):Promise<AuthenticatedPresetStore>{
  const {SupabasePresetStore}=await import('./SupabasePresetStore');
  if(!privateStudioCloudRequested())return new SupabasePresetStore(client);
  const [{StudioGraphPresetStoreV3},{StudioV3PresetFacade},{StudioPrivateRoutingStore},{StudioJourneyStoreV3}]=await Promise.all([import('./StudioGraphPresetStoreV3'),import('./StudioV3PresetFacade'),import('./StudioPrivateRoutingStore'),import('./StudioJourneyStoreV3')]);
  // Deliberately never substitute legacy writes if the requested V3 schema,
  // preservation or migration capability is unavailable. The routing store
  // checks readiness before every authenticated owner generation.
  const graph=new StudioGraphPresetStoreV3(client);return new StudioPrivateRoutingStore(new StudioV3PresetFacade(graph),new SupabasePresetStore(client,{sharedPresetTestMode:false,preserveVisibleIdentities:true}),new StudioJourneyStoreV3(client,graph));
}
