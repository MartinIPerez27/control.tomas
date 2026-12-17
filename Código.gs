const TZ = 'America/Argentina/Buenos_Aires';
const HOJA_TOMAS = 'Tomas';
const HOJA_MEDICIONES = 'Mediciones';
const INTERVALO_HORAS_DEFAULT = 3;

function doGet() {
  inicializarHojas();
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Control de Tomas')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no');
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function inicializarHojas() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss.getSpreadsheetTimeZone() !== TZ) {
    ss.setSpreadsheetTimeZone(TZ);
  }

  let sheetTomas = ss.getSheetByName(HOJA_TOMAS);
  if (!sheetTomas) {
    const primera = ss.getSheets()[0];
    if (primera && primera.getLastRow() === 0) {
      primera.setName(HOJA_TOMAS);
      sheetTomas = primera;
    } else {
      sheetTomas = ss.insertSheet(HOJA_TOMAS);
    }
    sheetTomas.appendRow(['DIA', 'TOMA NUMERO', 'HORA CALCULADA', 'HORA FINALIZACION', 'CANTIDAD (ML)']);
    sheetTomas.getRange('A1:E1').setFontWeight('bold');
    sheetTomas.setFrozenRows(1);
  }

  let sheetMed = ss.getSheetByName(HOJA_MEDICIONES);
  if (!sheetMed) {
    sheetMed = ss.insertSheet(HOJA_MEDICIONES);
    sheetMed.appendRow([
      'DIA',
      'TOTAL TOMAS',
      'SOLO TETA (0 ML)',
      'CON COMPLEMENTO',
      'TOTAL ML',
      'PROMEDIO ML',
      'PRIMERA TOMA',
      'ULTIMA TOMA'
    ]);
    sheetMed.getRange('A1:H1').setFontWeight('bold');
    sheetMed.setFrozenRows(1);
  }
}

function obtenerDatosApp() {
  inicializarHojas();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetTomas = ss.getSheetByName(HOJA_TOMAS);
  const lastRow = sheetTomas.getLastRow();

  const hoyStr = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const tomas = [];

  if (lastRow > 1) {
    const values = sheetTomas.getRange(2, 1, lastRow - 1, 5).getValues();
    for (let i = 0; i < values.length; i++) {
      const fila = values[i];
      if (!fila[0] && !fila[3]) continue;
      tomas.push({
        row: i + 2,
        dia: normalizarFecha(fila[0]),
        tomaNumero: Number(fila[1]) || 0,
        horaCalculada: normalizarHora(fila[2]),
        horaFinalizacion: normalizarHora(fila[3]),
        cantidadMl: Number(fila[4]) || 0
      });
    }
  }

  const tomasHoy = tomas.filter(t => t.dia === hoyStr);
  const ultimaToma = tomas.length > 0 ? tomas[tomas.length - 1] : null;

  let proximaCalculada = '';
  if (ultimaToma && ultimaToma.horaFinalizacion) {
    proximaCalculada = sumarHorasAHora(ultimaToma.horaFinalizacion, INTERVALO_HORAS_DEFAULT);
  }

  const siguienteNumero = tomasHoy.length > 0
    ? Math.max(...tomasHoy.map(t => t.tomaNumero)) + 1
    : 1;

  const mediciones = construirResumenMediciones(tomas);

  return {
    hoy: hoyStr,
    horaActual: Utilities.formatDate(new Date(), TZ, 'HH:mm'),
    tomasHoy: tomasHoy.reverse(),
    todasTomas: tomas.slice(-30).reverse(),
    siguienteNumero: siguienteNumero,
    proximaCalculada: proximaCalculada,
    mediciones: mediciones
  };
}

function registrarToma(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    inicializarHojas();
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheetTomas = ss.getSheetByName(HOJA_TOMAS);

    const ahora = new Date();
    const dia = payload.dia || Utilities.formatDate(ahora, TZ, 'yyyy-MM-dd');
    const horaFin = payload.horaFinalizacion || Utilities.formatDate(ahora, TZ, 'HH:mm');
    const cantidadMl = Math.max(0, parseInt(payload.cantidadMl, 10) || 0);

    const lastRow = sheetTomas.getLastRow();
    let numeroToma = 1;
    let horaCalculada = horaFin;

    if (lastRow > 1) {
      const values = sheetTomas.getRange(2, 1, lastRow - 1, 5).getValues();
      const delDia = values.filter(r => normalizarFecha(r[0]) === dia);
      if (delDia.length > 0) {
        numeroToma = Math.max(...delDia.map(r => Number(r[1]) || 0)) + 1;
      }
      const ultimaFila = values[values.length - 1];
      const ultimaHoraFin = normalizarHora(ultimaFila[3]);
      if (ultimaHoraFin) {
        horaCalculada = sumarHorasAHora(ultimaHoraFin, INTERVALO_HORAS_DEFAULT);
      }
    }

    if (payload.horaCalculada) {
      horaCalculada = payload.horaCalculada;
    }

    sheetTomas.appendRow([dia, numeroToma, horaCalculada, horaFin, cantidadMl]);
    const nuevaFila = sheetTomas.getLastRow();
    sheetTomas.getRange(nuevaFila, 1).setNumberFormat('@');
    sheetTomas.getRange(nuevaFila, 3, 1, 2).setNumberFormat('@');

    actualizarPestanaMediciones();
    return obtenerDatosApp();
  } finally {
    lock.releaseLock();
  }
}

