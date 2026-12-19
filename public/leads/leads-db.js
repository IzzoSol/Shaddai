const DB_NAME = 'shaddai-lead-desk';
const DB_VERSION = 1;
export const STORES = ['leads', 'memory', 'drafts', 'runs', 'settings'];

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function openLeadDb(indexedDBImpl = globalThis.indexedDB) {
  if (!indexedDBImpl) return Promise.reject(new Error('IndexedDB is not available in this browser.'));
  return new Promise((resolve, reject) => {
    const request = indexedDBImpl.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of STORES) {
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function dbPut(store, value, dbPromise = openLeadDb()) {
  const db = await dbPromise;
  const tx = db.transaction(store, 'readwrite');
  await requestToPromise(tx.objectStore(store).put(value));
  return value;
}

export async function dbGet(store, id, dbPromise = openLeadDb()) {
  const db = await dbPromise;
  return requestToPromise(db.transaction(store).objectStore(store).get(id));
}

export async function dbAll(store, dbPromise = openLeadDb()) {
  const db = await dbPromise;
  return requestToPromise(db.transaction(store).objectStore(store).getAll());
}

export async function dbDelete(store, id, dbPromise = openLeadDb()) {
  const db = await dbPromise;
  const tx = db.transaction(store, 'readwrite');
  await requestToPromise(tx.objectStore(store).delete(id));
}
