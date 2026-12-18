/* API de Control de Tomas (Google Apps Script, atada a la planilla).
 * La app (PWA en /docs) le habla por POST con JSON. Toda la lógica de negocio
 * está en Logica.gs (copia generada de docs/logica.js). */

const TZ = 'America/Argentina/Buenos_Aires';
const HOJA_TOMAS = 'Tomas';
const HOJA_MEDICIONES = 'Mediciones';
const COLS = 7; // DIA, TOMA NUMERO, HORA CALCULADA, HORA FINALIZACION, CANTIDAD (ML), ID, HORA INICIO
const COL_ID = 6;
const DIAS_HISTORIAL = 60; // cuántos días devuelve la API si la app no pide otra cosa
const DIAS_MAX = 400;

// ---------- Entrada ----------

function doGet() {
  return json({ ok: true, servicio: 'control-tomas' });
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (_) {
    return json({ ok: false, error: 'peticion' });
  }
  if (!claveValida(req && req.clave)) return json({ ok: false, error: 'clave' });

  try {
    switch (req.accion) {
      case 'listar': return json(listar(req));
      case 'crear': return json(crear(req));
      case 'editar': return json(editar(req));
      case 'borrar': return json(borrar(req));
      default: return json({ ok: false, error: 'accion' });
    }
  } catch (err) {
    console.error(err);
    return json({ ok: false, error: 'interno', detalle: String(err && err.message || err) });
  }
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- Clave ----------

// Ejecutala UNA vez desde el editor y copiá la clave del registro de ejecución.
// Para cambiarla: borrá la propiedad CLAVE (Configuración del proyecto) y volvé a ejecutar.
function generarClave() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('CLAVE')) {
    console.log('Ya existe una CLAVE. Para cambiarla, borrala en Configuración del proyecto > Propiedades del script.');
    return;
  }
  const clave = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  props.setProperty('CLAVE', clave);
  console.log('CLAVE: ' + clave);
}

function claveValida(recibida) {
  const real = PropertiesService.getScriptProperties().getProperty('CLAVE');
  if (!real || typeof recibida !== 'string' || recibida.length !== real.length) return false;
  let diff = 0;
  for (let i = 0; i < real.length; i++) diff |= recibida.charCodeAt(i) ^ real.charCodeAt(i);
  return diff === 0;
}

// ---------- Acciones ----------

function listar(req) {
  inicializarHojas();
  const sheet = hoja(HOJA_TOMAS);
  let tomas = leerTomas(sheet);
  if (tomas.some(function (t) { return !t.id; })) {
    tomas = conLock(function () { asegurarIds(sheet); return leerTomas(sheet); });
  }
  return respuesta(tomas, req.dias);
}

function crear(req) {
  return conLock(function () {
    inicializarHojas();
    const sheet = hoja(HOJA_TOMAS);
    asegurarIds(sheet);
    const tomas = leerTomas(sheet);

    // Reintento de una toma que ya se guardó (red caída justo antes de la respuesta): no duplicar.
    if (tomas.some(function (t) { return t.id === req.id; })) return respuesta(tomas, req.dias);

    const v = validarToma(req, diaADias(hoyAR()));
    if (!v.ok) return { ok: false, error: 'datos', detalle: v.error, permanente: true };

    const rng = sheet.getRange(sheet.getLastRow() + 1, 1, 1, COLS);
    rng.setNumberFormats([['@', '0', '@', '@', '0', '@', '@']]); // texto ANTES de escribir: Sheets no convierte las horas
    rng.setValues([[v.toma.dia, 0, '', v.toma.horaFin, v.toma.ml, v.toma.id, v.toma.horaInicio]]);

    return respuesta(refrescarDerivados(sheet, v.intervaloH), req.dias);
  });
}

