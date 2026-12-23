// Exportación: se escribe sobre el PDF original de cada formato, de modo que el
// documento resultante es idéntico al oficial con las respuestas marcadas.
import { zoneTitle } from './enaire.js';
import { applies, autoNA, msRefsOf } from './schema.js';
import { serieDe } from './flota.js';

const { PDFDocument, PDFName, StandardFonts, rgb } = window.PDFLib;

const templateCache = {};
async function templateBytes(file) {
  if (!templateCache[file]) {
    const res = await fetch(`templates/${file}`);
    if (!res.ok) throw new Error('No se encuentra la plantilla ' + file);
    templateCache[file] = new Uint8Array(await res.arrayBuffer());
  }
  return templateCache[file];
}

// --- texto ---------------------------------------------------------------
const WINANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const REPL = { '≥': '>=', '≤': '<=', '→': '->', '←': '<-', '·': '·', ' ': ' ', '\t': ' ', '−': '-', '‐': '-', '‒': '-', '″': '"', '′': "'" };
export function clean(s) {
  return String(s ?? '').replace(/\r/g, '').split('').map((ch) => {
    if (ch === '\n') return ch;
    const c = ch.codePointAt(0);
    if ((c >= 32 && c < 127) || (c >= 160 && c < 256) || WINANSI_EXTRA.includes(ch)) return ch;
    if (REPL[ch] !== undefined) return REPL[ch];
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return base && base.codePointAt(0) < 256 ? base : '?';
  }).join('');
}
function wrap(text, font, size, maxW) {
  const out = [];
  for (const para of clean(text).split('\n')) {
    const words = para.split(/ +/);
    let line = '';
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (font.widthOfTextAtSize(t, size) <= maxW) { line = t; continue; }
      if (line) out.push(line);
      // palabra más larga que la línea: partir
      let rest = w;
      while (font.widthOfTextAtSize(rest, size) > maxW && rest.length > 1) {
        let i = rest.length;
        while (i > 1 && font.widthOfTextAtSize(rest.slice(0, i), size) > maxW) i--;
        out.push(rest.slice(0, i)); rest = rest.slice(i);
      }
      line = rest;
    }
    out.push(line);
  }
  return out;
}

class Writer {
  constructor(doc, fonts) { this.doc = doc; this.f = fonts; this.pages = doc.getPages(); }
  page(i) { return this.pages[i]; }
  Y(page, top) { return this.page(page).getHeight() - top; }

  dot(page, x0, top, d) {
    const r = d / 2;
    this.page(page).drawCircle({ x: x0 + r, y: this.Y(page, top + r), size: r * 0.55, color: rgb(0, 0, 0) });
  }
  cross(page, x0, top, d = 8.1) {
    const p = this.page(page), y = this.Y(page, top + d);
    const o = { thickness: 1, color: rgb(0, 0, 0) };
    p.drawLine({ start: { x: x0 + 1.4, y: y + 1.4 }, end: { x: x0 + d - 1.4, y: y + d - 1.4 }, ...o });
    p.drawLine({ start: { x: x0 + 1.4, y: y + d - 1.4 }, end: { x: x0 + d - 1.4, y: y + 1.4 }, ...o });
  }
  /** Ajusta el texto al rectángulo (reduce tamaño y parte en líneas si hace falta). */
  text(page, rect, value, { max = 9, min = 4.5, align = 'left', bold = false } = {}) {
    const [x, top, w, h] = rect;
    const font = bold ? this.f.bold : this.f.reg;
    const padX = 2, innerW = w - padX * 2;
    let size = Math.min(max, h * 0.78), lines;
    for (; size >= min; size -= 0.25) {
      lines = wrap(value, font, size, innerW);
      if (lines.length * size * 1.15 <= h + 0.5) break;
    }
    if (size < min) { size = min; lines = wrap(value, font, size, innerW); }
    const lh = size * 1.15;
    const blockH = lines.length * lh;
    let yTop = top + Math.max(0, (h - blockH) / 2);
    const p = this.page(page);
    for (const ln of lines) {
      const tw = font.widthOfTextAtSize(ln, size);
      const tx = align === 'center' ? x + (w - tw) / 2 : x + padX;
      p.drawText(ln, { x: tx, y: this.Y(page, yTop + size * 0.85), size, font, color: rgb(0, 0, 0) });
      yTop += lh;
    }
  }
  async image(page, rect, dataUrl, { fit = 'contain' } = {}) {
    if (!dataUrl) return;
    const bytes = await (await fetch(dataUrl)).arrayBuffer();
    const img = dataUrl.startsWith('data:image/png') ? await this.doc.embedPng(bytes) : await this.doc.embedJpg(bytes);
    const [x, top, w, h] = rect;
    let dw = w, dh = h;
    const ar = img.width / img.height;
    if (fit === 'contain') { if (w / h > ar) { dw = h * ar; } else { dh = w / ar; } }
    this.page(page).drawImage(img, { x: x + (w - dw) / 2, y: this.Y(page, top + (h - dh) / 2 + dh), width: dw, height: dh });
  }
}

