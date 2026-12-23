// Definición de los 5 formatos (Edición 4). Las coordenadas son en puntos PDF medidos
// desde la esquina superior izquierda de cada página (top), y se convierten al exportar.
// Las posiciones salen de los campos de formulario de las plantillas (positions.js).
import { POS } from './positions.js';

const SNA = ['Sí', 'No', 'N/A'];
const CIN = ['Correcto', 'Incorrecto', 'N/A'];

export const MATERIAL = ['Emisora banda aérea', 'Emisora terrestre', 'Pad de despegue/aterrizaje', 'Teléfono móvil', 'Tablet',
  'Ordenador', 'Material de balizado', 'Cartelería informativa', 'Otros (especificar)'];
const MATERIAL_PDF = {
  'Emisora banda aérea': 'Medio_emisora_banda_aerea', 'Emisora terrestre': 'Medio_emisora_terrestre',
  'Pad de despegue/aterrizaje': 'Medio_pad_despegue_aterrizaje', 'Teléfono móvil': 'Medio_telefono_movil',
  'Tablet': 'Medio_tablet', 'Ordenador': 'Medio_ordenador', 'Material de balizado': 'Medio_material_balizado',
  'Cartelería informativa': 'Medio_carteleria_informativa', 'Otros (especificar)': 'Medio_otros',
};

// Orden de la cuadrícula del PDF (fila 1 y fila 2)
export const CONOPS = ['A1/A3', 'STS-01', 'STS-NE-01', 'SORA LCI', 'A2', 'STS-02', 'STS-NE-02', 'SORA Furtivismo'];
const CONOPS_PDF = { 'A1/A3': 'A1-A3', 'A2': 'A2', 'STS-01': 'STS-01', 'STS-02': 'STS-02', 'STS-NE-01': 'STS-NE-01',
  'STS-NE-02': 'STS-NE-02', 'SORA LCI': 'SORA-LCI', 'SORA Furtivismo': 'SORA-FURTIVISMO' };
export const ESPECIFICA = ['STS-01', 'STS-02', 'STS-NE-01', 'STS-NE-02', 'SORA LCI', 'SORA Furtivismo'];
export const SORA = ['SORA LCI', 'SORA Furtivismo'];

// Casillas de AERONAVE de los formatos 03 y 04, en el orden del formulario (filas de arriba abajo).
// Los números de serie NO están en el código ni en las plantillas (el repositorio es público): cada casilla
// se identifica por su posición y su número de serie y su número de dron se guardan solo en el teléfono
// (flota.js), cargados con el paquete privado de documentación o escritos en Ajustes › Flota.
const casillas = (pre, n, pad) => Array.from({ length: n }, (_, i) => `${pre}_${pad ? String(i + 1).padStart(2, '0') : i + 1}`);
export const MATRICE = casillas('M350', 2);
export const MAVIC = casillas('M3T', 25, true); // M3T_25: fila añadida para el dron 7 (no estaba en el formato)
export const M4TD = casillas('M4TD', 2);
export const UAS_MODELO = { M350: 'Matrice 350 RTK', M3T: 'Mavic 3 Thermal', M4TD: 'Matrice 4TD' };
export const UAS_SLOTS = [...MATRICE, ...MAVIC, ...M4TD].map((id, i) => ({ id, n: i + 1, modelo: UAS_MODELO[id.split('_')[0]] }));
// Con paracaídas y FTS Dronavia Kronos (Mavic 3 y Matrice 350)
export const CON_PARACAIDAS = ['M350_1', 'M350_2', 'M3T_21', 'M3T_23', 'M3T_24'];
// Fondo naranja y número en negrita en el formato: UAS habilitado para BVLOS en SORA (paracaídas y FTS, o Matrice 4TD con FTS de clase C6)
export const CON_FTS = [...CON_PARACAIDAS, ...M4TD];

// Valores de referencia SORA LCI / Furtivismo (0.7): drones C5 y drones C6 (Matrice 4TD, modo N)
export const MS_REFS = {
  C5: { dist: 1000, hfg: 120, scv: 105, hcv: 145, sgrb: 200, ady: 5000, vel: 23 },
  C6: { dist: 2000, hfg: 120, scv: 105, hcv: 145, sgrb: 200, ady: 5000, vel: 15 },
};
export const MS_REF = MS_REFS.C5;
/**
 * Referencias marcadas en 0.7 (se pueden marcar las dos si vuelan drones C5 y el Matrice 4TD).
 * Admite lo guardado por versiones anteriores: true (= C5) o 'C5'/'C6'.
 */
export function msRefsOf(m) {
  const r = m?.ref;
  const arr = r === true ? ['C5'] : Array.isArray(r) ? r : r ? [r] : [];
  return ['C5', 'C6'].filter((k) => arr.includes(k));
}
/** Valores que usa la app (plano 0.8 y población 0.9) con varias referencias: la envolvente (el mayor de cada valor). */
export function msEnvelope(refs) {
  const out = {};
  for (const k of Object.keys(MS_REFS.C5)) out[k] = Math.max(...refs.map((r) => MS_REFS[r][k]));
  return out;
}

/** ¿Hay que rellenar este apartado en esta operación? (STS: solo categoría específica; FTS: solo vuelos con paracaídas y FTS) */
export function applies(f, op) {
  if (f.tag === 'STS') return !op.common.conops || ESPECIFICA.includes(op.common.conops);
  if (f.tag === 'FTS') return op.common.fts !== 'No';
  return true;
}
/**
 * Bloques del FTS que dependen del modelo (formato 03, 13.1–13.2 paracaídas y 13.3–13.4 Matrice 4TD):
 * si ninguna aeronave marcada es de ese modelo, la fila se imprime como N/A sin preguntar.
 */
export function autoNA(f, op) {
  if (!f.model || !applies(f, op)) return false;
  const sel = Array.isArray(op.common.aeronave) ? op.common.aeronave : [];
  if (!sel.length) return false;
  return !sel.some((s) => (f.model === '4td' ? M4TD : CON_PARACAIDAS).includes(s));
}

// ---- ayudantes ---------------------------------------------------------
const named = (form, name) => {
  const w = POS[form].named[name];
  if (!w) throw new Error(`Sin campo ${name} en ${form}`);
  return w;
};
const rectOf = (form, name) => { const w = named(form, name)[0]; return [w.x, w.top, w.w, w.h]; };
const ptOf = (form, name, on) => { const w = named(form, name).find((x) => !on || x.on === on); return [w.x, w.top]; };
const pageOf = (form, name) => named(form, name)[0].p;

function cursor(form) {
  let i = 0;
  return () => {
    const r = POS[form].rows[i++];
    if (!r) throw new Error(`Faltan filas en ${form}`);
    return { page: r.p, d: 8.1, pos: r.xs.map((x) => [x, r.top]) };
  };
}
const byName = (form, name) => {
  const ws = named(form, name).slice().sort((a, b) => a.x - b.x);
  return { page: ws[0].p, d: 8.1, pos: ws.map((w) => [w.x, w.top]) };
};

