const IDB_NAME = 'mathglass_updater_fs';
const IDB_STORE = 'handles';
const IDB_KEY = 'extRootDir';

function normalizeZipEntryPath(rawPath) {
  const clean = String(rawPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.includes('\0')) return null;
  const parts = clean.split('/').filter(Boolean);
  if (!parts.length || parts.some(p => p === '.' || p === '..')) return null;
  return parts.join('/');
}

async function inflateRawBytes(compressedBytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Ο browser δεν υποστηρίζει αποσυμπίεση ZIP (DecompressionStream).');
  }
  const stream = new Blob([compressedBytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

/**
 * Extracts all file entries from a PKZIP ArrayBuffer using native `DecompressionStream('deflate-raw')`.
 * Automatically strips a shared top-level wrapper folder when all entries live inside it.
 *
 * @param {ArrayBuffer | Uint8Array} buffer
 * @returns {Promise<Array<{ path: string, data: Uint8Array }>>}
 */
export async function extractZipEntries(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate End of Central Directory (PK\x05\x06)
  const minOff = Math.max(0, bytes.length - 65557);
  let eocdOff = -1;
  for (let i = bytes.length - 22; i >= minOff; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff === -1) {
    throw new Error('Μη έγκυρο αρχείο .zip ενημέρωσης.');
  }

  const totalEntries = view.getUint16(eocdOff + 10, true);
  const cdOffset = view.getUint32(eocdOff + 16, true);
  let ptr = cdOffset;
  const rawEntries = [];
  const utf8Decoder = new TextDecoder('utf-8');

  for (let idx = 0; idx < totalEntries; idx++) {
    if (ptr + 46 > bytes.length || view.getUint32(ptr, true) !== 0x02014b50) {
      throw new Error('Κατεστραμμένη δομή .zip (Central Directory).');
    }
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOff = view.getUint32(ptr + 42, true);

    const rawName = utf8Decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (rawName.endsWith('/')) continue;
    const safePath = normalizeZipEntryPath(rawName);
    if (!safePath) {
      throw new Error(`Μη ασφαλής διαδρομή μέσα στο .zip: ${rawName}`);
    }

    if (localHeaderOff + 30 > bytes.length || view.getUint32(localHeaderOff, true) !== 0x04034b50) {
      throw new Error('Κατεστραμμένη δομή .zip (Local Header).');
    }
    const lfNameLen = view.getUint16(localHeaderOff + 26, true);
    const lfExtraLen = view.getUint16(localHeaderOff + 28, true);
    const dataStart = localHeaderOff + 30 + lfNameLen + lfExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > bytes.length) {
      throw new Error('Ελλιπή δεδομένα αρχείου μέσα στο .zip.');
    }

    const slice = bytes.subarray(dataStart, dataEnd);
    let data;
    if (method === 0) {
      data = new Uint8Array(slice);
    } else if (method === 8) {
      data = await inflateRawBytes(slice);
    } else {
      throw new Error(`Μη υποστηριζόμενη μέθοδος συμπίεσης ZIP (${method}).`);
    }

    rawEntries.push({ path: safePath, data });
  }

  if (!rawEntries.length) {
    throw new Error('Το αρχείο .zip δεν περιέχει αρχεία.');
  }

  const firstSegments = new Set(rawEntries.map(e => e.path.split('/')[0]));
  const hasRootManifest = rawEntries.some(e => e.path === 'manifest.json');
  if (!hasRootManifest && firstSegments.size === 1) {
    const prefix = `${Array.from(firstSegments)[0]}/`;
    if (rawEntries.every(e => e.path.startsWith(prefix))) {
      return rawEntries.map(e => ({ path: e.path.slice(prefix.length), data: e.data }));
    }
  }

  return rawEntries;
}

function openHandleDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
  });
}

async function getSavedDirHandle() {
  try {
    const db = await openHandleDb();
    return await new Promise(resolve => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

async function saveDirHandle(handle) {
  try {
    const db = await openHandleDb();
    await new Promise(resolve => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(handle, IDB_KEY);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); resolve(); };
    });
  } catch { }
}

async function verifyDirPermission(handle) {
  if (!handle) return false;
  try {
    if ((await handle.queryPermission?.({ mode: 'readwrite' })) === 'granted') return true;
    if ((await handle.requestPermission?.({ mode: 'readwrite' })) === 'granted') return true;
  } catch { }
  return false;
}

async function isMathGlassExtensionFolder(dirHandle) {
  try {
    await dirHandle.getFileHandle('manifest.json', { create: false });
    return true;
  } catch {
    return false;
  }
}

