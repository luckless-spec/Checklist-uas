// Definición de los 5 formatos. Las coordenadas son en puntos PDF medidos desde
// la esquina superior izquierda de cada página (top), y se convierten al exportar.
import { POS } from './positions.js';

const SNA = ['Sí', 'No', 'N/A'];
const CIN = ['Correcto', 'Incorrecto', 'N/A'];

export const MATERIAL = ['Emisora banda aérea', 'Emisora terrestre', 'Pad de despegue/aterrizaje', 'Teléfono móvil', 'Tablet',
  'Ordenador', 'Material de balizado', 'Cartelería informativa', 'Otros (especificar)'];

export const CONOPS = ['STS-01', 'STS-02', 'A1/A3', 'STS-NE-01', 'STS-NE-02', 'A2'];

export const MATRICE = ['1581F6GKB2439004003H', '1581F6GKB243E004003D'];
export const MAVIC = [
  '1581F5FJC246300EY6PT', '1581F5FJC246300EBNC8', '1581F5FJC247A00E5301',
  '1581F5FJC246300EJ0JG', '1581F5FJC246300EC582', '1581F5FJC246300E6PTY',
  '1581F5FJC246200EY6CZ', '1581F5FJC246300EP9JP', '1581F5FJC246300E1ZTD',
  '1581F5FJC246500E4EZR', '1581F5FJC246200E9L10', '1581F5FJC246300E4346',
  '1581F5FJC246300EOZ9S', '1581F5FJC246300EPNL9', '1581F5FJC247A00EEPKB',
  '1581F5FJC246300E1K1B', '1581F5FJC246100E22P2', '1581F5FJC246500ET4GR',
  '1581F5FJC246300E7F6K', '1581F5FJC246300ETPCL', '1581F5FJC246300E7F4Y',
  '1581F5FJC246300ED243', '1581F5FJC246100E60ZT', '1581F5FJC246200E47E6',
];

// ---- ayudantes ---------------------------------------------------------
function rowPos(form, key) {
  const r = POS[form][key];
  if (!r) throw new Error(`Sin posición para ${form}/${key}`);
  return { page: r.p, d: r.d, pos: r.xs.map((x) => [x, r.top]) };
}
function rowsByPrefix(form, page) {
  return Object.entries(POS[form])
    .filter(([k, v]) => k.startsWith('row') && v.p === page)
    .sort((a, b) => a[1].top - b[1].top)
    .map(([k]) => k);
}
const H = (code, label, cols) => ({ type: 'header', code, label, cols });
const SUB = (code, label, cols) => ({ type: 'subheader', code, label, cols });
const NOTE = (label) => ({ type: 'note', label });
function R(form, code, label, options = SNA, extra = {}) {
  return { type: 'radio', id: code, code, label, options, ...rowPos(form, code), ...extra };
}
const T = (id, label, page, rect, extra = {}) => ({ type: 'text', id, label, page, rect, ...extra });
const SIG = (id, label, page, rect, extra = {}) => ({ type: 'signature', id, label, page, rect, ...extra });
const CHK = (id, label, page, pos, extra = {}) => ({ type: 'check', id, label, page, pos, d: 8.1, ...extra });

function conopsField(form) {
  const [r1, r2] = rowsByPrefix(form, 0);
  const a = POS[form][r1], b = POS[form][r2];
  return {
    type: 'radio', id: 'conops', bind: 'conops', label: 'CONOPS', options: CONOPS, layout: 'grid3',
    page: 0, d: a.d, pos: [...a.xs.map((x) => [x, a.top]), ...b.xs.map((x) => [x, b.top])],
  };
}
function aeronaveField(form) {
  const rows = rowsByPrefix(form, 0).slice(2); // tras las 2 filas de CONOPS
  const pos = [];
  const m = POS[form][rows[0]];
  m.xs.forEach((x) => pos.push([x, m.top]));
  rows.slice(1).forEach((k) => POS[form][k].xs.forEach((x) => pos.push([x, POS[form][k].top])));
  return {
    type: 'radio', multi: true, id: 'aeronave', bind: 'aeronave', label: 'AERONAVE', options: [...MATRICE, ...MAVIC],
    groups: [{ label: 'MATRICE 350 RTK', from: 0, to: 2 }, { label: 'MAVIC 3 THERMAL', from: 2, to: 26 }],
    layout: 'serials', page: 0, d: m.d, pos,
  };
}
const fechaField = (rect) => ({ type: 'date', id: 'fecha', bind: 'fecha', label: 'Fecha', page: 0, rect, fontSize: 6.5 });

