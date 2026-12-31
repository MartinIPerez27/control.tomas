/* API de Control de Tomas (Google Apps Script, atada a la planilla).
 * La app (PWA en /docs) le habla por POST con JSON. Toda la lógica de negocio
 * está en Logica.gs (copia generada de docs/logica.js). */

const TZ = 'America/Argentina/Buenos_Aires';
const HOJA_TOMAS = 'Tomas';
const HOJA_MEDICIONES = 'Mediciones';
const HOJA_REGISTROS = 'Registros'; // pañales, sueño, peso, medicación, etc.: todo lo que no es una toma
const HOJA_CONFIG = 'Config';       // ajustes compartidos entre los celulares
const COLS = 10; // DIA, TOMA NUMERO, HORA CALCULADA, HORA FINALIZACION, CANTIDAD (ML), ID, HORA INICIO, LADO, MIN IZQUIERDA, MIN DERECHA
const COL_ID = 6;
const COLS_REG = 9; // ID, TIPO, DIA, HORA, HORA FIN, VALOR, TEXTO, TEXTO 2, EXTRA (id del evento de Calendar)
const FOTO_MAX_B64 = 900000; // ~650 KB de imagen: la app la achica antes de enviar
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
      case 'regCrear': return json(regCrear(req));
      case 'regEditar': return json(regEditar(req));
      case 'regBorrar': return json(regBorrar(req));
      case 'config': return json(configurar(req));
      case 'fotoSubir': return json(fotoSubir(req));
      case 'fotoVer': return json(fotoVer(req));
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
    rng.setNumberFormats([['@', '0', '@', '@', '0', '@', '@', '@', '0', '0']]); // texto ANTES de escribir: Sheets no convierte las horas
    rng.setValues([[v.toma.dia, 0, '', v.toma.horaFin, v.toma.ml, v.toma.id, v.toma.horaInicio, v.toma.lado, v.toma.minI, v.toma.minD]]);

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
    escribir(8, v.toma.lado, '@');
    escribir(9, v.toma.minI, '0');
    escribir(10, v.toma.minD, '0');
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
    tomas.getRange(1, 1, 1, COLS).setValues([['DIA', 'TOMA NUMERO', 'HORA CALCULADA', 'HORA FINALIZACION', 'CANTIDAD (ML)', 'ID', 'HORA INICIO', 'LADO', 'MIN IZQUIERDA', 'MIN DERECHA']]);
    tomas.getRange(1, 1, 1, COLS).setFontWeight('bold');
    tomas.setFrozenRows(1);
  } else {
    // Planilla de una versión anterior: agregar los encabezados nuevos (ID, HORA INICIO) si faltan.
    if (!tomas.getRange(1, COL_ID).getValue()) tomas.getRange(1, COL_ID).setValue('ID').setFontWeight('bold');
    if (!tomas.getRange(1, 7).getValue()) tomas.getRange(1, 7).setValue('HORA INICIO').setFontWeight('bold');
    if (!tomas.getRange(1, 8).getValue()) tomas.getRange(1, 8, 1, 3).setValues([['LADO', 'MIN IZQUIERDA', 'MIN DERECHA']]).setFontWeight('bold');
  }

  if (!ss.getSheetByName(HOJA_MEDICIONES)) {
    const med = ss.insertSheet(HOJA_MEDICIONES);
    med.getRange(1, 1, 1, 8).setValues([['DIA', 'TOTAL TOMAS', 'SOLO TETA (0 ML)', 'CON COMPLEMENTO', 'TOTAL ML', 'PROMEDIO ML', 'PRIMERA TOMA', 'ULTIMA TOMA']]);
    med.getRange(1, 1, 1, 8).setFontWeight('bold');
    med.setFrozenRows(1);
  }

  if (!ss.getSheetByName(HOJA_REGISTROS)) {
    const reg = ss.insertSheet(HOJA_REGISTROS);
    reg.getRange(1, 1, 1, COLS_REG).setValues([['ID', 'TIPO', 'DIA', 'HORA', 'HORA FIN', 'VALOR', 'TEXTO', 'TEXTO 2', 'EXTRA']]).setFontWeight('bold');
    reg.setFrozenRows(1);
  }
  if (!ss.getSheetByName(HOJA_CONFIG)) {
    const cfg = ss.insertSheet(HOJA_CONFIG);
    cfg.getRange(1, 1, 1, 2).setValues([['AJUSTE', 'VALOR']]).setFontWeight('bold');
    cfg.setFrozenRows(1);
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
      ml: Number(v[4]) || 0,
      lado: LADOS.indexOf(String(d[7] || '').trim()) >= 0 ? String(d[7] || '').trim() : '',
      minI: Number(v[8]) || 0,
      minD: Number(v[9]) || 0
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
  programarRecordatorios(tomas, intervaloH);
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
// Los registros "permanentes" (peso, talla, vacunas, hitos, notas…) viajan siempre completos.
function respuesta(tomas, dias) {
  dias = Math.min(DIAS_MAX, Math.max(1, Math.floor(Number(dias)) || DIAS_HISTORIAL));
  const hoy = hoyAR();
  const desde = sumarMinutos(hoy, '00:00', -dias * 1440).dia;
  const regs = leerRegistros(hoja(HOJA_REGISTROS));
  return {
    ok: true,
    hoy: hoy,
    desde: desde,
    hayMas: tomas.some(function (t) { return t.dia < desde; }) || regs.some(function (r) { return !TIPOS_REG[r.tipo].permanente && r.dia < desde; }),
    tomas: tomas
      .filter(function (t) { return t.dia >= desde; })
      .map(function (t) { return { id: t.id, dia: t.dia, horaInicio: t.horaInicio, horaFin: t.horaFin, ml: t.ml, lado: t.lado, minI: t.minI, minD: t.minD }; }),
    registros: regs
      .filter(function (r) { return r.dia >= desde || TIPOS_REG[r.tipo].permanente; })
      .map(function (r) { return { id: r.id, tipo: r.tipo, dia: r.dia, hora: r.hora, horaFin: r.horaFin, valor: r.valor, texto: r.texto, texto2: r.texto2 }; }),
    config: leerConfig(),
    calendario: !!PropertiesService.getScriptProperties().getProperty('CALENDARIO_ID')
  };
}

// ---------- Registros ----------

// Lee la hoja Registros; saltea filas ilegibles o de un tipo desconocido.
function leerRegistros(sheet) {
  const n = sheet.getLastRow() - 1;
  if (n < 1) return [];
  const rng = sheet.getRange(2, 1, n, COLS_REG);
  const v = rng.getDisplayValues();
  const num = rng.getValues();
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = v[i];
    const dia = leerDia(r[2]);
    if (!dia || !TIPOS_REG.hasOwnProperty(r[1])) continue;
    // Filas escritas o corregidas a mano: "Pis" vale como "pis"; una opción desconocida se saltea.
    const opciones = TIPOS_REG[r[1]].texto;
    let texto = r[6];
    if (Array.isArray(opciones)) {
      texto = String(texto).trim().toLowerCase();
      if (opciones.indexOf(texto) < 0) continue;
    }
    out.push({
      row: i + 2, id: String(r[0]).trim(), tipo: r[1], dia: dia,
      hora: leerHora(r[3]), horaFin: leerHora(r[4]),
      valor: Number(num[i][5]) || 0, texto: texto, texto2: r[7], extra: r[8]
    });
  }
  return out;
}

