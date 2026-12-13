const DB_NAME = 'mathglass_media_v1';
const DB_VERSION = 1;
const STORE_TRACKS = 'custom_tracks';
const STORE_WALLPAPERS = 'wallpapers';

let dbPromise = null;

function hasIndexedDb() {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openMediaDb() {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_TRACKS)) {
          db.createObjectStore(STORE_TRACKS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_WALLPAPERS)) {
          db.createObjectStore(STORE_WALLPAPERS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => resolve(null);
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

async function runTx(storeName, mode, worker) {
  const db = await openMediaDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      let out;
      const req = worker(store);
      if (req && typeof req === 'object' && 'onsuccess' in req) {
        req.onsuccess = () => { out = req.result; };
        req.onerror = () => resolve(null);
      }
      tx.oncomplete = () => resolve(out === undefined ? true : out);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Lists all saved user-imported audio tracks sorted by creation order.
 * @returns {Promise<Array<{id: string, title: string, artist: string, mimeType: string, blob: Blob, createdAt: number}>>}
 */
export async function listCustomTracks() {
  const res = await runTx(STORE_TRACKS, 'readonly', store => store.getAll());
  if (!Array.isArray(res)) return [];
  return res.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

/**
 * Persists a user-imported audio track blob in IndexedDB.
 * @param {{id: string, title: string, artist: string, mimeType: string, blob: Blob, createdAt: number}} record
 * @returns {Promise<boolean>}
 */
export async function saveCustomTrack(record) {
  if (!record?.id || !record?.blob) return false;
  const ok = await runTx(STORE_TRACKS, 'readwrite', store => store.put(record));
  return Boolean(ok);
}

/**
 * Removes a user-imported audio track by ID.
 * @param {string} id
 * @returns {Promise<boolean>}
 */
export async function deleteCustomTrack(id) {
  if (!id) return false;
  const ok = await runTx(STORE_TRACKS, 'readwrite', store => store.delete(id));
  return Boolean(ok);
}

/**
 * Lists all saved user wallpapers sorted newest first.
 * @returns {Promise<Array<{id: string, name: string, mimeType: string, blob: Blob, avgLum: number, width: number, height: number, createdAt: number}>>}
 */
export async function listWallpapers() {
  const res = await runTx(STORE_WALLPAPERS, 'readonly', store => store.getAll());
  if (!Array.isArray(res)) return [];
  return res.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

/**
 * Persists a user-imported wallpaper blob + metadata in IndexedDB.
 * @param {{id: string, name: string, mimeType: string, blob: Blob, avgLum: number, width: number, height: number, createdAt: number}} record
 * @returns {Promise<boolean>}
 */
export async function saveWallpaperRecord(record) {
  if (!record?.id || !record?.blob) return false;
  const ok = await runTx(STORE_WALLPAPERS, 'readwrite', store => store.put(record));
  return Boolean(ok);
}

/**
 * Deletes a saved wallpaper by ID.
 * @param {string} id
 * @returns {Promise<boolean>}
 */
export async function deleteWallpaperRecord(id) {
  if (!id) return false;
  const ok = await runTx(STORE_WALLPAPERS, 'readwrite', store => store.delete(id));
  return Boolean(ok);
}