// ---- 01 PLANIFICACIÓN OPERACIONAL --------------------------------------
const f01 = {
  id: 'f01', file: '01.pdf', short: 'Planificación operacional',
  title: 'LISTA VERIFICACIÓN PLANIFICACIÓN OPERACIONAL',
  subtitle: 'EVALUACIÓN DE LAS CONDICIONES LOCALES',
  fields: [
    T('titulo', 'Título y/o código', 0, [206, 103, 330.6, 11.4]),
    H('0.1', 'INFORMACIÓN SOBRE LAS OPERACIONES'),
    T('descripcion', 'Descripción y objetivos', 0, [206, 140.2, 330.6, 10.6], { multiline: true }),
    T('fechas', 'Fechas y horas previstas', 0, [206, 161.5, 330.6, 10.8]),
    T('personal', 'Personal necesario', 0, [206, 186.2, 330.6, 10.8], { choices: ['Piloto', 'Piloto + observador', 'Piloto + observadores'] }),
    { type: 'multi', id: 'uas', label: 'UAS previsto', options: ['Mavic 3 Thermal', 'Matrice 350'], ...rowPos('01', 'row0_213') },
    T('medios', 'Medios materiales específicos requeridos', 0, [205, 233.3, 330.6, 18.3], {
      multiline: true,
      checklist: MATERIAL,
      otherLabel: 'Otros (especificar)',
    }),
    H('0.2', 'EVALUACIÓN DEL ESCENARIO DE OPERACIONES'),
    T('direccion', 'Dirección', 0, [206, 289.2, 330.6, 10.8]),
    T('coordenadas', 'Coordenadas aprox.', 0, [206, 304.7, 330.6, 10.8], { readonly: true, hint: 'Se rellena desde la herramienta de espacio aéreo (0.3).' }),
    H('0.3', 'ESPACIO AÉREO'),
    { type: 'airspace', id: 'airspace', label: '(Imagen ENAIRE Drones)', page: 0, rect: [54.5, 343.5, 475.5, 205.5],
      satPage: 2, satRect: [61.2, 126.4, 476.3, 228.4], zonesPage: 1, zonesTop: 445 },
    H('0.4', 'ZONAS GEOGRÁFICAS DE UAS', SNA),
    R('01', '0.4.1', 'Espacio aéreo controlado y en zonas de información de vuelo (FIZ).', SNA, { bold: true, suggest: 'ctr' }),
    R('01', '0.4.1.1', 'Se cuenta con un estudio aeronáutico de seguridad específico coordinado con el ATSP.', SNA, { sub: true }),
    R('01', '0.4.2', 'Entorno de aeródromos o helipuertos, civiles o militares', SNA, { bold: true, suggest: 'aerodromo' }),
    R('01', '0.4.2.1', 'Se ha realizado una coordinación previa con el gestor de la infraestructura y proveedor ATS si lo hubiera.', SNA, { sub: true }),
    R('01', '0.4.3', 'Zonas prohibidas, restringidas y asociadas a la gestión flexible del espacio aéreo', SNA, { bold: true, suggest: 'restringida' }),
    R('01', '0.4.3.1', 'Se cumple con las condiciones y limitaciones o se cuenta con la autorización pertinente del gestor del área.', SNA, { sub: true }),
    R('01', '0.4.4', 'Zonas de seguridad militar, de la Defensa Nacional y de la seguridad del Estado.', SNA, { bold: true, suggest: 'militar' }),
    R('01', '0.4.4.1', 'Se cuenta con permiso previo y expreso del titular de la zona o del gestor responsable', SNA, { sub: true }),
    R('01', '0.4.5', 'Instalaciones que prestan servicios esenciales para la comunidad.', SNA, { bold: true, suggest: 'infra' }),
    R('01', '0.4.5.1', 'Se cuenta con el permiso previo y expreso del titular de la zona o del gestor responsable.', SNA, { sub: true }),
    R('01', '0.4.6', 'Entornos urbanos.', SNA, { bold: true }),
    R('01', '0.4.6.1', 'Se cumplen con las distancias a edificios determinadas en la declaración operacional o autorización', SNA, { sub: true }),
    R('01', '0.4.6.2', 'Se ha realizado la comunicación al Ministerio del Interior al menos con 5 días de antelación a la operación', SNA, { sub: true }),
    R('01', '0.4.7', 'Zona Restringida al Vuelo Fotográfico (ZRVF)', SNA, { bold: true, suggest: 'zrvf' }),
    R('01', '0.4.7.1', 'Se cuenta con el permiso del CECAF para la toma de imágenes.', SNA, { sub: true }),
    R('01', '0.4.8', 'Zonas de protección medioambiental', SNA, { bold: true, suggest: 'medio' }),
    R('01', '0.4.8.1', 'Se dispone de coordinación/autorización del gestor del espacio', SNA, { sub: true }),
    H('', 'ZONA DE VUELO'),
    NOTE('(Mapa de la zona de operaciones) — se genera automáticamente con la herramienta de espacio aéreo (0.3): imagen satélite con la zona de vuelo al 50 % de opacidad.'),
    SUB('', 'Requisitos y limitaciones en la zona de vuelo', SNA),
    R('01', '0.6.1', 'CONOPS y modelo semántico (para STS)', SNA, { bold: true }),
    R('01', '0.6.1.1', 'Se aplica e identifica el modelo semántico en la zona de vuelo y este se ajusta al CONOPS autorizado', SNA, { sub: true }),
    R('01', '0.6.1.2', 'Se define la geografía del vuelo junto con el perfil de vuelos en función del CONOPS (alcance máximo, altura máxima, VLOS/BVLOS...) y los obstáculos y orografía', SNA, { sub: true }),
    R('01', '0.6.1.3', 'Se define el volumen de contingencia', SNA, { sub: true }),
    R('01', '0.6.1.4', 'Se define el margen por riesgo en tierra', SNA, { sub: true }),
    R('01', '0.6.1.5', 'Se planifica la ubicación de observadores y/o asistentes', SNA, { sub: true }),
    R('01', '0.6.1.6', 'Se calcula el área adyacente.', SNA, { sub: true }),
    R('01', '0.6.1.7', 'La densidad de población en la geografía de vuelo y el área adyacente se ajustan al ConOps', SNA, { sub: true }),
    R('01', '0.6.2', 'NOTAM (para todas las categorías)', SNA, { bold: true }),
    R('01', '0.6.2.1', 'Se revisan los NOTAM activos y no existen limitaciones a la operación', SNA, { sub: true }),
    R('01', '0.6.2.2', 'Si la operación debe realizarse en TSA o está condicionada a la publicación previa de NOTAM, se solicita al COOP de ENAIRE su promulgación', SNA, { sub: true }),
    R('01', '0.6.4', 'Otras limitaciones', SNA, { bold: true }),
    { ...R('01', '0.6.4.1', '', SNA, { sub: true }), text: { id: '0.6.4.1_txt', label: 'Otras limitaciones (especificar)', rect: [160, 92, 290, 13] } },
    H('0.6.5', 'APROBACIÓN DEL RESPONSABLE DE PLANIFICACIÓN', SNA),
    { type: 'radio', id: '0.6.5', code: '', label: 'Aprobación', options: SNA, ...rowPos('01', 'row3_152') },
    SIG('firma', 'Firma', 3, [206, 164, 240, 40]),
    T('nombre', 'Nombre y apellidos del Agente', 3, [206, 206, 338, 12], { autofill: 'agent', align: 'center' }),
  ],
};