const H = (code, label, cols, extra = {}) => ({ type: 'header', code, label, cols, ...extra });
const SUB = (code, label, cols, extra = {}) => ({ type: 'subheader', code, label, cols, ...extra });
const NOTE = (label, extra = {}) => ({ type: 'note', label, ...extra });
const RAD = (pos, code, label, options = SNA, extra = {}) => ({ type: 'radio', id: code, code, label, options, ...pos, ...extra });
const T = (id, label, page, rect, extra = {}) => ({ type: 'text', id, label, page, rect, ...extra });
const TN = (form, id, label, name, extra = {}) => T(id, label, pageOf(form, name), rectOf(form, name), extra);
const SIG = (id, label, page, rect, extra = {}) => ({ type: 'signature', id, label, page, rect, ...extra });
const IMG = (id, label, page, rect, extra = {}) => ({ type: 'image', id, label, page, rect, ...extra });

/** Casillas de verificación (varias a la vez), con «Otros (especificar)» opcional. */
function checkset(form, id, label, options, names, extra = {}) {
  const pdfChecks = {};
  options.forEach((o, i) => { if (names[i]) pdfChecks[o] = ptOf(form, names[i]); });
  return { type: 'text', id, label, page: pageOf(form, names.find(Boolean)), rect: null, checklist: options, pdfChecks, ...extra };
}

function headerFields(form) {
  const cn = named(form, 'Conops');
  const pos = CONOPS.map((o) => { const w = cn.find((x) => x.on === CONOPS_PDF[o]); return [w.x, w.top]; });
  return [
    { type: 'radio', id: 'conops', bind: 'conops', label: 'CONOPS', options: CONOPS, layout: 'grid4', page: 0, d: 8.1, pos },
    { type: 'date', id: 'fecha', bind: 'fecha', label: 'Fecha', page: 0, rect: rectOf(form, 'Campo de fecha 1'), fontSize: 6.5 },
    { type: 'radio', id: 'tipoOp', bind: 'tipoOp', label: 'Tipo de operación', options: ['EASA', 'NO EASA'], layout: 'inline', page: 0, d: 8.1,
      pos: [ptOf(form, 'Easa', '1'), ptOf(form, 'Easa', '2')] },
    { type: 'radio', id: 'fts', bind: 'fts', label: 'Vuelo con FTS (con o sin paracaídas)', options: ['Sí', 'No'], layout: 'inline', page: 0, d: 8.1,
      pos: [ptOf(form, 'FTS_paracaidas', 'Si'), ptOf(form, 'FTS_paracaidas', 'No')], badge: 'FTS',
      hint: 'Si marca «No», los apartados FTS se dejan en blanco.' },
    { type: 'text', id: 'activacion', bind: 'activacion', label: 'Nº de activación (si procede)', page: 0, rect: rectOf(form, 'N_activacion'),
      quick: ['No procede'] },
    { type: 'legend' },
  ];
}
function aeronaveField(form) {
  const opts = [...MATRICE, ...MAVIC, ...M4TD];
  return checkset(form, 'aeronave', 'AERONAVE', opts, opts, {
    bind: 'aeronave', layout: 'serials', fts: CON_FTS, uasText: POS[form].uasText,
    groups: [{ label: 'MATRICE 350 RTK', from: 0, to: 2 }, { label: 'MAVIC 3 THERMAL', from: 2, to: 2 + MAVIC.length }, { label: 'MATRICE 4TD', from: 2 + MAVIC.length, to: 4 + MAVIC.length }],
  });
}
function materialField(form, id, label, extra = {}) {
  return checkset(form, id, label, MATERIAL, MATERIAL.map((m) => MATERIAL_PDF[m]), {
    otherLabel: 'Otros (especificar)', otherRect: rectOf(form, 'Medio_otros_especificar'), ...extra,
  });
}
const firmaNombre = (form, page, sigRect) => [
  H('', 'FIRMA'),
  SIG('firma', 'Firma del piloto', page, sigRect),
  TN(form, 'nombre', 'Nombre', 'Cuadro de texto 3', { autofill: 'agent' }),
];

// ---- 01 PLANIFICACIÓN OPERACIONAL --------------------------------------
const r01 = (code, label, extra) => RAD(byName('01', code.replace(/\./g, '_')), code, label, SNA, extra);
const EA = ['Espacio aéreo no controlado', 'CTR', 'ATZ', 'FIZ', 'TSA', 'Otro (especificar)'];
const eaField = (id, label, pre) => checkset('01', id, label, EA,
  ['no_controlado', 'CTR', 'ATZ', 'FIZ', 'TSA', 'otro'].map((s) => `${pre}_${s}`),
  { otherLabel: 'Otro (especificar)', otherRect: rectOf('01', `${pre}_otro_especificar`), tag: 'STS', hint: 'Marque uno o varios' });

