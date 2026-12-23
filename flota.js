// Flota de drones de los formatos 03 y 04: número de serie y número de dron de cada casilla de AERONAVE.
// Estos datos NO están en el repositorio (es público): se guardan solo en este teléfono, en IndexedDB,
// y llegan con el paquete privado de documentación o se escriben en Ajustes › Flota.
import { getKV, setKV, listOps, putOp } from './db.js';
import { UAS_SLOTS } from './schema.js';

const IDS = new Set(UAS_SLOTS.map((s) => s.id));
let drones = {}; // id de casilla → { serie, num }

export const normSerie = (s) => String(s ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
export const normNum = (s) => String(s ?? '').trim().replace(/^dron\s*/i, '');

export async function cargarFlota() {
  const f = await getKV('flota');
  drones = (f && f.drones) || {};
  return drones;
}
export const flota = () => drones;
export const dron = (id) => drones[id] || {};
export const serieDe = (id) => dron(id).serie || '';
export const flotaVacia = () => !UAS_SLOTS.some((s) => drones[s.id]?.serie);
export const faltanSeries = () => UAS_SLOTS.filter((s) => !drones[s.id]?.serie);
/** Nombre corto para avisos y listas: «Dron 7 (…EY6PT)», el número de serie o la casilla. */
export function nombreDron(id) {
  const d = dron(id), slot = UAS_SLOTS.find((s) => s.id === id);
  if (!slot) return id;
  if (d.num) return `Dron ${d.num}${d.serie ? ` (${d.serie})` : ''}`;
  return d.serie || `${slot.modelo}, casilla ${slot.n}`;
}

/** Comprueba y guarda la flota. Devuelve la lista de errores (vacía si se ha guardado). */
export async function guardarFlota(nueva) {
  const limpio = {}, errores = [], series = {}, nums = {};
  for (const s of UAS_SLOTS) {
    const serie = normSerie(nueva[s.id]?.serie), num = normNum(nueva[s.id]?.num);
    if (!serie && !num) continue;
    if (serie) {
      if (series[serie]) errores.push(`El número de serie ${serie} está repetido (casillas ${series[serie]} y ${s.n}).`);
      series[serie] = s.n;
    }
    if (num) {
      if (nums[num]) errores.push(`El dron ${num} está repetido (casillas ${nums[num]} y ${s.n}).`);
      nums[num] = s.n;
    }
    limpio[s.id] = { serie, num };
  }
  if (errores.length) return errores;
  drones = limpio;
  await setKV('flota', { drones, actualizada: new Date().toISOString() });
  await migrarOperaciones();
  return [];
}

/**
 * Las operaciones guardadas con versiones anteriores marcan las aeronaves por su número de serie;
 * se pasan a la casilla correspondiente en cuanto la flota está en el teléfono.
 * Devuelve la lista convertida, o null si no hay nada que cambiar.
 */
export function aCasillas(a) {
  if (!Array.isArray(a) || a.every((x) => IDS.has(x))) return null;
  const porSerie = {};
  for (const [id, d] of Object.entries(drones)) if (d.serie) porSerie[d.serie] = id;
  let cambia = false;
  const nueva = a.map((x) => {
    if (IDS.has(x)) return x;
    const id = porSerie[normSerie(x)];
    if (id) { cambia = true; return id; }
    return x;
  });
  return cambia ? [...new Set(nueva)] : null;
}
export async function migrarOperaciones() {
  if (flotaVacia()) return 0;
  let n = 0;
  for (const op of await listOps()) {
    const nueva = aCasillas(op.common && op.common.aeronave);
    if (nueva) { op.common.aeronave = nueva; await putOp(op); n++; }
  }
  return n;
}
