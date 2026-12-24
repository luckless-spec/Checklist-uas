// Pestaña Documentación: documentos que se portan durante los vuelos, solo para consulta.
// No influye en las operaciones ni en los formatos. Los archivos se guardan únicamente en
// este dispositivo (IndexedDB) y se pasan de un teléfono a otro con un «paquete» (.uasdocs).
import { listDocs, getDoc, putDoc, delDoc, getFile, putFile, delFile } from './db.js';
import { flota, flotaVacia, guardarFlota } from './flota.js';

export const AVISO_DIAS = 30;

// Huecos fijos de la pestaña. «grupo» reúne varias filas bajo un mismo título.
export const SECCIONES = [
  { id: 'oblig', titulo: 'Obligatoria en todos los vuelos', items: [
    { id: 'reg-easa', grupo: 'Registro de Operador', nombre: 'Operaciones EASA', icono: 'doc' },
    { id: 'reg-noeasa', grupo: 'Registro de Operador', nombre: 'Operaciones No EASA', icono: 'doc' },
    { id: 'piloto-teo', grupo: 'Carné de piloto a distancia', nombre: 'Teórico', icono: 'id' },
    { id: 'piloto-pra', grupo: 'Carné de piloto a distancia', nombre: 'Práctico', icono: 'id' },
    { id: 'radio-teo', grupo: 'Carné de radiofonista', nombre: 'Teórico', icono: 'radio' },
    { id: 'radio-pra', grupo: 'Carné de radiofonista', nombre: 'Práctico', icono: 'radio' },
    { id: 'poliza', grupo: 'Póliza del Seguro de Responsabilidad Civil', nombre: 'Mavic 3 Thermal y Matrice 350 RTK', icono: 'shield' },
    { id: 'poliza-m4td', grupo: 'Póliza del Seguro de Responsabilidad Civil', nombre: 'Matrice 4TD', icono: 'shield' },
  ] },
  { id: 'zona', titulo: 'Según la zona de operación', items: [
    { id: 'enp', nombre: 'Autorización para volar en Espacios Naturales Protegidos', icono: 'leaf',
      cuando: 'Necesaria si se vuela en un Espacio Natural Protegido gestionado por la Junta de Extremadura.' },
    { id: 'earo-ler86a', nombre: 'EARO para la LER 86A (militar)', icono: 'ban',
      cuando: 'Necesario si se vuela dentro de la LER 86A o del CTR de Talavera la Real.' },
    { id: 'infoex-bases', grupo: 'Acuerdo con el INFOEX', nombre: 'Bases de helicópteros', icono: 'fire',
      cuando: 'Necesario si se vuela dentro del área de una base de helicópteros del INFOEX.' },
    { id: 'infoex-lci', grupo: 'Acuerdo con el INFOEX', nombre: 'Lucha contra incendios', icono: 'fire',
      cuando: 'Necesario si se vuela en lucha contra incendios.' },
  ] },
  // Va después de las coordinaciones (trasCoord). Sin caducidad: la fila muestra la edición («validez»).
  { id: 'manuales', titulo: 'Manuales y ConOps', trasCoord: true, items: [
    { id: 'manual-ops', nombre: 'Manual de Operaciones', icono: 'book' },
    { id: 'conops-a2', grupo: 'ConOps', nombre: 'A2 · Categoría abierta (EASA)', icono: 'route' },
    { id: 'conops-lci', grupo: 'ConOps', nombre: 'SORA LCI · Lucha contra incendios (No EASA)', icono: 'route' },
    { id: 'conops-furtivismo', grupo: 'ConOps', nombre: 'SORA Furtivismo · Lucha contra el furtivismo (No EASA)', icono: 'route' },
  ] },
];
const FIJOS = SECCIONES.flatMap((s) => s.items.map((it) => ({ ...it, seccion: s.id, trasCoord: !!s.trasCoord })));
const FIJO = Object.fromEntries(FIJOS.map((it) => [it.id, it]));
export const TIPOS_COORD = ['Aeródromo', 'Helipuerto', 'Hidropuerto'];
const ICONO_TIPO = { 'Aeródromo': 'plane', 'Helipuerto': 'heli', 'Hidropuerto': 'hidro' };