export const BVLOS_OPT = 'BVLOS (solo categoría específica; en SORA, con paracaídas y FTS o con el Matrice 4TD)';
const f01 = {
  id: 'f01', file: '01.pdf', short: 'Planificación operacional',
  title: 'LISTA VERIFICACIÓN PLANIFICACIÓN OPERACIONAL',
  subtitle: 'EVALUACIÓN DE LAS CONDICIONES LOCALES',
  fields: [
    ...headerFields('01'),
    TN('01', 'titulo', 'Título y/o código', 'Cuadro de texto 1', { hint: 'AAMMDD - Nombre y apellidos del piloto', autoTitle: true }),
    H('0.1', 'INFORMACIÓN SOBRE LAS OPERACIONES'),
    TN('01', 'descripcion', 'Descripción y objetivos', 'Cuadro de texto 2', { multiline: true }),
    TN('01', 'fechas', 'Fechas y horas previstas', 'Cuadro de texto 3', { hint: 'Periodo, o fecha/s con hora o intervalo' }),
    TN('01', 'personal', 'Personal necesario', 'Cuadro de texto 4', { choices: ['Piloto', 'Piloto + observador', 'Piloto + observadores'] }),
    { type: 'radio', id: 'tipoVuelo', label: 'Tipo de vuelo', options: ['VLOS', BVLOS_OPT], layout: 'inline',
      page: 0, d: 8.1, pos: [ptOf('01', 'VLOS_BVLOS', 'VLOS'), ptOf('01', 'VLOS_BVLOS', 'BVLOS')] },
    { type: 'multi', id: 'uas', label: 'UAS previsto', options: ['Mavic 3 Thermal', 'Matrice 350', 'Matrice 4TD'], page: 0, d: 8.1,
      pos: [ptOf('01', 'RadioGroup1a'), ptOf('01', 'RadioGroup1b'), ptOf('01', 'RadioGroup1c')] },
    materialField('01', 'medios', 'Medios materiales específicos requeridos', { hint: 'Marque los que se utilizarán' }),
    H('0.2', 'EVALUACIÓN DEL ESCENARIO DE OPERACIONES'),
    { type: 'radio', id: 'ambito', label: 'Ámbito del plan', options: ['Localización concreta', 'Zona extensa (área de vigilancia, varios términos municipales)'],
      layout: 'inline', page: 0, d: 8.1, pos: [ptOf('01', 'Ambito', 'Concreta'), ptOf('01', 'Ambito', 'Extensa')] },
    TN('01', 'direccion', 'Dirección / municipios', 'Cuadro de texto 5'),
    TN('01', 'coordenadas', 'Coordenadas aprox.', 'Cuadro de texto 7', { readonly: true,
      hint: 'Despegue o punto orientativo de la zona. Se rellena desde la herramienta de espacio aéreo (0.3).' }),
    H('0.3', 'ESPACIO AÉREO'),
    { type: 'airspace', id: 'airspace', label: '(Imagen ENAIRE Drones. En planes de zona extensa, la imagen debe abarcar todo el ámbito del plan)',
      page: 0, rect: [50.6, 610.6, 494.2, 154.2], satPage: 2, satRect: [50.6, 125.5, 494.2, 174] },
    H('0.4', 'ZONAS GEOGRÁFICAS DE UAS', SNA),
    NOTE('Marque «Sí» si planea volar en la zona geográfica de UAS. De lo contrario, marque «No». En planes de vuelo de zona extensa, si alguna zona geográfica UAS queda dentro de la zona evaluada marque «Sí» si planea volar en dicha zona, para lo cual deberá contar con los permisos, comunicaciones, autorizaciones, etc. que sean de aplicación. De lo contrario marque «No» y relacione la zona en el apartado 0.4.9. Esa zona queda excluida del vuelo.', { small: true }),
    r01('0.4.1', 'Espacio aéreo controlado y en zonas de información de vuelo (FIZ).', { bold: true, suggest: 'ctr' }),
    r01('0.4.1.1', 'Se cuenta con un estudio aeronáutico de seguridad específico coordinado con el ATSP.', { sub: true }),
    r01('0.4.2', 'Entorno de aeródromos o helipuertos, civiles o militares', { bold: true, suggest: 'aerodromo' }),
    r01('0.4.2.1', 'Se ha realizado una coordinación previa con el gestor de la infraestructura y proveedor ATS si lo hubiera.', { sub: true }),
    r01('0.4.3', 'Zonas prohibidas, restringidas y asociadas a la gestión flexible del espacio aéreo', { bold: true, suggest: 'restringida' }),
    r01('0.4.3.1', 'Se cumple con las condiciones y limitaciones o se cuenta con la autorización pertinente del gestor del área.', { sub: true }),
    r01('0.4.4', 'Zonas de seguridad militar, de la Defensa Nacional y de la seguridad del Estado.', { bold: true, suggest: 'militar' }),
    r01('0.4.4.1', 'Se cuenta con permiso previo y expreso del titular de la zona o del gestor responsable', { sub: true }),
    r01('0.4.5', 'Instalaciones que prestan servicios esenciales para la comunidad.', { bold: true, suggest: 'infra' }),
    r01('0.4.5.1', 'Se cuenta con el permiso previo y expreso del titular de la zona o del gestor responsable.', { sub: true }),
    r01('0.4.6', 'Entornos urbanos.', { bold: true, suggest: 'urbano' }),
    r01('0.4.6.1', 'Se cumplen con las distancias a edificios determinadas en la declaración operacional o autorización', { sub: true }),
    r01('0.4.6.2', 'Se ha realizado la comunicación al Ministerio del Interior al menos con 5 días de antelación a la operación (debe realizarla el Jefe de Servicio)', { sub: true }),
    r01('0.4.7', 'Zona Restringida al Vuelo Fotográfico (ZRVF)', { bold: true, suggest: 'zrvf' }),
    r01('0.4.7.1', 'Se cuenta con el permiso del CECAF para la toma de imágenes.', { sub: true }),
    r01('0.4.8', 'Zonas de protección medioambiental', { bold: true, suggest: 'medio' }),
    r01('0.4.8.1', 'Se dispone de coordinación/autorización del gestor del espacio', { sub: true }),
    r01('0.4.9', 'Zonas geográficas excluidas del vuelo por no disponer de permiso (planes de zona extensa)', { bold: true }),
    r01('0.4.9.1', 'Se relacionan en la tabla siguiente todas las zonas del ámbito del plan para las que no se dispone del permiso, autorización o coordinación exigidos.', { sub: true }),
    { type: 'list', id: 'excluidas', label: 'Zona geográfica de UAS excluida (denominación en ENAIRE Drones)', page: 1,
      rects: [1, 2, 3, 4, 5].map((n) => rectOf('01', `Excluida_${n}_zona`)), requiredIf: { id: '0.4.9', value: 'Sí' } },
    NOTE('Declaración del piloto. Las zonas relacionadas se muestran en este plan únicamente para acreditar que se han tenido en cuenta. QUEDAN EXCLUIDAS DE LA OPERACIÓN: no se despegará ni se volará en su interior mientras no se disponga de la autorización correspondiente.', { small: true }),
    H('0.5', 'ZONA DE VUELO'),
    { type: 'satmap', id: 'satmap', label: 'Mapa de la zona de operaciones (ortofoto PNOA con la zona de vuelo al 50 % de opacidad)' },
    SUB('0.6', 'Requisitos y limitaciones en la zona de vuelo', SNA),
    SUB('0.6.1', 'CONOPS y modelo semántico', SNA, { tag: 'STS' }),
    ...[
      ['0.6.1.1', 'Se aplica e identifica el modelo semántico en la zona de vuelo y este se ajusta al CONOPS autorizado'],
      ['0.6.1.2', 'Se define la geografía del vuelo junto con el perfil de vuelos en función del CONOPS (alcance máximo, altura máxima, VLOS/BVLOS...) y los obstáculos y orografía'],
      ['0.6.1.3', 'Se define el volumen de contingencia'],
      ['0.6.1.4', 'Se define el margen por riesgo en tierra'],
      ['0.6.1.5', 'Se planifica la ubicación de observadores y/o asistentes (SORA Furtivismo en BVLOS: observadores obligatorios, a 500 m como máximo del piloto; Matrice 4TD hasta 2 km: criterio STS-02)'],
      ['0.6.1.6', 'Se calcula el área adyacente (hoja Excel «Cálculo Área Adyacente» de AESA, MO 4.3.1.3)'],
      ['0.6.1.7', 'La densidad de población en la geografía de vuelo y el área adyacente se ajustan al ConOps'],
      ['0.6.1.8', 'Se representan en un plano el modelo semántico y el área adyacente, con la posición del piloto y punto de despegue («H») (apartados 0.7 y 0.8)'],
      ['0.6.1.9', 'Se calcula el riesgo en tierra con las fuentes de población del MO (JRC-GEOSTAT 2018 / Population Explorer) y se adjuntan las capturas (apartado 0.9)'],
      ['0.6.1.10', 'Se describe el tipo de espacio aéreo de la geografía de vuelo y del área adyacente y se comprueba que no hay ARC-d en el área adyacente (apartado 0.10)'],
      ['0.6.1.11', 'Se comprueba que no hay eventos ni reuniones de personas programados en el área adyacente en la fecha de la operación (MO 4.3.1.6)'],
      ['0.6.1.12', 'Se definen las zonas de despegue/aterrizaje y de aterrizaje de emergencia y, si el ConOps lo exige, la zona terrestre controlada y el control de accesos'],
    ].map(([c, l]) => r01(c, l, { sub: true, tag: 'STS' })),
    r01('0.6.1.13', 'Mavic 3/Matrice 350: paracaídas y FTS operativos, sin despliegues pendientes de revisión y con el POD dentro de su vida útil. Matrice 4TD: FTS de clase C6 y dongle 4G operativos, cobertura 4G y geocaging conforme a la geografía de vuelo (máx. 2.000 m)', { sub: true, tag: 'FTS' }),
    SUB('0.6.2', 'NOTAM (para todas las categorías)', SNA),
    r01('0.6.2.1', 'Se revisan los NOTAM activos y no existen limitaciones a la operación', { sub: true }),
    r01('0.6.2.2', 'Si la operación debe realizarse en TSA o está condicionada a la publicación previa de NOTAM, se solicita al COOP de ENAIRE su promulgación', { sub: true }),
    SUB('0.6.4', 'Otras limitaciones', SNA),
    r01('0.6.4.1', '', { sub: true, text: { id: '0.6.4.1_txt', label: 'Otras limitaciones (especificar)', rect: rectOf('01', 'Cuadro de texto 8'), multiline: true, requiredUnless: 'N/A' } }),
    H('0.7', 'MODELO SEMÁNTICO (MO 4.3.1.2)', null, { tag: 'STS' }),
    { type: 'semantic', id: 'ms', label: 'Modelo semántico', tag: 'STS', page: 3,
      refCheck: { C5: ptOf('01', 'MS_valores_referencia'), C6: ptOf('01', 'MS_valores_referencia_4TD') },
      rects: { dist: rectOf('01', 'MS_distancia_max'), hfg: rectOf('01', 'MS_HFG'), scv: rectOf('01', 'MS_SCV'), hcv: rectOf('01', 'MS_HCV'),
        sgrb: rectOf('01', 'MS_SGRB'), ady: rectOf('01', 'MS_area_adyacente'), vel: rectOf('01', 'MS_velocidad') } },
    H('0.8', 'PLANO DEL MODELO SEMÁNTICO', null, { tag: 'STS' }),
    IMG('plano', 'Plano del modelo semántico', 3, [50.6, 536.5, 494.2, 215.2], { tag: 'STS', generator: 'plan',
      hint: 'La «H» indica la localización del piloto y el punto de despegue/aterrizaje. Concéntricos y a escala: geografía de vuelo (verde), volumen de contingencia (amarillo), margen por riesgo en tierra (rojo) y área adyacente (línea negra), además de las zonas excluidas de 0.4.9 (trama). En planes de zona extensa, represente el modelo en cada punto de despegue previsto.' }),
    H('0.9', 'RIESGO EN TIERRA (MO 4.3.1.4)', null, { tag: 'STS' }),
    { type: 'popcalc', id: 'popcalc', tag: 'STS' },
    { type: 'radio', id: 'fuentePob', label: 'Fuente de los datos de población', options: ['JRC-GEOSTAT 2018 (Eurostat)', 'Population Explorer', 'Otra'],
      layout: 'inline', tag: 'STS', page: 4, d: 8.1,
      pos: ['JRC-GEOSTAT', 'Population Explorer', 'Otra'].map((o) => ptOf('01', 'Fuente_poblacion', o)),
      text: { id: 'fuentePob_otra', label: 'Otra fuente (especificar)', rect: rectOf('01', 'Fuente_poblacion_otra'), requiredIf: 'Otra' } },
    TN('01', 'densMax', 'Densidad de población máxima en la zona de vuelo (hab/km²)', 'Densidad_max_zona_vuelo', { tag: 'STS', numeric: true, align: 'center',
      hint: 'Geografía de vuelo, volumen de contingencia y margen por riesgo en tierra' }),
    IMG('capMax', 'Captura del cálculo — densidad máxima en la zona de vuelo', 4, [207.5, 114, 336.5, 99], { tag: 'STS', generator: 'pop' }),
    TN('01', 'densMed', 'Densidad de población media en el área adyacente y posibles aglomeraciones (hab/km²)', 'Densidad_media_area_adyacente', { tag: 'STS', numeric: true, align: 'center' }),
    IMG('capMed', 'Captura del cálculo — densidad media en el área adyacente', 4, [207.5, 227.5, 336.5, 99], { tag: 'STS', generator: 'pop' }),
    NOTE('Límites de los ConOps SORA LCI y Furtivismo: zona escasamente poblada: menos de 50 hab/km² en la zona de vuelo. Área adyacente: densidad media de 50 hab/km² como máximo (máx. 50 personas en el primer kilómetro) y ninguna zona de más de 250 hab/km² ni reuniones de personas (MO 4.3.1.3). En STS-01/STS-02, los límites del escenario estándar.', { small: true, tag: 'STS' }),
    { type: 'radio', id: 'riesgoTierra', label: 'Los valores obtenidos cumplen los límites', options: ['Sí', 'No (no se puede volar)'], layout: 'inline', tag: 'STS',
      page: 4, d: 8.1, pos: [ptOf('01', 'Riesgo_tierra_cumple', 'Si'), ptOf('01', 'Riesgo_tierra_cumple', 'No')], stop: 'No (no se puede volar)' },
    H('0.10', 'RIESGO EN AIRE (MO 4.3.1.5)', null, { tag: 'STS' }),
    eaField('eaGeo', 'Tipo de espacio aéreo en la geografía de vuelo', 'EA_geografia'),
    eaField('eaAdy', 'Tipo de espacio aéreo en el área adyacente', 'EA_adyacente'),
    { type: 'radio', id: 'arcd', label: 'Existe ARC-d en el área adyacente', options: ['No', 'Sí (no se puede volar)'], layout: 'inline', tag: 'STS',
      page: 4, d: 8.1, pos: [ptOf('01', 'ARC_d_area_adyacente', 'No'), ptOf('01', 'ARC_d_area_adyacente', 'Si')], stop: 'Sí (no se puede volar)',
      hint: 'ARC-d (clase de riesgo aéreo d): la de mayor riesgo de encuentro con aeronaves tripuladas, como el espacio aéreo con tráfico tripulado frecuente o el espacio aéreo controlado cerca de aeropuertos principales, helipuertos o entornos urbanos densos.' },
    checkset('01', 'mitig', 'Mitigaciones estratégicas del riesgo en aire', ['Coordinación COR INFOEX', 'EARO LER86A', 'NOTAM', 'Observadores', 'Otro (especificar)'],
      ['Mit_COR_INFOEX', 'Mit_EARO_LER86A', 'Mit_NOTAM', 'Mit_observadores', 'Mit_otro'],
      { otherLabel: 'Otro (especificar)', otherRect: rectOf('01', 'Mit_otro_especificar'), tag: 'STS',
        hint: 'Marque una o varias. Estas coordinaciones están recogidas en documentos independientes, que deben conocerse y aplicarse en el vuelo.' }),
    H('0.11', 'APROBACIÓN Y AUTORIZACIÓN DE LA OPERACIÓN', SNA),
    r01('0.11.1', 'Aprobación del responsable de planificación (Piloto a Distancia)', { sub: true, bold: true }),
    TN('01', 'nombre', 'Nombre y apellidos', 'Aprobacion_piloto_nombre', { autofill: 'agent' }),
    SIG('firma', 'Firma', 4, [446, 645.5, 98.5, 31]),
    r01('0.11.2', 'Se dispone de la autorización expresa del Responsable de la Operadora (Jefe de Servicio)', { sub: true, bold: true, tag: 'STS',
      hint: 'Obligatoria en operaciones NO EASA en categoría específica (MO, apartado 4.1). Puede concederse por correo electrónico.' }),
  ],
};

