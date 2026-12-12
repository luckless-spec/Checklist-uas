// Almacenamiento local (IndexedDB): operaciones y ajustes. Funciona sin conexión.
const DB_NAME = 'uas-checklists', VER = 1;
let dbp;
function db() {
  if (!dbp) dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('ops')) d.createObjectStore('ops', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}
function tx(store, mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    const req = fn(s);
    t.oncomplete = () => resolve(req && req.result);
    t.onerror = () => reject(t.error);
  }));
}
export const listOps = () => tx('ops', 'readonly', (s) => s.getAll());
export const getOp = (id) => tx('ops', 'readonly', (s) => s.get(id));
export const putOp = (op) => tx('ops', 'readwrite', (s) => s.put(op));
export const delOp = (id) => tx('ops', 'readwrite', (s) => s.delete(id));
export const getKV = (k) => tx('kv', 'readonly', (s) => s.get(k));
export const setKV = (k, v) => tx('kv', 'readwrite', (s) => s.put(v, k));
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