// ---- 02 PREVUELO OPERACIONAL -------------------------------------------
const f02 = {
  id: 'f02', file: '02.pdf', short: 'Prevuelo operacional',
  title: 'LISTA VERIFICACIÓN PREVUELO OPERACIONAL',
  fields: [
    conopsField('02'),
    fechaField([500.4, 142.1, 32.4, 10.4]),
    { type: 'radio', id: 'tipoOp', bind: 'tipoOp', label: 'Tipo de operación', options: ['EASA', 'NO EASA'], ...rowPos('02', 'row0_164'), layout: 'inline' },
    H('1.', 'LUGAR DE LA OPERACIÓN'),
    SUB('1.1', 'Evaluación del área de operación y el área circundante:'),
    SUB('1.1.1', 'Terreno, obstáculos y obstrucciones', SNA),
    R('02', '1.1.1.1', 'Los UA se mantendrán en VLOS/BVLOS según perfil de vuelo'),
    R('02', '1.1.1.2', 'Los observadores están correctamente posicionados'),
    R('02', '1.1.1.3', 'Se ha realizado una evaluación del cumplimiento entre la visibilidad y el alcance planificado.'),
    SUB('1.1.7', 'Si la operación se lleva a cabo próxima a aeropuertos, aeródromos y helipuertos', SNA),
    R('02', '1.1.7.1', 'Se han aplicado los condicionantes acordados con el gestor de la infraestructura (p.ej: notificación a usuarios, llamada al gestor…)'),
    SUB('1.1.8', 'Otros', SNA),
    R('02', '1.1.8.1', 'Analizar por parte del operador en función del CONOPS de la operación'),
    R('02', '1.1.8.2', 'Evaluación del entorno y del espacio aéreo adyacente:'),
    R('02', '1.1.8.3', 'Se cumplen las condiciones para el vuelo en zona terrestre controlada'),
    SUB('1.2.2', 'NOTAM', SNA),
    R('02', '1.2.2.1', 'Se revisan los NOTAMs activos y no existen limitaciones a la operación'),
    R('02', '1.2.2.2', 'Si la operación debe realizarse en TSA o está condicionada a la publicación previa de NOTAM, se confirma que la correcta publicación del NOTAM informado de la TSA o actividad con UAS'),
    SUB('1.2.3', 'Si la operación se lleva a cabo en espacio aéreo controlado o FIZ.', SNA),
    R('02', '1.2.3.1', 'Se cumplen con los procedimientos acordados con el ATSP'),
    H('2.', 'CONDICIONES AMBIENTALES Y METEOROLÓGICAS'),
    SUB('2.1', 'Se han comprobado las condiciones ambientales y meteorológicas', SNA),
    R('02', '2.1.1', 'Las condiciones meteorológicas exceden los máximos previstos por el operador y/o por el fabricante del UAS para llevar a cabo la operación'),
    H('3.', 'PERSONAL'),
    SUB('3.1', 'Se dispone del número mínimo de miembros de la tripulación necesarios para realizar la operación', SNA),
    R('02', '3.1.1', 'El personal conoce sus funciones y responsabilidades dentro de la operación prevista'),
    H('4.', 'PROCEDIMIENTOS DE COMUNICACIÓN', SNA),
    R('02', '4.1', 'Se dispone de los procedimientos y equipos requeridos para la comunicación entre el personal a cargo de las tareas esenciales para la operación del UAS y funcionan correctamente'),
    R('02', '4.2', 'Se dispone de los procedimientos y equipos requeridos para la comunicación con terceras partes cuando sea necesario y funcionan correctamente'),
    H('5.', 'REQUISITOS ADICIONALES', SNA),
    R('02', '5.1', 'Se cumplen los requisitos específicos relacionados con la seguridad, la privacidad, los datos de carácter personal'),
    R('02', '5.2', 'Se cumplen los requisitos específicos relacionados con la protección del medio ambiente'),
    R('02', '5.3', 'Se cumplen los requisitos específicos relacionados con el uso del espectro radioeléctrico'),
    R('02', '5.4', 'Si se realizan operaciones transfronterizas se cumplen los requisitos locales específicos'),
    H('6.', 'ATENUACIONES AL RIESGO', SNA),
    R('02', '6.1', 'Las atenuaciones del GRC están implementadas'),
    R('02', '6.2', 'Las atenuaciones del ARC están implementadas'),
    H('7.', 'EL UAS ESTÁ EN CONDICIONES ADECUADAS PARA OPERAR', SNA),
    R('02', '7.1', 'Se han realizado las comprobaciones necesarias (checklist de la aeronave) y es apta para el vuelo'),
    H('8.', 'APTITUD PARA OPERAR'),
    NOTE('8.1 La tripulación a distancia se encuentra en condiciones adecuadas para la operación y conocen las tareas a su puesto.'),
    { type: 'crew', id: '8.1.1', code: '8.1.1', page: 2, name: [105.5, 158.7, 221.6, 22.3], check: [350.3, 160.4], sig: [378, 142.5, 159, 45], optional: false },
    { type: 'crew', id: '8.1.2', code: '8.1.2', page: 2, name: [105.5, 206.9, 221.6, 22.3], check: [350.3, 208.6], sig: [378, 190.5, 159, 45], optional: true },
    { type: 'crew', id: '8.1.3', code: '8.1.3', page: 2, name: [105.5, 255.1, 221.6, 22.3], check: [350.3, 256.8], sig: [378, 238.5, 159, 45], optional: true },
    H('', 'APROBACIÓN DEL PILOTO A DISTANCIA'),
    T('piloto', 'Nombre y apellidos', 2, [105.2, 355.4, 221.6, 22.3], { autofill: 'agent' }),
    SIG('firmaPiloto', 'Firma', 2, [378, 323, 159, 56]),
  ],
};

