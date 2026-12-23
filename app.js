import { FORMS, FORM_BY_ID, applies, autoNA, ESPECIFICA, SORA, MS_REFS, msRefsOf, msEnvelope, CON_FTS, BVLOS_OPT, UAS_SLOTS } from './schema.js';
import { cargarFlota, flota, dron, nombreDron, flotaVacia, faltanSeries, aCasillas, guardarFlota, migrarOperaciones } from './flota.js';
import { listOps, getOp, putOp, delOp, getKV, setKV } from './db.js';
import { openSignaturePad } from './signature.js';
import { parseCoords, formatCoords, formatEnaire, toMerc, fromMerc } from './geo.js';
import { queryZones, classify, zoneTitle, zoneGeometries, ENAIRE_EXPORT, ENAIRE_ENP, exportUrl } from './enaire.js';
import { renderMap, renderPlan, renderDensity } from './mapshot.js';
import { analyzePopulation } from './popgrid.js';
import { buildFormPdf, mergePdfs } from './pdfexport.js';
import { renderDocs, leaveDocs, tabBar, docsBadge } from './docs.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');
let settings = { agent: '', signature: null, radius: 250 };
let current = null; // operación abierta
let showErrors = false;

// --------------------------------------------------------------------------
// Modelo
// --------------------------------------------------------------------------
export const asArr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
export const selOf = (f, d, common) => asArr(f.bind ? common[f.bind] : d[f.id + '_sel']);
export function checklistText(f, d) {
  const sel = asArr(d[f.id + '_sel']);
  return f.checklist.filter((o) => sel.includes(o))
    .map((o) => (o === f.otherLabel ? `Otros: ${(d[f.id + '_otros'] || '').trim()}` : o)).join(', ');
}
const today = () => new Date().toISOString().slice(0, 10);
const yymmdd = (iso) => (iso || today()).slice(2).replace(/-/g, '');
const autoTitle = (op) => `${yymmdd(op.common.fecha)} - ${settings.agent || 'Nombre y apellidos del piloto'}`;
const MS_KEYS = [['dist', 'Distancia máxima', 'Geografía del vuelo (máxima)'], ['hfg', 'Altura HFG (AGL)', 'Geografía del vuelo (máxima)'],
  ['scv', 'Anchura SCV', 'Volumen de contingencia (mínimo)'], ['hcv', 'Altura HCV', 'Volumen de contingencia (mínimo)'],
  ['sgrb', 'Anchura SGRB', 'Margen por riesgo en tierra (mínimo)'], ['ady', 'Distancia', 'Área adyacente (mínima)']];
const num = (v) => {
  let t = String(v ?? '').trim();
  if (!t) return NaN;
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); // 5.000
  return Number(t.replace(',', '.'));
};
function newOp() {
  const op = {
    id: 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    created: new Date().toISOString(), updated: new Date().toISOString(),
    common: { conops: '', fecha: today(), aeronave: [], tipoOp: '', fts: '', activacion: '' },
    forms: {},
  };
  for (const f of FORMS) {
    const d = (op.forms[f.id] = {});
    for (const fl of f.fields) {
      if (fl.autofill === 'agent' && settings.agent) d[fl.id] = settings.agent;
      if (fl.obs) d[fl.obs.id] = 'Sin observaciones';
    }
  }
  op.forms.f01.airspace = { radius: settings.radius || 250 };
  if (settings.agent) op.forms.f01.titulo = autoTitle(op);
  return op;
}
let saveTimer;
function save() {
  if (!current) return;
  current.updated = new Date().toISOString();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => putOp(current).catch((e) => toast('Error al guardar: ' + e.message, true)), 250);
}
function getVal(form, field) {
  return field.bind ? current.common[field.bind] : current.forms[form.id][field.id];
}
function setVal(form, field, v) {
  if (field.bind) current.common[field.bind] = v; else current.forms[form.id][field.id] = v;
  save();
}

// --------------------------------------------------------------------------
// Validación: ningún campo puede quedar sin rellenar
// --------------------------------------------------------------------------
// ---- Plano (0.8) y cálculo de población (0.9) desactualizados ----------------
/** Coordenadas (0.3), distancias (0.7) y zonas excluidas (0.4.9) con las que se generan el plano y el cálculo de población. */
function msBasis(op) {
  const d = op.forms.f01, a = d.airspace || {}, m = d.ms || {};
  const b = { lat: a.lat, lon: a.lon, dist: num(m.dist), scv: num(m.scv), sgrb: num(m.sgrb), ady: num(m.ady) };
  if (a.lat == null || ![b.dist, b.scv, b.sgrb, b.ady].every(Number.isFinite)) return null;
  b.excl = asArr(d.excluidas).map((x) => String(x || '').trim()).filter(Boolean).join('|');
  return b;
}
const near = (x, y, tol) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) <= tol;
/** Radio de la zona de vuelo y del área adyacente con los valores actuales. */
function popRadii(op) {
  const b = msBasis(op);
  return b ? { r3: b.dist + b.scv + b.sgrb, r4: b.dist + b.scv + b.sgrb + b.ady } : null;
}
function popStale(op) {
  const p = op.forms.f01.pop, b = msBasis(op);
  if (!p || !b) return false;
  const { r3, r4 } = popRadii(op);
  return !(near(p.lat, b.lat, 1e-7) && near(p.lon, b.lon, 1e-7) && near(p.r3, r3, 0.01) && near(p.r4, r4, 0.01));
}
/** ¿Las densidades del 0.9 siguen siendo las calculadas (no escritas a mano)? */
function popAuto(op) {
  const d = op.forms.f01, p = d.pop;
  return !!p && d.densMax === fmtEs(p.maxFz, 0) && d.densMed === fmtEs(p.meanAdj, 1);
}
function planoStale(op) {
  const d = op.forms.f01, pb = d.planoBasis, b = msBasis(op);
  if (!d.plano || !pb || !b) return false;
  return !(near(pb.lat, b.lat, 1e-7) && near(pb.lon, b.lon, 1e-7) && ['dist', 'scv', 'sgrb', 'ady'].every((k) => near(pb[k], b[k], 0.01)) && pb.excl === b.excl);
}

export function missing(form, op = current) {
  const d = op.forms[form.id];
  const out = [];
  const empty = (v) => v === undefined || v === null || String(v).trim() === '';
  const val = (f) => (f.bind ? op.common[f.bind] : d[f.id]);
  for (const f of form.fields) {
    if (!applies(f, op) || autoNA(f, op)) continue;
    const label = (f.code ? f.code + ' ' : '') + (f.label || f.text?.label || '');
    switch (f.type) {
      case 'radio': {
        const v = val(f);
        if (f.multi ? !asArr(v).length : empty(v)) out.push({ id: f.id, label: label || f.id });
        if (f.text) {
          const need = f.text.requiredIf ? v === f.text.requiredIf : !(f.text.requiredUnless && v === f.text.requiredUnless) && v !== 'N/A';
          if (need && !empty(v) && empty(d[f.text.id])) out.push({ id: f.id, label: `${f.code || f.label} · ${f.text.label || 'Especificar'}` });
        }
        if (f.obs && v === 'Incorrecto' && empty(d[f.obs.id])) out.push({ id: f.id, label: `${f.code} Observaciones (obligatorias si «Incorrecto»)` });
        break;
      }
      case 'text': case 'date':
        if (f.checklist) {
          const sel = selOf(f, d, op.common);
          if (f.layout === 'serials' && faltanSeries().length) out.push({ id: f.id, label: `AERONAVE: faltan ${faltanSeries().length === UAS_SLOTS.length ? 'los números de serie de la flota' : `números de serie en ${faltanSeries().length} casillas de la flota`} (Ajustes › Flota)` });
          if (!sel.length) out.push({ id: f.id, label });
          else if (f.otherLabel && sel.includes(f.otherLabel) && empty(d[f.id + '_otros'])) out.push({ id: f.id, label: `${f.label}: especificar «${f.otherLabel.replace(/ \(.*/, '')}»` });
        } else if (f.choices) {
          if (!f.choices.includes(val(f))) out.push({ id: f.id, label });
        } else if (empty(val(f))) out.push({ id: f.id, label });
        else if (f.numeric && !Number.isFinite(num(val(f)))) out.push({ id: f.id, label: `${label} (número)` });
        break;
      case 'multi':
        if (!asArr(val(f)).length) out.push({ id: f.id, label });
        break;
      case 'list': {
        const need = !f.requiredIf || d[f.requiredIf.id] === f.requiredIf.value;
        if (need && !asArr(d[f.id]).some((x) => !empty(x))) out.push({ id: f.id, label: `0.4.9 ${f.label}: relacione al menos una zona` });
        break;
      }
      case 'semantic': {
        const m = d[f.id] || {};
        if (msRefsOf(m).length) break; // con una referencia marcada no se rellenan los valores de la operación
        for (const [k, l] of [...MS_KEYS, ['vel', 'Velocidad operacional máx.']]) {
          if (!Number.isFinite(num(m[k]))) out.push({ id: f.id, label: `0.7 ${l}` });
        }
        break;
      }
      case 'image':
        if (empty(d[f.id])) out.push({ id: f.id, label: f.label });
        else if (f.id === 'plano' && planoStale(op)) out.push({ id: f.id, label: '0.8 Plano desactualizado (cambiaron las coordenadas, el modelo semántico o las zonas excluidas): vuelva a generarlo' });
        break;
      case 'popcalc':
        if (popStale(op) && popAuto(op)) out.push({ id: f.id, label: '0.9 Cálculo de población desactualizado (cambiaron las coordenadas o el modelo semántico): vuelva a calcular' });
        break;
      case 'signature':
        if (empty(d[f.id])) out.push({ id: f.id, label: f.label });
        break;
      case 'check':
        if (d[f.id] && f.text && empty(d[f.text.id])) out.push({ id: f.id, label: `${f.label}: especificar` });
        break;
      case 'crew': {
        const c = d[f.id] || {};
        if (f.optional && c.na) break;
        if (empty(c.name)) out.push({ id: f.id, label: `${f.code} Nombre y apellidos` });
        if (!c.ok) out.push({ id: f.id, label: `${f.code} Sí (aptitud)` });
        if (empty(c.sig)) out.push({ id: f.id, label: `${f.code} Firma` });
        break;
      }
      case 'satmap':
        if (!d.airspace?.satImg) out.push({ id: f.id, label: '0.5 Zona de vuelo (mapa)' });
        break;
      case 'airspace': {
        const a = d.airspace || {};
        if (!a.enaireImg) out.push({ id: f.id, label: '0.3 Imagen ENAIRE Drones' });
        if (!a.zones) out.push({ id: f.id, label: 'Evaluación de zonas UAS (ENAIRE)' });
        break;
      }
    }
  }
  return out;
}

