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