function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function fmtNum(v) {
  let t = String(v).trim();
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t.replace(',', '.'));
  if (!Number.isFinite(n)) return String(v);
  const [i, dec] = String(Math.abs(n)).split('.');
  return (n < 0 ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (dec ? ',' + dec : '');
}

function valueOf(field, form, op) {
  if (field.bind) return op.common[field.bind];
  return op.forms[form.id][field.id];
}

// Zonas UAS de ENAIRE: solo sus denominaciones, en el hueco libre bajo la declaración del piloto (página 2 del 01).
function drawZoneNames(w, airspace) {
  const page = 1, X = 49.6, W = 496, TOP = 728, H = 68;
  const pg = w.page(page), ph = pg.getHeight();
  pg.drawRectangle({ x: X, y: ph - (TOP + H), width: W, height: H, borderColor: rgb(0, 0, 0), borderWidth: 0.6 });
  pg.drawRectangle({ x: X, y: ph - (TOP + 12), width: W, height: 12, color: rgb(0.65, 0.65, 0.65), borderColor: rgb(0, 0, 0), borderWidth: 0.6 });
  const when = new Date(airspace.zonesAt || Date.now()).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
  const t = clean(`ZONAS GEOGRÁFICAS UAS IDENTIFICADAS EN ENAIRE DRONES · radio ${airspace.radius} m · consulta ${when}`);
  let size = 7.5;
  while (w.f.bold.widthOfTextAtSize(t, size) > W - 8 && size > 5) size -= 0.25;
  pg.drawText(t, { x: X + (W - w.f.bold.widthOfTextAtSize(t, size)) / 2, y: ph - (TOP + 8.8), size, font: w.f.bold });
  const names = airspace.zones.map(zoneTitle);
  const body = names.length ? names.join('  ·  ') : `No se han identificado zonas geográficas UAS publicadas por ENAIRE dentro del radio de ${airspace.radius} m.`;
  w.text(page, [X + 1, TOP + 13.5, W - 2, H - 15], body, { max: 8, min: 4 });
}

// Números de serie de la casilla AERONAVE (formatos 03 y 04). Las plantillas del repositorio no los llevan:
// se escriben aquí desde la flota guardada en el teléfono, en el mismo sitio y con la misma letra que el
// formulario oficial (Liberation Serif = Times, 7 pt, negrita en los UAS con FTS).
async function drawSerials(doc, form) {
  const f = form.fields.find((x) => x.uasText);
  if (!f) return;
  const times = { reg: await doc.embedFont(StandardFonts.TimesRoman), bold: await doc.embedFont(StandardFonts.TimesRomanBold) };
  const pg = doc.getPage(f.page);
  for (const [id, a] of Object.entries(f.uasText)) {
    const t = clean(serieDe(id));
    if (!t) continue;
    const font = a.bold ? times.bold : times.reg;
    pg.drawText(t, { x: a.cx - font.widthOfTextAtSize(t, a.size) / 2, y: a.y, size: a.size, font, color: rgb(0, 0, 0) });
  }
}