// ---- 03 PREVUELO UAS ----------------------------------------------------
const r3 = (code, label, extra) => R('03', code, label, CIN, extra);
const f03 = {
  id: 'f03', file: '03.pdf', short: 'Prevuelo UAS',
  title: 'LISTA DE VERIFICACIÓN PREVUELO UAS',
  fields: [
    conopsField('03'),
    fechaField([500.4, 128.9, 32.4, 10.4]),
    aeronaveField('03'),
    H('1.', 'Material auxiliar necesario durante la operación'),
    NOTE('1.1 Listado de material necesario para la operación (generador eléctrico, herramientas, emisora de radio, etc.)'),
    T('material', 'Material auxiliar', 0, null, {
      checklist: MATERIAL, otherLabel: 'Otros (especificar)', copyFrom: { form: 'f01', id: 'medios', label: 'planificación' },
      // Se reescribe la tabla impresa con la misma lista y orden que el formato 01:
      // columna izquierda 1–4, derecha 5–8 y «Otros (especificar)» en la fila libre 1.1.5.
      pdfSlots: {
        'Emisora banda aérea': [289.0, 359.7], 'Emisora terrestre': [289.0, 370.6],
        'Pad de despegue/aterrizaje': [289.0, 381.6], 'Teléfono móvil': [289.0, 392.5],
        'Tablet': [509.9, 359.7], 'Ordenador': [509.9, 370.6],
        'Material de balizado': [509.9, 381.6], 'Cartelería informativa': [509.9, 392.5],
      },
      pdfErase: [[97.4, 359.0, 175.5, 9.6], [97.4, 369.8, 175.5, 9.8], [97.4, 380.8, 175.5, 9.7], [97.4, 391.7, 175.5, 9.8],
        [318.4, 359.0, 175.6, 9.6], [318.4, 369.8, 175.6, 9.8], [318.4, 380.8, 175.6, 9.7], [318.4, 391.7, 175.6, 9.8]],
      pdfLabels: [
        ['Emisora de banda aérea', 98.9, 366.7], ['Emisora terrestre', 98.9, 377.6], ['Pad de despegue/aterrizaje', 98.9, 388.6], ['Teléfono móvil', 98.9, 399.5],
        ['Tablet', 319.9, 366.7], ['Ordenador', 319.9, 377.6], ['Material de balizado', 319.9, 388.6], ['Cartelería informativa', 319.9, 399.5],
        ['1.1.5', 56.8, 410.5], ['Otros (especificar)', 98.9, 410.5],
      ].map(([text, x, base]) => ({ text, x, base, size: 8.4 })),
      pdfLines: [[494.6, 402.1, 494.6, 413.0]],
      pdfBoxes: [[509.9, 403.5]],
      pdfOthers: [{ box: [509.9, 403.5], rect: [176, 403.6, 316, 8.5], max: 8 }],
    }),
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
    H('7.', 'Partes móviles (tren de aterrizaje, alerones, timones', CIN),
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
    H('13.', 'CONOPS', CIN),
    NOTE('13.1 Revisión de elementos auxiliares al CONOPS de la operación (paracaídas, sistema cautivo, etc.)'),
    r3('13.1.1', 'Paracaídas'), r3('13.1.2', 'Sistema de terminación de vuelo'),
    r3('13.1.3', 'Otros (especificar):', { text: { id: '13.1.3_txt', rect: [171, 224.5, 248, 8], requiredUnless: 'N/A' } }),
    r3('13.1.4', 'Otros (especificar):', { text: { id: '13.1.4_txt', rect: [171, 235.4, 248, 8], requiredUnless: 'N/A' } }),
    H('', 'FIRMA'),
    SIG('firma', 'Firma del piloto', 1, [132, 260, 403, 53]),
    T('nombre', 'Nombre', 1, [136.7, 321.2, 392.6, 7.9], { autofill: 'agent' }),
  ],
};