const ICONOS = {
  doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  id: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="12" r="2.5"/><path d="M14 10h4M14 14h4"/>',
  radio: '<rect x="6" y="9" width="12" height="12" rx="2"/><path d="M9 9l7-6M9 14h6M9 17.5h6"/>',
  shield: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
  leaf: '<path d="M5 19c0-9 6-14 15-14 0 9-5 15-14 15"/><path d="M5 19l8-8"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  fire: '<path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-7 2 1 3 3 3 5"/>',
  plane: '<path d="M3 14l7-1.5L13.5 4h2l-1.5 8.5 5.5 1v2l-5.5 1 1.5 4h-2l-3.5-4L3 16z"/>',
  heli: '<circle cx="12" cy="12" r="9"/><path d="M9 8v8M15 8v8M9 12h6"/>',
  hidro: '<path d="M3 17c2 0 2-1.5 4.5-1.5S10 17 12 17s2-1.5 4.5-1.5S19 17 21 17"/><path d="M5 11l5.5-1 3-5h1.5l-1 5 4 .8V12l-4 .5"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  share: '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 12v8h14v-8"/>',
  present: '<path d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  ops: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9zM9 11h6M9 15h6"/>',
  folder: '<path d="M3 6h6l2 2h10v11H3z"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 21H19v-3M8 7.5h7M8 11h5"/>',
  route: '<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8.2 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.8"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
};
const svg = (k, size = 20, sw = 1.8) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONOS[k]}</svg>`;

let esc = (s) => String(s ?? '');
let toast = () => {};
let busy = () => ({ set() {}, close() {} });

// --------------------------------------------------------------------------
// Estado de cada documento
// --------------------------------------------------------------------------
const fmt = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
function diasHasta(iso, hoy = new Date()) {
  const [y, m, d] = iso.split('-').map(Number);
  const a = Date.UTC(y, m - 1, d);
  const b = Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  return Math.round((a - b) / 86400000);
}
/** k: vigor | pronto | cad | falta */
export function estado(d, hoy = new Date()) {
  if (!d || !d.files || !d.files.length) return { k: 'falta', txt: 'Sin archivo', meta: 'Pendiente de añadir' };
  if (!d.caduca) return { k: 'vigor', txt: 'En vigor', meta: d.validez || 'Sin caducidad' };
  const n = diasHasta(d.caduca, hoy), f = fmt(d.caduca);
  if (n < 0) return { k: 'cad', txt: 'Caducado', meta: `Venció el ${f}` };
  if (n <= AVISO_DIAS) return { k: 'pronto', txt: 'Caduca pronto', meta: n === 0 ? `Vence hoy, ${f}` : `Vence el ${f} · ${n === 1 ? 'queda 1 día' : `quedan ${n} días`}` };
  return { k: 'vigor', txt: 'En vigor', meta: `Caduca el ${f}` };
}
const chip = (e) => `<span class="dchip ${e.k}">${e.txt}</span>`;

const nombreDe = (d) => {
  const f = FIJO[d.id];
  if (f) return f.grupo ? `${f.grupo} · ${f.nombre}` : f.nombre;
  return d.nombre || 'Coordinación';
};
const ordenCoord = (a, b) => (TIPOS_COORD.indexOf(a.tipo) - TIPOS_COORD.indexOf(b.tipo)) || String(a.nombre).localeCompare(String(b.nombre), 'es');

async function cargar() {
  const all = await listDocs();
  const by = Object.fromEntries(all.map((d) => [d.id, d]));
  const coords = all.filter((d) => d.slot === 'coord').sort(ordenCoord);
  return { by, coords };
}
/** Documentos en el orden de la pestaña (los fijos aunque no tengan archivo). */
function enOrden({ by, coords }) {
  const fijo = (f) => by[f.id] || { id: f.id, slot: f.id, files: [] };
  return [...FIJOS.filter((f) => !f.trasCoord).map(fijo), ...coords, ...FIJOS.filter((f) => f.trasCoord).map(fijo)];
}

/** Número de avisos para la pestaña: documentos caducados o que caducan en 30 días o menos. */
export async function docsBadge() {
  try {
    const all = await listDocs();
    return all.filter((d) => ['pronto', 'cad'].includes(estado(d).k)).length;
  } catch (e) { return 0; }
}

export function tabBar(activa, badge = 0) {
  return `<nav class="tabbar" aria-label="Secciones">
    <a href="#/" class="${activa === 'ops' ? 'on' : ''}" ${activa === 'ops' ? 'aria-current="page"' : ''}>${svg('ops', 24)}<span>Operaciones</span></a>
    <a href="#/docs" class="${activa === 'docs' ? 'on' : ''}" ${activa === 'docs' ? 'aria-current="page"' : ''}>${svg('folder', 24)}<span>Documentación</span>${badge ? `<b class="tb-badge" aria-label="${badge} avisos">${badge}</b>` : ''}</a>
  </nav>`;
}

// Enlaza los teléfonos de 9 cifras de las notas (por ejemplo, 924 00 00 00).
function conTelefonos(texto) {
  return esc(texto).replace(/(\+34[\s-]?)?\b[6789](?:[\s-]?\d){8}\b/g, (m) => `<a href="tel:${m.replace(/[^\d+]/g, '')}">${m}</a>`);
}

// --------------------------------------------------------------------------
// Rutas: #/docs, #/docs/ver/<id>, #/docs/presentar/<id>, #/docs/editar/<id>, #/docs/nueva
// --------------------------------------------------------------------------
let limpiar = null;
export function leaveDocs() {
  document.body.classList.remove('viewer');
  if (limpiar) { const f = limpiar; limpiar = null; f(); }
}
export async function renderDocs(app, parts, ctx) {
  ({ esc, toast, busy } = ctx);
  if (parts[0] === 'ver' || parts[0] === 'presentar') return renderVisor(app, decodeURIComponent(parts[1] || ''), parts[0] === 'presentar');
  if (parts[0] === 'editar') return renderFicha(app, decodeURIComponent(parts[1] || ''));
  if (parts[0] === 'nueva') return renderFicha(app, null);
  return renderLista(app);
}

// --------------------------------------------------------------------------
// Lista
// --------------------------------------------------------------------------
function enlaceDe(d) {
  return d.files && d.files.length ? `#/docs/ver/${encodeURIComponent(d.id)}` : `#/docs/editar/${encodeURIComponent(d.id)}`;
}
function filaSub(d, it) {
  const e = estado(d);
  return `<a class="dsub" href="${enlaceDe(d)}">
      <span class="dsub-t">${esc(it.nombre)}<small class="m-${e.k}">${esc(e.meta)}</small>${it.cuando ? `<small>${esc(it.cuando)}</small>` : ''}</span>
      ${chip(e)}<span class="dchev">${svg('chev', 18, 2)}</span></a>`;
}
function filaSimple(d, { nombre, icono, cuando, azul, extra = '' }) {
  const e = estado(d);
  // Las notas van fuera del enlace para que sus teléfonos se puedan pulsar.
  return `<div class="drow-w"><a class="drow" href="${enlaceDe(d)}">
      <span class="dico${azul ? ' azul' : ''}">${svg(icono)}</span>
      <span class="drow-b">
        <span class="drow-h"><span class="drow-t">${esc(nombre)}</span>${chip(e)}</span>
        <span class="drow-m m-${e.k}">${esc(e.meta)}${extra}</span>
        ${cuando ? `<small>${esc(cuando)}</small>` : ''}
      </span>
      <span class="dchev">${svg('chev', 18, 2)}</span></a>
      ${d.notas ? `<div class="dnotas drow-n">${conTelefonos(d.notas)}</div>` : ''}</div>`;
}
function seccionHtml(sec, by) {
  let html = '', i = 0;
  while (i < sec.items.length) {
    const it = sec.items[i];
    if (it.grupo) {
      const grupo = [];
      while (i < sec.items.length && sec.items[i].grupo === it.grupo) grupo.push(sec.items[i++]);
      html += `<div class="dgrp"><div class="dgrp-h"><span class="dico">${svg(it.icono)}</span><span>${esc(it.grupo)}</span></div>
        ${grupo.map((g) => filaSub(by[g.id] || { id: g.id, files: [] }, g)).join('')}
        ${grupo.map((g) => by[g.id]?.notas ? `<div class="dnotas dgrp-n"><b>${esc(g.nombre)}:</b> ${conTelefonos(by[g.id].notas)}</div>` : '').join('')}</div>`;
    } else {
      html += filaSimple(by[it.id] || { id: it.id, files: [] }, it);
      i++;
    }
  }
  return html;
}
async function renderLista(app) {
  const data = await cargar();
  const todos = enOrden(data);
  const cuenta = { vigor: 0, pronto: 0, cad: 0, falta: 0 };
  todos.forEach((d) => cuenta[estado(d).k]++);
  const badge = cuenta.pronto + cuenta.cad;
  const hayOblig = SECCIONES[0].items.some((it) => data.by[it.id]?.files?.length);
  app.innerHTML = `
    <header class="topbar"><div><h1>Documentación</h1><small>Para consultar durante los vuelos</small></div></header>
    <main class="wrap docs">
      <div class="dsum">
        <div class="dsum-t">Estado de los ${todos.length} documentos</div>
        <div class="dsum-g">
          <div class="t vigor"><b>${cuenta.vigor}</b><span>En vigor</span></div>
          <div class="t pronto"><b>${cuenta.pronto}</b><span>Caduca pronto</span></div>
          <div class="t cad"><b>${cuenta.cad}</b><span>Caducado</span></div>
          <div class="t falta"><b>${cuenta.falta}</b><span>Sin archivo</span></div>
        </div>
        <p class="small muted">«Caduca pronto»: quedan ${AVISO_DIAS} días o menos para que venza.</p>
      </div>
      ${hayOblig ? `<a class="btn primary big dpresent" href="#/docs/presentar/">${svg('present', 22)}Presentar documentación</a>`
        : `<button class="btn primary big dpresent" disabled>${svg('present', 22)}Presentar documentación</button>`}
      <p class="small muted">Abre a pantalla completa los documentos obligatorios, uno tras otro. Los archivos están en este teléfono y se ven sin cobertura.</p>
      ${SECCIONES.filter((s) => !s.trasCoord).map((s) => `<h2 class="sec">${esc(s.titulo)}</h2><div class="dcard">${seccionHtml(s, data.by)}</div>`).join('')}
      <h2 class="sec" style="margin-bottom:2px">Coordinaciones</h2>
      <p class="small muted" style="margin:0 0 8px">Aeródromos, helipuertos e hidropuertos con coordinación.</p>
      ${data.coords.length ? `<div class="dcard">${data.coords.map((c) => filaSimple(c, {
        nombre: c.nombre || 'Coordinación', icono: ICONO_TIPO[c.tipo] || 'plane', azul: true,
        extra: c.earo ? ' <span class="dearo">+ EARO</span>' : '',
      })).join('')}</div>` : '<p class="muted small">Todavía no hay coordinaciones.</p>'}
      <a class="dadd" href="#/docs/nueva">${svg('plus', 18, 2)}Añadir coordinación</a>
      ${SECCIONES.filter((s) => s.trasCoord).map((s) => `<h2 class="sec">${esc(s.titulo)}</h2><div class="dcard">${seccionHtml(s, data.by)}</div>`).join('')}
      <h2 class="sec">Copia y otro teléfono</h2>
      <p class="small">Los documentos y la flota de drones (números de serie y de dron) se guardan solo en este teléfono; no se suben a GitHub, que es público. Para tenerlos en otro móvil, exporte un paquete aquí e impórtelo allí.</p>
      <div class="row-btns">
        <button class="btn" id="d-exp" ${todos.some((d) => d.files?.length) || !flotaVacia() ? '' : 'disabled'}>Exportar paquete</button>
        <button class="btn" id="d-imp">Importar paquete</button>
      </div>
      <input type="file" id="d-imp-f" hidden>
    </main>
    ${tabBar('docs', badge)}`;
  app.querySelector('#d-exp').onclick = () => exportarPaquete();
  const fi = app.querySelector('#d-imp-f');
  app.querySelector('#d-imp').onclick = () => fi.click();
  fi.onchange = async () => {
    const f = fi.files[0]; fi.value = '';
    if (f) { await importarPaquete(f); renderLista(app); }
  };
}