// ---- 02 PREVUELO OPERACIONAL -------------------------------------------
const c02 = cursor('02');
const r2 = (code, label, extra) => RAD(c02(), code, label, SNA, extra);
const crew02 = (code, n, sigTop, optional) => ({
  type: 'crew', id: code, code, page: 2, optional,
  name: rectOf('02', n ? `Cuadro de texto 1_${n}` : 'Cuadro de texto 1'),
  check: ptOf('02', n ? `Casilla 1_${n}` : 'Casilla 1'),
  sig: [393, sigTop, 151, 29.5],
});
const f02 = {
  id: 'f02', file: '02.pdf', short: 'Prevuelo operacional',
  title: 'LISTA VERIFICACIÓN PREVUELO OPERACIONAL',
  fields: [
    ...headerFields('02'),
    H('1', 'LUGAR DE LA OPERACIÓN'),
    SUB('1.1', 'Evaluación del área de operación y el área circundante:'),
    SUB('1.1.1', 'Terreno, obstáculos y obstrucciones', SNA),
    r2('1.1.1.1', 'Los UAS se mantendrán en VLOS/BVLOS según perfil de vuelo. Nota: operaciones BVLOS solo en categoría específica (en los ConOps SORA, solo con UAS equipados con paracaídas y FTS o con el Matrice 4TD con FTS de clase C6)'),
    r2('1.1.1.2', 'Los observadores están correctamente posicionados (SORA Furtivismo en BVLOS: a 500 m como máximo del piloto; Matrice 4TD hasta 2 km: a 1 km como máximo del piloto y del dron, criterio STS-02)'),
    r2('1.1.1.3', 'Se ha realizado una evaluación del cumplimiento entre la visibilidad y el alcance planificado.'),
    SUB('1.1.7', 'Si la operación se lleva a cabo próxima a aeropuertos, aeródromos y helipuertos', SNA),
    r2('1.1.7.1', 'Se han aplicado los condicionantes acordados con el gestor de la infraestructura (p.ej: notificación a usuarios, llamada al gestor…)'),
    SUB('1.1.8', 'Otros', SNA),
    r2('1.1.8.1', 'Analizar por parte del operador en función del CONOPS de la operación (revisar CONOPS correspondiente a la operación).'),
    r2('1.1.8.2', 'Evaluación del entorno y del espacio aéreo adyacente'),
    r2('1.1.8.3', 'Se cumplen las condiciones para el vuelo en zona terrestre controlada', { tag: 'STS' }),
    r2('1.1.8.4', 'Se comprueba in situ que el margen por riesgo en tierra y el área adyacente mantienen las condiciones de la planificación (zona escasamente poblada y sin reuniones de personas)', { tag: 'STS' }),
    r2('1.1.8.5', 'El punto de despegue y la zona de vuelo quedan fuera de las zonas excluidas en la planificación operacional (apartado 0.4.9)'),
    SUB('1.2.2', 'NOTAM', SNA),
    r2('1.2.2.1', 'Se revisan los NOTAMs activos y no existen limitaciones a la operación'),
    r2('1.2.2.2', 'Si la operación debe realizarse en TSA o está condicionada a la publicación previa de NOTAM, se confirma que la correcta publicación del NOTAM informado de la TSA o actividad con UAS'),
    SUB('1.2.3', 'Si la operación se lleva a cabo en espacio aéreo controlado o FIZ.', SNA),
    r2('1.2.3.1', 'Se cumplen con los procedimientos acordados con el ATSP'),
    H('2', 'CONDICIONES AMBIENTALES Y METEOROLÓGICAS'),
    SUB('2.1', 'Se han comprobado las condiciones ambientales y meteorológicas', SNA),
    r2('2.1.1', 'Las condiciones meteorológicas no exceden los máximos previstos por el operador y/o por el fabricante del UAS para llevar a cabo la operación'),
    r2('2.1.2', 'Índice Kp menor de 5 y número de satélites GNSS y calidad de la señal adecuados (MO 4.3.2.5)'),
    r2('2.1.3', 'La temperatura está dentro de los límites de uso del paracaídas y el FTS (Mavic 3: de −5 °C a 40 °C; Matrice 350, FTS: de −15 °C a 40 °C; Matrice 4TD: de −20 °C a 50 °C, límites de la aeronave)', { tag: 'FTS' }),
    H('3', 'PERSONAL'),
    SUB('3.1', 'Se dispone del número mínimo de miembros de la tripulación necesarios para realizar la operación', SNA),
    r2('3.1.1', 'El personal conoce sus funciones y responsabilidades dentro de la operación prevista'),
    r2('3.1.2', 'La tripulación tiene las titulaciones y la formación que exige el ConOps (STS teórico-práctico y radiofonista; en SORA LCI y Furtivismo, piloto de la Unidad de Drones con la formación interna del ConOps; en BVLOS, formación en paracaídas y FTS o, con el Matrice 4TD, en su FTS de clase C6)', { tag: 'STS' }),
    H('4', 'PROCEDIMIENTOS DE COMUNICACIÓN', SNA),
    r2('4.1', 'Se dispone de los procedimientos y equipos requeridos para la comunicación entre el personal a cargo de las tareas esenciales para la operación del UAS y funcionan correctamente'),
    r2('4.2', 'Se dispone de los procedimientos y equipos requeridos para la comunicación con terceras partes cuando sea necesario y funcionan correctamente'),
    H('5', 'REQUISITOS ADICIONALES', SNA),
    r2('5.1', 'Se cumplen los requisitos específicos relacionados con la seguridad, la privacidad, los datos de carácter personal'),
    r2('5.2', 'Se cumplen los requisitos específicos relacionados con la protección del medio ambiente'),
    r2('5.3', 'Se cumplen los requisitos específicos relacionados con el uso del espectro radioeléctrico'),
    r2('5.4', 'Si se realizan operaciones transfronterizas se cumplen los requisitos locales específicos'),
    H('6', 'ATENUACIONES AL RIESGO', null, { tag: 'STS' }),
    SUB('6.1', 'Atenuaciones del riesgo en tierra (GRC)', SNA, { tag: 'STS' }),
    r2('6.1.1', 'Las atenuaciones del GRC previstas en el ConOps están implementadas', { tag: 'STS' }),
    r2('6.1.2', 'Se ha realizado la prueba del FTS en tierra (dummy ground exercise) con resultado correcto (MO 4.3.2.11; lista prevuelo UAS, apartado 13.2, o 13.4 con el Matrice 4TD)', { tag: 'FTS', bold: true }),
    r2('6.1.3', 'Tras la prueba, el paracaídas y el FTS quedan conectados, encendidos y armados para el despegue (Matrice 4TD: FTS y dongle encendidos y con señal 4G)', { tag: 'FTS' }),
    r2('6.1.4', 'Zona terrestre controlada establecida y accesos vigilados, cuando lo exija el ConOps', { tag: 'STS' }),
    SUB('6.2', 'Atenuaciones del riesgo en el aire (ARC)', SNA, { tag: 'STS' }),
    r2('6.2.1', 'Las atenuaciones del ARC previstas en el ConOps están implementadas', { tag: 'STS' }),
    r2('6.2.2', 'Geocaging configurado en DJI Pilot 2: altura máxima 120 m AGL y distancia máxima de la geografía de vuelo (Matrice 4TD en los ConOps SORA: hasta 2.000 m, con su volumen de contingencia)', { tag: 'STS' }),
    r2('6.2.3', 'SORA LCI: coordinación con el Director de Extinción / COR INFOEX y confirmada la ausencia de medios aéreos tripulados', { tag: 'STS' }),
    r2('6.2.4', 'SORA Furtivismo en BVLOS: observadores del espacio aéreo posicionados (a 500 m como máximo del piloto; Matrice 4TD hasta 2 km: a 1 km como máximo del piloto y del dron, criterio STS-02) y con comunicación por emisora', { tag: 'STS' }),
    r2('6.2.5', 'Vigilancia DJI AirSense (ADS-B) activa y, donde aplique, escucha de la frecuencia de banda aérea', { tag: 'STS' }),
    H('7.', 'EL UAS ESTÁ EN CONDICIONES ADECUADAS PARA OPERAR', SNA),
    r2('7.1', 'Se han realizado las comprobaciones necesarias (checklist de la aeronave) y es apta para el vuelo'),
    H('8', 'APTITUD PARA OPERAR'),
    NOTE('8.1 La tripulación a distancia se encuentra en condiciones adecuadas para la operación y conocen las tareas a su puesto.'),
    crew02('8.1.1', 0, 585.1, false),
    crew02('8.1.2', 2, 616.9, true),
    crew02('8.1.3', 3, 648.7, true),
    H('', 'APROBACIÓN DEL PILOTO A DISTANCIA'),
    TN('02', 'piloto', 'Nombre y apellidos', 'Cuadro de texto 1_4', { autofill: 'agent' }),
    SIG('firmaPiloto', 'Firma', 2, [393, 714.2, 151, 29.2]),
  ],
};