function editar(req) {
  return conLock(function () {
    inicializarHojas();
    const sheet = hoja(HOJA_TOMAS);
    asegurarIds(sheet);
    const actual = leerTomas(sheet).filter(function (x) { return x.id === req.id; })[0];
    if (!actual) {
      return { ok: false, error: 'no_existe', detalle: 'Esa toma ya no existe (¿se borró desde otro celular?)', permanente: true };
    }
    // La ventana de fechas solo se exige si cambia el día: se puede corregir una toma vieja sin tocar su fecha.
    const v = validarToma(req, req.dia === actual.dia ? null : diaADias(hoyAR()));
    if (!v.ok) return { ok: false, error: 'datos', detalle: v.error, permanente: true };

    const escribir = function (col, valor, formato) {
      sheet.getRange(actual.row, col).setNumberFormat(formato).setValue(valor);
    };
    escribir(1, v.toma.dia, '@');
    escribir(4, v.toma.horaFin, '@');
    escribir(5, v.toma.ml, '0');
    escribir(7, v.toma.horaInicio, '@');
    return respuesta(refrescarDerivados(sheet, v.intervaloH), req.dias);
  });
}

function borrar(req) {
  return conLock(function () {
    inicializarHojas();
    const sheet = hoja(HOJA_TOMAS);
    asegurarIds(sheet);
    const tomas = leerTomas(sheet);
    const t = tomas.filter(function (x) { return x.id === req.id; })[0];
    if (!t) return respuesta(tomas, req.dias); // ya no estaba: borrar es idempotente
    sheet.deleteRow(t.row);
    return respuesta(refrescarDerivados(sheet, intervaloDe(req)), req.dias);
  });
}

// ---------- Planilla ----------

function hoja(nombre) {
  return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
}

function hoyAR() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
}

function conLock(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function inicializarHojas() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss.getSpreadsheetTimeZone() !== TZ) ss.setSpreadsheetTimeZone(TZ);

  let tomas = ss.getSheetByName(HOJA_TOMAS);
  if (!tomas) {
    const primera = ss.getSheets()[0];
    if (primera && primera.getLastRow() === 0) {
      primera.setName(HOJA_TOMAS);
      tomas = primera;
    } else {
      tomas = ss.insertSheet(HOJA_TOMAS);
    }
    tomas.getRange(1, 1, 1, COLS).setValues([['DIA', 'TOMA NUMERO', 'HORA CALCULADA', 'HORA FINALIZACION', 'CANTIDAD (ML)', 'ID', 'HORA INICIO']]);
    tomas.getRange(1, 1, 1, COLS).setFontWeight('bold');
    tomas.setFrozenRows(1);
  } else {
    // Planilla de una versión anterior: agregar los encabezados nuevos (ID, HORA INICIO) si faltan.
    if (!tomas.getRange(1, COL_ID).getValue()) tomas.getRange(1, COL_ID).setValue('ID').setFontWeight('bold');
    if (!tomas.getRange(1, 7).getValue()) tomas.getRange(1, 7).setValue('HORA INICIO').setFontWeight('bold');
  }

  if (!ss.getSheetByName(HOJA_MEDICIONES)) {
    const med = ss.insertSheet(HOJA_MEDICIONES);
    med.getRange(1, 1, 1, 8).setValues([['DIA', 'TOTAL TOMAS', 'SOLO TETA (0 ML)', 'CON COMPLEMENTO', 'TOTAL ML', 'PROMEDIO ML', 'PRIMERA TOMA', 'ULTIMA TOMA']]);
    med.getRange(1, 1, 1, 8).setFontWeight('bold');
    med.setFrozenRows(1);
  }
}