// --------------------------------------------------------------------------
// Visor a pantalla completa (PDF con pdf.js, página a página; imágenes tal cual)
// --------------------------------------------------------------------------
let pdfjsP = null;
function pdfjs() {
  if (!pdfjsP) {
    pdfjsP = import('./vendor/pdfjs/pdf.min.mjs').then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
      return m;
    }).catch((e) => { pdfjsP = null; throw e; });
  }
  return pdfjsP;
}
async function renderVisor(app, id, presentar) {
  const data = await cargar();
  const conArchivo = enOrden(data).filter((d) => d.files?.length);
  const seq = presentar ? conArchivo.filter((d) => FIJO[d.id]?.seccion === 'oblig') : conArchivo;
  if (!seq.length) { location.hash = '#/docs'; return; }
  let idx = Math.max(0, seq.findIndex((d) => d.id === id));
  const d = seq[idx];
  const e = estado(d);
  const base = presentar ? '#/docs/presentar/' : '#/docs/ver/';
  const f = FIJO[d.id];
  const titulo = f ? (f.grupo || f.nombre) : (d.nombre || 'Coordinación');
  const sub = f?.grupo ? f.nombre : (f ? '' : d.tipo || '');
  document.body.classList.add('viewer');
  app.innerHTML = `
    <div class="dv">
      <header class="dv-top">
        <a class="dv-ib" href="#/docs" aria-label="Cerrar">${svg('close', 24, 2)}</a>
        <div class="dv-tt"><b>${esc(titulo)}</b><small>${esc([sub, `${idx + 1} de ${seq.length}`].filter(Boolean).join(' · '))}</small></div>
        <button class="dv-ib" id="dv-share" aria-label="Compartir o abrir en otra aplicación">${svg('share', 22)}</button>
        <div class="dv-tools" id="dv-tools" hidden></div>
      </header>
      <div class="dv-pages" id="dv-pages"><p class="dv-msg">Cargando…</p></div>
      <footer class="dv-bot">
        <div class="dv-st">${chip(e)}<span>${esc(e.meta)}</span></div>
        ${d.ref ? `<div class="dv-ref">${esc(d.ref)}</div>` : ''}
        <div class="dv-nav">
          <a class="btn dv-prev ${idx === 0 ? 'off' : ''}" href="${idx > 0 ? base + encodeURIComponent(seq[idx - 1].id) : '#'}" ${idx === 0 ? 'aria-disabled="true"' : ''}>‹ Anterior</a>
          <a class="btn primary dv-next ${idx === seq.length - 1 ? 'off' : ''}" href="${idx < seq.length - 1 ? base + encodeURIComponent(seq[idx + 1].id) : '#'}" ${idx === seq.length - 1 ? 'aria-disabled="true"' : ''}>Siguiente ›</a>
        </div>
        <div class="dv-foot"><span>Pellizque para ampliar</span><a href="#/docs/editar/${encodeURIComponent(d.id)}">Editar documento</a></div>
      </footer>
    </div>`;
  app.querySelectorAll('.dv-nav a.off').forEach((a) => a.addEventListener('click', (ev) => ev.preventDefault()));
  window.scrollTo(0, 0);

  const cont = app.querySelector('#dv-pages');
  const urls = [], pdfs = [], observers = [], finales = [];
  let vivo = true;
  limpiar = () => {
    vivo = false;
    observers.forEach((o) => o.disconnect());
    finales.forEach((fn) => fn());
    pdfs.forEach((p) => p.destroy().catch(() => {}));
    urls.forEach((u) => URL.revokeObjectURL(u));
  };
  const archivos = [];
  for (const fm of d.files) {
    const fr = await getFile(fm.fid);
    if (fr) archivos.push({ ...fm, data: fr.data });
  }
  if (!vivo) return;
  app.querySelector('#dv-share').onclick = () => compartir(archivos, nombreDe(d));
  cont.innerHTML = '';
  if (!archivos.length) { cont.innerHTML = '<p class="dv-msg">No se encuentra el archivo en este teléfono.</p>'; return; }
  for (const a of archivos) {
    if (archivos.length > 1) cont.insertAdjacentHTML('beforeend', `<div class="dv-fn">${esc(a.name)}</div>`);
    if ((a.type || '').startsWith('image/')) {
      const u = URL.createObjectURL(new Blob([a.data], { type: a.type }));
      urls.push(u);
      cont.insertAdjacentHTML('beforeend', `<img class="dv-img" src="${u}" alt="${esc(a.name)}">`);
      continue;
    }
    try {
      const lib = await pdfjs();
      const pdf = await lib.getDocument({
        data: new Uint8Array(a.data.slice(0)),
        standardFontDataUrl: new URL('./vendor/pdfjs/standard_fonts/', import.meta.url).href,
        isEvalSupported: false,
      }).promise;
      if (!vivo) { pdf.destroy(); return; }
      pdfs.push(pdf);
      observers.push(await paginasPdf(cont, pdf, () => vivo));
      // Documentos largos (manuales, ConOps): ir a una página y buscar texto.
      if (archivos.length === 1 && pdf.numPages >= PAGS_HERRAMIENTAS) finales.push(herramientasPdf(app, cont, pdf, () => vivo));
    } catch (err) {
      console.error(err);
      cont.insertAdjacentHTML('beforeend', '<p class="dv-msg">No se ha podido mostrar este PDF. Use el botón de compartir para abrirlo en otra aplicación.</p>');
    }
  }
}
/** Crea un hueco por página y dibuja solo las que están cerca de la pantalla (ahorra memoria). */
async function paginasPdf(cont, pdf, sigue) {
  const p1 = await pdf.getPage(1);
  const v1 = p1.getViewport({ scale: 1 });
  const huecos = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const div = document.createElement('div');
    div.className = 'dv-page';
    div.style.aspectRatio = `${v1.width} / ${v1.height}`;
    div.dataset.n = n;
    div.setAttribute('aria-label', `Página ${n} de ${pdf.numPages}`);
    cont.appendChild(div);
    huecos.push(div);
  }
  const estadoPag = new Map();
  const dibujar = async (div) => {
    const n = +div.dataset.n;
    if (estadoPag.get(n)) return;
    const st = { task: null, canvas: null };
    estadoPag.set(n, st);
    try {
      const page = await pdf.getPage(n);
      if (!sigue() || estadoPag.get(n) !== st) return;
      const vp1 = page.getViewport({ scale: 1 });
      div.style.aspectRatio = `${vp1.width} / ${vp1.height}`;
      const ancho = div.clientWidth || 360;
      const k = Math.min(4, (window.devicePixelRatio || 1) * 1.5);
      const vp = page.getViewport({ scale: (ancho / vp1.width) * k });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
      st.canvas = canvas;
      st.task = page.render({ canvasContext: canvas.getContext('2d'), viewport: vp });
      await st.task.promise;
      if (estadoPag.get(n) !== st) { canvas.width = canvas.height = 0; return; }
      div.appendChild(canvas);
    } catch (e) {
      if (e?.name !== 'RenderingCancelledException') console.warn(e);
      if (estadoPag.get(n) === st) estadoPag.delete(n);
    }
  };
  const liberar = (div) => {
    const n = +div.dataset.n, st = estadoPag.get(n);
    if (!st) return;
    estadoPag.delete(n);
    if (st.task) st.task.cancel();
    if (st.canvas) { st.canvas.remove(); st.canvas.width = st.canvas.height = 0; }
  };
  const obs = new IntersectionObserver((entries) => {
    entries.forEach((en) => (en.isIntersecting ? dibujar(en.target) : liberar(en.target)));
  }, { rootMargin: '1200px 0px' });
  huecos.forEach((h) => obs.observe(h));
  return obs;
}