export async function buildFormPdf(form, op) {
  const doc = await PDFDocument.load(await templateBytes(form.file), { ignoreEncryption: true, throwOnInvalidObject: false, updateMetadata: false });
  // Se retiran los campos interactivos originales para que el documento quede cerrado.
  doc.catalog.delete(PDFName.of('AcroForm'));
  for (const p of doc.getPages()) p.node.delete(PDFName.of('Annots'));
  const fonts = { reg: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
  const w = new Writer(doc, fonts);
  const data = op.forms[form.id];
  await drawSerials(doc, form);

  for (const field of form.fields) {
    if (!applies(field, op)) continue; // apartados STS/FTS que no proceden: en blanco
    const v = autoNA(field, op) ? 'N/A' : valueOf(field, form, op); // bloque FTS de un modelo que no se usa
    switch (field.type) {
      case 'radio': {
        const sel = field.multi ? (Array.isArray(v) ? v : v ? [v] : []) : [v];
        field.options.forEach((opt, i) => { if (sel.includes(opt)) { const [x0, top] = field.pos[i]; w.dot(field.page, x0, top, field.d); } });
        const tv = field.text && (typeof field.text.requiredIf !== 'string' || v === field.text.requiredIf) && data[field.text.id];
        if (tv) w.text(field.page, field.text.rect, field.text.date ? fmtDate(tv) : tv, { max: 8, min: 3.5, align: field.text.date ? 'center' : 'left' });
        if (field.obs && data[field.obs.id]) w.text(field.page, field.obs.rect, data[field.obs.id], { max: 8, min: 3.5 });
        break;
      }
      case 'multi': {
        const sel = Array.isArray(v) ? v : v ? [v] : [];
        field.options.forEach((opt, i) => { if (sel.includes(opt)) { const [x0, top] = field.pos[i]; w.dot(field.page, x0, top, field.d); } });
        break;
      }
      case 'text':
        if (field.checklist) {
          const sel = field.bind ? (Array.isArray(v) ? v : []) : (Array.isArray(data[field.id + '_sel']) ? data[field.id + '_sel'] : []);
          for (const o of sel) if (field.pdfChecks[o]) w.cross(field.page, field.pdfChecks[o][0], field.pdfChecks[o][1]);
          const ot = (data[field.id + '_otros'] || '').trim();
          if (field.otherRect && sel.includes(field.otherLabel) && ot) w.text(field.page, field.otherRect, ot, { max: 8, min: 3.5 });
          break;
        }
        if (v) w.text(field.page, field.rect, v, { max: field.fontSize || 9, min: 3.5, align: field.align });
        break;
      case 'date':
        if (v) w.text(field.page, field.rect, fmtDate(v), { max: field.fontSize || 7, min: 4, align: 'center' });
        break;
      case 'list':
        (Array.isArray(v) ? v : []).filter((x) => String(x || '').trim()).slice(0, field.rects.length)
          .forEach((t, i) => w.text(field.page, field.rects[i], t, { max: 8, min: 4 }));
        break;
      case 'semantic': {
        const m = data[field.id] || {};
        const refs = msRefsOf(m);
        for (const r of refs) w.cross(field.page, field.refCheck[r][0], field.refCheck[r][1]);
        if (refs.length) break; // «si se marca, no se rellenan los valores de esta operación ni la velocidad»
        for (const k of Object.keys(field.rects)) {
          if (m[k] !== undefined && String(m[k]).trim() !== '') w.text(field.page, field.rects[k], fmtNum(m[k]), { max: 8, min: 4, align: 'center' });
        }
        break;
      }
      case 'image':
        if (v) await w.image(field.page, field.rect, v);
        break;
      case 'signature':
        if (v) await w.image(field.page, field.rect, v);
        break;
      case 'crew': {
        const c = data[field.id] || {};
        if (c.na) { w.text(field.page, field.name, 'N/A', { max: 9 }); break; }
        if (c.name) w.text(field.page, field.name, c.name, { max: 9 });
        if (c.ok) w.cross(field.page, field.check[0], field.check[1]);
        if (c.sig) await w.image(field.page, field.sig, c.sig);
        break;
      }
      case 'airspace': {
        const a = data.airspace;
        if (a?.enaireImg) await w.image(field.page, field.rect, a.enaireImg, { fit: 'contain' });
        if (a?.satImg) await w.image(field.satPage, field.satRect, a.satImg, { fit: 'contain' });
        if (a?.zones) drawZoneNames(w, a);
        break;
      }
    }
  }
  doc.setTitle(form.title);
  doc.setCreator('Listas de verificación UAS · Agentes del Medio Natural');
  doc.setProducer('pdf-lib');
  return doc.save();
}

export async function mergePdfs(list) {
  const out = await PDFDocument.create();
  for (const bytes of list) {
    const d = await PDFDocument.load(bytes);
    const pages = await out.copyPages(d, d.getPageIndices());
    pages.forEach((p) => out.addPage(p));
  }
  out.setTitle('Listas de verificación UAS');
  return out.save();
}
