// Exportación: se escribe sobre el PDF original de cada formato, de modo que el
// documento resultante es idéntico al oficial con las respuestas marcadas.
import { zoneTitle } from './enaire.js';
import { applies } from './schema.js';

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

// Bloque de zonas UAS (texto copiado de ENAIRE). Devuelve true si cabe en la página.
function drawZones(w, doc, pageIndex, top, airspace) {
  const f = w.f;
  const X0 = 57, X1 = 546, W = X1 - X0, BOTTOM = 800;
  let page = w.page(pageIndex);
  let y = top;
  const header = (cont) => {
    const ph = page.getHeight();
    page.drawRectangle({ x: X0, y: ph - (y + 14), width: W, height: 14, color: rgb(0.65, 0.65, 0.65), borderColor: rgb(0.4, 0.4, 0.4), borderWidth: 0.5 });
    const t = clean(`ANEXO 0.3/0.4 · ZONAS GEOGRÁFICAS UAS EN LA ZONA EVALUADA (ENAIRE Drones) · radio ${airspace.radius} m${cont ? ' (cont.)' : ''}`);
    const tw = f.bold.widthOfTextAtSize(t, 8);
    page.drawText(t, { x: X0 + (W - tw) / 2, y: ph - (y + 10.2), size: 8, font: f.bold });
    y += 18;
  };
  const newPage = () => {
    const size = page.getSize();
    page = doc.addPage([size.width, size.height]);
    w.pages = doc.getPages();
    y = 57;
    header(true);
  };
  const line = (txt, font, size, indent = 0, color = rgb(0, 0, 0)) => {
    for (const ln of wrap(txt, font, size, W - 6 - indent)) {
      if (y + size * 1.25 > BOTTOM) newPage();
      page.drawText(ln, { x: X0 + 3 + indent, y: page.getHeight() - (y + size), size, font, color });
      y += size * 1.25;
    }
  };
  header(false);
  const when = new Date(airspace.zonesAt || airspace.queriedAt || Date.now());
  line(`Centro: ${airspace.coordsText}. Consulta ENAIRE: ${when.toLocaleString('es-ES')}.`, f.reg, 6.5, 0, rgb(0.25, 0.25, 0.25));
  y += 2;
  if (!airspace.zones.length) {
    line(`No se han identificado zonas geográficas UAS publicadas por ENAIRE dentro del radio de ${airspace.radius} m.`, f.bold, 7.5);
  }
  for (const z of airspace.zones) {
    if (y + 20 > BOTTOM) newPage();
    page.drawLine({ start: { x: X0, y: page.getHeight() - y }, end: { x: X1, y: page.getHeight() - y }, thickness: 0.4, color: rgb(0.6, 0.6, 0.6) });
    y += 3;
    line(zoneTitle(z) + (z.capa === 'urbano' ? '  [Entornos urbanos]' : z.capa === 'infra' ? '  [Infraestructuras]' : z.capa === 'medio' ? '  [Zona medioambiental · datos NO AIP]' : ''), f.bold, 7.5);
    line(z.message || '(ENAIRE no publica texto para esta zona)', f.reg, 6.5, 6);
    y += 2;
  }
  page.drawLine({ start: { x: X0, y: page.getHeight() - y }, end: { x: X1, y: page.getHeight() - y }, thickness: 0.6, color: rgb(0.3, 0.3, 0.3) });
}

export async function buildFormPdf(form, op) {
  const doc = await PDFDocument.load(await templateBytes(form.file), { ignoreEncryption: true, throwOnInvalidObject: false, updateMetadata: false });
  // Se retiran los campos interactivos originales para que el documento quede cerrado.
  doc.catalog.delete(PDFName.of('AcroForm'));
  for (const p of doc.getPages()) p.node.delete(PDFName.of('Annots'));
  const fonts = { reg: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
  const w = new Writer(doc, fonts);
  const data = op.forms[form.id];
  let pendingZones = null;

  for (const field of form.fields) {
    if (!applies(field, op)) continue; // apartados STS/FTS que no proceden: en blanco
    const v = valueOf(field, form, op);
    switch (field.type) {
      case 'radio': {
        const sel = field.multi ? (Array.isArray(v) ? v : v ? [v] : []) : [v];
        field.options.forEach((opt, i) => { if (sel.includes(opt)) { const [x0, top] = field.pos[i]; w.dot(field.page, x0, top, field.d); } });
        const tv = field.text && data[field.text.id];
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
        if (m.ref) w.cross(field.page, field.refCheck[0], field.refCheck[1]);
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
        if (a?.zones) pendingZones = a;
        break;
      }
    }
  }
  // Anexo: texto de ENAIRE Drones de cada zona geográfica UAS (al final del documento)
  if (pendingZones) {
    const size = w.page(0).getSize();
    doc.addPage([size.width, size.height]);
    w.pages = doc.getPages();
    drawZones(w, doc, w.pages.length - 1, 50, pendingZones);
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