// Lee la hoja Tomas. Acepta filas viejas (fechas/horas que Sheets convirtió) y saltea las ilegibles.
function leerTomas(sheet) {
  const n = sheet.getLastRow() - 1;
  if (n < 1) return [];
  const rng = sheet.getRange(2, 1, n, COLS);
  const valores = rng.getValues();
  const vistos = rng.getDisplayValues(); // las horas se leen como se ven: evita el desfase de 1899
  const out = [];
  for (let i = 0; i < n; i++) {
    const v = valores[i];
    const d = vistos[i];
    const dia = v[0] instanceof Date ? Utilities.formatDate(v[0], TZ, 'yyyy-MM-dd') : leerDia(d[0]);
    const horaFin = leerHora(d[3]);
    if (!dia || !horaFin) continue;
    out.push({
      row: i + 2,
      id: String(v[5] || '').trim(),
      dia: dia,
      horaInicio: leerHora(d[6]),
      horaFin: horaFin,
      ml: Number(v[4]) || 0
    });
  }
  return out;
}

// Da ID a las filas viejas que no lo tienen (una sola vez). Llamar con el lock tomado.
function asegurarIds(sheet) {
  const n = sheet.getLastRow() - 1;
  if (n < 1) return;
  const rng = sheet.getRange(2, COL_ID, n, 1);
  const ids = rng.getValues();
  if (ids.every(function (r) { return String(r[0] || '').trim(); })) return;
  rng.setNumberFormat('@');
  rng.setValues(ids.map(function (r) { return [String(r[0] || '').trim() || Utilities.getUuid()]; }));
}

// Recalcula lo derivado: número de toma por día (col B), hora calculada (col C) y la pestaña Mediciones.
// Devuelve las tomas leídas. La hora calculada usa el intervalo vigente de la app, para todo el historial.
// shortcut: reescribe todo en cada cambio; con ~8 tomas por día son pocos miles de filas en años.
function refrescarDerivados(sheet, intervaloH) {
  const tomas = leerTomas(sheet);
  if (tomas.length) {
    const nums = numerar(tomas);
    const prog = programadas(tomas, intervaloH);
    const rng = sheet.getRange(2, 2, sheet.getLastRow() - 1, 2);
    const actual = rng.getValues();
    tomas.forEach(function (t) {
      actual[t.row - 2][0] = nums[t.id];
      actual[t.row - 2][1] = prog[t.id];
    });
    rng.setNumberFormats(actual.map(function () { return ['0', '@']; }));
    rng.setValues(actual);
  }
  escribirMediciones(tomas);
  return tomas;
}

function escribirMediciones(tomas) {
  const med = hoja(HOJA_MEDICIONES);
  if (med.getLastRow() > 1) med.getRange(2, 1, med.getLastRow() - 1, 8).clearContent();
  const resumen = resumenPorDia(tomas);
  if (!resumen.length) return;
  const filas = resumen.map(function (m) {
    return [m.dia, m.totalTomas, m.soloTeta, m.conComplemento, m.totalMl, m.promedioMl, m.primeraToma, m.ultimaToma];
  });
  const rng = med.getRange(2, 1, filas.length, 8);
  rng.setNumberFormats(filas.map(function () { return ['@', '0', '0', '0', '0', '0', '@', '@']; }));
  rng.setValues(filas);
}

function intervaloDe(req) {
  const h = Number(req && req.intervaloH);
  return h >= 1 && h <= 8 ? h : INTERVALO_DEFAULT_H;
}

// `dias`: cuántos días hacia atrás devolver (la app pide más cuando el usuario baja en el historial).
function respuesta(tomas, dias) {
  dias = Math.min(DIAS_MAX, Math.max(1, Math.floor(Number(dias)) || DIAS_HISTORIAL));
  const hoy = hoyAR();
  const desde = sumarMinutos(hoy, '00:00', -dias * 1440).dia;
  return {
    ok: true,
    hoy: hoy,
    desde: desde,
    hayMas: tomas.some(function (t) { return t.dia < desde; }), // hay tomas más viejas que la ventana
    tomas: tomas
      .filter(function (t) { return t.dia >= desde; })
      .map(function (t) { return { id: t.id, dia: t.dia, horaInicio: t.horaInicio, horaFin: t.horaFin, ml: t.ml }; })
  };
}
