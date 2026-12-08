import { MediaAsset, ProjectState } from '../types/editor';

const DB_NAME = 'KinoCutStudioDB';
const DB_VERSION = 1;
const PROJECTS_STORE = 'projects';
const ASSETS_STORE = 'assets';

export interface StoredAssetRecord {
  id: string;
  projectId: string;
  asset: MediaAsset;
  blob: Blob;
}

export class ProjectManager {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private openDB(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
          db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(ASSETS_STORE)) {
          const store = db.createObjectStore(ASSETS_STORE, { keyPath: 'id' });
          store.createIndex('projectId', 'projectId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
    });
    return this.dbPromise;
  }

  async saveProject(project: ProjectState): Promise<void> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readwrite');
      tx.objectStore(PROJECTS_STORE).put({ ...project, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async saveAssetBlob(projectId: string, asset: MediaAsset, blob: Blob): Promise<void> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(ASSETS_STORE, 'readwrite');
      const record: StoredAssetRecord = { id: asset.id, projectId, asset, blob };
      tx.objectStore(ASSETS_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async deleteAssetBlob(assetId: string): Promise<void> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(ASSETS_STORE, 'readwrite');
      tx.objectStore(ASSETS_STORE).delete(assetId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async loadLatestProject(): Promise<{
    project: ProjectState | null;
    assets: StoredAssetRecord[];
  }> {
    const db = await this.openDB();
    const projects = await new Promise<ProjectState[]>((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readonly');
      const req = tx.objectStore(PROJECTS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as ProjectState[]) || []);
      req.onerror = () => reject(req.error);
    });

    if (projects.length === 0) return { project: null, assets: [] };
    projects.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const latest = projects[0];

    const assets = await new Promise<StoredAssetRecord[]>((resolve, reject) => {
      const tx = db.transaction(ASSETS_STORE, 'readonly');
      const idx = tx.objectStore(ASSETS_STORE).index('projectId');
      const req = idx.getAll(latest.id);
      req.onsuccess = () => resolve((req.result as StoredAssetRecord[]) || []);
      req.onerror = () => reject(req.error);
    });

    return { project: latest, assets };
  }

  async clearProjectData(projectId: string): Promise<void> {
    const db = await this.openDB();
    const assets = await new Promise<StoredAssetRecord[]>((resolve, reject) => {
      const tx = db.transaction(ASSETS_STORE, 'readonly');
      const idx = tx.objectStore(ASSETS_STORE).index('projectId');
      const req = idx.getAll(projectId);
      req.onsuccess = () => resolve((req.result as StoredAssetRecord[]) || []);
      req.onerror = () => reject(req.error);
    });

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([PROJECTS_STORE, ASSETS_STORE], 'readwrite');
      tx.objectStore(PROJECTS_STORE).delete(projectId);
      const assetStore = tx.objectStore(ASSETS_STORE);
      for (const a of assets) {
        assetStore.delete(a.id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}