// ---- 03 PREVUELO UAS ----------------------------------------------------
const c03 = cursor('03');
const r3 = (code, label, extra) => RAD(c03(), code, label, CIN, extra);
const f03 = {
  id: 'f03', file: '03.pdf', short: 'Prevuelo UAS',
  title: 'LISTA DE VERIFICACIÓN PREVUELO UAS',
  fields: [
    ...headerFields('03'),
    aeronaveField('03'),
    H('1.', 'Material auxiliar necesario durante la operación'),
    NOTE('1.1 Listado de material necesario para la operación (generador eléctrico, herramientas, emisora de radio, etc.)'),
    materialField('03', 'material', 'Material auxiliar', { copyFrom: { form: 'f01', id: 'medios', label: 'planificación' } }),
    H('2.', 'Estructura', CIN),
    r3('2.1', 'Sin impactos ni muescas'), r3('2.2', 'Centro de gravedad'), r3('2.3', 'Integridad estructural'),
    r3('2.4', 'Cableado/conexiones'), r3('2.5', 'Verificación de luces'),
    H('3.', 'Sensores (GNSS, magnetómetro, etc.)', CIN),
    r3('3.1', 'Calibración'), r3('3.2', 'Validación de salida de datos'),
    H('4.', 'Motores', CIN),
    r3('4.1', 'Giran libremente'), r3('4.2', 'Sentido de giro correcto'), r3('4.3', 'Sin impactos ni muescas'),
    H('5.', 'Hélices', CIN),
    r3('5.1', 'Colocación correcta'), r3('5.2', 'Sujeción firme'), r3('5.3', 'Sin impactos ni muescas'),
    H('6.', 'Unidad de control (mando)', CIN),
    r3('6.1', 'Batería con carga adecuada'), r3('6.2', 'Movimiento fluido de los mandos'),
    H('7.', 'Partes móviles (tren de aterrizaje, alerones, timones)', CIN),
    r3('7.1', 'Sin impactos ni muescas'), r3('7.2', 'Movimiento fluido'),
    H('8.', 'Comunicaciones', CIN),
    r3('8.1', 'Antenas instaladas y orientadas'), r3('8.2', 'Calidad de la señal'), r3('8.3', 'Recepción adecuada'),
    H('9.', 'Planta de potencia', CIN),
    r3('9.1', 'Fuente de alimentación (baterías, combustible, etc.)'), r3('9.2', 'Nivel de la fuente de alimentación'),
    H('10.', 'Carga de pago', CIN),
    r3('10.1', 'Fijación correcta'), r3('10.2', 'Memoria suficiente para almacenar datos'),
    r3('10.3', 'Sin impactos ni muescas'), r3('10.4', 'Conexiones'),
    H('11.', 'Identificación remota (DRI)', CIN),
    r3('11.1', 'Datos cargados'), r3('11.2', 'Transmisión de datos'),
    H('12.', 'Sistema de geoconsciencia', CIN),
    r3('12.1', 'Información actualizada'), r3('12.2', 'Sistema activado'),
    H('13.', 'CONOPS: paracaídas y FTS Dronavia Kronos (13.1 y 13.2) y FTS de clase C6 del Matrice 4TD (13.3 y 13.4)', CIN, { tag: 'FTS' }),
    SUB('13.1', 'Mavic 3 y Matrice 350: inspección prevuelo del paracaídas y del FTS (SORA, apartado 9.2.1)', null, { tag: 'FTS', model: 'para' }),
    r3('13.1.1', 'Paracaídas en buen estado general, sin daños ni mal funcionamiento', { tag: 'FTS', model: 'para' }),
    r3('13.1.2', 'Sistema de terminación de vuelo (FTS) en buen estado; tras el encendido, su LED no queda en rojo fijo', { tag: 'FTS', model: 'para' }),
    r3('13.1.3', 'Fijaciones. Mavic 3: clip insertado en el soporte adhesivo y eslinga sujeta bajo los brazos delanteros, sin holguras que puedan tocar las hélices. Matrice 350: cierres de las baterías bloqueados y baterías y módulos FTS completamente insertados', { tag: 'FTS', model: 'para' }),
    r3('13.1.4', 'Los soportes y módulos no obstruyen el campo de visión de ningún sensor del dron', { tag: 'FTS', model: 'para' }),
    r3('13.1.5', 'Batería del paracaídas con carga suficiente (parpadeos al pulsar el botón de inicialización: 1 = 25 %, 2 = 50 %, 3 = 75 %, 4 = 100 %)', { tag: 'FTS', model: 'para' }),
    r3('13.1.6', 'POD (cápsula del paracaídas) dentro de su vida útil', { tag: 'FTS', model: 'para' }),
    SUB('13.2', 'Mavic 3 y Matrice 350: prueba del FTS en tierra (dummy ground exercise) antes de cada operación (MO 4.3.2.11)', null, { tag: 'FTS', model: 'para' }),
    NOTE('ADVERTENCIA: durante toda la prueba el paracaídas debe permanecer APAGADO. En el Matrice 350, desconecte el cable que une el paracaídas al dron; de lo contrario, el paracaídas puede desplegarse de forma accidental.', { warn: true, tag: 'FTS', model: 'para' }),
    r3('13.2.1', 'Paso 1. Preparación. Mavic 3: hélices retiradas. Matrice 350: cable de enlace del paracaídas desconectado y paracaídas apagado (comprobado de nuevo)', { tag: 'FTS', model: 'para' }),
    r3('13.2.2', 'Paso 2. Encendido: dron (el FTS se enciende solo), radiocontrol DJI y control remoto Klick. Mavic 3: el LED del Klick parpadea en azul cian', { tag: 'FTS', model: 'para' }),
    r3('13.2.3', 'Paso 3. Armado de motores en tierra: los cuatro motores giran y no aparece ningún mensaje de error en el radiocontrol (si no, revisar la instalación del FTS)', { tag: 'FTS', model: 'para' }),
    r3('13.2.4', 'Paso 4. Corte de motores con el gatillo del Klick: los motores se detienen de inmediato y el indicador verde del Klick (y del FTS en el Matrice 350) parpadea rápidamente', { tag: 'FTS', model: 'para' }),
    r3('13.2.5', 'Tras la prueba: hélices montadas (Mavic 3) o cable de enlace del paracaídas reconectado (Matrice 350), y paracaídas encendido y armado antes del despegue', { tag: 'FTS', model: 'para' }),
    SUB('13.3', 'Matrice 4TD: inspección prevuelo del FTS de clase C6 (sin paracaídas)', null, { tag: 'FTS', model: '4td' }),
    r3('13.3.1', 'Módulo FTS y Adaptador celular 2 DJI (dongle) instalados; en DJI Pilot 2 (Vista de cámara > ··· > Acerca de), FTS operativo y con señal 4G', { tag: 'FTS', model: '4td' }),
    r3('13.3.2', 'Firmware 17.1.5 o posterior y geocaging configurado con la geografía de vuelo y el volumen de contingencia de la operación (hasta 2.000 m en los ConOps SORA)', { tag: 'FTS', model: '4td' }),
    r3('13.3.3', 'Selector de modo de vuelo en N (obligatorio en los ConOps SORA)', { tag: 'FTS', model: '4td' }),
    r3('13.3.4', 'Cobertura 4G en la zona de operación', { tag: 'FTS', model: '4td' }),
    SUB('13.4', 'Matrice 4TD: prueba del FTS en tierra antes de cada operación BVLOS (MO 4.3.2.11)', null, { tag: 'FTS', model: '4td' }),
    NOTE('ADVERTENCIA: el Matrice 4TD no lleva paracaídas. Su FTS se activa a través de la red 4G: realice la prueba con buena cobertura y sin personas en las proximidades de la aeronave.', { warn: true, tag: 'FTS', model: '4td' }),
    r3('13.4.1', 'Paso 1. Preparación: hélices retiradas; módulo FTS y Adaptador celular 2 DJI instalados y con conexión de datos', { tag: 'FTS', model: '4td' }),
    r3('13.4.2', 'Paso 2. Encendido: control remoto DJI RC Plus 2 Enterprise y dron; en DJI Pilot 2, FTS operativo y con señal 4G, sin mensajes de error', { tag: 'FTS', model: '4td' }),
    r3('13.4.3', 'Paso 3. Arranque de motores en tierra con el comando de combinación de palancas (CSC): los motores giran sin mensajes de error (si no, revisar la instalación del FTS)', { tag: 'FTS', model: '4td' }),
    r3('13.4.4', 'Paso 4. Activación manual del FTS desde un móvil en https://fh.dji.com/fts/index.html#/, verificando el dispositivo: los motores se detienen de inmediato (si no, el UAS queda inhabilitado para BVLOS)', { tag: 'FTS', model: '4td' }),
    r3('13.4.5', 'Tras la prueba: dron y control remoto apagados, hélices montadas y prueba anotada en el registro de mantenimiento', { tag: 'FTS', model: '4td' }),
    H('14.', 'Otros elementos auxiliares del CONOPS (sistema cautivo, etc.)', CIN),
    r3('14.1', 'Otros (especificar):', { text: { id: '14.1_txt', label: 'Especificar', rect: rectOf('03', 'Otros_aux_1'), requiredUnless: 'N/A' } }),
    r3('14.2', 'Otros (especificar):', { text: { id: '14.2_txt', label: 'Especificar', rect: rectOf('03', 'Otros_aux_2'), requiredUnless: 'N/A' } }),
    ...firmaNombre('03', 2, [120, 292.1, 424.5, 37.8]),
  ],
};