const PAGS_HERRAMIENTAS = 6;
const sinTildes = (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/**
 * Barra del visor para PDF largos: página actual (se puede escribir otra para ir a ella) y búsqueda de texto.
 * Devuelve la función que la desmonta.
 */
function herramientasPdf(app, cont, pdf, sigue) {
  const total = pdf.numPages;
  const bar = app.querySelector('#dv-tools');
  const top = app.querySelector('.dv-top');
  bar.hidden = false;
  bar.innerHTML = `
    <form class="dv-go" id="dv-go"><label for="dv-pn">Página</label>
      <input id="dv-pn" inputmode="numeric" pattern="[0-9]*" enterkeyhint="go" autocomplete="off" value="1" aria-label="Ir a la página">
      <span>de ${total}</span></form>
    <button type="button" class="dv-bt" id="dv-bus" aria-expanded="false">${svg('search', 18, 2)}Buscar</button>
    <div class="dv-search" id="dv-search" hidden>
      <form class="dv-sf" id="dv-sf" role="search">
        <input type="search" id="dv-q" placeholder="Buscar en el documento" enterkeyhint="search" autocomplete="off" aria-label="Texto que buscar">
        <button class="dv-bt" type="submit">Buscar</button>
        <button class="dv-ib" type="button" id="dv-sx" aria-label="Cerrar la búsqueda">${svg('close', 20, 2)}</button>
      </form>
      <p class="dv-sh" id="dv-sh" aria-live="polite"></p>
      <ol class="dv-sres" id="dv-sres"></ol>
    </div>`;
  const pn = bar.querySelector('#dv-pn'), panel = bar.querySelector('#dv-search'), q = bar.querySelector('#dv-q');
  const sh = bar.querySelector('#dv-sh'), lista = bar.querySelector('#dv-sres'), bBus = bar.querySelector('#dv-bus');
  const paginas = () => cont.querySelectorAll('.dv-page');

  // Tamaño real de cada página, para que los saltos caigan en su sitio aunque haya páginas apaisadas.
  const medidas = (async () => {
    for (let n = 2; n <= total && sigue(); n++) {
      try {
        const vp = (await pdf.getPage(n)).getViewport({ scale: 1 });
        const div = cont.querySelector(`.dv-page[data-n="${n}"]`);
        if (div) div.style.aspectRatio = `${vp.width} / ${vp.height}`;
      } catch (e) { /* se queda con la medida de la página 1 */ }
    }
  })();

  let actual = 1, raf = 0;
  const alto = () => top.getBoundingClientRect().bottom;
  const leer = () => {
    raf = 0;
    const y = alto() + (window.innerHeight - alto()) * 0.3;
    let n = 1;
    for (const div of paginas()) { if (div.getBoundingClientRect().top <= y) n = +div.dataset.n; else break; }
    actual = n;
    if (document.activeElement !== pn) pn.value = n;
  };
  const alDesplazar = () => { if (!raf) raf = requestAnimationFrame(leer); };
  window.addEventListener('scroll', alDesplazar, { passive: true });

  const ir = async (n, marcar) => {
    n = Math.min(total, Math.max(1, n | 0));
    await medidas;
    if (!sigue()) return;
    const div = cont.querySelector(`.dv-page[data-n="${n}"]`);
    if (!div) return;
    window.scrollTo({ top: window.scrollY + div.getBoundingClientRect().top - alto() - 8, behavior: 'auto' });
    pn.value = n; actual = n;
    if (marcar) { div.classList.remove('dv-hit'); void div.offsetWidth; div.classList.add('dv-hit'); }
  };
  pn.addEventListener('focus', () => pn.select());
  pn.addEventListener('blur', () => { pn.value = actual; });
  bar.querySelector('#dv-go').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const n = parseInt(pn.value, 10);
    pn.blur();
    if (n) ir(n); else pn.value = actual;
  });

  // Búsqueda: texto de cada página (se extrae una vez), sin distinguir mayúsculas ni tildes.
  let textos = null, buscando = 0;
  const abrir = (si) => {
    panel.hidden = !si; bBus.setAttribute('aria-expanded', String(si));
    if (si) setTimeout(() => q.focus(), 0);
  };
  bBus.addEventListener('click', () => abrir(panel.hidden));
  bar.querySelector('#dv-sx').addEventListener('click', () => abrir(false));
  const texto = async (n) => {
    const tc = await (await pdf.getPage(n)).getTextContent();
    return tc.items.map((it) => (it.str || '') + (it.hasEOL ? ' ' : '')).join('').replace(/\s+/g, ' ').trim();
  };
  bar.querySelector('#dv-sf').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const buscado = q.value.trim();
    const aguja = [...buscado].map(sinTildes).join('');
    lista.innerHTML = '';
    if (aguja.length < 2) { sh.textContent = 'Escriba al menos 2 letras.'; return; }
    q.blur();
    const yo = ++buscando;
    if (!textos) {
      const t = [];
      for (let n = 1; n <= total; n++) {
        if (!sigue() || yo !== buscando) return;
        if (n % 10 === 1) sh.textContent = `Leyendo el documento… página ${n} de ${total}`;
        try { t.push(await texto(n)); } catch (e) { t.push(''); }
      }
      textos = t;
    }
    if (!sigue() || yo !== buscando) return;
    const res = [];
    let paginasCon = 0, totalCoinc = 0;
    textos.forEach((orig, i) => {
      // Texto normalizado con el índice de cada carácter en el original, para recortar el fragmento.
      let norm = ''; const pos = [];
      for (let k = 0; k < orig.length; k++) { const c = sinTildes(orig[k]); norm += c; for (let j = 0; j < c.length; j++) pos.push(k); }
      let desde = 0, hay = false, idx;
      while ((idx = norm.indexOf(aguja, desde)) !== -1) {
        totalCoinc++; hay = true;
        if (res.length < 200) {
          const a = pos[idx], b = pos[idx + aguja.length - 1] + 1;
          const ini = Math.max(0, a - 60), fin = Math.min(orig.length, b + 60);
          res.push({ n: i + 1, antes: (ini > 0 ? '…' : '') + orig.slice(ini, a), hit: orig.slice(a, b), despues: orig.slice(b, fin) + (fin < orig.length ? '…' : '') });
        }
        desde = idx + aguja.length;
      }
      if (hay) paginasCon++;
    });
    if (!res.length) {
      sh.textContent = textos.some(Boolean) ? `No aparece «${buscado}» en el documento.` : 'Este PDF no tiene texto que se pueda buscar (está escaneado).';
      return;
    }
    sh.textContent = `${totalCoinc === 1 ? '1 resultado' : `${totalCoinc} resultados`} en ${paginasCon === 1 ? '1 página' : `${paginasCon} páginas`}${totalCoinc > res.length ? ` (se muestran los ${res.length} primeros)` : ''}.`;
    lista.innerHTML = res.map((r) => `<li><button type="button" data-n="${r.n}"><b>Pág. ${r.n}</b><span>${esc(r.antes)}<mark>${esc(r.hit)}</mark>${esc(r.despues)}</span></button></li>`).join('');
  });
  lista.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-n]');
    if (!b) return;
    abrir(false);
    ir(+b.dataset.n, true);
  });

  return () => { window.removeEventListener('scroll', alDesplazar); if (raf) cancelAnimationFrame(raf); };
}

