// src/presets/HybridPresetStore.ts
// Combines local stock presets with cloud-backed user presets.
// - in shared mode, Supabase is authoritative for every preset, including stock
// - outside shared mode, stock/factory presets stay local-only
// - non-stock presets use cloud as the source of truth when cloud is available
// - list() merges local stock with cloud presets, deduplicating by name
// - load() prefers cloud, then falls back to local stock

import type {
  PresetEntry,
  PresetLevel,
  PresetMetadataPatch,
  PresetMetadataUpdateOptions,
  PresetReferenceCandidate,
  PresetRenameIdentity,
  PresetSummary,
} from './types';
import { loadPresetHistoryPage, PresetDataIntegrityError, type IPresetStore,type PresetArchiveRestoreOptions } from './PresetStore';
import { PRESET_DELETE_ENABLED, SHARED_PRESET_TEST_MODE } from './sharedMode';

function comparePresetSummaryPriority(left: PresetSummary, right: PresetSummary): number {
  const rank = (preset: PresetSummary) => {
    switch (preset.library) {
      case 'cloud': return 3;
      case 'user': return 2;
      case 'stock':
      default: return 1;
    }
  };
  const rankDiff = rank(left) - rank(right);
  if (rankDiff !== 0) return rankDiff;
  if (
    left.remoteId
    && right.remoteId
    && left.updatedAtRevision
    && right.updatedAtRevision
    && left.updatedAtRevision !== right.updatedAtRevision
  ) {
    return left.updatedAtRevision.localeCompare(right.updatedAtRevision);
  }
  return (left.updatedAt ?? 0) - (right.updatedAt ?? 0);
}

function normalizePresetName(name: string): string {
  return name.trim().toLowerCase();
}

function dedupePresetSummariesByName(presets: PresetSummary[]): PresetSummary[] {
  const byName = new Map<string, PresetSummary>();
  for (const preset of presets) {
    const key = normalizePresetName(preset.name);
    const existing = byName.get(key);
    if (!existing || comparePresetSummaryPriority(existing, preset) < 0) {
      byName.set(key, preset);
    }
  }
  return Array.from(byName.values());
}

export class HybridPresetStore implements IPresetStore {
  constructor(
    private local: IPresetStore,
    private cloud: IPresetStore | null,
    private preserveDeviceLibrary=false,
  ) {}

  /** Replace the cloud store (e.g. when auth state changes) */
  setCloudStore(cloud: IPresetStore | null): void {
    this.cloud = cloud;
  }

  private isCloudManagedEntry(entry: PresetEntry): boolean {
    if(this.preserveDeviceLibrary)return !!this.cloud&&entry.author!=='factory'&&entry.library!=='stock';
    if (SHARED_PRESET_TEST_MODE) return !!this.cloud;
    return !!this.cloud && entry.author !== 'factory' && entry.library !== 'stock';
  }

  private cloudBackedSummary(summary: PresetSummary): PresetSummary {
    return {
      ...summary,
      library: summary.library === 'stock' ? 'stock' : 'cloud',
    };
  }

  private async deleteLocalMutableMirror(
    type: PresetLevel,
    name: string,
    scope?: string,
  ): Promise<void> {
    if(this.preserveDeviceLibrary)return; // Device copies are never inferred disposable.
    const localEntry = await this.local.load(type, name, scope);
    if (!localEntry || localEntry.author === 'factory' || localEntry.library === 'stock') return;
    await this.local.delete(type, name, scope);
  }

  async save(entry: PresetEntry,options?:import('./PresetStore').PresetStoreSaveOptions): Promise<void | PresetEntry> {
    if(this.preserveDeviceLibrary&&entry.id&&!entry.remoteId){const device=await this.local.loadById(entry.id);if(device&&!device.remoteId)return this.local.save(entry);}
    if (this.isCloudManagedEntry(entry)) {
      const confirmed=await this.cloud!.save(entry,options);
      await this.deleteLocalMutableMirror(
        entry.type,
        entry.name,
        entry.scope ?? entry.engine ?? entry.source,
      );
      return confirmed;
    }

    return this.local.save(entry);
  }