function filaRegistro(reg, extra) {
  return [reg.id, reg.tipo, reg.dia, reg.hora, reg.horaFin, reg.valor, reg.texto, reg.texto2, extra || ''];
}
const FORMATOS_REG = ['@', '@', '@', '@', '@', '0', '@', '@', '@']; // texto: ningún "=" se vuelve fórmula

function escribirRegistro(sheet, fila, reg, extra) {
  const rng = sheet.getRange(fila, 1, 1, COLS_REG);
  rng.setNumberFormats([FORMATOS_REG]);
  rng.setValues([filaRegistro(reg, extra)]);
}

function regCrear(req) {
  return conLock(function () {
    inicializarHojas();
    const sheet = hoja(HOJA_REGISTROS);
    const tomas = leerTomas(hoja(HOJA_TOMAS));
    const regs = leerRegistros(sheet);
    if (regs.some(function (r) { return r.id === req.id; })) return respuesta(tomas, req.dias); // reintento
    if (TIPOS_SOLO_SERVIDOR.indexOf(req.tipo) >= 0) return { ok: false, error: 'datos', detalle: 'Tipo no permitido', permanente: true };
    const v = validarRegistro(req, diaADias(hoyAR()));
    if (!v.ok) return { ok: false, error: 'datos', detalle: v.error, permanente: true };
    escribirRegistro(sheet, sheet.getLastRow() + 1, v.reg, calendarioTurno(v.reg, ''));
    return respuesta(tomas, req.dias);
  });
}

