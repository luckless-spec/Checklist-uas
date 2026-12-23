// Densidad de población con la malla oficial JRC-GEOSTAT 2018 (Eurostat/GISCO, 1 km², EPSG:3035).
// data/pop2018.bin: recorte de Extremadura y alrededores (Uint16 LE, fila 0 = norte, 0 = sin población).
const GRID = { x0: 2745000, y1: 2147000, cols: 377, rows: 412, cell: 1000 };
let gridPromise = null;
function loadGrid() {
  gridPromise ||= fetch('data/pop2018.bin').then((r) => {
    if (!r.ok) throw new Error('No se pudo cargar la malla de población');
    return r.arrayBuffer();
  }).then((b) => new Uint16Array(b));
  return gridPromise;
}

// ---- ETRS89 / LAEA Europe (EPSG:3035), fórmulas elipsoidales (EPSG Guidance Note 7-2) ----
const A = 6378137, F = 1 / 298.257222101, E2 = F * (2 - F), E = Math.sqrt(E2);
const PHI0 = (52 * Math.PI) / 180, LAM0 = (10 * Math.PI) / 180, FE = 4321000, FN = 3210000;
const q = (s) => (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * E)) * Math.log((1 - E * s) / (1 + E * s)));
const QP = q(1), Q0 = q(Math.sin(PHI0));
const B0 = Math.asin(Q0 / QP), RQ = A * Math.sqrt(QP / 2);
const D = (A * Math.cos(PHI0)) / (Math.sqrt(1 - E2 * Math.sin(PHI0) ** 2) * RQ * Math.cos(B0));
export function toLaea(lat, lon) {
  const phi = (lat * Math.PI) / 180, lam = (lon * Math.PI) / 180;
  const b = Math.asin(q(Math.sin(phi)) / QP);
  const BB = RQ * Math.sqrt(2 / (1 + Math.sin(B0) * Math.sin(b) + Math.cos(B0) * Math.cos(b) * Math.cos(lam - LAM0)));
  return {
    x: FE + BB * D * Math.cos(b) * Math.sin(lam - LAM0),
    y: FN + (BB / D) * (Math.cos(B0) * Math.sin(b) - Math.sin(B0) * Math.cos(b) * Math.cos(lam - LAM0)),
  };
}
export function fromLaea(x, y) {
  const dx = x - FE, dy = y - FN;
  const rho = Math.sqrt((dx / D) ** 2 + (D * dy) ** 2);
  if (rho < 1e-9) return { lat: (PHI0 * 180) / Math.PI, lon: (LAM0 * 180) / Math.PI };
  const C = 2 * Math.asin(rho / (2 * RQ));
  const b = Math.asin(Math.cos(C) * Math.sin(B0) + (D * dy * Math.sin(C) * Math.cos(B0)) / rho);
  const lam = LAM0 + Math.atan2(dx * Math.sin(C), D * rho * Math.cos(B0) * Math.cos(C) - D * D * dy * Math.sin(B0) * Math.sin(C));
  const e4 = E2 * E2, e6 = e4 * E2;
  const phi = b + (E2 / 3 + (31 * e4) / 180 + (517 * e6) / 5040) * Math.sin(2 * b)
    + ((23 * e4) / 360 + (251 * e6) / 3780) * Math.sin(4 * b) + ((761 * e6) / 45360) * Math.sin(6 * b);
  return { lat: (phi * 180) / Math.PI, lon: (lam * 180) / Math.PI };
}

/**
 * Calcula, con la malla JRC-GEOSTAT 2018, la densidad máxima en la zona de vuelo (geografía de vuelo +
 * volumen de contingencia + margen por riesgo en tierra, radio r3) y la densidad media en el área
 * adyacente (corona entre r3 y r4), además de las personas en el primer kilómetro y las celdas >250 hab/km².
 */
export async function analyzePopulation(lat, lon, r3, r4) {
  const grid = await loadGrid();
  const c = toLaea(lat, lon);
  const kLat = 110574, kLon = 111320 * Math.cos((lat * Math.PI) / 180);
  const span = Math.ceil((r4 * 1.1) / 1000) + 1;
  const ci = Math.floor((c.x - GRID.x0) / 1000), ri = Math.floor((GRID.y1 - c.y) / 1000);
  if (ci - span < 0 || ri - span < 0 || ci + span >= GRID.cols || ri + span >= GRID.rows) {
    throw new Error('La zona queda fuera de la malla incluida en la app (Extremadura y alrededores)');
  }
  const N = 20; // submuestreo 20×20 por celda para la fracción de superficie
  const cells = [];
  let maxFz = 0, maxFzCell = null, adjPop = 0, adjArea = 0, firstKm = 0, maxAdj = 0, over250 = 0;
  for (let r = ri - span; r <= ri + span; r++) {
    for (let col = ci - span; col <= ci + span; col++) {
      const pop = grid[r * GRID.cols + col];
      const x0 = GRID.x0 + col * 1000, yTop = GRID.y1 - r * 1000;
      let nFz = 0, nAdj = 0, nFirst = 0;
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
          const g = fromLaea(x0 + (i + 0.5) * (1000 / N), yTop - (j + 0.5) * (1000 / N));
          const d = Math.hypot((g.lat - lat) * kLat, (g.lon - lon) * kLon);
          if (d <= r3) nFz++;
          else if (d <= r4) { nAdj++; if (d <= r3 + 1000) nFirst++; }
        }
      }
      const fFz = nFz / (N * N), fAdj = nAdj / (N * N), fFirst = nFirst / (N * N);
      if (!fFz && !fAdj) continue;
      const corners = [[x0, yTop], [x0 + 1000, yTop], [x0 + 1000, yTop - 1000], [x0, yTop - 1000]].map(([x, y]) => fromLaea(x, y));
      cells.push({ id: `CRS3035RES1000mN${yTop - 1000}E${x0}`, pop, fFz, fAdj, corners });
      if (fFz && pop >= maxFz) { maxFz = pop; maxFzCell = cells[cells.length - 1].id; }
      if (fAdj) {
        adjPop += pop * fAdj; adjArea += fAdj; firstKm += pop * fFirst;
        if (pop > maxAdj) maxAdj = pop;
        if (pop > 250) over250++;
      }
    }
  }
  return {
    maxFz, maxFzCell, meanAdj: adjArea ? adjPop / adjArea : 0, adjAreaKm2: adjArea, firstKm, maxAdj, over250, cells,
    r3, r4, lat, lon, at: new Date().toISOString(),
  };
}
