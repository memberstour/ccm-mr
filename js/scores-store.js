/* 내 악보 보관 — 사용자가 올린 악보 이미지/PDF 를 곡별로 IndexedDB 에 저장한다.
 * 브라우저가 IndexedDB 를 못 쓰면 작은 파일에 한해 localStorage(데이터 URL)로 대신 저장한다.
 */
const DB_NAME = 'ccmr-scores';
const STORE = 'scores';
const LS_PREFIX = 'ccmr:score:';

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no-idb')); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('idb-open'));
    req.onblocked = () => reject(new Error('idb-blocked'));
  }).catch((err) => { dbPromise = null; throw err; });
  return dbPromise;
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error('idb-tx'));
    tx.onabort = () => reject(tx.error || new Error('idb-abort'));
  });
}

async function idbGet(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error || new Error('idb-get'));
  });
}

async function idbPut(rec) {
  const db = await openDB();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).put(rec);
  return txDone(tx);
}

async function idbDelete(id) {
  const db = await openDB();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).delete(id);
  return txDone(tx);
}

function lsGet(id) {
  try {
    const raw = localStorage.getItem(LS_PREFIX + id);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

function lsPut(id, rec) {
  localStorage.setItem(LS_PREFIX + id, JSON.stringify(rec));
}

function lsDelete(id) {
  try { localStorage.removeItem(LS_PREFIX + id); } catch (e) { /* noop */ }
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || ''));
    fr.onerror = () => reject(fr.error || new Error('read'));
    fr.readAsDataURL(file);
  });
}

/** {name, type, size, url, blob|dataUrl, local} */
export async function getMyScore(id) {
  if (!id) return null;
  try {
    const rec = await idbGet(id);
    if (rec && rec.blob) {
      return { name: rec.name, type: rec.type || rec.blob.type, size: rec.size || rec.blob.size, url: URL.createObjectURL(rec.blob), blob: rec.blob, added: rec.added || 0 };
    }
  } catch (e) { /* IndexedDB 불가 → localStorage 시도 */ }
  const local = lsGet(id);
  if (local && local.dataUrl) {
    return { name: local.name, type: local.type, size: local.size, url: local.dataUrl, dataUrl: local.dataUrl, local: true, added: local.added || 0 };
  }
  return null;
}

/** 파일 저장. 너무 큰 파일은 {code:'too-big'} 로 거절한다. */
export async function saveMyScore(id, file) {
  const rec = { id, name: file.name || '내 악보', type: file.type || '', size: file.size || 0, blob: file, added: Date.now() };
  try {
    await idbPut(rec);
    return { ok: true, store: 'idb' };
  } catch (e) {
    /* IndexedDB 를 못 쓰면 localStorage — 데이터 URL 은 약 2.4MB 까지만 */
    if ((file.size || 0) > 2.4 * 1024 * 1024) throw Object.assign(new Error('too-big'), { code: 'too-big' });
    const dataUrl = await readAsDataUrl(file);
    lsPut(id, { name: rec.name, type: rec.type, size: rec.size, dataUrl, added: rec.added });
    return { ok: true, store: 'local' };
  }
}

export async function removeMyScore(id) {
  let removed = false;
  try { await idbDelete(id); removed = true; } catch (e) { /* noop */ }
  const had = lsGet(id);
  if (had) { lsDelete(id); removed = true; }
  return removed;
}