/**
 * Acquires or verifies a FileSystemDirectoryHandle for the extension root folder while
 * user activation is still active (before async network fetch).
 *
 * @param {{ onProgress?: (msg: string) => void, showDirectoryPickerFn?: Function }} [options]
 * @returns {Promise<{ handle: FileSystemDirectoryHandle | null, reason?: string }>}
 */
export async function prepareExtensionDirHandle(options = {}) {
  if (typeof DecompressionStream !== 'function') {
    return { handle: null, reason: 'no-decompression-stream' };
  }

  let dirHandle = await getSavedDirHandle();
  if (dirHandle && !(await verifyDirPermission(dirHandle))) {
    dirHandle = null;
  }

  if (!dirHandle) {
    const pickerFn = options.showDirectoryPickerFn || (typeof globalThis.window?.showDirectoryPicker === 'function' ? globalThis.window.showDirectoryPicker.bind(globalThis.window) : null);
    const isTopLevel = typeof globalThis.window === 'undefined' || globalThis.window.top === globalThis.window;
    if (!pickerFn || !isTopLevel) {
      return { handle: null, reason: 'picker-unavailable' };
    }
    try {
      options.onProgress?.('Επιλέξτε τον φάκελο εγκατάστασης του MathGlass (με το manifest.json)...');
      dirHandle = await pickerFn({ id: 'mathglass-ext-dir', mode: 'readwrite' });
    } catch (err) {
      if (err?.name === 'AbortError') return { handle: null, reason: 'cancelled' };
      return { handle: null, reason: 'picker-error' };
    }
    if (!dirHandle || !(await isMathGlassExtensionFolder(dirHandle))) {
      throw new Error('Ο φάκελος που επιλέχθηκε δεν περιέχει το manifest.json του MathGlass.');
    }
    await saveDirHandle(dirHandle);
  }

  return { handle: dirHandle };
}

/**
 * Writes an already-verified Extension ZIP payload directly into an authorized directory handle
 * and reloads the extension immediately.
 *
 * @param {ArrayBuffer | Uint8Array} zipBuffer
 * @param {FileSystemDirectoryHandle} dirHandle
 * @param {{ onProgress?: (msg: string) => void, runtimeApi?: object }} [options]
 * @returns {Promise<{ applied: boolean, reloaded: boolean }>}
 */
export async function applyExtensionZipToHandle(zipBuffer, dirHandle, options = {}) {
  if (!dirHandle) return { applied: false, reloaded: false };
  options.onProgress?.('Αποσυμπίεση & ενημέρωση αρχείων επί τόπου...');
  const entries = await extractZipEntries(zipBuffer);
  if (!entries.some(e => e.path === 'manifest.json')) {
    throw new Error('Το πακέτο ενημέρωσης δεν περιέχει manifest.json.');
  }

  for (const entry of entries) {
    const parts = entry.path.split('/');
    const fileName = parts.pop();
    let curDir = dirHandle;
    for (const seg of parts) {
      curDir = await curDir.getDirectoryHandle(seg, { create: true });
    }
    const fh = await curDir.getFileHandle(fileName, { create: true });
    const writable = await fh.createWritable();
    await writable.write(entry.data);
    await writable.close();
  }

  const rt = options.runtimeApi ||
    (typeof browser !== 'undefined' && browser.runtime ? browser.runtime : (typeof chrome !== 'undefined' ? chrome.runtime : null));
  if (typeof rt?.reload === 'function') {
    options.onProgress?.('Η ενημέρωση ολοκληρώθηκε επί τόπου! Επαναφόρτωση επέκτασης...');
    setTimeout(() => {
      try { rt.reload(); } catch { }
    }, 350);
    return { applied: true, reloaded: true };
  }

  return { applied: true, reloaded: false };
}

/**
 * Attempts to apply an Extension ZIP update in-place into the user's unpacked extension folder
 * using File System Access API + `chrome.runtime.reload()`.
 *
 * @param {ArrayBuffer | Uint8Array} zipBuffer
 * @param {{ onProgress?: (msg: string) => void, showDirectoryPickerFn?: Function, runtimeApi?: object }} [options]
 * @returns {Promise<{ applied: boolean, reloaded?: boolean, reason?: string }>}
 */
export async function tryApplyExtensionZipInPlace(zipBuffer, options = {}) {
  const prep = await prepareExtensionDirHandle(options);
  if (!prep.handle) {
    return { applied: false, reason: prep.reason };
  }
  return applyExtensionZipToHandle(zipBuffer, prep.handle, options);
}
