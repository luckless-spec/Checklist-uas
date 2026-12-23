// Consulta de zonas geográficas UAS publicadas por ENAIRE (servAIS, el mismo
// servicio que alimenta drones.enaire.es) y evaluación dentro del círculo de vuelo.

export const ENAIRE_WFS = 'https://servais.enaire.es/insignia/services/NSF_SRV/SRV_UAS_ZG_V1/MapServer/WFSServer';
export const ENAIRE_EXPORT = 'https://servais.enaire.es/insignia/rest/services/NSF_SRV/SRV_UAS_ZG_V1/MapServer/export';
// Espacios naturales protegidos y ZEPA (zonas informativas, datos NO AIP) que muestra drones.enaire.es
export const ENAIRE_ENP = 'https://servais.enaire.es/insignias/rest/services/ENP/ENP_APP_Local_V4/MapServer';

/** URL con todos los parámetros codificados (el cortafuegos de ENAIRE rechaza comas sin codificar). */
export function enaireUrl(base, params) {
  return base + '?' + new URLSearchParams(params).toString();
}
/** URL de imagen de una capa de ENAIRE para un recuadro Web Mercator. */
export function exportUrl(service, ext, w, h) {
  return enaireUrl(`${service}/export`, {
    bbox: `${ext.minx},${ext.miny},${ext.maxx},${ext.maxy}`, bboxSR: '3857', imageSR: '3857',
    size: `${Math.round(w)},${Math.round(h)}`, dpi: '96', format: 'png32', transparent: 'true', f: 'image',
  });
}
const ENP_LAYERS = [
  { id: 0, capa: 'medio', etiqueta: 'Espacio natural protegido', corto: 'ENP' },
  { id: 1, capa: 'medio', etiqueta: 'Zona de especial protección para aves', corto: 'ZEPA' },
];
async function fetchEnp(layer, lat, lon, radius) {
  const url = enaireUrl(`${ENAIRE_ENP}/${layer.id}/query`, {
    geometry: JSON.stringify({ x: lon, y: lat }), geometryType: 'esriGeometryPoint', inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects', distance: String(radius), units: 'esriSRUnit_Meter',
    outFields: '*', returnGeometry: 'false', f: 'json',
  });
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error(`ENAIRE ${layer.etiqueta}: HTTP ${res.status}`);
  const data = await res.json();
  if (data.error || !Array.isArray(data.features)) throw new Error(`ENAIRE ${layer.etiqueta}: respuesta no válida`);
  return data.features.map((f) => f.attributes || {});
}

const LAYERS = [
  { id: 'SRV_UAS_ZG_V1:ZGUAS_Aero', capa: 'aero', etiqueta: 'Aeronáuticas' },
  { id: 'SRV_UAS_ZG_V1:ZGUAS_Infraestructuras', capa: 'infra', etiqueta: 'Infraestructuras' },
  { id: 'SRV_UAS_ZG_V1:ZGUAS_Urbano', capa: 'urbano', etiqueta: 'Entornos urbanos' },
];

const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', uuml: 'ü', ordm: 'º', ordf: 'ª', deg: '°' };
export function htmlToText(html) {
  if (typeof html !== 'string' || !html.trim()) return '';
  return html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li)\s*>/gi, '\n')
    .replace(/<\s*(p|div|li)[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/\\"/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n] ?? m)
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && !/^[.\-·]$/.test(l)).join('\n');
}

