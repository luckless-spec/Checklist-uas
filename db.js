// Almacenamiento local (IndexedDB): operaciones, ajustes y documentación. Funciona sin conexión.
// Los documentos (carnés, póliza, autorizaciones…) se guardan solo en este dispositivo.
const DB_NAME = 'uas-checklists', VER = 2;
let dbp;
function db() {
  if (!dbp) dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('ops')) d.createObjectStore('ops', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('files')) d.createObjectStore('files', { keyPath: 'fid' });
    };
    r.onsuccess = () => {
      // Si otra pestaña abre una versión más nueva de la base de datos, se cierra esta conexión.
      r.result.onversionchange = () => { r.result.close(); dbp = null; };
      resolve(r.result);
    };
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
// Documentación: 'docs' guarda los datos de cada documento y 'files' el contenido de sus archivos.
export const listDocs = () => tx('docs', 'readonly', (s) => s.getAll());
export const getDoc = (id) => tx('docs', 'readonly', (s) => s.get(id));
export const putDoc = (d) => tx('docs', 'readwrite', (s) => s.put(d));
export const delDoc = (id) => tx('docs', 'readwrite', (s) => s.delete(id));
export const getFile = (fid) => tx('files', 'readonly', (s) => s.get(fid));
export const putFile = (f) => tx('files', 'readwrite', (s) => s.put(f));
export const delFile = (fid) => tx('files', 'readwrite', (s) => s.delete(fid));
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