function regEditar(req) {
  return conLock(function () {
    inicializarHojas();
    const sheet = hoja(HOJA_REGISTROS);
    const tomas = leerTomas(hoja(HOJA_TOMAS));
    const actual = leerRegistros(sheet).filter(function (r) { return r.id === req.id; })[0];
    if (!actual) return { ok: false, error: 'no_existe', detalle: 'Ese registro ya no existe (¿se borró desde otro celular?)', permanente: true };
    if (req.tipo !== actual.tipo) return { ok: false, error: 'datos', detalle: 'No se puede cambiar el tipo', permanente: true };
    const pedido = Object.assign({}, req);
    if (actual.tipo === 'foto') pedido.texto = actual.texto; // el archivo no se cambia: solo día y descripción
    const v = validarRegistro(pedido, req.dia === actual.dia ? null : diaADias(hoyAR()));
    if (!v.ok) return { ok: false, error: 'datos', detalle: v.error, permanente: true };
    escribirRegistro(sheet, actual.row, v.reg, calendarioTurno(v.reg, actual.extra));
    return respuesta(tomas, req.dias);
  });
}

function regBorrar(req) {
  return conLock(function () {
    inicializarHojas();
    const sheet = hoja(HOJA_REGISTROS);
    const tomas = leerTomas(hoja(HOJA_TOMAS));
    const r = leerRegistros(sheet).filter(function (x) { return x.id === req.id; })[0];
    if (!r) return respuesta(tomas, req.dias); // idempotente
    if (r.tipo === 'turno') calendarioQuitar(r.extra);
    if (r.tipo === 'foto') { try { DriveApp.getFileById(r.texto).setTrashed(true); } catch (_) { /* ya no estaba */ } }
    sheet.deleteRow(r.row);
    return respuesta(tomas, req.dias);
  });
}

// ---------- Fotos del carnet (Drive) ----------

function carpetaFotos() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('FOTOS_CARPETA');
  if (id) { try { return DriveApp.getFolderById(id); } catch (_) { /* la borraron: se crea otra */ } }
  const c = DriveApp.createFolder('Control de Tomas - fotos');
  props.setProperty('FOTOS_CARPETA', c.getId());
  return c;
}

