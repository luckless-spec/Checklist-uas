// Utilidades geográficas: parseo de coordenadas (decimal, GMS, UTM ETRS89),
// conversión UTM y proyección Web Mercator.

const a = 6378137, f = 1 / 298.257222101; // GRS80 (ETRS89)
const k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
const D2R = Math.PI / 180;

export function latLonToUtm(lat, lon, forceZone) {
  const zone = forceZone || Math.floor((lon + 180) / 6) + 1;
  const lon0 = ((zone - 1) * 6 - 180 + 3) * D2R;
  const phi = lat * D2R, lam = lon * D2R;
  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = Math.cos(phi) * (lam - lon0);
  const M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
    - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi)
    + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi)
    - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
  const x = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000;
  let y = k0 * (M + N * Math.tan(phi) * (A ** 2 / 2 + (5 - T + 9 * C + 4 * C ** 2) * A ** 4 / 24
    + (61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6 / 720));
  if (lat < 0) y += 10000000;
  return { zone, x, y };
}

export function utmToLatLon(zone, x, y, south = false) {
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const xx = x - 500000, yy = south ? y - 10000000 : y;
  const M = yy / k0;
  const mu = M / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256));
  const phi1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu)
    + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const N1 = a / Math.sqrt(1 - e2 * Math.sin(phi1) ** 2);
  const T1 = Math.tan(phi1) ** 2, C1 = ep2 * Math.cos(phi1) ** 2;
  const R1 = a * (1 - e2) / (1 - e2 * Math.sin(phi1) ** 2) ** 1.5;
  const D = xx / (N1 * k0);
  const lat = phi1 - (N1 * Math.tan(phi1) / R1) * (D ** 2 / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4 / 24
    + (61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6 / 720);
  const lon0 = ((zone - 1) * 6 - 180 + 3) * D2R;
  const lon = lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5 / 120) / Math.cos(phi1);
  return { lat: lat / D2R, lon: lon / D2R };
}

/** Acepta: "38.9165, -6.3437" · "38°54'59.4\"N 6°20'37.3\"W" · "29 731234 4311234" / "H29 X:731234 Y:4311234" */
export function parseCoords(text) {
  if (!text) return null;
  let s = text.trim().replace(/,/g, (m, i) => m).toUpperCase();
  // Formato ENAIRE Drones: 383258.917658N 0060114.818668W (GGMMSS.ss / GGGMMSS.ss)
  const en = s.match(/(\d{2})(\d{2})(\d{2}(?:[.,]\d+)?)\s*([NS])[\s,;]*(\d{3})(\d{2})(\d{2}(?:[.,]\d+)?)\s*([EWO])/);
  if (en) {
    let lat = +en[1] + +en[2] / 60 + parseFloat(en[3].replace(',', '.')) / 3600;
    let lon = +en[5] + +en[6] / 60 + parseFloat(en[7].replace(',', '.')) / 3600;
    if (en[4] === 'S') lat = -lat;
    if (en[8] !== 'E') lon = -lon;
    return valid({ lat, lon });
  }
  // UTM: huso + X + Y
  const utm = s.match(/^(?:H(?:USO)?\s*)?(29|30|31)\s*[NT]?\s*[,;\s]\s*(?:X\s*[:=]?\s*)?(\d{5,7}(?:[.,]\d+)?)\s*[,;\s]\s*(?:Y\s*[:=]?\s*)?(\d{6,8}(?:[.,]\d+)?)$/);
  if (utm) {
    const r = utmToLatLon(+utm[1], parseFloat(utm[2].replace(',', '.')), parseFloat(utm[3].replace(',', '.')));
    return valid(r);
  }
  // GMS
  const dms = [...s.matchAll(/(\d{1,3})\s*[°º]\s*(\d{1,2})\s*['´’]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:["”]|'')?\s*([NSEWO])?/g)];
  if (dms.length === 2) {
    const v = dms.map((m) => {
      let d = +m[1] + +m[2] / 60 + parseFloat(m[3].replace(',', '.')) / 3600;
      if (m[4] === 'S' || m[4] === 'W' || m[4] === 'O') d = -d;
      return { d, h: m[4] };
    });
    let lat = v[0].d, lon = v[1].d;
    if (v[0].h === 'E' || v[0].h === 'W' || v[0].h === 'O') [lat, lon] = [lon, lat];
    // En España, si no se indica hemisferio para la longitud se asume W
    if (!v[1].h && !v[0].h && lon > 0 && lon < 10) lon = -lon;
    return valid({ lat, lon });
  }
  // Decimal
  const dec = s.replace(/(\d),(\d)/g, '$1.$2').match(/(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EWO])?/);
  if (dec) {
    let lat = parseFloat(dec[1]), lon = parseFloat(dec[3]);
    if (dec[2] === 'S') lat = -Math.abs(lat);
    if (dec[4] === 'W' || dec[4] === 'O') lon = -Math.abs(lon);
    return valid({ lat, lon });
  }
  return null;
}
function valid(r) {
  if (!r || !isFinite(r.lat) || !isFinite(r.lon) || Math.abs(r.lat) > 90 || Math.abs(r.lon) > 180) return null;
  return { lat: r.lat, lon: r.lon };
}

/** Coordenadas en el formato que muestra ENAIRE Drones: 383258.917658N 0060114.818668W */
export function formatEnaire(lat, lon) {
  const part = (v, degDigits) => {
    const a = Math.abs(v);
    let d = Math.floor(a), m = Math.floor((a - d) * 60);
    let sec = Math.round(((a - d) * 60 - m) * 60 * 1e6) / 1e6;
    if (sec >= 60) { sec -= 60; m += 1; }
    if (m >= 60) { m -= 60; d += 1; }
    const [si, sf] = sec.toFixed(6).split('.');
    return String(d).padStart(degDigits, '0') + String(m).padStart(2, '0') + si.padStart(2, '0') + '.' + sf;
  };
  return `${part(lat, 2)}${lat >= 0 ? 'N' : 'S'} ${part(lon, 3)}${lon >= 0 ? 'E' : 'W'}`;
}

export function formatCoords(lat, lon) {
  return formatEnaire(lat, lon);
}

// ---- Web Mercator -------------------------------------------------------
const R = 6378137;
export const toMerc = (lat, lon) => ({
  x: R * lon * D2R,
  y: R * Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2)),
});
export const fromMerc = (x, y) => ({
  lat: (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) / D2R,
  lon: x / R / D2R,
});
