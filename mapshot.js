// Genera las dos imágenes de la planificación:
//  - 'enaire': mapa base IGN + capa oficial de zonas geográficas UAS de ENAIRE + círculo de vuelo.
//  - 'sat':    ortofoto PNOA (IGN) + zona de vuelo al 50 % de opacidad, sin zonas UAS.
import { toMerc } from './geo.js';
import { ENAIRE_EXPORT, ENAIRE_ENP, exportUrl, enaireUrl } from './enaire.js';

const WORLD = 2 * Math.PI * 6378137;
const ORIGIN = WORLD / 2;

const SOURCES = {
  base: { url: (z, x, y) => `https://tms-ign-base.idee.es/1.0.0/IGNBaseTodo/${z}/${x}/${(1 << z) - 1 - y}.jpeg`, maxZ: 17, attr: 'IGN Base © Instituto Geográfico Nacional' },
  pnoa: { url: (z, x, y) => `https://tms-pnoa-ma.idee.es/1.0.0/pnoa-ma/${z}/${x}/${(1 << z) - 1 - y}.jpeg`, maxZ: 19, attr: 'PNOA © Instituto Geográfico Nacional' },
};

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar ' + src));
    img.src = src;
  });
}

async function drawTiles(ctx, source, ext, w, h) {
  const resProj = (ext.maxx - ext.minx) / w;
  let z = Math.ceil(Math.log2(WORLD / (256 * resProj)));
  z = Math.max(1, Math.min(source.maxZ, z));
  const tileSize = WORLD / (1 << z);
  const scale = tileSize / 256 / resProj; // px de canvas por px de tesela
  const tx0 = Math.floor((ext.minx + ORIGIN) / tileSize), tx1 = Math.floor((ext.maxx + ORIGIN) / tileSize);
  const ty0 = Math.floor((ORIGIN - ext.maxy) / tileSize), ty1 = Math.floor((ORIGIN - ext.miny) / tileSize);
  const jobs = [];
  let failed = 0;
  for (let tx = tx0; tx <= tx1; tx++) {
    for (let ty = ty0; ty <= ty1; ty++) {
      const px = (tx * tileSize - ORIGIN - ext.minx) / resProj;
      const py = (ORIGIN - ty * tileSize - ext.maxy) / -resProj;
      jobs.push(loadImage(source.url(z, tx, ty)).then((img) => {
        ctx.drawImage(img, Math.floor(px), Math.floor(py), Math.ceil(256 * scale) + 1, Math.ceil(256 * scale) + 1);
      }).catch(() => { failed++; }));
    }
  }
  await Promise.all(jobs);
  if (failed === jobs.length) throw new Error('No se pudo descargar el mapa base (¿sin cobertura?).');
}

async function fetchBitmap(url, what) {
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error(`ENAIRE no devolvió la capa de ${what} (HTTP ${res.status}).`);
  const blob = await res.blob();
  if (!blob.type.startsWith('image')) throw new Error(`ENAIRE no devolvió una imagen de ${what}.`);
  return createImageBitmap(blob);
}

async function fetchEnpRings(ext, resProj) {
  const rings = [];
  await Promise.all([0, 1].map(async (id) => {
    const url = enaireUrl(`${ENAIRE_ENP}/${id}/query`, {
      geometry: JSON.stringify({ xmin: ext.minx, ymin: ext.miny, xmax: ext.maxx, ymax: ext.maxy, spatialReference: { wkid: 3857 } }),
      geometryType: 'esriGeometryEnvelope', inSR: '3857', outSR: '3857', spatialRel: 'esriSpatialRelIntersects',
      outFields: 'OBJECTID', returnGeometry: 'true', maxAllowableOffset: String(resProj), f: 'json',
    });
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) throw new Error(`ENAIRE no devolvió los espacios naturales protegidos (HTTP ${res.status}).`);
    const data = await res.json();
    if (data.error) throw new Error('ENAIRE no devolvió los espacios naturales protegidos.');
    for (const f of data.features || []) for (const r of f.geometry?.rings || []) rings.push(r);
  }));
  return rings;
}

