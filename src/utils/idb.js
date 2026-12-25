/** Keeps received files across a page reload. Keys start with a timestamp. */
const DB_NAME = 'p2p-fileshare-blobs';
const STORE_NAME = 'blobs';
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

let dbPromise = null;

function getDB() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function run(mode, action) {
  try {
    const db = await getDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const request = action(tx.objectStore(STORE_NAME));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch (error) {
    // Private mode or full disk: the file is still available until reload.
    console.warn('[storage]', error);
    return undefined;
  }
}

export const saveBlob = (id, blob) => run('readwrite', (store) => store.put(blob, id));
export const loadBlob = (id) => run('readonly', (store) => store.get(id));
export const deleteBlobs = (ids) => (ids.length
  ? run('readwrite', (store) => { ids.forEach((id) => store.delete(id)); })
  : Promise.resolve());

/** Other tabs may be using this store, so only remove files that are clearly old. */
export async function purgeOldBlobs() {
  const keys = (await run('readonly', (store) => store.getAllKeys())) || [];
  await deleteBlobs(keys.filter((key) => !(Date.now() - parseInt(key, 10) < MAX_AGE_MS)));
}