  async load(type: PresetLevel, name: string, scope?: string, version?: number): Promise<PresetEntry | null> {
    if (this.cloud) {
      try {
        const cloudEntry = await this.cloud.load(type, name, scope, version);
        if (cloudEntry) {
          if(this.preserveDeviceLibrary){const device=await this.local.load(type,name,scope,version);if(device&&device.author!=='factory'&&device.library!=='stock'&&(device.id??device.name)!==(cloudEntry.remoteId??cloudEntry.id??cloudEntry.name))throw new PresetDataIntegrityError(['Both device and cloud contain this name; select a stable ID or explicitly switch libraries']);}
          return cloudEntry;
        }
        if (SHARED_PRESET_TEST_MODE) return null;
      } catch (e) {
        if (this.preserveDeviceLibrary || e instanceof PresetDataIntegrityError) throw e;
        console.warn('Cloud load failed:', e);
        if (SHARED_PRESET_TEST_MODE) return null;
      }
    }

    const local = await this.local.load(type, name, scope, version);
    if (local && (this.preserveDeviceLibrary || local.library === 'stock' || local.author === 'factory')) return local;
    return this.cloud ? null : local;
  }

  async resolveStudioJourneySession(entryId:string,versionId:string){if(!this.cloud?.resolveStudioJourneySession)throw new PresetDataIntegrityError(['Private exact Journey backend unavailable']);return this.cloud.resolveStudioJourneySession(entryId,versionId);}
  async getStudioSceneJourneyUsage(sceneEntryId:string){if(!this.cloud?.getStudioSceneJourneyUsage)throw new PresetDataIntegrityError(['Private Journey usage backend unavailable']);return this.cloud.getStudioSceneJourneyUsage(sceneEntryId);}
  async pinStudioJourneysAndTrashScene(sceneEntryId:string,expectedEditToken:string,journeys:{entryId:string;expectedHeadVersionId:string;expectedEditToken:string}[]){if(!this.cloud?.pinStudioJourneysAndTrashScene)throw new PresetDataIntegrityError(['Private atomic Journey pin/trash backend unavailable']);return this.cloud.pinStudioJourneysAndTrashScene(sceneEntryId,expectedEditToken,journeys);}
  async loadHistoryPage(id:string,before:number|null=null,limit=5):Promise<PresetEntry|null>{const device=await this.local.loadById(id);if(device&&!device.remoteId&&(this.preserveDeviceLibrary||!this.cloud||device.library==='stock'||device.author==='factory'))return loadPresetHistoryPage(this.local,id,before,limit);if(this.cloud)return loadPresetHistoryPage(this.cloud,id,before,limit);return loadPresetHistoryPage(this.local,id,before,limit);}
  async restoreStudioVersion(id:string,revision:number):Promise<PresetEntry>{if(!this.cloud?.restoreStudioVersion)throw new PresetDataIntegrityError(['Private exact historical restore unavailable']);return this.cloud.restoreStudioVersion(id,revision);}
  async loadStudioSceneVersion(entryId:string,versionId:string|null):Promise<PresetEntry|null>{if(!this.cloud?.loadStudioSceneVersion)throw new PresetDataIntegrityError(['Private exact scene version backend unavailable']);return this.cloud.loadStudioSceneVersion(entryId,versionId);}
  async loadById(id: string, version?: number): Promise<PresetEntry | null> {
    if(this.preserveDeviceLibrary){const device=await this.local.loadById(id,version);if(device&&!device.remoteId)return device;}
    if (this.cloud) {
      try {
        const cloudEntry = await this.cloud.loadById(id, version);
        if (cloudEntry) return cloudEntry;
        if (SHARED_PRESET_TEST_MODE) return null;
      } catch (e) {
        if (this.preserveDeviceLibrary || e instanceof PresetDataIntegrityError) throw e;
        console.warn('Cloud id load failed:', e);
        if (SHARED_PRESET_TEST_MODE) return null;
      }
    }

    const local = await this.local.loadById(id, version);
    if (local && (local.library === 'stock' || local.author === 'factory')) return local;
    return this.cloud ? null : local;
  }