function fotoSubir(req) {
  const datos = req.datos;
  const regOk = validarRegistro({ id: req.id, tipo: 'foto', dia: req.dia, texto: 'x', texto2: req.desc || '' }, diaADias(hoyAR()));
  if (!regOk.ok) return { ok: false, error: 'datos', detalle: regOk.error, permanente: true };
  if (typeof datos !== 'string' || datos.length < 100 || datos.length > FOTO_MAX_B64 || !/^[A-Za-z0-9+\/=]+$/.test(datos)) {
    return { ok: false, error: 'datos', detalle: 'Imagen inválida o muy grande', permanente: true };
  }
  const bytes = Utilities.base64Decode(datos);
  if (!(bytes.length > 3 && (bytes[0] & 255) === 0xFF && (bytes[1] & 255) === 0xD8 && (bytes[2] & 255) === 0xFF)) {
    return { ok: false, error: 'datos', detalle: 'Solo se aceptan fotos JPEG', permanente: true };
  }
  return conLock(function () {
    inicializarHojas();
    const sheet = hoja(HOJA_REGISTROS);
    const tomas = leerTomas(hoja(HOJA_TOMAS));
    if (leerRegistros(sheet).some(function (r) { return r.id === req.id; })) return respuesta(tomas, req.dias); // reintento
    const archivo = carpetaFotos().createFile(Utilities.newBlob(bytes, 'image/jpeg', req.id + '.jpg'));
    escribirRegistro(sheet, sheet.getLastRow() + 1, { id: req.id, tipo: 'foto', dia: req.dia, hora: '', horaFin: '', valor: 0, texto: archivo.getId(), texto2: regOk.reg.texto2 }, '');
    return respuesta(tomas, req.dias);
  });
}

// Devuelve la foto de un registro (solo archivos que figuran en la planilla).
function fotoVer(req) {
  const r = leerRegistros(hoja(HOJA_REGISTROS)).filter(function (x) { return x.id === req.id && x.tipo === 'foto'; })[0];
  if (!r) return { ok: false, error: 'no_existe', detalle: 'La foto ya no existe', permanente: true };
  try {
    return { ok: true, datos: Utilities.base64Encode(DriveApp.getFileById(r.texto).getBlob().getBytes()) };
  } catch (_) {
    return { ok: false, error: 'no_existe', detalle: 'No se encontró el archivo en Drive', permanente: true };
  }
}

// ---------- Configuración compartida ----------

function leerConfig() {
  const sheet = hoja(HOJA_CONFIG);
  const cfg = JSON.parse(JSON.stringify(CONFIG_DEFECTO));
  const n = sheet.getLastRow() - 1;
  if (n < 1) return cfg;
  sheet.getRange(2, 1, n, 2).getDisplayValues().forEach(function (f) {
    if (!cfg.hasOwnProperty(f[0])) return;
    try {
      const x = JSON.parse(f[1]);
      const v = validarConfig(Object.fromEntries ? Object.fromEntries([[f[0], x]]) : (function () { const o = {}; o[f[0]] = x; return o; })());
      if (v.ok) cfg[f[0]] = v.config[f[0]];
    } catch (_) { /* valor roto: queda el de fábrica */ }
  });
  return cfg;
}

function configurar(req) {
  const v = validarConfig(req.cambios);
  if (!v.ok) return { ok: false, error: 'datos', detalle: v.error, permanente: true };
  return conLock(function () {
    inicializarHojas();
    const sheet = hoja(HOJA_CONFIG);
    const filas = {};
    const n = sheet.getLastRow() - 1;
    if (n > 0) sheet.getRange(2, 1, n, 1).getValues().forEach(function (f, i) { filas[f[0]] = i + 2; });
    Object.keys(v.config).forEach(function (k) {
      const fila = filas[k] || sheet.getLastRow() + 1;
      filas[k] = fila;
      const rng = sheet.getRange(fila, 1, 1, 2);
      rng.setNumberFormats([['@', '@']]);
      rng.setValues([[k, JSON.stringify(v.config[k])]]);
    });
    const tomas = refrescarDerivados(hoja(HOJA_TOMAS), intervaloDe(req));
    return respuesta(tomas, req.dias);
  });
}

// ---------- Recordatorios y turnos en Google Calendar ----------
// Opcional: sin CALENDARIO_ID no se hace nada. Se activa ejecutando configurarCalendario() una vez.