async function compartir(archivos, titulo) {
  const files = archivos.map((a) => new File([a.data], a.name, { type: a.type || 'application/octet-stream' }));
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files, title: titulo }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  for (const f of files) descargar(f);
}
function descargar(f) {
  const u = URL.createObjectURL(f);
  const a = document.createElement('a');
  a.href = u; a.download = f.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 30000);
}

// --------------------------------------------------------------------------
// Ficha: añadir o editar
// --------------------------------------------------------------------------
async function renderFicha(app, id) {
  const fijo = id ? FIJO[id] : null;
  const prev = id ? await getDoc(id) : null;
  if (id && !fijo && !prev) { location.hash = '#/docs'; return; }
  const esCoord = !fijo;
  const d = prev ? structuredClone(prev) : (fijo ? { id, slot: id, files: [] } : { id: 'coord-' + Date.now().toString(36), slot: 'coord', tipo: 'Aeródromo', nombre: '', earo: false, files: [] });
  const titulo = fijo ? (fijo.grupo ? `${fijo.grupo} · ${fijo.nombre}` : fijo.nombre) : (prev ? 'Coordinación' : 'Nueva coordinación');
  const nuevos = [];      // archivos añadidos y aún no guardados: { fid, name, type, size, data }
  const quitados = [];    // fid de archivos que se quitarán al guardar
  let tipo = d.tipo || 'Aeródromo';
  const sinFecha = prev ? !prev.caduca : false;

  app.innerHTML = `
    <header class="topbar"><a class="icon-btn" href="${prev?.files?.length ? `#/docs/ver/${encodeURIComponent(d.id)}` : '#/docs'}" aria-label="Cancelar">‹</a>
      <div><h1>${esc(titulo)}</h1><small>${prev ? 'Editar documento' : 'Añadir documento'}</small></div>
      <button class="btn primary small" id="f-save">Guardar</button></header>
    <main class="wrap docs dform">
      ${esCoord ? `
      <div class="field"><span>Tipo</span>
        <div class="dseg" role="group" aria-label="Tipo">${TIPOS_COORD.map((t) => `<button type="button" data-t="${t}" aria-pressed="${t === tipo}">${t}</button>`).join('')}</div></div>
      <label class="field"><span>Nombre</span><input id="f-nombre" value="${esc(d.nombre || '')}" placeholder="Nombre y código (por ejemplo, Aeródromo El Moral, LEOA)"></label>
      <label class="dcheck"><input type="checkbox" id="f-earo" ${d.earo ? 'checked' : ''}><span>Esta coordinación tiene <b>EARO</b></span></label>` : ''}
      <div class="field"><span>Validez</span>
        <label class="dcheck"><input type="checkbox" id="f-sinfecha" ${sinFecha ? 'checked' : ''}><span>Sin fecha de caducidad</span></label>
        <label class="dfecha">Caduca el <input type="date" id="f-fecha" value="${esc(d.caduca || '')}" ${sinFecha ? 'disabled' : ''}></label>
        <label class="dfecha dval" ${sinFecha ? '' : 'hidden'}>Texto <input id="f-validez" value="${esc(d.validez || '')}" placeholder="Sin caducidad"></label>
        <p class="small muted">Con fecha, aparecerá como «Caduca pronto» ${AVISO_DIAS} días antes y como «Caducado» al día siguiente de vencer.</p>
      </div>
      <label class="field"><span>Nº o referencia (opcional)</span><input id="f-ref" value="${esc(d.ref || '')}"></label>
      <label class="field"><span>${esCoord ? 'Aviso previo y contactos' : 'Notas y contactos (opcional)'}</span><textarea id="f-notas" rows="4" placeholder="${esCoord ? 'Teléfono, frecuencia, con cuánta antelación avisar…' : ''}">${esc(d.notas || '')}</textarea></label>
      <h2 class="sec">Archivos</h2>
      <div id="f-files"></div>
      <div class="row-btns">
        <button type="button" class="btn" id="f-foto">${svg('camera', 18)} Hacer foto</button>
        <button type="button" class="btn" id="f-arch">${svg('file', 18)} Elegir archivo</button>
      </div>
      <input type="file" id="f-foto-i" accept="image/*" capture="environment" hidden>
      <input type="file" id="f-arch-i" accept="application/pdf,image/*" multiple hidden>
      ${prev ? `<button type="button" class="btn danger big" id="f-del">${esCoord ? 'Eliminar coordinación' : 'Quitar documento'}</button>` : ''}
    </main>`;

  const $f = (s) => app.querySelector(s);
  const pintarArchivos = () => {
    const lista = [...d.files.filter((x) => !quitados.includes(x.fid)), ...nuevos];
    $f('#f-files').innerHTML = lista.length ? lista.map((x) => `
      <div class="dfile"><span class="dfile-k">${(x.type || '').startsWith('image/') ? 'IMG' : 'PDF'}</span>
        <span class="dfile-n">${esc(x.name)}<small>${(x.size / 1024 / 1024 >= 1 ? (x.size / 1024 / 1024).toFixed(1) + ' MB' : Math.ceil(x.size / 1024) + ' KB')}${nuevos.includes(x) ? ' · sin guardar' : ''}</small></span>
        <button type="button" class="link" data-q="${x.fid}">Quitar</button></div>`).join('')
      : '<p class="muted small">Sin archivos. Añada un PDF o haga una foto del documento.</p>';
    $f('#f-files').querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => {
      const fid = b.dataset.q, i = nuevos.findIndex((x) => x.fid === fid);
      if (i >= 0) nuevos.splice(i, 1); else quitados.push(fid);
      pintarArchivos();
    }));
  };
  pintarArchivos();
  const anadir = async (input) => {
    for (const file of input.files) {
      nuevos.push({ fid: 'f-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), name: file.name || 'foto.jpg', type: file.type || 'application/octet-stream', size: file.size, data: await file.arrayBuffer() });
    }
    input.value = '';
    pintarArchivos();
  };
  $f('#f-foto').onclick = () => $f('#f-foto-i').click();
  $f('#f-arch').onclick = () => $f('#f-arch-i').click();
  $f('#f-foto-i').onchange = (ev) => anadir(ev.target);
  $f('#f-arch-i').onchange = (ev) => anadir(ev.target);
  app.querySelectorAll('.dseg button').forEach((b) => (b.onclick = () => {
    tipo = b.dataset.t;
    app.querySelectorAll('.dseg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));
  $f('#f-sinfecha').onchange = (ev) => {
    $f('#f-fecha').disabled = ev.target.checked;
    $f('.dval').hidden = !ev.target.checked;
  };
  $f('#f-save').onclick = async () => {
    const sinF = $f('#f-sinfecha').checked, fecha = $f('#f-fecha').value;
    if (esCoord && !$f('#f-nombre').value.trim()) { toast('Indique el nombre de la coordinación.', true); return; }
    if (!sinF && !fecha) { toast('Indique la fecha de caducidad o marque «Sin fecha de caducidad».', true); return; }
    const b = busy('Guardando…');
    try {
      for (const x of nuevos) await putFile({ fid: x.fid, name: x.name, type: x.type, data: x.data });
      for (const fid of quitados) await delFile(fid);
      const out = { ...d,
        caduca: sinF ? '' : fecha, validez: sinF ? ($f('#f-validez').value.trim() || 'Sin caducidad') : '',
        ref: $f('#f-ref').value.trim(), notas: $f('#f-notas').value.trim(),
        files: [...d.files.filter((x) => !quitados.includes(x.fid)), ...nuevos.map(({ data, ...m }) => m)],
        updated: new Date().toISOString() };
      if (esCoord) Object.assign(out, { tipo, nombre: $f('#f-nombre').value.trim(), earo: $f('#f-earo').checked });
      await putDoc(out);
      b.close();
      toast('Documento guardado.');
      location.hash = out.files.length ? `#/docs/ver/${encodeURIComponent(out.id)}` : '#/docs';
    } catch (e) { b.close(); console.error(e); toast('No se ha podido guardar: ' + e.message, true); }
  };
  const del = $f('#f-del');
  if (del) del.onclick = async () => {
    if (!confirm(esCoord ? '¿Eliminar esta coordinación y sus archivos de este teléfono?' : '¿Quitar este documento y sus archivos de este teléfono?')) return;
    for (const x of d.files) await delFile(x.fid);
    await delDoc(d.id);
    toast(esCoord ? 'Coordinación eliminada.' : 'Documento quitado.');
    location.hash = '#/docs';
  };
}