/** Avisos (no impiden exportar): incoherencias con lo que exige el formato. */
export function warnings(form, op = current) {
  const w = [];
  const c = op.common, d = op.forms[form.id];
  const especifica = ESPECIFICA.includes(c.conops), sora = SORA.includes(c.conops);
  const bvlos = String(op.forms.f01.tipoVuelo || '').startsWith('BVLOS');
  if (form.id === 'f01') {
    if (bvlos && c.conops && !especifica) w.push('BVLOS solo está permitido en categoría específica.');
    if (bvlos && sora && c.fts === 'No') w.push('En los ConOps SORA, el vuelo BVLOS exige FTS (paracaídas y FTS, o Matrice 4TD con FTS de clase C6).');
    if (d.riesgoTierra === 'No (no se puede volar)' && applies({ tag: 'STS' }, op)) w.push('0.9: los valores de población no cumplen los límites → NO SE PUEDE VOLAR.');
    if (d.arcd === 'Sí (no se puede volar)' && applies({ tag: 'STS' }, op)) w.push('0.10: existe ARC-d en el área adyacente → NO SE PUEDE VOLAR.');
    if (applies({ tag: 'STS' }, op) && planoStale(op)) w.push('0.8: el plano se generó con otros valores (coordenadas, modelo semántico o zonas excluidas). Vuelva a generarlo.');
    if (applies({ tag: 'STS' }, op) && popStale(op)) w.push(`0.9: las densidades se calcularon con un radio de zona de vuelo de ${fmtEs(d.pop.r3)} m; con el modelo semántico actual es de ${fmtEs(popRadii(op).r3)} m. Vuelva a calcular.`);
    const m = d.ms || {}, refs = msRefsOf(m);
    const uas = asArr(d.uas), solo4td = uas.length > 0 && uas.every((u) => u === 'Matrice 4TD');
    if (sora && applies({ tag: 'STS' }, op) && !refs.length) {
      const R = solo4td ? MS_REFS.C6 : MS_REFS.C5, cls = solo4td ? 'C6' : 'C5';
      const bad = [];
      if (num(m.dist) > R.dist) bad.push(`la distancia máxima supera ${fmtEs(R.dist)} m`);
      if (num(m.hfg) > R.hfg) bad.push('la altura HFG supera 120 m');
      if (num(m.scv) < R.scv) bad.push('la anchura SCV es menor de 105 m');
      if (num(m.hcv) < R.hcv) bad.push('la altura HCV es menor de 145 m');
      if (num(m.sgrb) < R.sgrb) bad.push('la anchura SGRB es menor de 200 m');
      if (num(m.ady) < R.ady) bad.push('el área adyacente es menor de 5.000 m');
      if (num(m.vel) > R.vel) bad.push(`la velocidad supera ${R.vel} m/s`);
      if (bad.length) w.push(`0.7 (SORA, referencia drones ${cls}): ` + bad.join('; ') + '.');
    }
    if (applies({ tag: 'STS' }, op) && uas.length) {
      if (refs.includes('C6') && !uas.includes('Matrice 4TD')) w.push('0.7: está marcada la referencia de drones C6, pero el Matrice 4TD no figura en «UAS previsto».');
      if (refs.length === 1 && refs[0] === 'C6' && !solo4td) w.push('0.7: la referencia C6 solo vale para el Matrice 4TD; si vuelan también otros drones, marque además la referencia C5.');
    }
    if (sora && uas.includes('Matrice 4TD') && bvlos && applies({ tag: 'STS' }, op) && !refs.length && num(m.vel) > 15) w.push('0.7: el Matrice 4TD en SORA vuela en modo N (velocidad máxima 15 m/s).');
  }
  if ((form.id === 'f03' || form.id === 'f04') && c.fts === 'Sí') {
    const sin = asArr(c.aeronave).filter((s) => !CON_FTS.includes(s));
    if (sin.length) w.push(`Vuelo con FTS: ${sin.map(nombreDron).join(', ')} no ${sin.length === 1 ? 'figura' : 'figuran'} como equipado${sin.length === 1 ? '' : 's'} con FTS (fondo naranja).`);
  }
  if (c.conops && !especifica && c.fts === 'Sí') w.push('El vuelo con FTS se aplica a la categoría específica (ConOps SORA).');
  return w;
}