// ---- 04 POSTVUELO UAS ---------------------------------------------------
const c04 = cursor('04');
const r4 = (code, label, obsName, opts = CIN, extra = {}) =>
  RAD(c04(), code, label, opts, { obs: { id: code + '_obs', rect: rectOf('04', obsName) }, ...extra });
const f04 = {
  id: 'f04', file: '04.pdf', short: 'Postvuelo UAS',
  title: 'LISTA DE VERIFICACIÓN POSTVUELO UAS',
  fields: [
    ...headerFields('04'),
    aeronaveField('04'),
    H('1.', 'Verificación del estado de la aeronave'),
    NOTE('En caso de detectar alguna anomalía, reflejarlo en la columna observaciones para su posterior revisión y mantenimiento'),
    SUB('', 'Elemento', CIN),
    ...['Estructura', 'Baterías', 'Sensores', 'Motores', 'Hélices', 'Partes móviles', 'Comunicaciones',
      'Planta de potencia', 'Carga de pago', 'Identificación remota directa (DRI)', 'Sistema de geoconsciencia',
      'Datos obtenidos durante el vuelo', 'Otros'].map((l, i) => r4(`1.${i + 1}`, l, i ? `Cuadro de texto 1_${i + 1}` : 'Cuadro de texto 1')),
    H('2.', 'Recogida y almacenamiento de todos los elementos desplazados a campo'),
    SUB('', 'Elemento', SNA),
    ...['Aeronave', 'Unidad de control', 'Sensores', 'Antenas', 'Otros (generador, herramientas, manga viento, etc.)']
      .map((l, i) => r4(`2.${i + 1}`, l, `Cuadro de texto 1_${i + 14}`, SNA)),
    H('3.', 'Sistema de paracaídas y FTS (SORA, apartados 9.2.2 a 9.5) y FTS de clase C6 (Matrice 4TD)', null, { tag: 'FTS' }),
    SUB('', 'Comprobación', CIN, { tag: 'FTS' }),
    r4('3.1', 'Integridad. Inspección de todos los componentes del paracaídas y del FTS al terminar el vuelo (o tras un despliegue).', 'Obs_3_1', CIN, { tag: 'FTS' }),
    r4('3.2', 'Desconexión segura. Dron apagado (apaga el FTS) y control remoto Klick apagado (el Matrice 4TD no usa Klick).', 'Obs_3_2', CIN, { tag: 'FTS' }),
    r4('3.3', 'Sin activación ni despliegue. Si lo hubo, marque «Incorrecto»: no rearmar, enviar al Jefe de la Unidad de Drones para su entrega en distribuidor certificado, UAS inhabilitado para BVLOS hasta su reposición y anotación en el libro de mantenimiento. Matrice 4TD: inspección, limpieza y sustitución de piezas según el manual de mantenimiento de DJI, inhabilitado para BVLOS hasta su revisión.', 'Obs_3_3', CIN, { tag: 'FTS' }),
    r4('3.4', 'Almacenamiento. Lugar seco y limpio, protegido del sol directo y de la radiación UV. Temperatura: Mavic 3, de 10 a 40 °C; Matrice 350 (FTS), de 10 a 30 °C. No dejar en vehículos con calor.', 'Obs_3_4', CIN, { tag: 'FTS' }),
    ...firmaNombre('04', 1, [120, 473.9, 424.5, 49]),
  ],
};