  async list(type: PresetLevel, scope?: string): Promise<PresetSummary[]> {
    const localList = await this.local.list(type, scope);
    if (!this.cloud) return localList;

    let cloudList: PresetSummary[] = [];
    try {
      cloudList = await this.cloud.list(type, scope);
    } catch (e) {
      console.warn('Cloud list failed:', e);
      if(this.preserveDeviceLibrary)throw e;
      if (SHARED_PRESET_TEST_MODE) return [];
      return this.preserveDeviceLibrary?localList:dedupePresetSummariesByName(localList.filter(p => p.library === 'stock'));
    }

    if (SHARED_PRESET_TEST_MODE) {
      return dedupePresetSummariesByName(cloudList.map(summary => this.cloudBackedSummary(summary)))
        .sort((a, b) => a.name.localeCompare(b.name));
    }

    const merged: PresetSummary[] = [
      ...cloudList.map(cp => this.cloudBackedSummary(cp)),
      ...localList.filter(p => this.preserveDeviceLibrary || p.library === 'stock'),
    ];

    const visible=this.preserveDeviceLibrary?[...new Map(merged.map(p=>[p.remoteId??p.id??`${p.library}:${p.type}:${p.scope}:${p.name}`,p])).values()]:dedupePresetSummariesByName(merged);
    return visible.sort((a, b) => {
      if (a.library !== b.library) {
        if (a.library === 'cloud') return -1;
        if (b.library === 'cloud') return 1;
        if (a.library === 'user') return -1;
        if (b.library === 'user') return 1;
      }
      return a.name.localeCompare(b.name);
    });
  }

  async delete(type: PresetLevel, name: string, scope?: string): Promise<void> {
    if(this.preserveDeviceLibrary){const selected=await this.load(type,name,scope);if(!selected)return;const id=selected.remoteId??selected.id;const local=id?await this.local.loadById(id):null;if(local&&!local.remoteId){await this.local.delete(type,name,scope);return;}if(!this.cloud)throw new Error('Private cloud library unavailable');await this.cloud.delete(type,name,scope);return;}
    if (!PRESET_DELETE_ENABLED) {
      console.warn('Shared preset delete is disabled in testing mode:', type, scope ?? '', name);
      return;
    }

    if (SHARED_PRESET_TEST_MODE) {
      if (!this.cloud) {
        throw new Error('Cloud preset delete is unavailable in shared preset mode.');
      }
      await this.cloud.delete(type, name, scope);
      await this.deleteLocalMutableMirror(type, name, scope);
      return;
    }

    if (this.cloud) {
      await this.cloud.delete(type, name, scope);
      await this.deleteLocalMutableMirror(type, name, scope);
      return;
    }
    await this.local.delete(type, name, scope);
  }

  async rename(
    type: PresetLevel,
    name: string,
    nextName: string,
    scope?: string,
    identity?: PresetRenameIdentity,
  ): Promise<PresetEntry | null> {
    const trimmedName = nextName.trim();
    if (!trimmedName) return null;
    if(this.preserveDeviceLibrary){const selected=await this.load(type,name,scope);if(!selected)return null;const id=selected.remoteId??selected.id;const local=id?await this.local.loadById(id):null;if(local&&!local.remoteId)return this.local.rename(type,name,trimmedName,scope,identity);if(!this.cloud)throw new Error('Private cloud library unavailable');return this.cloud.rename(type,name,trimmedName,scope,identity);}

    if (this.cloud) {
      const cloudEntry = await this.cloud.load(type, name, scope);
      if (cloudEntry) {
        const renamed = await this.cloud.rename(type, name, trimmedName, scope, identity);
        await this.deleteLocalMutableMirror(type, name, scope);
        return renamed;
      }
      if (SHARED_PRESET_TEST_MODE) return null;
    }

    return this.local.rename(type, name, trimmedName, scope, identity);
  }