async function drawEnaire(ctx, ext, w, h) {
  const resProj = (ext.maxx - ext.minx) / w;
  const [rings, uas] = await Promise.all([
    fetchEnpRings(ext, resProj),
    fetchBitmap(exportUrl(ENAIRE_EXPORT.replace(/\/export$/, ''), ext, w, h), 'zonas UAS'),
  ]);
  ctx.save();
  ctx.globalAlpha = 0.6;
  ctx.drawImage(uas, 0, 0, w, h);
  ctx.restore();
  // Espacios naturales protegidos / ZEPA: contorno cian, como en drones.enaire.es
  ctx.save();
  ctx.strokeStyle = '#4fe3ea';
  ctx.lineWidth = Math.max(3, w / 380);
  ctx.lineJoin = 'round';
  for (const r of rings) {
    ctx.beginPath();
    r.forEach(([x, y], i) => {
      const px = (x - ext.minx) / resProj, py = (ext.maxy - y) / resProj;
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    });
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

function niceScale(metersPerPx, maxPx) {
  const target = metersPerPx * maxPx;
  const steps = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
  let best = steps[0];
  for (const s of steps) if (s <= target) best = s;
  return { m: best, px: best / metersPerPx };
}

function drawDecorations(ctx, w, h, groundRes, attr, label) {
  const u = w / 1000; // unidad relativa
  // Escala gráfica
  const sc = niceScale(groundRes, w * 0.18);
  const x0 = 20 * u, y0 = h - 22 * u;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(x0 - 8 * u, y0 - 24 * u, sc.px + 16 * u, 34 * u);
  ctx.fillStyle = '#000';
  ctx.fillRect(x0, y0, sc.px, 4 * u);
  ctx.fillRect(x0, y0 - 6 * u, 2 * u, 10 * u);
  ctx.fillRect(x0 + sc.px - 2 * u, y0 - 6 * u, 2 * u, 10 * u);
  ctx.font = `${13 * u}px sans-serif`;
  ctx.textBaseline = 'bottom';
  ctx.fillText(sc.m >= 1000 ? `${sc.m / 1000} km` : `${sc.m} m`, x0, y0 - 6 * u);
  // Norte
  const nx = w - 30 * u, ny = 30 * u;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.arc(nx, ny + 4 * u, 20 * u, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#000';
  ctx.beginPath(); ctx.moveTo(nx, ny - 12 * u); ctx.lineTo(nx + 8 * u, ny + 12 * u); ctx.lineTo(nx, ny + 6 * u); ctx.lineTo(nx - 8 * u, ny + 12 * u); ctx.closePath(); ctx.fill();
  ctx.font = `bold ${11 * u}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.fillText('N', nx, ny + 13 * u);
  ctx.textAlign = 'left';
  // Atribución y etiqueta
  ctx.font = `${11 * u}px sans-serif`;
  const tw = ctx.measureText(attr).width;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(w - tw - 12 * u, h - 18 * u, tw + 12 * u, 18 * u);
  ctx.fillStyle = '#222'; ctx.textBaseline = 'middle';
  ctx.fillText(attr, w - tw - 6 * u, h - 9 * u);
  if (label) {
    ctx.font = `bold ${13 * u}px sans-serif`;
    const lw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillRect(8 * u, 8 * u, lw + 14 * u, 22 * u);
    ctx.fillStyle = '#111';
    ctx.fillText(label, 15 * u, 19 * u);
  }
}

/**
 * @param {{lat:number, lon:number, radius:number, kind:'enaire'|'sat', width:number, height:number}} o
 * @returns {Promise<string>} JPEG dataURL
 */
export async function renderMap({ lat, lon, radius, kind, width, height }) {
  const w = Math.round(width), h = Math.round(height);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect(0, 0, w, h);

  const c = toMerc(lat, lon);
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const rProj = radius / cosLat; // radio en metros proyectados
  // El círculo ocupa ~55 % de la altura de la imagen
  const resProj = (2 * rProj) / (0.55 * h);
  const ext = { minx: c.x - (w / 2) * resProj, maxx: c.x + (w / 2) * resProj, miny: c.y - (h / 2) * resProj, maxy: c.y + (h / 2) * resProj };

  await drawTiles(ctx, kind === 'sat' ? SOURCES.pnoa : SOURCES.base, ext, w, h);
  if (kind === 'enaire') await drawEnaire(ctx, ext, w, h);

  // Zona de vuelo
  const rPx = rProj / resProj;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, rPx, 0, Math.PI * 2);
  if (kind === 'sat') {
    ctx.fillStyle = 'rgba(0, 114, 206, 0.5)';
    ctx.fill();
    ctx.lineWidth = Math.max(2, w / 600);
    ctx.strokeStyle = 'rgba(0, 70, 150, 1)';
    ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(0, 114, 206, 0.18)';
    ctx.fill();
    ctx.lineWidth = Math.max(3, w / 450);
    ctx.strokeStyle = '#0057b8';
    ctx.stroke();
  }
  // Centro
  const m = Math.max(6, w / 160);
  ctx.strokeStyle = kind === 'sat' ? '#fff' : '#0057b8';
  ctx.lineWidth = Math.max(2, w / 700);
  ctx.beginPath();
  ctx.moveTo(w / 2 - m, h / 2); ctx.lineTo(w / 2 + m, h / 2);
  ctx.moveTo(w / 2, h / 2 - m); ctx.lineTo(w / 2, h / 2 + m);
  ctx.stroke();

  const groundRes = resProj * cosLat;
  const attr = kind === 'sat' ? SOURCES.pnoa.attr : `Zonas UAS © ENAIRE · ${SOURCES.base.attr}`;
  const label = kind === 'sat' ? `Zona de vuelo · radio ${radius} m` : `ENAIRE Drones · zona de vuelo radio ${radius} m`;
  drawDecorations(ctx, w, h, groundRes, attr, label);
  return canvas.toDataURL('image/jpeg', 0.86);
}

/**
 * Plano del modelo semántico (0.8): círculos concéntricos a escala sobre el mapa IGN.
 * Geografía de vuelo (verde), volumen de contingencia (amarillo), margen por riesgo en
 * tierra (rojo), área adyacente (línea negra), «H» del piloto y zonas excluidas tramadas.
 * @param {{lat:number, lon:number, ms:{dist:number,scv:number,sgrb:number,ady:number}, hatch?:Array, width:number, height:number}} o
 */
export async function renderPlan({ lat, lon, ms, hatch = [], width, height }) {
  const w = Math.round(width), h = Math.round(height);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect(0, 0, w, h);
  const r1 = ms.dist, r2 = r1 + ms.scv, r3 = r2 + ms.sgrb, r4 = r3 + ms.ady;
  const c = toMerc(lat, lon);
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const resProj = (2 * (r4 / cosLat)) / (0.93 * h);
  const ext = { minx: c.x - (w / 2) * resProj, maxx: c.x + (w / 2) * resProj, miny: c.y - (h / 2) * resProj, maxy: c.y + (h / 2) * resProj };
  await drawTiles(ctx, SOURCES.base, ext, w, h);
  // aclarar el fondo para que destaquen los círculos
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(0, 0, w, h);
  const px = (m) => m / cosLat / resProj;
  const cx = w / 2, cy = h / 2;
  // Zonas excluidas (0.4.9): trama
  if (hatch.length) {
    const pat = document.createElement('canvas');
    const s = Math.max(10, Math.round(w / 110));
    pat.width = pat.height = s;
    const pc = pat.getContext('2d');
    pc.strokeStyle = 'rgba(120,0,90,0.85)'; pc.lineWidth = Math.max(1.5, s / 6);
    pc.beginPath(); pc.moveTo(0, s); pc.lineTo(s, 0); pc.moveTo(-s / 2, s / 2); pc.lineTo(s / 2, -s / 2); pc.moveTo(s / 2, s * 1.5); pc.lineTo(s * 1.5, s / 2); pc.stroke();
    ctx.save();
    ctx.beginPath();
    for (const poly of hatch) {
      for (const ring of poly) {
        ring.forEach(([lo, la], i) => {
          const m = toMerc(la, lo);
          const x = (m.x - ext.minx) / resProj, y = (ext.maxy - m.y) / resProj;
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        });
        ctx.closePath();
      }
    }
    ctx.fillStyle = ctx.createPattern(pat, 'repeat');
    ctx.fill('evenodd');
    ctx.lineWidth = Math.max(2, w / 700); ctx.strokeStyle = 'rgba(120,0,90,0.95)';
    ctx.stroke();
    ctx.restore();
  }
  const disc = (r, fill, stroke, lw) => {
    ctx.beginPath(); ctx.arc(cx, cy, px(r), 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.stroke(); }
  };
  const lw = Math.max(2, w / 600);
  disc(r4, null, '#000', lw * 1.6);
  disc(r3, 'rgba(225,30,30,0.45)', '#b00000', lw);
  disc(r2, 'rgba(255,214,0,0.75)', '#a08000', lw);
  disc(r1, 'rgba(40,170,60,0.8)', '#0b6b1f', lw);
  // H
  const hr = Math.max(9, w / 90);
  ctx.beginPath(); ctx.arc(cx, cy, hr, 0, Math.PI * 2);
  ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = lw; ctx.strokeStyle = '#000'; ctx.stroke();
  ctx.fillStyle = '#000'; ctx.font = `bold ${hr * 1.3}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('H', cx, cy + hr * 0.05);
  ctx.textAlign = 'left';
  // Leyenda
  const u = w / 1000;
  const fmt = (m) => `${m.toLocaleString('es-ES')} m`;
  const items = [
    ['rgba(40,170,60,0.9)', `Geografía de vuelo: ${fmt(r1)}`],
    ['rgba(255,214,0,0.9)', `Volumen de contingencia: +${fmt(ms.scv)}`],
    ['rgba(225,30,30,0.7)', `Margen riesgo en tierra: +${fmt(ms.sgrb)}`],
    [null, `Área adyacente: +${fmt(ms.ady)} (radio ${fmt(r4)})`],
  ];
  if (hatch.length) items.push(['hatch', 'Zonas excluidas (0.4.9)']);
  items.push(['H', 'Piloto y despegue/aterrizaje']);
  ctx.font = `${12 * u}px sans-serif`;
  const lwid = Math.max(...items.map((i) => ctx.measureText(i[1]).width)) + 34 * u;
  const lx = w - lwid - 10 * u, ly = 58 * u, lh = 17 * u;
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillRect(lx, ly, lwid, items.length * lh + 10 * u);
  items.forEach(([col, txt], i) => {
    const y = ly + 5 * u + i * lh;
    if (col === 'H') { ctx.fillStyle = '#000'; ctx.font = `bold ${12 * u}px sans-serif`; ctx.fillText('H', lx + 9 * u, y + lh / 2); ctx.font = `${12 * u}px sans-serif`; }
    else if (col === 'hatch') { ctx.strokeStyle = 'rgba(120,0,90,0.95)'; ctx.lineWidth = 1.5 * u; ctx.strokeRect(lx + 6 * u, y + 3 * u, 16 * u, lh - 6 * u); ctx.beginPath(); ctx.moveTo(lx + 6 * u, y + lh - 3 * u); ctx.lineTo(lx + 22 * u, y + 3 * u); ctx.stroke(); }
    else if (col) { ctx.fillStyle = col; ctx.fillRect(lx + 6 * u, y + 3 * u, 16 * u, lh - 6 * u); }
    else { ctx.strokeStyle = '#000'; ctx.lineWidth = 2 * u; ctx.beginPath(); ctx.moveTo(lx + 6 * u, y + lh / 2); ctx.lineTo(lx + 22 * u, y + lh / 2); ctx.stroke(); }
    ctx.fillStyle = '#111'; ctx.textBaseline = 'middle';
    ctx.fillText(txt, lx + 28 * u, y + lh / 2);
  });
  drawDecorations(ctx, w, h, resProj * cosLat, SOURCES.base.attr, 'Plano del modelo semántico (a escala)');
  return canvas.toDataURL('image/jpeg', 0.88);
}

/** Color por densidad (hab/km²), con los umbrales de los ConOps SORA (50 y 250). */
function popColor(p) {
  if (!p) return null;
  if (p < 50) return 'rgba(255,235,120,0.55)';
  if (p < 250) return 'rgba(255,160,40,0.62)';
  if (p < 1000) return 'rgba(230,50,30,0.66)';
  return 'rgba(140,0,20,0.72)';
}

/**
 * Captura del cálculo de población (0.9) a partir de la malla JRC-GEOSTAT 2018.
 * mode 'max': zona de vuelo (radio r3) y celdas que la tocan; 'mean': área adyacente (corona r3–r4).
 */
export async function renderDensity({ res, ms, mode, width, height }) {
  const w = Math.round(width), h = Math.round(height);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e8e8e8'; ctx.fillRect(0, 0, w, h);
  const { lat, lon, r3, r4 } = res;
  const u = w / 1000;
  const T = u * 1.3; // texto legible al reducirse a la casilla del PDF
  const PW = Math.round(w * 0.36); // panel de datos a la izquierda
  const cx = PW + (w - PW) / 2, cy = h / 2;
  const c = toMerc(lat, lon);
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const R = mode === 'max' ? Math.max(r3 + 700, 1500) : r4 + 300;
  const resProj = (2 * (R / cosLat)) / h;
  const ext = { minx: c.x - cx * resProj, maxx: c.x + (w - cx) * resProj, miny: c.y - cy * resProj, maxy: c.y + cy * resProj };
  await drawTiles(ctx, SOURCES.base, ext, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(0, 0, w, h);
  const P = (g) => { const m = toMerc(g.lat, g.lon); return [(m.x - ext.minx) / resProj, (ext.maxy - m.y) / resProj]; };
  const cellPx = 1000 / cosLat / resProj;
  const sel = res.cells.filter((cl) => (mode === 'max' ? cl.fFz > 0 : cl.fAdj > 0));
  for (const cl of sel) {
    const pts = cl.corners.map(P);
    ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
    const col = popColor(cl.pop);
    if (col) { ctx.fillStyle = col; ctx.fill(); }
    ctx.lineWidth = Math.max(1, u * 0.9); ctx.strokeStyle = 'rgba(60,60,60,0.8)'; ctx.stroke();
  }
  const ring = (r, stroke, lw, dash) => {
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r / cosLat / resProj, 0, Math.PI * 2);
    if (dash) ctx.setLineDash(dash.map((d) => d * u));
    ctx.lineWidth = lw * u; ctx.strokeStyle = stroke; ctx.stroke(); ctx.restore();
  };
  if (mode === 'max') {
    ring(ms.dist, '#0b6b1f', 3); ring(ms.dist + ms.scv, '#c9a000', 3); ring(r3, '#b00000', 3.5);
  } else {
    ring(r3, '#b00000', 3); ring(r3 + 1000, '#333', 2, [8, 6]); ring(r4, '#000', 4);
  }
  // valores de cada celda (los poblados siempre; los vacíos si caben)
  const fs = Math.min(12 * T, cellPx * 0.34);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const cl of sel) {
    const pts = cl.corners.map(P);
    const x = pts.reduce((s, p) => s + p[0], 0) / 4, y = pts.reduce((s, p) => s + p[1], 0) / 4;
    if (x < PW || x > w || y < 0 || y > h) continue;
    const big = cl.pop > 0;
    const f = big ? Math.max(fs, 9 * T) : fs;
    if (f < 7) continue;
    const t = cl.pop.toLocaleString('es-ES');
    ctx.font = `bold ${f}px sans-serif`;
    ctx.lineWidth = f / 4; ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.strokeText(t, x, y);
    ctx.fillStyle = big ? '#000' : '#555'; ctx.fillText(t, x, y);
  }
  ctx.textAlign = 'left';
  // H
  const hr = Math.max(8, 11 * u);
  ctx.beginPath(); ctx.arc(cx, cy, hr, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 2 * u; ctx.strokeStyle = '#000'; ctx.stroke();
  ctx.fillStyle = '#000'; ctx.font = `bold ${hr * 1.25}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('H', cx, cy + hr * 0.05); ctx.textAlign = 'left';
  // Panel de datos
  ctx.fillStyle = 'rgba(255,255,255,0.96)'; ctx.fillRect(0, 0, PW, h);
  ctx.fillStyle = '#888'; ctx.fillRect(PW - u, 0, u, h);
  const n1 = (v) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 });
  const lines = mode === 'max'
    ? [['b', 'Densidad máxima en la zona de vuelo'], ['v', `${n1(res.maxFz)} hab/km²`],
      ['t', `Zona de vuelo: geografía + contingencia + margen por riesgo en tierra (radio ${n1(r3)} m). ${sel.length} celdas de 1 km² la tocan; se toma la de mayor población.`]]
    : [['b', 'Densidad media en el área adyacente'], ['v', `${n1(res.meanAdj)} hab/km²`],
      ['t', `Corona de ${n1(r3)} a ${n1(r4)} m (${n1(res.adjAreaKm2)} km²), media ponderada por superficie. Primer km: ${n1(res.firstKm)} personas. Celdas > 250 hab/km²: ${res.over250}${res.over250 ? ` (máx. ${n1(res.maxAdj)})` : ''}.`]];
  const pad = 12 * u, maxW = PW - 2 * pad;
  let y = pad;
  ctx.textBaseline = 'top';
  for (const [k, txt] of lines) {
    const size = k === 'v' ? 22 * T : k === 'b' ? 12.5 * T : 10.5 * T;
    ctx.font = `${k === 't' ? '' : 'bold '}${size}px sans-serif`;
    ctx.fillStyle = k === 'v' ? '#b00000' : '#111';
    const words = txt.split(' '); let ln = '';
    for (const wd of words) {
      const tt = ln ? ln + ' ' + wd : wd;
      if (ctx.measureText(tt).width > maxW && ln) { ctx.fillText(ln, pad, y); y += size * 1.2; ln = wd; } else ln = tt;
    }
    ctx.fillText(ln, pad, y); y += size * 1.2 + 3 * u;
  }
  // Leyenda
  const leg = [['rgba(255,235,120,0.9)', '< 50'], ['rgba(255,160,40,0.9)', '50–249'], ['rgba(230,50,30,0.9)', '250–999'], ['rgba(140,0,20,0.9)', '≥ 1.000']];
  const circ = mode === 'max'
    ? [['#0b6b1f', 'Geografía'], ['#c9a000', 'Contingencia'], ['#b00000', 'Riesgo tierra']]
    : [['#b00000', 'Zona de vuelo'], ['#333', 'Primer km'], ['#000', 'Área adyacente']];
  ctx.font = `${10 * T}px sans-serif`; ctx.textBaseline = 'middle';
  const lh = 13 * T, colW = maxW / 2;
  y += 2 * u;
  leg.forEach(([col, t], i) => { const yy = y + i * lh; ctx.fillStyle = col; ctx.fillRect(pad, yy, 12 * T, lh - 3 * u); ctx.fillStyle = '#111'; ctx.fillText(t + ' hab/km²', pad + 16 * T, yy + lh / 2 - 1.5 * u); });
  circ.forEach(([col, t], i) => { const yy = y + i * lh + lh / 2 - 1.5 * u; ctx.strokeStyle = col; ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.moveTo(pad + colW, yy); ctx.lineTo(pad + colW + 12 * T, yy); ctx.stroke(); ctx.fillStyle = '#111'; ctx.fillText(t, pad + colW + 16 * T, yy); });
  ctx.font = `${9 * T}px sans-serif`; ctx.fillStyle = '#444'; ctx.textBaseline = 'bottom';
  ctx.fillText('JRC-GEOSTAT 2018 (Eurostat) · malla 1 km²', pad, h - pad);
  // escala y norte sobre el mapa
  ctx.save(); ctx.translate(PW, 0);
  drawDecorations(ctx, w - PW, h, resProj * cosLat, `Población © JRC-GEOSTAT 2018 · ${SOURCES.base.attr}`, null);
  ctx.restore();
  return canvas.toDataURL('image/jpeg', 0.88);
}