// ---- 05 POSTVUELO OPERACIONAL ------------------------------------------
const c05 = cursor('05');
const r5 = (code, label, extra) => RAD(c05(), code, label, SNA, extra);
const f05 = {
  id: 'f05', file: '05.pdf', short: 'Postvuelo operacional',
  title: 'LISTA DE VERIFICACIÓN POSTVUELO OPERACIONAL',
  fields: [
    ...headerFields('05'),
    H('8.', 'FINALIZACIÓN Y CIERRE DE OPERACIONES'),
    NOTE('8.1 Condiciones y limitaciones de zonas geográfica de UAS'),
    SUB('8.1.1', 'Si la operación se lleva a cabo en espacio aéreo controlado o FIZ', SNA),
    r5('8.1.1.1', 'Se cierran las operaciones conforme a las condiciones acordadas con el ATSP'),
    SUB('8.1.2', 'Otras condiciones', SNA),
    r5('8.1.2.1', 'Comunicación a terceros de la finalización de operaciones'),
    r5('8.1.2.2', 'Comunicación de imágenes tomadas en ZRVF al CECAF'),
    r5('8.1.2.3', 'No se ha volado en las zonas excluidas en la planificación operacional (apartado 0.4.9)'),
    r5('8.1.2.4', 'SORA LCI: comunicación del fin de operaciones al Director de Extinción / COR INFOEX', { tag: 'STS' }),
    NOTE('8.2 Registro de datos de vuelo y eventos'),
    SUB('8.2.1', 'Registros de la actividad', SNA),
    r5('8.2.1.1', 'Anotación de tiempos de vuelo de aeronave'),
    r5('8.2.1.2', 'Anotación de tiempos de vuelo del personal'),
    r5('8.2.1.3', 'Descarga de registros de vuelo'),
    r5('8.2.1.4', 'Remisión de los registros de vuelo (logs) al Responsable de Seguridad Operacional'),
    SUB('8.2.2', 'Registro y comunicación de eventos significativos', SNA),
    r5('8.2.2.1', 'Anotación y comunicación interna de eventos de seguridad ocurridos durante las operaciones'),
    r5('8.2.2.2', 'Comunicación de incidentes y accidentes a CIAIAC, previa comunicación al Jefe de Servicio'),
    SUB('8.2.3', 'Otros', SNA),
    r5('8.2.3.1', '', { text: { id: '8.2.3.1_txt', label: 'Otros (especificar)', rect: rectOf('05', 'Cuadro de texto 1'), multiline: true, requiredUnless: 'N/A' } }),
    H('8.3', 'Sistema de paracaídas y FTS (Matrice 4TD: ver postvuelo UAS, 3.3)', SNA, { tag: 'FTS' }),
    r5('8.3.1', 'Se ha activado el FTS o desplegado el paracaídas durante la operación (si «Sí», cumplimente 8.3.2)', { tag: 'FTS' }),
    r5('8.3.2', 'Tras la activación o el despliegue: el sistema no se rearma, se envía al Jefe de la Unidad de Drones para su entrega en distribuidor certificado, el UAS queda inhabilitado para BVLOS hasta su reposición y se anota en el libro de mantenimiento (SORA, apdos. 9.4 y 9.5)', { tag: 'FTS' }),
    ...firmaNombre('05', 0, [120, 729.5, 424.5, 41.5]),
  ],
};

export const FORMS = [f01, f02, f03, f04, f05];
export const FORM_BY_ID = Object.fromEntries(FORMS.map((f) => [f.id, f]));

// Comprobación al cargar: se han consumido exactamente todas las filas de cada plantilla
for (const [form, next] of [['02', c02], ['03', c03], ['04', c04], ['05', c05]]) {
  let extra = 0;
  try { for (;;) { next(); extra++; } } catch { /* fin */ }
  if (extra) console.warn(`Formato ${form}: ${extra} fila(s) de la plantilla sin asignar`);
}