// --------------------------------------------------------------------------
// Utilidades de UI
// --------------------------------------------------------------------------
function toast(msg, err = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, err ? 5000 : 2600);
}
function busy(msg) {
  const b = document.createElement('div');
  b.className = 'busy';
  b.innerHTML = `<div class="busy-box"><div class="spinner"></div><span>${esc(msg)}</span></div>`;
  document.body.appendChild(b);
  return { set: (m) => { b.querySelector('span').textContent = m; }, close: () => b.remove() };
}
function docHeader(form) {
  return `
  <div class="doc-head">
    <div class="dh-org">Junta de Extremadura<br>Servicio de Agentes del Medio Natural<br>Sección de Coordinación de Agentes del Medio Natural</div>
    <div class="dh-title">${esc(form.title)}${form.subtitle ? `<br>${esc(form.subtitle)}` : ''}</div>
    <div class="dh-logo"><img src="img/escudo.png" alt=""></div>
  </div>`;
}
const safeName = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
function fileName(form, op) {
  const t = safeName(op.forms.f01.titulo);
  return `${form.file.slice(0, 2)}_${safeName(form.short)}_${op.common.fecha || today()}${t ? '_' + t : ''}.pdf`;
}
async function deliver(files) {
  const fileObjs = files.map((f) => new File([f.bytes], f.name, { type: 'application/pdf' }));
  if (navigator.canShare && navigator.canShare({ files: fileObjs })) {
    try { await navigator.share({ files: fileObjs, title: files.length > 1 ? 'Listas de verificación UAS' : files[0].name }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  for (const f of fileObjs) {
    const url = URL.createObjectURL(f);
    const a = document.createElement('a');
    a.href = url; a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    await new Promise((r) => setTimeout(r, 400));
  }
}

// --------------------------------------------------------------------------
// Pantallas
// --------------------------------------------------------------------------
/** Adapta operaciones creadas con ediciones anteriores de los formatos. */
function migrate(op) {
  if (!op) return op;
  const d = op.forms?.f01;
  if (d && String(d.tipoVuelo || '').startsWith('BVLOS') && d.tipoVuelo !== BVLOS_OPT) d.tipoVuelo = BVLOS_OPT;
  if (d?.ms && d.ms.ref !== undefined && !Array.isArray(d.ms.ref)) d.ms.ref = msRefsOf(d.ms);
  const a = aCasillas(op.common?.aeronave); // versiones anteriores: aeronaves por número de serie
  if (a) op.common.aeronave = a;
  return op;
}
async function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  showErrors = false;
  leaveDocs();
  if (parts[0] === 'ajustes') return parts[1] === 'flota' ? renderFlota() : renderSettings();
  if (parts[0] === 'docs') { current = null; return renderDocs(app, parts.slice(1), { esc, toast, busy }); }
  if (parts[0] === 'op' && parts[1]) {
    if (!current || current.id !== parts[1]) current = migrate(await getOp(parts[1]));
    if (!current) { location.hash = '#/'; return; }
    if (parts[2] && FORM_BY_ID[parts[2]]) return renderForm(FORM_BY_ID[parts[2]]);
    return renderOp();
  }
  current = null;
  return renderHome();
}

async function renderHome() {
  const ops = (await listOps()).sort((a, b) => b.updated.localeCompare(a.updated));
  const avisos = await docsBadge();
  app.innerHTML = `
    <header class="topbar"><img src="img/escudo.png" alt=""><div><h1>Listas de verificación UAS</h1><small>Agentes del Medio Natural</small></div>
      <a class="icon-btn" href="#/ajustes" aria-label="Ajustes">⚙︎</a></header>
    <main class="wrap">
      ${!settings.agent ? `<div class="banner">Indique su nombre de Agente en <a href="#/ajustes">Ajustes</a> para que se rellene automáticamente.</div>` : `<p class="agent">Agente: <strong>${esc(settings.agent)}</strong></p>`}
      <button class="btn primary big" id="new">＋ Nueva operación</button>
      <h2 class="sec">Operaciones guardadas</h2>
      ${ops.length ? '' : '<p class="muted">Todavía no hay operaciones.</p>'}
      <ul class="op-list">
        ${ops.map((op) => {
          const pend = FORMS.map((f) => missing(f, op).length);
          const done = pend.filter((n) => n === 0).length;
          return `<li><a href="#/op/${op.id}">
            <strong>${esc(op.forms.f01.titulo || 'Operación sin título')}</strong>
            <span>${esc(op.common.fecha ? op.common.fecha.split('-').reverse().join('/') : '')} · ${done}/5 formatos completos</span>
            <span class="dots">${pend.map((n) => `<i class="${n ? 'pend' : 'ok'}"></i>`).join('')}</span></a></li>`;
        }).join('')}
      </ul>
    </main>
    ${tabBar('ops', avisos)}`;
  $('#new').onclick = async () => {
    current = newOp();
    await putOp(current);
    location.hash = `#/op/${current.id}`;
  };
}

function resumenFlota() {
  const d = flota(), conSerie = UAS_SLOTS.filter((x) => d[x.id]?.serie).length, conNum = UAS_SLOTS.filter((x) => d[x.id]?.num).length;
  if (!conSerie && !conNum) return 'Sin cargar. Llegan con el paquete privado de documentación o se escriben aquí.';
  return `${conSerie} de ${UAS_SLOTS.length} casillas con número de serie · ${conNum} con número de dron`;
}

// Ajustes › Flota: número de serie y número de dron de cada casilla de AERONAVE (formatos 03 y 04).
function renderFlota() {
  current = null; // las operaciones se vuelven a leer de la base de datos al abrirlas
  const d = flota();
  const grupos = [['Matrice 350 RTK', 'M350'], ['Mavic 3 Thermal', 'M3T'], ['Matrice 4TD', 'M4TD']];
  app.innerHTML = `
    <header class="topbar"><a class="icon-btn" href="#/ajustes">‹</a><div><h1>Flota de drones</h1><small>Casillas de AERONAVE de los formatos 03 y 04</small></div></header>
    <main class="wrap">
      <p class="small">Cada fila es una casilla del formato oficial, en el mismo orden. El número de serie se imprime en el PDF; el número de dron solo se ve en la app, para saber qué casilla marcar.
        Estos datos se guardan solo en este teléfono (no están en GitHub) y viajan en el paquete de documentación.</p>
      ${grupos.map(([modelo, pre]) => `<h2 class="sec">${esc(modelo)}</h2><div class="fl-list">${UAS_SLOTS.filter((x) => x.id.startsWith(pre + '_')).map((x) => {
        const fts = CON_FTS.includes(x.id);
        return `<div class="fl-row${fts ? ' fts' : ''}"><span class="fl-cas">Casilla ${x.n}${fts ? '<small>FTS</small>' : ''}</span>
          <label><span>Dron nº</span><input data-num="${x.id}" value="${esc(d[x.id]?.num || '')}" inputmode="numeric" autocomplete="off" maxlength="6"></label>
          <label class="fl-serie"><span>Nº de serie</span><input data-serie="${x.id}" value="${esc(d[x.id]?.serie || '')}" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="30"></label></div>`;
      }).join('')}</div>`).join('')}
      <button class="btn primary" id="f-save">Guardar flota</button>
    </main>`;
  $('#f-save').onclick = async () => {
    const nueva = {};
    for (const x of UAS_SLOTS) nueva[x.id] = { num: $(`[data-num="${x.id}"]`).value, serie: $(`[data-serie="${x.id}"]`).value };
    const err = await guardarFlota(nueva);
    if (err.length) { toast(err[0], true); return; }
    toast('Flota guardada');
    location.hash = '#/ajustes';
  };
}

function renderSettings() {
  app.innerHTML = `
    <header class="topbar"><a class="icon-btn" href="#/">‹</a><div><h1>Ajustes</h1></div></header>
    <main class="wrap">
      <label class="field"><span>Nombre y apellidos del Agente</span><input id="agent" value="${esc(settings.agent)}" autocomplete="name" placeholder="Nombre y apellidos"></label>
      <label class="field"><span>Radio por defecto de la zona de vuelo (m)</span><input id="radius" type="number" min="10" max="5000" step="10" inputmode="numeric" value="${settings.radius}"></label>
      <div class="field"><span>Firma guardada (opcional, para reutilizarla al firmar)</span>
        <div class="sig-prev" id="sig">${settings.signature ? `<img src="${settings.signature}">` : '<em>Toque para firmar</em>'}</div>
        ${settings.signature ? '<button class="btn ghost" id="delsig">Eliminar firma guardada</button>' : ''}
      </div>
      <button class="btn primary" id="save">Guardar ajustes</button>
      <h2 class="sec">Flota de drones</h2>
      <a class="flink" href="#/ajustes/flota"><span><b>Números de serie y números de dron</b><small>${resumenFlota()}</small></span><span aria-hidden="true">›</span></a>
      <p class="muted small">Los datos se guardan solo en este teléfono. Las zonas UAS se consultan en el servicio oficial de ENAIRE y la cartografía en el IGN (requiere conexión).</p>
    </main>`;
  const keepInputs = () => {
    settings.agent = $('#agent').value.trim();
    settings.radius = Math.max(10, parseInt($('#radius').value, 10) || 250);
  };
  $('#sig').onclick = async () => {
    keepInputs();
    const s = await openSignaturePad({ title: 'Firma del Agente' });
    if (s) { settings.signature = s; await setKV('settings', settings); renderSettings(); }
  };
  const del = $('#delsig');
  if (del) del.onclick = async () => { keepInputs(); settings.signature = null; await setKV('settings', settings); renderSettings(); };
  $('#save').onclick = async () => {
    keepInputs();
    await setKV('settings', settings);
    toast('Ajustes guardados');
    location.hash = '#/';
  };
}

function renderOp() {
  const op = current;
  app.innerHTML = `
    <header class="topbar"><a class="icon-btn" href="#/">‹</a><div><h1>${esc(op.forms.f01.titulo || 'Operación')}</h1><small>${esc(op.common.fecha.split('-').reverse().join('/'))}</small></div></header>
    <main class="wrap">
      <ul class="form-list">
        ${FORMS.map((f) => {
          const m = missing(f).length;
          return `<li><a href="#/op/${op.id}/${f.id}"><b>${f.file.slice(0, 2)}</b><span>${esc(f.short)}<small>${m ? `${m} campo${m > 1 ? 's' : ''} pendiente${m > 1 ? 's' : ''}` : 'Completo'}</small></span><i class="${m ? 'pend' : 'ok'}">${m ? '!' : '✓'}</i></a>
            <button class="btn small ghost" data-exp="${f.id}" ${m ? 'disabled' : ''}>PDF</button></li>`;
        }).join('')}
      </ul>
      <h2 class="sec">Exportar todos</h2>
      <div class="row-btns">
        <button class="btn primary" id="all1">Un único PDF</button>
        <button class="btn primary" id="all5">5 PDF por separado</button>
      </div>
      <p class="muted small">Solo se exporta cuando todos los campos están rellenos.</p>
      <h2 class="sec">Otras acciones</h2>
      <div class="row-btns">
        <button class="btn ghost" id="dup">Duplicar como nueva operación</button>
        <button class="btn danger" id="del">Eliminar operación</button>
      </div>
    </main>`;
  app.querySelectorAll('[data-exp]').forEach((b) => (b.onclick = () => exportForms([FORM_BY_ID[b.dataset.exp]], false)));
  $('#all1').onclick = () => exportForms(FORMS, true);
  $('#all5').onclick = () => exportForms(FORMS, false);
  $('#del').onclick = async () => {
    if (!confirm('¿Eliminar esta operación y todos sus formatos? No se puede deshacer.')) return;
    await delOp(op.id); current = null; location.hash = '#/';
  };
  $('#dup').onclick = async () => {
    const n = newOp();
    n.forms.f01 = JSON.parse(JSON.stringify(op.forms.f01));
    n.forms.f01.firma = null;
    n.common = { ...op.common, fecha: today() };
    await putOp(n); current = n; location.hash = `#/op/${n.id}`;
    toast('Operación duplicada (planificación copiada, sin firma)');
  };
}

async function exportForms(forms, merged) {
  const incompletos = forms.map((f) => ({ f, m: missing(f) })).filter((x) => x.m.length);
  if (incompletos.length) {
    alert('No se puede exportar: hay campos sin rellenar en\n\n' + incompletos.map((x) => `• ${x.f.short}: ${x.m.length} pendiente(s)`).join('\n'));
    return;
  }
  const b = busy('Generando PDF…');
  try {
    const files = [];
    for (const f of forms) { b.set(`Generando ${f.short}…`); files.push({ name: fileName(f, current), bytes: await buildFormPdf(f, current) }); }
    let out = files;
    if (merged && files.length > 1) {
      b.set('Uniendo documentos…');
      out = [{ name: `Listas_verificacion_UAS_${current.common.fecha}${safeName(current.forms.f01.titulo) ? '_' + safeName(current.forms.f01.titulo) : ''}.pdf`, bytes: await mergePdfs(files.map((x) => x.bytes)) }];
    }
    b.close();
    await deliver(out);
  } catch (e) {
    b.close(); console.error(e); toast('Error al generar el PDF: ' + e.message, true);
  }
}

// --------------------------------------------------------------------------
// Formulario
// --------------------------------------------------------------------------
function optCols(cols) {
  const SHORT = { Correcto: 'Corr.', Incorrecto: 'Incorr.' };
  return cols ? `<div class="cols">${cols.map((c) => `<span title="${esc(c)}">${SHORT[c] ? `<b class="lg">${esc(c)}</b><b class="sm">${SHORT[c]}</b>` : esc(c)}</span>`).join('')}</div>` : '';
}
function radioCircles(form, f, cls = 'opts') {
  const v = getVal(form, f);
  return `<div class="${cls}" role="radiogroup">${f.options.map((o, i) =>
    `<button type="button" class="rd${v === o ? ' on' : ''}" data-f="${f.id}" data-i="${i}" aria-label="${esc(o)}" aria-pressed="${v === o}"><i></i>${cls === 'opts' ? '' : `<span>${esc(o)}</span>`}</button>`).join('')}</div>`;
}
const tagBadge = (t) => (t ? `<b class="tag tag-${t.toLowerCase()}">${t}</b>` : '');
const hintHtml = (f) => (f.hint ? `<small class="hint">${esc(f.hint)}</small>` : '');
function naReason(f) {
  return f.tag === 'STS' ? 'solo categoría específica: en A1/A3 y A2 se deja en blanco' : 'solo vuelos con FTS: se deja en blanco';
}

function checklistHtml(form, f) {
  const d = current.forms[form.id];
  const sel = selOf(f, d, current.common);
  if (f.layout === 'serials') {
    const UAS_GRP = { 'Mavic 3 Thermal': 'MAVIC 3 THERMAL', 'Matrice 350': 'MATRICE 350 RTK', 'Matrice 4TD': 'MATRICE 4TD' };
    const uas = asArr(current.forms.f01.uas).map((u) => UAS_GRP[u]).filter(Boolean);
    const nOf = Object.fromEntries(UAS_SLOTS.map((x) => [x.id, x.n]));
    // Con número de dron, cada grupo se ordena por ese número; sin él, en el orden del formulario.
    const orden = (ids) => ids.slice().sort((a, b) => {
      const na = dron(a).num, nb = dron(b).num;
      if (na && nb) return (parseInt(na, 10) - parseInt(nb, 10)) || String(na).localeCompare(String(nb), 'es', { numeric: true });
      return na ? -1 : nb ? 1 : nOf[a] - nOf[b];
    });
    const boton = (o) => {
      const d = dron(o);
      const txt = d.num ? `<b>Dron ${esc(d.num)}</b><small>${esc(d.serie || 'Sin nº de serie')}</small>`
        : `<b class="sn-s">${esc(d.serie || `Casilla ${nOf[o]} · sin nº de serie`)}</b>`;
      return `<button type="button" class="sn${sel.includes(o) ? ' on' : ''}${f.fts.includes(o) ? ' fts' : ''}" data-cl="${f.id}" data-o="${esc(o)}"><span class="sn-t">${txt}</span><i></i></button>`;
    };
    const falta = faltanSeries().length;
    const aviso = !falta ? '' : `<div class="banner sn-aviso">${flotaVacia() ? 'Este teléfono no tiene cargados los números de serie de la flota.' : `Faltan números de serie en ${falta} casilla${falta === 1 ? '' : 's'} de la flota.`}
      Impórtelos con el paquete privado (<a href="#/docs">Documentación</a> › Importar paquete) o escríbalos en <a href="#/ajustes/flota">Ajustes › Flota</a>. Sin ellos no se puede exportar este formato.</div>`;
    return `<div class="item serials" data-id="${f.id}"><div class="serials-lbl">AERONAVE<small>(marque todos los UAS que se utilicen)</small></div><div class="serials-body">${aviso}${f.groups.map((g) => `
      <div class="sg-title${uas.length && !uas.includes(g.label) ? ' dim' : ''}">${esc(g.label)}</div>
      <div class="sg">${orden(f.checklist.slice(g.from, g.to)).map(boton).join('')}</div>`).join('')}
      <small class="hint">Fondo naranja y número en negrita: UAS habilitado para BVLOS en SORA LCI y Furtivismo (con paracaídas y FTS, o Matrice 4TD con FTS de clase C6).</small></div></div>`;
  }
  const copy = f.copyFrom ? `<button type="button" class="link" data-copy="${f.id}">Copiar lo marcado en la ${esc(f.copyFrom.label)}</button>` : '';
  return `<div class="item text" data-id="${f.id}"><span class="tl">${tagBadge(f.tag)}${esc(f.label)}</span>${hintHtml(f)}${copy}<div class="clist">${f.checklist.map((o) =>
    `<button type="button" class="cb${sel.includes(o) ? ' on' : ''}" data-cl="${f.id}" data-o="${esc(o)}"><i></i><span>${esc(o)}</span></button>`).join('')}</div>
    ${f.otherLabel && sel.includes(f.otherLabel) ? `<input class="sub-input" data-clo="${f.id}" value="${esc(d[f.id + '_otros'] || '')}" placeholder="Especificar">` : ''}</div>`;
}

function fieldHtml(form, f) {
  const d = current.forms[form.id];
  if (!applies(f, current)) {
    if (f.type === 'header' || f.type === 'subheader') {
      return `<div class="${f.type === 'header' ? 'hdr' : 'shdr'} off"><span class="code">${esc(f.code)}</span><span class="lbl">${esc(f.label)} ${tagBadge(f.tag)}</span></div>`;
    }
    if (f.type === 'note' || f.type === 'legend') return '';
    return `<div class="item off" data-id="${f.id}"><span class="code">${esc(f.code || '')}</span><span class="lbl">${tagBadge(f.tag)}<em>${esc(f.label ? f.label.slice(0, 70) + (f.label.length > 70 ? '…' : '') : '')}</em> <small>No procede (${naReason(f)})</small></span></div>`;
  }
  if (autoNA(f, current)) {
    const why = f.model === '4td' ? 'no se usa el Matrice 4TD' : 'no se usa ningún UAS con paracaídas (Mavic 3 o Matrice 350 en naranja)';
    if (f.type === 'header' || f.type === 'subheader') {
      return `<div class="shdr off"><span class="code">${esc(f.code)}</span><span class="lbl">${esc(f.label)} ${tagBadge(f.tag)}</span></div>`;
    }
    if (f.type === 'note') return '';
    return `<div class="item off" data-id="${f.id}"><span class="code">${esc(f.code || '')}</span><span class="lbl">${tagBadge(f.tag)}<em>${esc(f.label.slice(0, 70) + (f.label.length > 70 ? '…' : ''))}</em> <small>N/A automático (${why})</small></span></div>`;
  }
  switch (f.type) {
    case 'header': return `<div class="hdr"><span class="code">${esc(f.code)}</span><span class="lbl">${esc(f.label)} ${tagBadge(f.tag)}</span>${optCols(f.cols)}</div>`;
    case 'subheader': return `<div class="shdr"><span class="code">${esc(f.code)}</span><span class="lbl">${esc(f.label)} ${tagBadge(f.tag)}</span>${optCols(f.cols)}</div>`;
    case 'note': return `<div class="note${f.small ? ' small' : ''}${f.warn ? ' warn' : ''}">${esc(f.label)}</div>`;
    case 'legend': return `<details class="legend"><summary>Cómo cumplimentar este registro</summary>
      <p><b>Sin etiqueta</b> — COMÚN. Obligatorio en todos los vuelos, cualquiera que sea la categoría (A1/A3, A2, STS y SORA). Si el apartado no procede en ese vuelo (p. ej., no hay aeródromos próximos), marque N/A.</p>
      <p>${tagBadge('STS')} SOLO CATEGORÍA ESPECÍFICA. Obligatorio solo en STS-01, STS-02, STS-NE-01, STS-NE-02, SORA LCI y SORA Furtivismo. En vuelos A1/A3 y A2 se deja en blanco (la app los oculta).</p>
      <p>${tagBadge('FTS')} SOLO VUELOS CON FTS. Obligatorio solo si el UAS vuela con FTS, con paracaídas o sin él (Matrice 4TD, FTS de clase C6); imprescindible en BVLOS con los ConOps SORA. En el resto de vuelos se deja en blanco (la app los oculta).</p></details>`;
    case 'radio': {
      if (f.layout === 'grid4') {
        const v = getVal(form, f);
        return `<div class="item conops" data-id="${f.id}"><div class="conops-lbl">CONOPS</div><div class="conops-grid g4">${[0, 4, 1, 5, 2, 6, 3, 7].map((i) => [f.options[i], i]).map(([o, i]) =>
          `<button type="button" class="cg${v === o ? ' on' : ''}${ESPECIFICA.includes(o) ? ' esp' : ''}" data-f="${f.id}" data-i="${i}"><span>${esc(o)}</span><i></i></button>`).join('')}</div></div>`;
      }
      let extra = '';
      const v = getVal(form, f);
      if (f.text && (!f.text.requiredIf || v === f.text.requiredIf)) {
        extra += f.text.date
          ? `<label class="sub-date"><span>${esc(f.text.label)}</span><input type="date" data-t="${f.text.id}" value="${esc(d[f.text.id] || '')}"></label>`
          : `<input class="sub-input" data-t="${f.text.id}" value="${esc(d[f.text.id] || '')}" placeholder="${esc(f.text.label || 'Especificar')}">`;
      }
      if (f.layout === 'inline') {
        const stop = f.stop && v === f.stop ? '<div class="stop">NO SE PUEDE VOLAR</div>' : '';
        return `<div class="item inline" data-id="${f.id}"><div class="ilbl">${tagBadge(f.tag || f.badge)}${esc(f.label)}</div>${radioCircles(form, f, 'iopts')}${extra}${hintHtml(f)}${stop}</div>`;
      }
      const sugg = d._sugg && d._sugg[f.id] && d._sugg[f.id] === v ? '<em class="sugg">sugerido por ENAIRE</em>' : '';
      if (f.obs) extra += `<label class="obs"><span>Observaciones${d[f.id] === 'Incorrecto' ? ' <b class="req">(obligatorias: describa la incidencia)</b>' : ' (opcional)'}</span><input data-t="${f.obs.id}" value="${esc(d[f.obs.id] || '')}"></label>`;
      return `<div class="item${f.sub ? ' sub' : ''}${f.bold ? ' bold' : ''}${f.tag ? ' tagged' : ''}" data-id="${f.id}">
        <span class="code">${esc(f.code || '')}${tagBadge(f.tag)}</span><span class="lbl">${esc(f.label)}${sugg}${hintHtml(f)}${extra}</span>${radioCircles(form, f)}</div>`;
    }
    case 'multi': {
      const sel = asArr(getVal(form, f));
      return `<div class="item inline" data-id="${f.id}"><div class="ilbl">${esc(f.label)} <small class="muted">(puede marcar ambos)</small></div><div class="iopts">${f.options.map((o) =>
        `<button type="button" class="rd${sel.includes(o) ? ' on' : ''}" data-ml="${f.id}" data-o="${esc(o)}"><i></i><span>${esc(o)}</span></button>`).join('')}</div></div>`;
    }
    case 'text': case 'date': {
      if (f.checklist) return checklistHtml(form, f);
      if (f.choices) {
        const v = getVal(form, f);
        return `<div class="item inline" data-id="${f.id}"><div class="ilbl">${esc(f.label)}</div><div class="iopts">${f.choices.map((o) =>
          `<button type="button" class="rd${v === o ? ' on' : ''}" data-ch="${f.id}" data-o="${esc(o)}"><i></i><span>${esc(o)}</span></button>`).join('')}</div></div>`;
      }
      const v = getVal(form, f) || '';
      const inp = f.type === 'date' ? `<input type="date" data-v="${f.id}" value="${esc(v)}">`
        : f.multiline ? `<textarea data-v="${f.id}" rows="2" ${f.readonly ? 'readonly' : ''}>${esc(v)}</textarea>`
        : `<input data-v="${f.id}" value="${esc(v)}" ${f.readonly ? 'readonly' : ''} ${f.numeric ? 'inputmode="decimal"' : ''}>`;
      let btns = '';
      if (f.autofill === 'agent' && settings.agent) btns += `<button type="button" class="link" data-me="${f.id}">Usar mi nombre</button>`;
      if (f.autoTitle) btns += `<button type="button" class="link" data-auto="${f.id}">Rellenar «${esc(autoTitle(current))}»</button>`;
      if (f.quick) btns += f.quick.map((q) => `<button type="button" class="chip" data-q="${f.id}" data-o="${esc(q)}">${esc(q)}</button>`).join('');
      return `<div class="item text" data-id="${f.id}"><label><span class="tl">${tagBadge(f.tag)}${esc(f.label)}</span>${inp}</label>${hintHtml(f)}${btns}</div>`;
    }
    case 'list': {
      const vals = asArr(d[f.id]);
      const zones = current.forms.f01.airspace?.zones || [];
      const names = zones.map(zoneTitle).filter((n) => !vals.includes(n));
      const need = !f.requiredIf || d[f.requiredIf.id] === f.requiredIf.value;
      return `<div class="item list" data-id="${f.id}"><span class="tl">${esc(f.label)}</span>
        <small class="hint">${need ? 'Relacione las zonas para las que no se dispone de permiso (se excluyen del vuelo).' : 'Solo si en 0.4.9 marca «Sí». Puede dejarse vacío.'}</small>
        ${f.rects.map((_, i) => `<div class="li-row"><b>${i + 1}</b><input data-li="${f.id}" data-i="${i}" value="${esc(vals[i] || '')}" placeholder="Denominación en ENAIRE Drones"></div>`).join('')}
        ${names.length ? `<div class="zchips"><small>Añadir zona encontrada:</small>${names.map((n) => `<button type="button" class="chip" data-lz="${f.id}" data-o="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : ''}</div>`;
    }
    case 'semantic': {
      const m = d[f.id] || {}, refs = msRefsOf(m), env = refs.length ? msEnvelope(refs) : null;
      const cell = (k) => env ? `<span class="ms-ref">${fmtEs(env[k])}</span>` : `<input data-ms="${k}" value="${esc(m[k] ?? '')}" inputmode="decimal">`;
      const refBtn = (r, txt) => `<button type="button" class="cb${refs.includes(r) ? ' on' : ''}" data-msref="${r}"><i></i><span>${txt}</span></button>`;
      return `<div class="item semantic" data-id="${f.id}">
        ${refBtn('C5', '<b>Se aplican los valores de referencia SORA LCI / Furtivismo para drones C5.</b> Velocidad operacional máxima: 23 m/s.')}
        ${refBtn('C6', '<b>Se aplican los valores de referencia para drones C6 (Matrice 4TD).</b> Velocidad operacional máxima: 15 m/s (modo N).')}
        <small class="hint">Puede marcar las dos si en la operación vuelan drones C5 y el Matrice 4TD. Con alguna referencia marcada, en el PDF no se rellenan los valores de esta operación ni la velocidad. Con las dos, el plano 0.8 y el cálculo de población 0.9 usan la envolvente (geografía de 2.000 m).</small>
        <table class="ms"><thead><tr><th>Distancias en metros</th><th>Ref. C5</th><th>Ref. C6</th><th>${refs.length ? `Se usa (${refs.join(' + ')})` : 'Esta operación'}</th></tr></thead><tbody>
        ${MS_KEYS.map(([k, l, g]) => `<tr><td><small>${esc(g)}</small><br>${esc(l)}</td><td>${fmtEs(MS_REFS.C5[k])}</td><td>${fmtEs(MS_REFS.C6[k])}</td><td>${cell(k)}</td></tr>`).join('')}
        <tr><td>Velocidad operacional máx. (m/s)<br><small>23 m/s como máximo</small></td><td>23</td><td>15</td><td>${cell('vel')}</td></tr></tbody></table>
        <small class="hint">Rellene los valores de esta operación solo si difieren de los de referencia. La geografía de vuelo no puede superar la de referencia; el volumen de contingencia, el margen por riesgo en tierra y el área adyacente no pueden ser menores. La velocidad solo puede ser inferior a 23 m/s si no se usan los valores de referencia. En STS-01/STS-02 se aplican los valores del escenario estándar. Matrice 4TD en SORA: modo N (15 m/s).</small></div>`;
    }
    case 'image': {
      const v = d[f.id];
      const gen = f.generator === 'plan' ? '<button type="button" class="btn primary" data-gen="plan">Generar plano automáticamente</button>'
        : f.generator === 'pop' ? '<button type="button" class="btn primary" data-gen="pop">Calcular y generar (JRC-GEOSTAT 2018)</button>' : '';
      const staleImg = f.id === 'plano' && planoStale(current) ? '<div class="stalebox">⚠︎ El plano se generó con otras coordenadas, otro modelo semántico (0.7) u otras zonas excluidas (0.4.9). Vuelva a generarlo.</div>' : '';
      return `<div class="item image" data-id="${f.id}"><span class="tl">${tagBadge(f.tag)}${esc(f.label)}</span>${hintHtml(f)}${staleImg}
        <div class="as-img">${v ? `<img src="${v}" alt="">` : '<div class="ph">Sin imagen</div>'}</div>
        <div class="row-btns">${gen}<label class="btn ghost file-btn">📷 Subir imagen<input type="file" accept="image/*" data-img="${f.id}" hidden></label>
        ${v ? `<button type="button" class="btn ghost" data-imgclear="${f.id}">Quitar</button>` : ''}</div></div>`;
    }
    case 'check': {
      const on = !!d[f.id];
      return `<div class="item check" data-id="${f.id}"><button type="button" class="cb${on ? ' on' : ''}" data-c="${f.id}"><i></i><span>${esc(f.label)}</span></button>
        ${f.text && on ? `<input class="sub-input" data-t="${f.text.id}" value="${esc(d[f.text.id] || '')}" placeholder="Especificar">` : ''}</div>`;
    }
    case 'signature': {
      const v = d[f.id];
      return `<div class="item sigf" data-id="${f.id}"><span class="tl">${esc(f.label)}</span>
        <div class="sig-prev" data-s="${f.id}">${v ? `<img src="${v}">` : '<em>Toque para firmar con el dedo</em>'}</div>
        ${v ? `<button type="button" class="link" data-sclear="${f.id}">Borrar firma</button>` : ''}</div>`;
    }
    case 'crew': {
      const c = d[f.id] || {};
      return `<div class="item crew${c.na ? ' na' : ''}" data-id="${f.id}">
        <div class="crew-h"><span class="code">${f.code}</span><span>Nombre y apellidos</span>
          ${f.optional ? `<button type="button" class="chip${c.na ? ' on' : ''}" data-na="${f.id}">No aplica</button>` : ''}</div>
        ${c.na ? '<p class="muted small">No hay más miembros de la tripulación (se imprimirá N/A).</p>' : `
        <input data-crew="${f.id}" value="${esc(c.name || '')}" placeholder="Nombre y apellidos">
        ${settings.agent ? `<button type="button" class="link" data-crewme="${f.id}">Usar mi nombre</button>` : ''}
        <button type="button" class="cb${c.ok ? ' on' : ''}" data-crewok="${f.id}"><i></i><span>Sí — en condiciones adecuadas y conoce las tareas de su puesto</span></button>
        <div class="sig-prev small" data-crewsig="${f.id}">${c.sig ? `<img src="${c.sig}">` : '<em>Firma: toque para firmar</em>'}</div>`}
      </div>`;
    }
    case 'airspace': return airspaceHtml(form, f);
    case 'satmap': {
      const a = current.forms.f01.airspace || {};
      return `<div class="item image" data-id="${f.id}"><span class="tl">${esc(f.label)}</span>
        <small class="hint">Se genera con las coordenadas y el radio del apartado 0.3${a.lat != null ? ` (${esc(formatEnaire(a.lat, a.lon))}, radio ${a.radius} m)` : ''}.</small>
        <div class="as-img">${a.satImg ? `<img src="${a.satImg}" alt="Mapa de la zona de vuelo">` : '<div class="ph">Sin mapa</div>'}</div>
        <div class="row-btns"><button type="button" class="btn primary" data-gen="sat">${a.satImg ? 'Volver a generar el mapa' : 'Generar mapa de la zona de vuelo'}</button></div></div>`;
    }
    case 'popcalc': {
      const p = current.forms.f01.pop;
      const n1 = (v) => fmtEs(v, 1);
      const stale = popStale(current), rr = popRadii(current);
      const fz = p && p.ms ? `geografía ${n1(p.ms.dist)} + contingencia ${n1(p.ms.scv)} + margen por riesgo en tierra ${n1(p.ms.sgrb)} = radio ${n1(p.r3)} m` : p ? `radio ${n1(p.r3)} m` : '';
      return `<div class="item popcalc" data-id="${f.id}">
        ${stale ? `<div class="stalebox">⚠︎ Este cálculo se hizo con una zona de vuelo de ${n1(p.r3)} m de radio, pero con las coordenadas y el modelo semántico actuales la zona de vuelo tiene ${n1(rr.r3)} m (y el área adyacente llega a ${n1(rr.r4)} m). Pulse «Volver a calcular».${popAuto(current) ? '' : ' (Las densidades escritas a mano no se cambian hasta que vuelva a calcular.)'}</div>` : ''}
        <p class="small">La aplicación calcula las densidades con la malla oficial de población <b>JRC-GEOSTAT 2018</b> (Eurostat, celdas de 1 km²), incluida en la app y válida sin conexión para Extremadura y su entorno (≈15 km). Usa las coordenadas de 0.3 y las distancias del modelo semántico (0.7): zona de vuelo = geografía + contingencia + margen por riesgo en tierra; área adyacente = franja de la anchura indicada en 0.7 a partir del borde del margen por riesgo en tierra (como en la hoja «Cálculo Área Adyacente» de AESA, que resta ese margen). Rellena las dos densidades, la fuente y las dos capturas; el mapa base requiere conexión.</p>
        <button type="button" class="btn primary" data-gen="pop">${p ? 'Volver a calcular densidades y capturas' : 'Calcular densidades y generar capturas'}</button>
        ${p ? `<table class="ms pop"><tbody>
          <tr><td>Densidad máxima en la zona de vuelo (${fz})</td><td><b>${n1(p.maxFz)}</b> hab/km²</td></tr>
          <tr><td>Densidad media en el área adyacente (${n1(p.r3)}–${n1(p.r4)} m)</td><td><b>${n1(p.meanAdj)}</b> hab/km²</td></tr>
          <tr><td>Personas en el primer kilómetro del área adyacente</td><td>${n1(p.firstKm)}</td></tr>
          <tr><td>Celdas del área adyacente con más de 250 hab/km²</td><td>${p.over250} (máx. ${n1(p.maxAdj)})</td></tr>
        </tbody></table><small class="hint">Calculado el ${new Date(p.at).toLocaleString('es-ES')}. Revise las capturas: los núcleos de población y eventos programados deben comprobarse igualmente.</small>` : ''}</div>`;
    }
  }
  return '';
}

function airspaceHtml(form, f) {
  const a = current.forms.f01.airspace || {};
  const coordTxt = a.lat != null ? formatEnaire(a.lat, a.lon) : '';
  return `<div class="item airspace" data-id="${f.id}">
    <div class="as-controls">
      <label class="field"><span>Coordenadas del centro (formato ENAIRE Drones, p. ej. «383258.917658N 0060114.818668W»; también decimal, GMS o UTM)</span>
        <input id="as-coords" value="${esc(a.input || coordTxt)}" placeholder="383258.917658N 0060114.818668W" inputmode="text" autocapitalize="characters"></label>
      <div class="row-btns">
        <button type="button" class="btn ghost" id="as-gps">📍 Mi ubicación</button>
        <button type="button" class="btn ghost" id="as-map">🗺 Elegir en mapa</button>
      </div>
      <label class="field inline-f"><span>Radio de la zona de vuelo (m)</span>
        <input id="as-radius" type="number" min="10" max="5000" step="10" inputmode="numeric" value="${a.radius || settings.radius || 250}"></label>
      <button type="button" class="btn primary" id="as-run">Generar capturas y evaluar zonas ENAIRE</button>
    </div>
    <div class="as-img">${a.enaireImg ? `<img src="${a.enaireImg}" alt="Imagen ENAIRE Drones">` : '<div class="ph">Sin imagen</div>'}<small>(Imagen ENAIRE Drones. En planes de zona extensa, la imagen debe abarcar todo el ámbito del plan: aumente el radio)</small></div>
    ${a.zones ? zonesHtml(a) : ''}
  </div>`;
}
function zonesHtml(a) {
  return `<div class="zones"><div class="shdr"><span class="lbl">Zonas geográficas UAS en el radio de ${a.radius} m (texto oficial ENAIRE)</span></div>
    ${a.zones.length ? a.zones.map((z) => `<details><summary><b>${esc(zoneTitle(z))}</b>${z.capa !== 'aero' ? ` <small>[${esc(z.capaEtiqueta)}]</small>` : ''}${z.centerInside === false ? ' <small>(en parte del radio)</small>' : ''}</summary><p>${esc(z.message).replace(/\n/g, '<br>')}</p></details>`).join('')
      : '<p class="muted">No se han identificado zonas geográficas UAS en el radio indicado.</p>'}
    <p class="muted small">Consulta: ${new Date(a.zonesAt).toLocaleString('es-ES')} · Fuente: ENAIRE (servAIS). Información orientativa: compruebe siempre drones.enaire.es y los NOTAM.</p></div>`;
}

function copyChecklist(form, f, force) {
  const d = current.forms[form.id], src = current.forms[f.copyFrom.form];
  if (!force && d[f.id + '_sel'] !== undefined) return;
  const srcSel = asArr(src[f.copyFrom.id + '_sel']);
  if (!force && !srcSel.length) return;
  d[f.id + '_sel'] = f.checklist.filter((o) => srcSel.includes(o));
  d[f.id + '_otros'] = src[f.copyFrom.id + '_otros'] || '';
  d[f.id] = checklistText(f, d);
  save();
}
function renderForm(form) {
  const d = current.forms[form.id];
  for (const f of form.fields) if (f.checklist && f.copyFrom) copyChecklist(form, f, false);
  const miss = missing(form);
  const missIds = new Set(miss.map((m) => m.id));
  app.innerHTML = `
    <header class="topbar"><a class="icon-btn" href="#/op/${current.id}">‹</a><div><h1>${esc(form.short)}</h1><small>${esc(current.forms.f01.titulo || '')}</small></div>
      <span class="badge ${miss.length ? 'pend' : 'ok'}">${miss.length ? miss.length + ' pend.' : 'Completo'}</span></header>
    <main class="wrap doc">
      ${docHeader(form)}
      ${warnBox(form)}
      <div class="fields">${form.fields.map((f) => fieldHtml(form, f)).join('')}</div>
      ${showErrors && miss.length ? `<div class="errbox"><b>Faltan ${miss.length} campo(s):</b><ul>${miss.slice(0, 40).map((m) => `<li><a href="#" data-goto="${esc(m.id)}">${esc(m.label)}</a></li>`).join('')}</ul></div>` : ''}
    </main>
    <footer class="bottombar">
      <button class="btn ghost" id="next">${nextFormLabel(form)}</button>
      <button class="btn primary" id="export">Exportar PDF</button>
    </footer>`;
  if (showErrors) app.querySelectorAll('.item').forEach((el) => { if (missIds.has(el.dataset.id)) el.classList.add('missing'); });
  bindForm(form);
}
function warnBox(form) {
  const w = warnings(form);
  return w.length ? `<div class="warnbox">${w.map((x) => `<p>⚠︎ ${esc(x)}</p>`).join('')}</div>` : '';
}
async function fileToDataUrl(file, max = 1800) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}
async function generatePlan(form) {
  const d = current.forms.f01, a = d.airspace || {};
  if (a.lat == null) return toast('Primero genere el apartado 0.3 (coordenadas del despegue)', true);
  const m = d.ms || {};
  const ms = { dist: num(m.dist), scv: num(m.scv), sgrb: num(m.sgrb), ady: num(m.ady) };
  if (!Object.values(ms).every((x) => Number.isFinite(x) && x >= 0) || !(ms.dist > 0)) return toast('Complete antes el modelo semántico (0.7)', true);
  if (!navigator.onLine) return toast('Se necesita conexión para descargar la cartografía', true);
  const f = form.fields.find((x) => x.id === 'plano');
  const b = busy('Generando plano del modelo semántico…');
  try {
    const excl = asArr(d.excluidas).map((x) => String(x || '').trim()).filter(Boolean);
    const zs = (a.zones || []).filter((z) => excl.includes(zoneTitle(z)));
    const r4 = ms.dist + ms.scv + ms.sgrb + ms.ady;
    let hatch = [];
    if (zs.length) { b.set('Descargando las zonas excluidas (ENAIRE)…'); hatch = await zoneGeometries(zs, a.lat, a.lon, r4 * 2); }
    b.set('Dibujando el plano…');
    d.plano = await renderPlan({ lat: a.lat, lon: a.lon, ms, hatch, width: 1800, height: 1800 * (f.rect[3] / f.rect[2]) });
    d.planoBasis = msBasis(current);
    save(); b.close();
    if (excl.length > zs.length) toast('Alguna zona excluida escrita a mano no se ha podido tramar (use los botones de zonas encontradas)', true);
    rerender(form);
  } catch (e) { b.close(); console.error(e); toast('No se pudo generar el plano: ' + e.message, true); }
}
function fmtEs(v, dec = 0) {
  const k = 10 ** dec, r = Math.round(v * k) / k;
  const [i, f] = Math.abs(r).toFixed(dec).split('.');
  const s = i.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (r < 0 ? '-' : '') + s + (f && +f ? ',' + f.replace(/0+$/, '') : '');
}
async function generateSat(form) {
  const a = current.forms.f01.airspace || {};
  if (a.lat == null) return toast('Primero indique las coordenadas y pulse «Generar capturas» en 0.3', true);
  if (!navigator.onLine) return toast('Se necesita conexión para descargar la ortofoto', true);
  const b = busy('Generando mapa de la zona de vuelo…');
  try {
    a.satImg = await renderMap({ lat: a.lat, lon: a.lon, radius: a.radius, kind: 'sat', width: 1800, height: 1800 * (174 / 494.2) });
    save(); b.close(); rerender(form);
  } catch (e) { b.close(); console.error(e); toast('No se pudo generar el mapa: ' + e.message, true); }
}
async function generatePop(form) {
  const d = current.forms.f01, a = d.airspace || {};
  if (a.lat == null) return toast('Primero genere el apartado 0.3 (coordenadas del despegue)', true);
  const m = d.ms || {};
  const ms = { dist: num(m.dist), scv: num(m.scv), sgrb: num(m.sgrb), ady: num(m.ady) };
  if (!Object.values(ms).every((x) => Number.isFinite(x) && x >= 0) || !(ms.dist > 0)) return toast('Complete antes el modelo semántico (0.7)', true);
  const r3 = ms.dist + ms.scv + ms.sgrb, r4 = r3 + ms.ady;
  const b = busy('Calculando densidad de población (JRC-GEOSTAT 2018)…');
  try {
    const res = await analyzePopulation(a.lat, a.lon, r3, r4);
    const { cells, ...summary } = res;
    d.pop = { ...summary, ms: { dist: ms.dist, scv: ms.scv, sgrb: ms.sgrb, ady: ms.ady } };
    d.densMax = fmtEs(res.maxFz, 0);
    d.densMed = fmtEs(res.meanAdj, 1);
    d.fuentePob = 'JRC-GEOSTAT 2018 (Eurostat)';
    if (SORA.includes(current.common.conops)) {
      const ok = res.maxFz < 50 && res.meanAdj <= 50 && res.firstKm <= 50 && res.over250 === 0;
      d.riesgoTierra = ok ? 'Sí' : 'No (no se puede volar)';
    }
    save();
    if (navigator.onLine) {
      const fr = (id) => form.fields.find((x) => x.id === id).rect;
      const [w1, h1] = fr('capMax').slice(2), [w2, h2] = fr('capMed').slice(2);
      b.set('Generando captura de la densidad máxima…');
      d.capMax = await renderDensity({ res, ms, mode: 'max', width: 1800, height: 1800 * (h1 / w1) });
      b.set('Generando captura de la densidad media…');
      d.capMed = await renderDensity({ res, ms, mode: 'mean', width: 1800, height: 1800 * (h2 / w2) });
      save(); b.close();
      toast('Densidades calculadas y capturas generadas');
    } else {
      b.close();
      toast('Densidades calculadas. Sin conexión no se pueden generar las capturas: repita con cobertura', true);
    }
    rerender(form);
  } catch (e) { b.close(); console.error(e); toast('No se pudo calcular la población: ' + e.message, true); }
}
function nextFormLabel(form) {
  const i = FORMS.indexOf(form);
  return i < FORMS.length - 1 ? `Siguiente: ${FORMS[i + 1].file.slice(0, 2)} ›` : 'Volver a la operación';
}

function rerender(form) {
  const y = window.scrollY;
  renderForm(form);
  window.scrollTo(0, y);
}

function bindForm(form) {
  const d = current.forms[form.id];
  const byId = Object.fromEntries(form.fields.filter((f) => f.id).map((f) => [f.id, f]));
  const main = $('main');

  main.addEventListener('click', async (e) => {
    const t = e.target.closest('button, [data-s], [data-crewsig], a[data-goto]');
    if (!t) return;
    if (t.dataset.goto) {
      e.preventDefault();
      const el = main.querySelector(`.item[data-id="${CSS.escape(t.dataset.goto)}"]`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (t.dataset.f && byId[t.dataset.f].multi) {
      const f = byId[t.dataset.f]; const o = f.options[+t.dataset.i];
      const cur = asArr(getVal(form, f));
      setVal(form, f, f.options.filter((x) => (x === o ? !cur.includes(x) : cur.includes(x))));
      return rerender(form);
    }
    if (t.dataset.f) {
      const f = byId[t.dataset.f];
      const o = f.options[+t.dataset.i];
      setVal(form, f, getVal(form, f) === o && !f.bind ? '' : o);
      if (d._sugg) delete d._sugg[f.id];
      return rerender(form);
    }
    if (t.dataset.ml) {
      const f = byId[t.dataset.ml]; const o = t.dataset.o;
      const cur = asArr(getVal(form, f));
      setVal(form, f, f.options.filter((x) => (x === o ? !cur.includes(x) : cur.includes(x))));
      return rerender(form);
    }
    if (t.dataset.ch) { const f = byId[t.dataset.ch]; setVal(form, f, getVal(form, f) === t.dataset.o ? '' : t.dataset.o); return rerender(form); }
    if (t.dataset.cl) {
      const f = byId[t.dataset.cl]; const o = t.dataset.o;
      const cur = selOf(f, d, current.common);
      const next = f.checklist.filter((x) => (x === o ? !cur.includes(x) : cur.includes(x)));
      if (f.bind) current.common[f.bind] = next;
      else { d[f.id + '_sel'] = next; d[f.id] = checklistText(f, d); }
      save();
      return rerender(form);
    }
    if (t.dataset.q) { setVal(form, byId[t.dataset.q], t.dataset.o); return rerender(form); }
    if (t.dataset.auto) { d[t.dataset.auto] = autoTitle(current); save(); return rerender(form); }
    if (t.dataset.lz) {
      const f = byId[t.dataset.lz]; const vals = asArr(d[f.id]).slice();
      const i = [...Array(f.rects.length).keys()].find((k) => !String(vals[k] || '').trim());
      if (i === undefined) return toast('La tabla solo admite 5 zonas', true);
      vals[i] = t.dataset.o; d[f.id] = vals; save(); return rerender(form);
    }
    if (t.dataset.msref) {
      const m = (d.ms ||= {});
      const r = t.dataset.msref, cur = msRefsOf(m);
      m.ref = cur.includes(r) ? cur.filter((x) => x !== r) : [...cur, r];
      if (m.ref.length) {
        Object.assign(m, Object.fromEntries(Object.entries(msEnvelope(m.ref)).map(([k, v]) => [k, String(v)])));
      } else {
        // Sin referencias se dejan las casillas vacías para escribir los valores propios
        for (const k of Object.keys(MS_REFS.C5)) m[k] = '';
      }
      save(); return rerender(form);
    }
    if (t.dataset.imgclear) { d[t.dataset.imgclear] = null; if (t.dataset.imgclear === 'plano') delete d.planoBasis; save(); return rerender(form); }
    if (t.dataset.gen === 'plan') return generatePlan(form);
    if (t.dataset.gen === 'sat') return generateSat(form);
    if (t.dataset.gen === 'pop') return generatePop(form);
    if (t.dataset.copy) { copyChecklist(form, byId[t.dataset.copy], true); return rerender(form); }
    if (t.dataset.c) { d[t.dataset.c] = !d[t.dataset.c]; save(); return rerender(form); }
    if (t.dataset.me) { d[t.dataset.me] = settings.agent; save(); return rerender(form); }
    if (t.dataset.s) {
      const s = await openSignaturePad({ title: byId[t.dataset.s].label, savedSignature: settings.signature });
      if (s) { d[t.dataset.s] = s; save(); rerender(form); }
      return;
    }
    if (t.dataset.sclear) { d[t.dataset.sclear] = null; save(); return rerender(form); }
    if (t.dataset.na) { const c = (d[t.dataset.na] ||= {}); c.na = !c.na; save(); return rerender(form); }
    if (t.dataset.crewme) { const c = (d[t.dataset.crewme] ||= {}); c.name = settings.agent; save(); return rerender(form); }
    if (t.dataset.crewok) { const c = (d[t.dataset.crewok] ||= {}); c.ok = !c.ok; save(); return rerender(form); }
    if (t.dataset.crewsig) {
      const c = (d[t.dataset.crewsig] ||= {});
      const s = await openSignaturePad({ title: `Firma ${t.dataset.crewsig} · ${c.name || ''}`, savedSignature: c.name && c.name === settings.agent ? settings.signature : null });
      if (s) { c.sig = s; save(); rerender(form); }
    }
  });
  main.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.v) { setVal(form, byId[el.dataset.v], el.value); updateBadge(form); }
    if (el.dataset.clo) { const f = byId[el.dataset.clo]; d[f.id + '_otros'] = el.value; d[f.id] = checklistText(f, d); save(); updateBadge(form); }
    if (el.dataset.t) { d[el.dataset.t] = el.value; save(); updateBadge(form); }
    if (el.dataset.crew) { (d[el.dataset.crew] ||= {}).name = el.value; save(); updateBadge(form); }
    if (el.dataset.li) { const vals = asArr(d[el.dataset.li]).slice(); vals[+el.dataset.i] = el.value; d[el.dataset.li] = vals; save(); updateBadge(form); }
    if (el.dataset.ms) { (d.ms ||= {})[el.dataset.ms] = el.value; save(); updateBadge(form); }
  });
  main.addEventListener('change', async (e) => {
    const el = e.target;
    if (!el.dataset.img || !el.files?.[0]) return;
    try {
      d[el.dataset.img] = await fileToDataUrl(el.files[0]);
      if (el.dataset.img === 'plano') delete d.planoBasis; // plano propio: no se comprueba
      save(); rerender(form);
    } catch (err) { toast('No se pudo leer la imagen: ' + err.message, true); }
  });
  main.addEventListener('change', (e) => { if (e.target.type === 'date' && e.target.dataset.v) rerender(form); });

  $('#export').onclick = () => {
    const m = missing(form);
    if (m.length) {
      showErrors = true; rerender(form);
      toast(`Faltan ${m.length} campo(s) por rellenar`, true);
      const first = $('.item.missing');
      if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    exportForms([form], false);
  };
  $('#next').onclick = () => {
    const i = FORMS.indexOf(form);
    location.hash = i < FORMS.length - 1 ? `#/op/${current.id}/${FORMS[i + 1].id}` : `#/op/${current.id}`;
    window.scrollTo(0, 0);
  };
  if (form.id === 'f01') bindAirspace(form);
}
function updateBadge(form) {
  const m = missing(form).length;
  const b = $('.badge');
  if (b) { b.className = 'badge ' + (m ? 'pend' : 'ok'); b.textContent = m ? m + ' pend.' : 'Completo'; }
}

// --------------------------------------------------------------------------
// Herramienta de espacio aéreo (0.3 + mapa de la zona de vuelo)
// --------------------------------------------------------------------------
function bindAirspace(form) {
  const d = current.forms.f01;
  const a = (d.airspace ||= { radius: settings.radius || 250 });
  const coordsInput = $('#as-coords');
  coordsInput.addEventListener('input', () => { a.input = coordsInput.value; save(); });
  $('#as-radius').addEventListener('input', (e) => { a.radius = Math.max(10, parseInt(e.target.value, 10) || 250); save(); });
  $('#as-gps').onclick = () => {
    if (!navigator.geolocation) return toast('Este dispositivo no permite obtener la ubicación', true);
    const b = busy('Obteniendo ubicación GPS…');
    navigator.geolocation.getCurrentPosition((p) => {
      b.close();
      coordsInput.value = formatEnaire(p.coords.latitude, p.coords.longitude);
      a.input = coordsInput.value; save();
      toast(`Ubicación obtenida (±${Math.round(p.coords.accuracy)} m)`);
    }, (err) => { b.close(); toast('No se pudo obtener la ubicación: ' + err.message, true); }, { enableHighAccuracy: true, timeout: 20000 });
  };
  $('#as-map').onclick = async () => {
    const start = parseCoords(coordsInput.value) || (a.lat != null ? { lat: a.lat, lon: a.lon } : { lat: 39.2, lon: -6.15 });
    const r = await pickOnMap(start, a.radius || settings.radius || 250);
    if (r) { coordsInput.value = formatEnaire(r.lat, r.lon); a.input = coordsInput.value; save(); }
  };
  $('#as-run').onclick = async () => {
    const c = parseCoords(coordsInput.value);
    if (!c) return toast('Coordenadas no válidas. Ej.: 383258.917658N 0060114.818668W', true);
    const radius = Math.max(10, parseInt($('#as-radius').value, 10) || 250);
    if (!navigator.onLine) return toast('Se necesita conexión a Internet para consultar ENAIRE y la cartografía', true);
    const b = busy('Consultando zonas UAS en ENAIRE…');
    try {
      const z = await queryZones(c.lat, c.lon, radius);
      b.set('Generando imagen ENAIRE Drones…');
      const enaireImg = await renderMap({ lat: c.lat, lon: c.lon, radius, kind: 'enaire', width: 1800, height: 1800 * (154.2 / 494.2) });
      b.set('Generando imagen satélite…');
      const satImg = await renderMap({ lat: c.lat, lon: c.lon, radius, kind: 'sat', width: 1800, height: 1800 * (174 / 494.2) });
      Object.assign(a, {
        lat: c.lat, lon: c.lon, radius, input: coordsInput.value, zones: z.zones, zonesAt: z.queriedAt,
        coordsText: formatCoords(c.lat, c.lon), enaireImg, satImg,
      });
      d.coordenadas = formatCoords(c.lat, c.lon);
      // Sugerencias para 0.4.x (el Agente puede cambiarlas)
      const has = classify(z.zones);
      d._sugg = d._sugg || {};
      for (const f of form.fields) {
        if (!f.suggest) continue;
        const sv = has[f.suggest] ? 'Sí' : 'No';
        if (!d[f.id] || d._sugg[f.id]) { d[f.id] = sv; d._sugg[f.id] = sv; }
      }
      save();
      b.close();
      toast(`${z.zones.length} zona(s) UAS en el radio de ${radius} m`);
      rerender(form);
    } catch (e) {
      b.close(); console.error(e);
      toast('No se pudo completar: ' + e.message + '. Nada se ha dado por bueno; vuelva a intentarlo.', true);
    }
  };
}

function pickOnMap(start, radius) {
  return new Promise((resolve) => {
    const L = window.L;
    const wrap = document.createElement('div');
    wrap.className = 'map-modal';
    wrap.innerHTML = `<div class="map-head"><button class="btn ghost" data-a="cancel">Cancelar</button><span id="pick-coord">Toque el mapa para situar el centro</span><button class="btn primary" data-a="ok">Aceptar</button></div><div id="pick-map"></div>`;
    document.body.appendChild(wrap);
    document.body.classList.add('no-scroll');
    const map = L.map('pick-map', { zoomControl: true }).setView([start.lat, start.lon], 15);
    const base = L.tileLayer('https://tms-ign-base.idee.es/1.0.0/IGNBaseTodo/{z}/{x}/{-y}.jpeg', { maxZoom: 19, maxNativeZoom: 17, attribution: '© IGN' });
    const pnoa = L.tileLayer('https://tms-pnoa-ma.idee.es/1.0.0/pnoa-ma/{z}/{x}/{-y}.jpeg', { maxZoom: 20, maxNativeZoom: 19, attribution: '© IGN PNOA' });
    base.addTo(map);
    let overlays = [];
    const zonesToggle = { on: true };
    function refreshZones() {
      overlays.forEach((o) => map.removeLayer(o)); overlays = [];
      if (!zonesToggle.on) return;
      const b = map.getBounds(), sz = map.getSize();
      const sw = toMerc(b.getSouth(), b.getWest()), ne = toMerc(b.getNorth(), b.getEast());
      const ext = { minx: sw.x, miny: sw.y, maxx: ne.x, maxy: ne.y };
      overlays.push(L.imageOverlay(exportUrl(ENAIRE_ENP, ext, sz.x, sz.y), b, { opacity: 0.45 }).addTo(map));
      overlays.push(L.imageOverlay(exportUrl(ENAIRE_EXPORT.replace(/\/export$/, ''), ext, sz.x, sz.y), b, { opacity: 0.55 }).addTo(map));
    }
    const ZonesCtl = L.Control.extend({
      onAdd() { const el = L.DomUtil.create('button', 'leaflet-bar zones-btn'); el.textContent = 'Zonas UAS'; el.classList.add('on');
        L.DomEvent.on(el, 'click', (ev) => { L.DomEvent.stop(ev); zonesToggle.on = !zonesToggle.on; el.classList.toggle('on', zonesToggle.on); refreshZones(); }); return el; },
    });
    new ZonesCtl({ position: 'topright' }).addTo(map);
    L.control.layers({ 'Mapa IGN': base, 'Satélite PNOA': pnoa }, {}, { position: 'topright' }).addTo(map);
    map.on('moveend', refreshZones);
    let pos = L.latLng(start.lat, start.lon);
    const marker = L.circleMarker(pos, { radius: 6, color: '#0057b8', fillOpacity: 1 }).addTo(map);
    const circle = L.circle(pos, { radius, color: '#0057b8', weight: 2, fillOpacity: 0.15 }).addTo(map);
    const showPos = () => { wrap.querySelector('#pick-coord').textContent = formatEnaire(pos.lat, pos.lng); };
    showPos();
    map.on('click', (e) => { pos = e.latlng; marker.setLatLng(pos); circle.setLatLng(pos); showPos(); });
    setTimeout(() => { map.invalidateSize(); refreshZones(); }, 50);
    wrap.addEventListener('click', (e) => {
      const act = e.target.closest('button')?.dataset.a;
      if (!act) return;
      map.remove(); wrap.remove(); document.body.classList.remove('no-scroll');
      resolve(act === 'ok' ? { lat: pos.lat, lon: pos.lng } : null);
    });
  });
}

// --------------------------------------------------------------------------
// Arranque
// --------------------------------------------------------------------------
(async function init() {
  const s = await getKV('settings');
  if (s) settings = { ...settings, ...s };
  try { await cargarFlota(); await migrarOperaciones(); } catch (e) { console.error(e); }
  window.addEventListener('hashchange', route);
  await route();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const hadSw = !!navigator.serviceWorker.controller;
    let reloaded = false;
    // Cuando entra una versión nueva, se recarga una vez para usarla (los datos están en el dispositivo).
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadSw && !reloaded) { reloaded = true; location.reload(); } });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') navigator.serviceWorker.getRegistration().then((r) => r && r.update()).catch(() => {}); });
  }
})();

// Exposición para pruebas automatizadas
window.__uas = { FORMS, missing: (f, op) => missing(f, op), warnings: (f, op) => warnings(f, op), buildFormPdf, mergePdfs, get current() { return current; }, set current(v) { current = v; }, putOp, newOp };