function configurarCalendario() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('CALENDARIO_ID');
  if (id && CalendarApp.getCalendarById(id)) { console.log('Ya hay un calendario configurado: ' + id); return; }
  const cal = CalendarApp.createCalendar('Control de Tomas', { timeZone: TZ, summary: 'Recordatorios de la próxima toma y turnos del pediatra' });
  props.setProperty('CALENDARIO_ID', cal.getId());
  console.log('Calendario creado. Ahora, en Google Calendar: Configuración del calendario "Control de Tomas" > Compartir con personas específicas > agregá a tu pareja. Ella lo acepta y activa las notificaciones de ese calendario.');
}

function calendario() {
  const id = PropertiesService.getScriptProperties().getProperty('CALENDARIO_ID');
  return id ? CalendarApp.getCalendarById(id) : null;
}

// Mueve (o crea) dos eventos: "Próxima toma" a la hora de la próxima y "¿Se registró?" 30 min después.
// Nunca hace fallar un guardado: cualquier problema de Calendar solo se anota en el registro.
function programarRecordatorios(tomas, intervaloH) {
  try {
    const cal = calendario();
    if (!cal) return;
    const props = PropertiesService.getScriptProperties();
    const prox = proximaToma(tomas, intervaloH);
    const ahora = new Date();
    const inicio = prox ? Utilities.parseDate(prox.dia + ' ' + prox.hora, TZ, 'yyyy-MM-dd HH:mm') : null;
    const vigente = inicio && inicio.getTime() > ahora.getTime() - 60 * 60000;
    const poner = function (clave, titulo, desde, minutos, aviso) {
      const fin = new Date(desde.getTime() + minutos * 60000);
      let ev = null;
      const id = props.getProperty(clave);
      if (id) { try { ev = cal.getEventById(id); } catch (_) { ev = null; } }
      if (ev) { ev.setTime(desde, fin); ev.setTitle(titulo); }
      else { ev = cal.createEvent(titulo, desde, fin); props.setProperty(clave, ev.getId()); }
      ev.removeAllReminders();
      ev.addPopupReminder(aviso);
    };
    const quitar = function (clave) {
      const id = props.getProperty(clave);
      if (!id) return;
      try { const ev = cal.getEventById(id); if (ev) ev.deleteEvent(); } catch (_) { /* ya no estaba */ }
      props.deleteProperty(clave);
    };
    if (!vigente) { quitar('EVENTO_PROX'); quitar('EVENTO_AVISO'); return; }
    poner('EVENTO_PROX', 'Próxima toma', inicio, 10, 10);
    poner('EVENTO_AVISO', '¿Se registró la toma?', new Date(inicio.getTime() + 30 * 60000), 10, 0);
  } catch (err) {
    console.error('Calendar: ' + err);
  }
}

// Turno del pediatra: un evento por turno. Devuelve el id del evento para guardarlo en la columna EXTRA.
function calendarioTurno(reg, eventoId) {
  if (reg.tipo !== 'turno') return '';
  try {
    const cal = calendario();
    if (!cal) return eventoId || '';
    const desde = Utilities.parseDate(reg.dia + ' ' + reg.hora, TZ, 'yyyy-MM-dd HH:mm');
    const hasta = new Date(desde.getTime() + 30 * 60000);
    let ev = null;
    if (eventoId) { try { ev = cal.getEventById(eventoId); } catch (_) { ev = null; } }
    if (ev) { ev.setTime(desde, hasta); ev.setTitle('Turno: ' + reg.texto); }
    else { ev = cal.createEvent('Turno: ' + reg.texto, desde, hasta); }
    ev.removeAllReminders();
    ev.addPopupReminder(1440);
    ev.addPopupReminder(60);
    return ev.getId();
  } catch (err) {
    console.error('Calendar: ' + err);
    return eventoId || '';
  }
}

function calendarioQuitar(eventoId) {
  if (!eventoId) return;
  try { const cal = calendario(); const ev = cal && cal.getEventById(eventoId); if (ev) ev.deleteEvent(); } catch (_) { /* ya no estaba */ }
}