function eliminarToma(rowNumber) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheetTomas = ss.getSheetByName(HOJA_TOMAS);
    if (rowNumber >= 2 && rowNumber <= sheetTomas.getLastRow()) {
      sheetTomas.deleteRow(rowNumber);
      recalcularNumeracionDiaria(sheetTomas);
      actualizarPestanaMediciones();
    }
    return obtenerDatosApp();
  } finally {
    lock.releaseLock();
  }
}

function recalcularNumeracionDiaria(sheetTomas) {
  const lastRow = sheetTomas.getLastRow();
  if (lastRow <= 1) return;
  const values = sheetTomas.getRange(2, 1, lastRow - 1, 5).getValues();
  const contadores = {};

  for (let i = 0; i < values.length; i++) {
    const dia = normalizarFecha(values[i][0]);
    contadores[dia] = (contadores[dia] || 0) + 1;
    values[i][1] = contadores[dia];
  }
  sheetTomas.getRange(2, 2, values.length, 1).setValues(values.map(r => [r[1]]));
}

function actualizarPestanaMediciones() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetTomas = ss.getSheetByName(HOJA_TOMAS);
  const sheetMed = ss.getSheetByName(HOJA_MEDICIONES);
  const lastRow = sheetTomas.getLastRow();

  const tomas = [];
  if (lastRow > 1) {
    const values = sheetTomas.getRange(2, 1, lastRow - 1, 5).getValues();
    for (let i = 0; i < values.length; i++) {
      if (!values[i][0]) continue;
      tomas.push({
        dia: normalizarFecha(values[i][0]),
        tomaNumero: Number(values[i][1]) || 0,
        horaCalculada: normalizarHora(values[i][2]),
        horaFinalizacion: normalizarHora(values[i][3]),
        cantidadMl: Number(values[i][4]) || 0
      });
    }
  }

  const resumen = construirResumenMediciones(tomas);
  if (sheetMed.getLastRow() > 1) {
    sheetMed.getRange(2, 1, sheetMed.getLastRow() - 1, 8).clearContent();
  }

  if (resumen.length > 0) {
    const filas = resumen.map(m => [
      m.dia,
      m.totalTomas,
      m.soloTeta,
      m.conComplemento,
      m.totalMl,
      m.promedioMl,
      m.primeraToma,
      m.ultimaToma
    ]);
    sheetMed.getRange(2, 1, filas.length, 8).setValues(filas);
    sheetMed.getRange(2, 1, filas.length, 1).setNumberFormat('@');
    sheetMed.getRange(2, 7, filas.length, 2).setNumberFormat('@');
  }
}

function construirResumenMediciones(tomas) {
  const mapa = {};
  tomas.forEach(t => {
    if (!mapa[t.dia]) {
      mapa[t.dia] = {
        dia: t.dia,
        totalTomas: 0,
        soloTeta: 0,
        conComplemento: 0,
        totalMl: 0,
        horas: []
      };
    }
    const item = mapa[t.dia];
    item.totalTomas += 1;
    if (t.cantidadMl === 0) {
      item.soloTeta += 1;
    } else {
      item.conComplemento += 1;
      item.totalMl += t.cantidadMl;
    }
    if (t.horaFinalizacion) {
      item.horas.push(t.horaFinalizacion);
    }
  });

  return Object.keys(mapa)
    .sort((a, b) => b.localeCompare(a))
    .map(dia => {
      const m = mapa[dia];
      m.horas.sort();
      return {
        dia: m.dia,
        totalTomas: m.totalTomas,
        soloTeta: m.soloTeta,
        conComplemento: m.conComplemento,
        totalMl: m.totalMl,
        promedioMl: m.conComplemento > 0 ? Math.round(m.totalMl / m.conComplemento) : 0,
        primeraToma: m.horas.length > 0 ? m.horas[0] : '-',
        ultimaToma: m.horas.length > 0 ? m.horas[m.horas.length - 1] : '-'
      };
    });
}

function normalizarFecha(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, TZ, 'yyyy-MM-dd');
  }
  return String(val).trim();
}

function normalizarHora(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, TZ, 'HH:mm');
  }
  const str = String(val).trim();
  const match = str.match(/(\d{1,2}):(\d{2})/);
  if (match) {
    return match[1].padStart(2, '0') + ':' + match[2];
  }
  return str;
}

function sumarHorasAHora(hhmm, horasASumar) {
  const parts = hhmm.split(':');
  if (parts.length < 2) return hhmm;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const totalMin = (h * 60 + m + Math.round(horasASumar * 60)) % (24 * 60);
  const nh = Math.floor(totalMin / 60);
  const nm = totalMin % 60;
  return String(nh).padStart(2, '0') + ':' + String(nm).padStart(2, '0');
}