  async updateMetadata(
    type: PresetLevel,
    name: string,
    metadata: PresetMetadataPatch,
    scope?: string,
    options?: PresetMetadataUpdateOptions,
  ): Promise<boolean> {
    if(this.preserveDeviceLibrary&&options?.targetId){const device=await this.local.loadById(options.targetId);if(device&&!device.remoteId)return this.local.updateMetadata(type,device.name,metadata,scope,options);if(!this.cloud)throw new Error('Private cloud library unavailable');return this.cloud.updateMetadata(type,name,metadata,scope,options);}
    if (this.cloud) {
      const updated = await this.cloud.updateMetadata(type, name, metadata, scope, options);
      if (updated) {
        await this.deleteLocalMutableMirror(type, name, scope);
        return true;
      }
      if (SHARED_PRESET_TEST_MODE) return false;
    }

    return this.local.updateMetadata(type, name, metadata, scope, options);
  }

  async exists(type: PresetLevel, name: string, scope?: string): Promise<boolean> {
    if(this.preserveDeviceLibrary)return !!await this.load(type,name,scope);
    if (this.cloud) {
      try {
        if (await this.cloud.exists(type, name, scope)) return true;
        if (SHARED_PRESET_TEST_MODE) return false;
      } catch {
        if (SHARED_PRESET_TEST_MODE) return false;
        const local = await this.local.load(type, name, scope);
        return !!local && (local.library === 'stock' || local.author === 'factory');
      }
    }

    const local = await this.local.load(type, name, scope);
    return !!local && (local.library === 'stock' || local.author === 'factory');
  }

  async findReferences(type: PresetLevel, name: string): Promise<string[]> {
    const [local, cloud] = await Promise.all([
      this.local.findReferences(type, name),
      this.cloud?.findReferences(type, name) ?? Promise.resolve([]),
    ]);
    return [...new Set([...local, ...cloud])];
  }

  async findCurrentReferenceCandidates(
    type: PresetLevel,
    targetId: string | undefined,
    targetName: string,
  ): Promise<PresetReferenceCandidate[]> {
    const [local, cloud] = await Promise.all([
      this.local.findCurrentReferenceCandidates(type, targetId, targetName),
      this.cloud?.findCurrentReferenceCandidates(type, targetId, targetName) ?? Promise.resolve([]),
    ]);
    const candidates = new Map<string, PresetReferenceCandidate>();
    for (const candidate of [...local, ...cloud]) {
      const key = candidate.id ?? candidate.name.trim().toLowerCase();
      const existing = candidates.get(key);
      if (!existing || (
        candidate.updatedAtRevision
        && (!existing.updatedAtRevision || candidate.updatedAtRevision > existing.updatedAtRevision)
      )) {
        candidates.set(key, candidate);
      }
    }
    return [...candidates.values()];
  }

  async getStorageUsed(): Promise<{ bytes: number; count: number }> {
    if (this.cloud) return this.cloud.getStorageUsed();
    return this.local.getStorageUsed();
  }

  async trashStudioEntry(id:string,expectedEditToken:string){if(!this.cloud?.trashStudioEntry)throw new PresetDataIntegrityError(['Private exact Trash backend unavailable']);return this.cloud.trashStudioEntry(id,expectedEditToken);}
  async listStudioTrash(){if(!this.cloud?.listStudioTrash)throw new PresetDataIntegrityError(['Private Studio Trash unavailable']);return this.cloud.listStudioTrash();}
  async restoreStudioTrash(id:string,expectedEditToken:string,options:{name?:string;pinTrashedTargets?:boolean}){if(!this.cloud?.restoreStudioTrash)throw new PresetDataIntegrityError(['Private Studio Trash unavailable']);return this.cloud.restoreStudioTrash(id,expectedEditToken,options);}
  async exportAll(): Promise<Blob> {
    if (this.cloud) return this.cloud.exportAll();
    return this.local.exportAll();
  }

  async importAll(json: string,options?:PresetArchiveRestoreOptions): Promise<number> {
    if (this.cloud) return this.cloud.importAll(json,options);
    return this.local.importAll(json);
  }
}