// --------------------------------------------------------------------------
// Paquete .uasdocs: "UASDOCS1" + longitud de la cabecera (uint32, little endian)
// + cabecera JSON en UTF-8 { v, creado, docs, files:[{fid,name,type,size,offset}] } + datos.
// --------------------------------------------------------------------------
const MAGIC = 'UASDOCS1';
async function exportarPaquete() {
  const b = busy('Preparando el paquete…');
  try {
    const docs = (await listDocs()).filter((d) => d.files?.length);
    const files = [], datos = [];
    let off = 0;
    for (const d of docs) for (const fm of d.files) {
      const fr = await getFile(fm.fid);
      if (!fr) continue;
      files.push({ fid: fm.fid, name: fr.name || fm.name, type: fr.type || fm.type, size: fr.data.byteLength, offset: off });
      datos.push(fr.data); off += fr.data.byteLength;
    }
    const cab = new TextEncoder().encode(JSON.stringify({ v: 1, creado: new Date().toISOString(), docs, files, ...(flotaVacia() ? {} : { flota: { drones: flota() } }) }));
    const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, cab.length, true);
    const hoy = new Date().toISOString().slice(0, 10);
    const f = new File([new TextEncoder().encode(MAGIC), len, cab, ...datos], `documentacion-uas-${hoy}.uasdocs`, { type: 'application/octet-stream' });
    b.close();
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f], title: 'Documentación UAS' }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    descargar(f);
  } catch (e) { b.close(); console.error(e); toast('No se ha podido exportar: ' + e.message, true); }
}
export function leerPaquete(buf) {
  const u8 = new Uint8Array(buf);
  if (new TextDecoder().decode(u8.slice(0, 8)) !== MAGIC) throw new Error('El archivo no es un paquete de documentación de esta aplicación.');
  const n = new DataView(buf).getUint32(8, true);
  const cab = JSON.parse(new TextDecoder().decode(u8.slice(12, 12 + n)));
  const base = 12 + n;
  return { ...cab, data: (f) => buf.slice(base + f.offset, base + f.offset + f.size) };
}
async function importarPaquete(file) {
  let p;
  try { p = leerPaquete(await file.arrayBuffer()); } catch (e) { toast(e.message, true); return; }
  const docs = p.docs || [], fl = p.flota && p.flota.drones && Object.keys(p.flota.drones).length ? p.flota.drones : null;
  const nd = docs.length, nf = fl ? Object.values(fl).filter((d) => d && d.serie).length : 0;
  const partes = [nd ? `${nd} documento${nd === 1 ? '' : 's'}` : '', fl ? `la flota de drones (${nf} con número de serie)` : ''].filter(Boolean);
  if (!partes.length) { toast('El paquete está vacío.', true); return; }
  const aviso = [nd ? 'Los documentos que ya estén en este teléfono se sustituirán por los del paquete.' : '', fl ? 'La flota de este teléfono se sustituirá por la del paquete.' : ''].filter(Boolean).join(' ');
  if (!confirm(`El paquete trae ${partes.join(' y ')}. ${aviso} ¿Continuar?`)) return;
  const b = busy('Importando…');
  try {
    const byFid = Object.fromEntries((p.files || []).map((f) => [f.fid, f]));
    for (const d of docs) {
      const viejo = await getDoc(d.id);
      if (viejo) for (const fm of viejo.files || []) if (!d.files.some((x) => x.fid === fm.fid)) await delFile(fm.fid);
      for (const fm of d.files) {
        const f = byFid[fm.fid];
        if (f) await putFile({ fid: f.fid, name: f.name, type: f.type, data: p.data(f) });
      }
      await putDoc(d);
    }
    if (fl) {
      const err = await guardarFlota(fl);
      if (err.length) { b.close(); toast('No se ha podido importar la flota: ' + err[0], true); return; }
    }
    b.close();
    const hechos = [nd ? (nd === 1 ? '1 documento' : `${nd} documentos`) : '', fl ? 'la flota de drones' : ''].filter(Boolean).join(' y ');
    toast(`${nd === 1 ? 'Importado' : nd ? 'Importados' : 'Importada'} ${hechos}.`);
  } catch (e) { b.close(); console.error(e); toast('No se ha podido importar: ' + e.message, true); }
}