// ---- geometría en metros locales ----------------------------------------
function localProj(lat0, lon0) {
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110540;
  return ([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * ky];
}
function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function segDist(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
/** ¿Interseca el círculo (centro 0,0, radio r en metros) con el polígono (anillos ya proyectados)? */
function circleHitsPolygon(rings, r) {
  if (!rings.length) return false;
  const insideOuter = pointInRing(0, 0, rings[0]);
  const inHole = rings.slice(1).some((h) => pointInRing(0, 0, h));
  if (insideOuter && !inHole) return true;
  for (const ring of rings) {
    for (let i = 0; i < ring.length - 1; i++) if (segDist(0, 0, ring[i], ring[i + 1]) <= r) return true;
  }
  return false;
}
function polygonsOf(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  return [];
}

async function fetchLayer(layer, bbox) {
  const [s, w, n, e] = bbox; // lat/lon
  const url = enaireUrl(ENAIRE_WFS, {
    service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: layer.id,
    srsName: 'urn:ogc:def:crs:EPSG::4326', bbox: `${s},${w},${n},${e},urn:ogc:def:crs:EPSG::4326`, outputFormat: 'GEOJSON',
  });
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error(`ENAIRE ${layer.etiqueta}: HTTP ${res.status}`);
  const data = await res.json();
  if (!data || !Array.isArray(data.features)) throw new Error(`ENAIRE ${layer.etiqueta}: respuesta no válida`);
  return data.features;
}

const val = (v) => (v === null || v === undefined || String(v).trim() === '' || v === 'None' ? '' : String(v).trim());

/**
 * Devuelve las zonas UAS que afectan al círculo de vuelo.
 * Si alguna capa falla se lanza error: nunca se interpreta un fallo como "sin zonas".
 */
export async function queryZones(lat, lon, radius) {
  const dLat = (radius * 1.2) / 110540, dLon = (radius * 1.2) / (111320 * Math.cos((lat * Math.PI) / 180));
  const bbox = [lat - dLat, lon - dLon, lat + dLat, lon + dLon];
  const proj = localProj(lat, lon);
  const [results, enp] = await Promise.all([
    Promise.all(LAYERS.map(async (layer) => ({ layer, feats: await fetchLayer(layer, bbox) }))),
    Promise.all(ENP_LAYERS.map(async (layer) => ({ layer, rows: await fetchEnp(layer, lat, lon, radius) }))),
  ]);
  const zones = [];
  const seen = new Set();
  for (const { layer, feats } of results) {
    for (const f of feats) {
      const polys = polygonsOf(f.geometry).map((p) => p.map((ring) => ring.map(proj)));
      if (!polys.some((rings) => circleHitsPolygon(rings, radius))) continue;
      const p = f.properties || {};
      const key = `${layer.capa}|${val(p.identifier)}|${val(p.name)}|${val(p.message).slice(0, 80)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const centerInside = polys.some((rings) => pointInRing(0, 0, rings[0]) && !rings.slice(1).some((h) => pointInRing(0, 0, h)));
      zones.push({
        capa: layer.capa,
        capaEtiqueta: layer.etiqueta,
        identifier: val(p.identifier),
        name: val(p.name),
        type: val(p.type),
        reasons: val(p.reasons),
        lower: val(p.lower), lowerRef: val(p.lowerReference),
        upper: val(p.upper), upperRef: val(p.upperReference),
        message: htmlToText(p.message),
        email: val(p.email), phone: val(p.phone),
        centerInside,
      });
    }
  }
  for (const { layer, rows } of enp) {
    for (const a of rows) {
      const name = val(a.SITENAME);
      const key = `medio|${layer.corto}|${val(a.SITECODE)}|${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      zones.push({
        capa: 'medio', capaEtiqueta: 'Zonas medioambientales', identifier: val(a.SITECODE), name,
        tipoMedio: layer.corto, figura: val(a.FIGURA_LP), type: 'INFO', reasons: 'ENVIRONMENT',
        message: htmlToText(a.REMARKS_TXT), email: '', phone: '', centerInside: null,
      });
    }
  }
  // Orden: aeronáuticas, infraestructuras, medioambientales y urbano al final.
  const order = { aero: 0, infra: 1, medio: 2, urbano: 3 };
  zones.sort((a, b) => order[a.capa] - order[b.capa] || a.identifier.localeCompare(b.identifier));
  return { zones, queriedAt: new Date().toISOString(), radius, lat, lon };
}

/** Título de la zona tal y como la nombra ENAIRE: «LER86A BADAJOZ, SECTOR A», «Aeródromo …» */
export function zoneTitle(z) {
  if (z.capa === 'medio') {
    if (z.tipoMedio === 'ZEPA') return `ZEPA${z.name ? ' ' + z.name : ''}${z.identifier ? ' (' + z.identifier + ')' : ''}`;
    return `${z.name || 'Espacio natural protegido'}${z.identifier ? ' (' + z.identifier + ')' : ''}${z.figura ? ' – ' + z.figura : ''}`;
  }
  if (!z.name && /vuelo fotogr[aá]fico/i.test(z.message)) {
    const n = z.message.match(/Nombre:\s*([^,.]+)/i);
    return `ZRVF ${n ? n[1].trim() + ' · ' : ''}Hoja ${z.identifier}`;
  }
  const parts = [z.identifier, z.name].filter(Boolean);
  if (parts.length === 2 && z.name.toUpperCase().includes(z.identifier.toUpperCase())) return z.name;
  return parts.join(' – ') || z.capaEtiqueta;
}

/** Sugerencias para los apartados 0.4.x a partir de las zonas encontradas. */
export function classify(zones) {
  const has = { ctr: false, aerodromo: false, restringida: false, militar: false, infra: false, zrvf: false, medio: false, urbano: false };
  for (const z of zones) {
    if (z.capa === 'medio') { has.medio = true; continue; }
    const t = `${z.identifier} ${z.name} ${z.message}`;
    if (z.capa === 'infra') has.infra = true;
    if (z.capa === 'urbano') { has.urbano = true; continue; }
    if (/vuelo fotogr[aá]fico|CECAF/i.test(t)) { has.zrvf = true; continue; }
    if (/\b(CTR|ATZ|FIZ|TMA)\b|espacio a[eé]reo controlado|zona de informaci[oó]n de vuelo/i.test(t)) has.ctr = true;
    if (/aer[oó]dromo|aeropuerto|helipuerto|seguridad operacional de/i.test(t)) has.aerodromo = true;
    if (/^LE[RPD]\s?\d|^LET[RS]|\bTSA\b|\bTRA\b|restringida|prohibida|temporalmente reservada/i.test(`${z.identifier} ${z.message}`)) has.restringida = true;
    if (/militar|defensa nacional|seguridad del estado|instalaci[oó]n penitenciaria/i.test(t)) has.militar = true;
  }
  return has;
}

/**
 * Geometrías (lon/lat) de las zonas indicadas, dentro de un cuadrado de «half» metros
 * alrededor del punto. Se usa para tramar en el plano 0.8 las zonas excluidas (0.4.9).
 */
export async function zoneGeometries(zones, lat, lon, half) {
  const dLat = half / 110540, dLon = half / (111320 * Math.cos((lat * Math.PI) / 180));
  const bbox = [lat - dLat, lon - dLon, lat + dLat, lon + dLon];
  const out = [];
  const aero = zones.filter((z) => z.capa !== 'medio');
  for (const layer of LAYERS) {
    const wanted = aero.filter((z) => z.capa === layer.capa);
    if (!wanted.length) continue;
    const feats = await fetchLayer(layer, bbox);
    for (const f of feats) {
      const p = f.properties || {};
      if (wanted.some((z) => z.identifier === val(p.identifier) && z.name === val(p.name))) out.push(...polygonsOf(f.geometry));
    }
  }
  for (const layer of ENP_LAYERS) {
    const wanted = zones.filter((z) => z.capa === 'medio' && z.tipoMedio === layer.corto);
    if (!wanted.length) continue;
    const url = enaireUrl(`${ENAIRE_ENP}/${layer.id}/query`, {
      geometry: JSON.stringify({ xmin: bbox[1], ymin: bbox[0], xmax: bbox[3], ymax: bbox[2], spatialReference: { wkid: 4326 } }),
      geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects',
      outFields: '*', returnGeometry: 'true', outSR: '4326', maxAllowableOffset: '0.0002', f: 'json',
    });
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) throw new Error(`ENAIRE ${layer.etiqueta}: HTTP ${res.status}`);
    const data = await res.json();
    if (data.error || !Array.isArray(data.features)) throw new Error(`ENAIRE ${layer.etiqueta}: respuesta no válida`);
    for (const f of data.features) {
      const a = f.attributes || {};
      if (wanted.some((z) => z.identifier === val(a.SITECODE) && z.name === val(a.SITENAME)) && f.geometry?.rings) out.push(f.geometry.rings);
    }
  }
  return out; // lista de polígonos: [anillo exterior, huecos...] con puntos [lon, lat]
}
