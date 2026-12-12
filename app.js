import { FORMS, FORM_BY_ID, MATRICE, MAVIC } from './schema.js';
import { listOps, getOp, putOp, delOp, getKV, setKV } from './db.js';
import { openSignaturePad } from './signature.js';
import { parseCoords, formatCoords, formatEnaire, toMerc, fromMerc } from './geo.js';
import { queryZones, classify, zoneTitle, ENAIRE_EXPORT, ENAIRE_ENP, exportUrl } from './enaire.js';
import { renderMap } from './mapshot.js';
import { buildFormPdf, mergePdfs } from './pdfexport.js';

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
export function checklistText(f, d) {
  const sel = asArr(d[f.id + '_sel']);
  return f.checklist.filter((o) => sel.includes(o))
    .map((o) => (o === f.otherLabel ? `Otros: ${(d[f.id + '_otros'] || '').trim()}` : o)).join(', ');
}
const today = () => new Date().toISOString().slice(0, 10);
function newOp() {
  const op = {
    id: 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    created: new Date().toISOString(), updated: new Date().toISOString(),
    common: { conops: '', fecha: today(), aeronave: '', tipoOp: '' },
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
export function missing(form, op = current) {
  const d = op.forms[form.id];
  const out = [];
  const empty = (v) => v === undefined || v === null || String(v).trim() === '';
  const val = (f) => (f.bind ? op.common[f.bind] : d[f.id]);
  for (const f of form.fields) {
    const label = (f.code ? f.code + ' ' : '') + (f.label || f.text?.label || '');
    switch (f.type) {
      case 'radio':
        if (f.multi ? !asArr(val(f)).length : empty(val(f))) out.push({ id: f.id, label: label || f.id });
        if (f.text && !(f.text.requiredUnless && val(f) === f.text.requiredUnless) && val(f) !== 'N/A' && empty(d[f.text.id]))
          out.push({ id: f.id, label: `${f.code} ${f.text.label || 'Especificar'}` });
        if (f.obs && empty(d[f.obs.id])) out.push({ id: f.id, label: `${f.code} Observaciones` });
        break;
      case 'text': case 'date':
        if (f.checklist) {
          const sel = asArr(d[f.id + '_sel']);
          if (!sel.length) out.push({ id: f.id, label });
          else if (sel.includes(f.otherLabel) && empty(d[f.id + '_otros'])) out.push({ id: f.id, label: `${f.label}: especificar «Otros»` });
        } else if (f.choices) {
          if (!f.choices.includes(val(f))) out.push({ id: f.id, label });
        } else if (empty(val(f))) out.push({ id: f.id, label });
        break;
      case 'multi':
        if (!asArr(val(f)).length) out.push({ id: f.id, label });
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
      case 'airspace': {
        const a = d.airspace || {};
        if (!a.enaireImg) out.push({ id: f.id, label: '0.3 Imagen ENAIRE Drones' });
        if (!a.satImg) out.push({ id: f.id, label: 'Zona de vuelo (mapa satélite)' });
        if (!a.zones) out.push({ id: f.id, label: 'Evaluación de zonas UAS (ENAIRE)' });
        break;
      }
    }
  }
  return out;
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
async function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  showErrors = false;
  if (parts[0] === 'ajustes') return renderSettings();
  if (parts[0] === 'op' && parts[1]) {
    if (!current || current.id !== parts[1]) current = await getOp(parts[1]);
    if (!current) { location.hash = '#/'; return; }
    if (parts[2] && FORM_BY_ID[parts[2]]) return renderForm(FORM_BY_ID[parts[2]]);
    return renderOp();
  }
  current = null;
  return renderHome();
}

async function renderHome() {
  const ops = (await listOps()).sort((a, b) => b.updated.localeCompare(a.updated));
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
    </main>`;
  $('#new').onclick = async () => {
    current = newOp();
    await putOp(current);
    location.hash = `#/op/${current.id}`;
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
  return cols ? `<div class="cols">${cols.map((c) => `<span>${esc(c)}</span>`).join('')}</div>` : '';
}
function radioCircles(form, f, cls = 'opts') {
  const v = getVal(form, f);
  return `<div class="${cls}" role="radiogroup">${f.options.map((o, i) =>
    `<button type="button" class="rd${v === o ? ' on' : ''}" data-f="${f.id}" data-i="${i}" aria-label="${esc(o)}" aria-pressed="${v === o}"><i></i>${cls === 'opts' ? '' : `<span>${esc(o)}</span>`}</button>`).join('')}</div>`;
}

function fieldHtml(form, f) {
  const d = current.forms[form.id];
  switch (f.type) {
    case 'header': return `<div class="hdr"><span class="code">${esc(f.code)}</span><span class="lbl">${esc(f.label)}</span>${optCols(f.cols)}</div>`;
    case 'subheader': return `<div class="shdr"><span class="code">${esc(f.code)}</span><span class="lbl">${esc(f.label)}</span>${optCols(f.cols)}</div>`;
    case 'note': return `<div class="note">${esc(f.label)}</div>`;
    case 'radio': {
      if (f.layout === 'grid3') {
        const v = getVal(form, f);
        return `<div class="item conops" data-id="${f.id}"><div class="conops-lbl">CONOPS</div><div class="conops-grid">${f.options.map((o, i) =>
          `<button type="button" class="cg${v === o ? ' on' : ''}" data-f="${f.id}" data-i="${i}"><span>${esc(o)}</span><i></i></button>`).join('')}</div></div>`;
      }
      if (f.layout === 'serials') {
        const sel = asArr(getVal(form, f));
        const uas = asArr(current.forms.f01.uas).map((u) => u.split(' ')[0].toLowerCase());
        return `<div class="item serials" data-id="${f.id}"><div class="serials-lbl">AERONAVE<small>(puede marcar varias)</small></div><div class="serials-body">${f.groups.map((g) => `
          <div class="sg-title${uas.length && !uas.some((u) => g.label.toLowerCase().includes(u)) ? ' dim' : ''}">${esc(g.label)}</div>
          <div class="sg">${f.options.slice(g.from, g.to).map((o, k) => {
            const i = g.from + k;
            return `<button type="button" class="sn${sel.includes(o) ? ' on' : ''}" data-f="${f.id}" data-i="${i}"><span>${esc(o)}</span><i></i></button>`;
          }).join('')}</div>`).join('')}</div></div>`;
      }
      if (f.layout === 'inline') {
        return `<div class="item inline" data-id="${f.id}"><div class="ilbl">${esc(f.label)}</div>${radioCircles(form, f, 'iopts')}</div>`;
      }
      const sugg = d._sugg && d._sugg[f.id] && d._sugg[f.id] === getVal(form, f) ? '<em class="sugg">sugerido por ENAIRE</em>' : '';
      let extra = '';
      if (f.text) extra += `<input class="sub-input" data-t="${f.text.id}" value="${esc(d[f.text.id] || '')}" placeholder="${esc(f.text.label || 'Especificar')}">`;
      if (f.obs) extra += `<label class="obs"><span>Observaciones</span><input data-t="${f.obs.id}" value="${esc(d[f.obs.id] || '')}"></label>`;
      return `<div class="item${f.sub ? ' sub' : ''}${f.bold ? ' bold' : ''}" data-id="${f.id}">
        <span class="code">${esc(f.code || '')}</span><span class="lbl">${esc(f.label)}${sugg}${extra}</span>${radioCircles(form, f)}</div>`;
    }
    case 'multi': {
      const sel = asArr(getVal(form, f));
      return `<div class="item inline" data-id="${f.id}"><div class="ilbl">${esc(f.label)} <small class="muted">(puede marcar ambos)</small></div><div class="iopts">${f.options.map((o) =>
        `<button type="button" class="rd sq${sel.includes(o) ? ' on' : ''}" data-ml="${f.id}" data-o="${esc(o)}"><i></i><span>${esc(o)}</span></button>`).join('')}</div></div>`;
    }
    case 'text': case 'date': {
      if (f.choices) {
        const v = getVal(form, f);
        return `<div class="item inline" data-id="${f.id}"><div class="ilbl">${esc(f.label)}</div><div class="iopts">${f.choices.map((o) =>
          `<button type="button" class="rd${v === o ? ' on' : ''}" data-ch="${f.id}" data-o="${esc(o)}"><i></i><span>${esc(o)}</span></button>`).join('')}</div></div>`;
      }
      if (f.checklist) {
        const sel = asArr(d[f.id + '_sel']);
        const copy = f.copyFrom ? `<button type="button" class="link" data-copy="${f.id}">Copiar lo marcado en la ${esc(f.copyFrom.label)}</button>` : '';
        return `<div class="item text" data-id="${f.id}"><span class="tl">${esc(f.label)}</span>${copy}<div class="clist">${f.checklist.map((o) =>
          `<button type="button" class="cb${sel.includes(o) ? ' on' : ''}" data-cl="${f.id}" data-o="${esc(o)}"><i></i><span>${esc(o)}</span></button>`).join('')}</div>
          ${sel.includes(f.otherLabel) ? `<input class="sub-input" data-clo="${f.id}" value="${esc(d[f.id + '_otros'] || '')}" placeholder="Especificar otros medios">` : ''}</div>`;
      }
      const v = getVal(form, f) || '';
      const inp = f.type === 'date' ? `<input type="date" data-v="${f.id}" value="${esc(v)}">`
        : f.multiline ? `<textarea data-v="${f.id}" rows="2" ${f.readonly ? 'readonly' : ''}>${esc(v)}</textarea>`
        : `<input data-v="${f.id}" value="${esc(v)}" ${f.readonly ? 'readonly' : ''}>`;
      const me = f.autofill === 'agent' && settings.agent ? `<button type="button" class="link" data-me="${f.id}">Usar mi nombre</button>` : '';
      return `<div class="item text" data-id="${f.id}"><label><span class="tl">${esc(f.label)}</span>${inp}</label>${f.hint ? `<small class="hint">${esc(f.hint)}</small>` : ''}${me}</div>`;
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
    <div class="as-img">${a.enaireImg ? `<img src="${a.enaireImg}" alt="Imagen ENAIRE Drones">` : '<div class="ph">Sin imagen</div>'}<small>(Imagen ENAIRE Drones)</small></div>
    ${a.zones ? zonesHtml(a) : ''}
    <div class="as-img">${a.satImg ? `<img src="${a.satImg}" alt="Mapa satélite">` : '<div class="ph">Sin imagen</div>'}<small>(Mapa de la zona de operaciones · satélite, zona de vuelo al 50 %)</small></div>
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
      const f = byId[t.dataset.cl]; const o = t.dataset.o; const k = f.id + '_sel';
      const cur = asArr(d[k]);
      d[k] = f.checklist.filter((x) => (x === o ? !cur.includes(x) : cur.includes(x)));
      d[f.id] = checklistText(f, d); save();
      return rerender(form);
    }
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
  });
  main.addEventListener('change', (e) => { if (e.target.type === 'date') rerender(form); });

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
      const enaireImg = await renderMap({ lat: c.lat, lon: c.lon, radius, kind: 'enaire', width: 1800, height: 1800 * (205.5 / 475.5) });
      b.set('Generando imagen satélite…');
      const satImg = await renderMap({ lat: c.lat, lon: c.lon, radius, kind: 'sat', width: 1800, height: 1800 * (228.4 / 476.3) });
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
  window.addEventListener('hashchange', route);
  await route();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();

// Exposición para pruebas automatizadas
window.__uas = { FORMS, missing: (f, op) => missing(f, op), buildFormPdf, mergePdfs, get current() { return current; }, set current(v) { current = v; }, putOp, newOp };