// ---- 04 POSTVUELO UAS ---------------------------------------------------
const obsRects04 = [370.1, 398.4, 426.8, 455.1, 483.5, 511.8, 540.2, 568.5, 596.9, 625.2, 653.6, 681.9, 710.3];
const obsRects04b = [[87.4, 19.3], [115.7, 19.3], [144.1, 19.3], [172.4, 19.3], [201.4, 25.4]];
const r4 = (code, label, top, h = 19.3, opts = CIN) =>
  R('04', code, label, opts, { obs: { id: code + '_obs', rect: [303, top + 1, 229, h - 2] } });
const f04 = {
  id: 'f04', file: '04.pdf', short: 'Postvuelo UAS',
  title: 'LISTA DE VERIFICACIÓN POSTVUELO UAS',
  fields: [
    conopsField('04'),
    fechaField([500.4, 128.9, 32.4, 10.4]),
    aeronaveField('04'),
    H('1.', 'Verificación del estado de la aeronave'),
    NOTE('En caso de detectar alguna anomalía, reflejarlo en la columna observaciones para su posterior revisión y mantenimiento'),
    SUB('', 'Elemento', CIN, true),
    ...['Estructura', 'Baterías', 'Sensores', 'Motores', 'Hélices', 'Partes móviles', 'Comunicaciones',
      'Planta de potencia', 'Carga de pago', 'Identificación remota directa (DRI)', 'Sistema de geoconsciencia',
      'Datos obtenidos durante el vuelo', 'Otros'].map((l, i) => r4(`1.${i + 1}`, l, obsRects04[i])),
    H('2.', 'Recogida y almacenamiento de todos los elementos desplazados a campo'),
    SUB('', 'Elemento', SNA),
    ...['Aeronave', 'Unidad de control', 'Sensores', 'Antenas', 'Otros (generador, herramientas, manga viento, etc.)']
      .map((l, i) => r4(`2.${i + 1}`, l, obsRects04b[i][0], obsRects04b[i][1], SNA)),
    H('', 'FIRMA'),
    SIG('firma', 'Firma del piloto', 1, [132, 248, 403, 52]),
    T('nombre', 'Nombre', 1, [136.7, 309.0, 392.6, 7.9], { autofill: 'agent' }),
  ],
};

// ---- 05 POSTVUELO OPERACIONAL ------------------------------------------
const r5 = (code, label, extra) => R('05', code, label, SNA, extra);
const f05 = {
  id: 'f05', file: '05.pdf', short: 'Postvuelo operacional',
  title: 'LISTA DE VERIFICACIÓN POSTVUELO OPERACIONAL',
  fields: [
    conopsField('05'),
    fechaField([500.4, 128.9, 32.4, 10.4]),
    H('8.', 'FINALIZACIÓN Y CIERRE DE OPERACIONES'),
    NOTE('8.1 Condiciones y limitaciones de zonas geográfica de UAS'),
    SUB('8.1.1', 'Si la operación se lleva a cabo en espacio aéreo controlado o FIZ', SNA),
    r5('8.1.1.1', 'Se cierran las operaciones conforme a las condiciones acordadas con el ATSP'),
    SUB('8.1.2', 'Otras condiciones', SNA),
    r5('8.1.2.1', 'Comunicación a terceros de la finalización de operaciones'),
    r5('8.1.2.2', 'Comunicación de imágenes tomadas en ZRVF al CECAF'),
    NOTE('8.2 Registro de datos de vuelo y eventos'),
    SUB('8.2.1', 'Registros de la actividad', SNA),
    r5('8.2.1.1', 'Anotación de tiempos de vuelo de aeronave'),
    r5('8.2.1.2', 'Anotación de tiempos de vuelo del personal'),
    r5('8.2.1.3', 'Descarga de registros de vuelo'),
    SUB('8.2.2', 'Registro y comunicación de eventos significativos', SNA),
    r5('8.2.2.1', 'Anotación y comunicación interna de eventos de seguridad ocurridos durante las operaciones'),
    r5('8.2.2.2', 'Comunicación de incidentes y accidentes a CIAIAC'),
    SUB('8.2.3', 'Otros', SNA),
    r5('8.2.3.1', '', { text: { id: '8.2.3.1_txt', label: 'Otros (especificar)', rect: [111, 396, 289, 27], multiline: true } }),
    H('', 'FIRMA'),
    SIG('firma', 'Firma del piloto', 0, [132, 456, 403, 53]),
    T('nombre', 'Nombre', 0, [136.7, 517.3, 392.6, 7.9], { autofill: 'agent' }),
  ],
};

export const FORMS = [f01, f02, f03, f04, f05];
export const FORM_BY_ID = Object.fromEntries(FORMS.map((f) => [f.id, f]));
