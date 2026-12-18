// Prueba la API (Codigo.gs + Logica.gs) contra una planilla falsa en memoria.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const leer = (f) => readFileSync(new URL('../servidor/' + f, import.meta.url), 'utf8');
const TZ = 'America/Argentina/Buenos_Aires';

// ---- Planilla falsa: solo lo que usa Codigo.gs ----
class Hoja {
  constructor(nombre) { this.nombre = nombre; this.filas = []; this.formatos = new Map(); }
  getName() { return this.nombre; }
  setName(n) { this.nombre = n; }
  getLastRow() { let n = this.filas.length; while (n && this.filas[n - 1].every((c) => c === '')) n--; return n; }
  setFrozenRows() {}
  deleteRow(r) { this.filas.splice(r - 1, 1); }
  getRange(r, c, nr = 1, nc = 1) {
    const h = this;
    const get = (i, j) => (h.filas[r - 1 + i] || [])[c - 1 + j] ?? '';
    const texto = (v, i, j) => {
      const f = h.formatos.get((r + i) + ',' + (c + j));
      return v === '' ? '' : f === '@' ? String(v) : v;
    };
    return {
      getValue: () => texto(get(0, 0), 0, 0),
      setValue(v) { return this.setValues([[v]]); },
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => texto(get(i, j), i, j))),
      getDisplayValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => String(get(i, j)))),
      setValues(vals) {
        vals.forEach((fila, i) => fila.forEach((v, j) => {
          while (h.filas.length < r + i) h.filas.push([]);
          const f = h.filas[r - 1 + i];
          while (f.length < c + j) f.push('');
          f[c - 1 + j] = v;
        }));
        return this;
      },
      setNumberFormat(fmt) { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) h.formatos.set((r + i) + ',' + (c + j), fmt); return this; },
      setNumberFormats(fm) { fm.forEach((fila, i) => fila.forEach((x, j) => h.formatos.set((r + i) + ',' + (c + j), x))); return this; },
      clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (h.filas[r - 1 + i]) h.filas[r - 1 + i][c - 1 + j] = ''; return this; },
      setFontWeight() { return this; },
    };
  }
}

function crearEntorno({ clave = 'k'.repeat(64), hoy = '2026-12-17T15:00:00-03:00' } = {}) {
  const hojas = [new Hoja('Hoja 1')];
  const ss = {
    getSpreadsheetTimeZone: () => TZ, setSpreadsheetTimeZone() {},
    getSheets: () => hojas,
    getSheetByName: (n) => hojas.find((h) => h.nombre === n) || null,
    insertSheet(n) { const h = new Hoja(n); hojas.push(h); return h; },
  };
  let n = 0;
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k === 'CLAVE' ? clave : null), setProperty() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ s, setMimeType() { return this; } }) },
    Utilities: {
      getUuid: () => '00000000-0000-4000-8000-' + String(++n).padStart(12, '0'),
      formatDate(d, _tz, fmt) {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
          .formatToParts(d).map((x) => [x.type, x.value]));
        return fmt === 'yyyy-MM-dd' ? `${p.year}-${p.month}-${p.day}` : `${p.hour}:${p.minute}`;
      },
    },
    console: { log() {}, error() {} },
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [hoy])); } },
  };
  vm.createContext(ctx);
  vm.runInContext(leer('Logica.gs') + '\n' + leer('Codigo.gs'), ctx);
  const llamar = (cuerpo) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ clave, ...cuerpo }) } }).s);
  return { ctx, ss, hojas, llamar, clave };
}

const toma = (id, horaFin, ml = 0, dia = '2026-12-17', horaInicio = '') => ({ accion: 'crear', id, dia, horaInicio, horaFin, ml });

test('rechaza peticiones sin clave o con clave mala', () => {
  const { ctx } = crearEntorno();
  const post = (c) => JSON.parse(ctx.doPost({ postData: { contents: c } }).s);
  assert.equal(post(JSON.stringify({ accion: 'listar' })).error, 'clave');
  assert.equal(post(JSON.stringify({ accion: 'listar', clave: 'x' })).error, 'clave');
  assert.equal(post('no es json').error, 'peticion');
});

test('rechaza todo si el script no tiene CLAVE configurada', () => {
  const { ctx } = crearEntorno({ clave: '' });
  const r = JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ accion: 'listar', clave: '' }) } }).s);
  assert.equal(r.error, 'clave');
});

test('crear guarda la toma, numera y arma Mediciones', () => {
  const { llamar, ss } = crearEntorno();
  let r = llamar(toma('toma-0001', '08:00', 0));
  assert.equal(r.ok, true);
  r = llamar(toma('toma-0002', '11:10', 60));
  assert.deepEqual(r.tomas.map((t) => [t.id, t.horaFin, t.ml]), [['toma-0001', '08:00', 0], ['toma-0002', '11:10', 60]]);

  const tomas = ss.getSheetByName('Tomas').filas;
  assert.deepEqual(tomas[1], ['2026-12-17', 1, '', '08:00', 0, 'toma-0001', '']);
  assert.deepEqual(tomas[2], ['2026-12-17', 2, '11:00', '11:10', 60, 'toma-0002', '']); // calculada = fin anterior (08:00) + 3 h
  const med = ss.getSheetByName('Mediciones').filas;
  assert.deepEqual(med[1], ['2026-12-17', 2, 1, 1, 60, 60, '08:00', '11:10']);
});

test('reintentar la misma toma no la duplica', () => {
  const { llamar } = crearEntorno();
  llamar(toma('toma-0001', '08:00'));
  const r = llamar(toma('toma-0001', '08:00'));
  assert.equal(r.ok, true);
  assert.equal(r.tomas.length, 1);
});

test('una toma cargada tarde se numera y calcula en orden cronológico', () => {
  const { llamar, ss } = crearEntorno();
  llamar(toma('toma-0001', '08:00'));
  llamar(toma('toma-0003', '14:00'));
  llamar(toma('toma-0002', '11:00')); // se cargó después pero es del medio
  const f = ss.getSheetByName('Tomas').filas;
  assert.deepEqual(f.slice(1).map((x) => [x[5], x[1]]), [['toma-0001', 1], ['toma-0003', 3], ['toma-0002', 2]]);
});

test('datos inválidos se rechazan y no tocan la planilla', () => {
  const { llamar, ss } = crearEntorno();
  for (const mala of [
    { ...toma('toma-0001', '99:99') },
    { ...toma('toma-0001', '10:00', 9999) },
    { ...toma('toma-0001', '10:00'), dia: '=HYPERLINK("http://x")' },
    { ...toma('toma-0001', '10:00'), dia: '2062-12-17' },
    { ...toma('x', '10:00') },
  ]) {
    const r = llamar(mala);
    assert.equal(r.ok, false);
    assert.equal(r.permanente, true);
  }
  assert.equal(ss.getSheetByName('Tomas').getLastRow(), 1); // solo el encabezado
});

test('borrar va por ID, no por número de fila: otro celular no borra la toma equivocada', () => {
  const { llamar } = crearEntorno();
  ['toma-0001', 'toma-0002', 'toma-0003'].forEach((id, i) => llamar(toma(id, `0${8 + i}:00`)));
  // "Papá" borra la toma 1; "Mamá" todavía ve la lista vieja y borra la toma 3 por su ID.
  llamar({ accion: 'borrar', id: 'toma-0001' });
  const r = llamar({ accion: 'borrar', id: 'toma-0003' });
  assert.deepEqual(r.tomas.map((t) => t.id), ['toma-0002']);
  // borrar algo que ya no existe no rompe ni borra otra cosa
  assert.deepEqual(llamar({ accion: 'borrar', id: 'toma-0003' }).tomas.map((t) => t.id), ['toma-0002']);
});

test('borrar renumera y actualiza Mediciones', () => {
  const { llamar, ss } = crearEntorno();
  llamar(toma('toma-0001', '08:00', 0));
  llamar(toma('toma-0002', '11:00', 60));
  llamar({ accion: 'borrar', id: 'toma-0001' });
  assert.equal(ss.getSheetByName('Tomas').filas[1][1], 1);
  assert.deepEqual(ss.getSheetByName('Mediciones').filas[1], ['2026-12-17', 1, 0, 1, 60, 60, '11:00', '11:00']);
});

test('listar migra una planilla vieja: horas como fecha de Sheets, sin ID, fecha dd/mm/aaaa', () => {
  const { llamar, ss } = crearEntorno();
  llamar({ accion: 'listar' });
  const h = ss.getSheetByName('Tomas');
  // Filas como las dejaba la versión anterior (5 columnas, sin ID)
  h.filas.push(['17/12/2026', 1, '17:10', '14:10', 0], ['2026-12-17', 2, '20:10', '2:30:00 p. m.', 90]);
  const r = llamar({ accion: 'listar' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.tomas.map((t) => [t.dia, t.horaFin, t.ml]), [['2026-12-17', '14:10', 0], ['2026-12-17', '14:30', 90]]);
  assert.ok(r.tomas.every((t) => /^[0-9a-f-]{36}$/.test(t.id)), 'todas tienen ID');
  assert.deepEqual(llamar({ accion: 'listar' }).tomas.map((t) => t.id), r.tomas.map((t) => t.id)); // los IDs quedan fijos
});

test('listar solo devuelve los últimos 60 días', () => {
  const { llamar, ss } = crearEntorno();
  llamar(toma('toma-0001', '08:00'));
  // Una toma vieja (100 días atrás) escrita directo en la planilla
  ss.getSheetByName('Tomas').filas.push(['2026-09-08', 1, '', '09:00', 30, 'toma-vieja']);
  const r = llamar({ accion: 'listar' });
  assert.equal(r.hoy, '2026-12-17');
  assert.deepEqual(r.tomas.map((t) => t.id), ['toma-0001']);
});

test('crear guarda la hora de inicio y la devuelve', () => {
  const { llamar, ss } = crearEntorno();
  const r = llamar(toma('toma-0001', '14:20', 60, '2026-12-17', '14:02'));
  assert.equal(r.tomas[0].horaInicio, '14:02');
  assert.equal(ss.getSheetByName('Tomas').filas[1][6], '14:02');
  assert.equal(llamar(toma('toma-0002', '17:30', 0, '2026-12-17', '99:99')).ok, false);
});

test('editar corrige día, inicio, fin y ml; renumera, recalcula la programada y Mediciones', () => {
  const { llamar, ss } = crearEntorno();
  llamar(toma('toma-0001', '08:00', 0));
  llamar(toma('toma-0002', '11:10', 60));
  // Se había cargado mal: era a las 11:40, con inicio 11:25 y 90 ml
  const r = llamar({ accion: 'editar', id: 'toma-0002', dia: '2026-12-17', horaInicio: '11:25', horaFin: '11:40', ml: 90 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.tomas.find((t) => t.id === 'toma-0002'), { id: 'toma-0002', dia: '2026-12-17', horaInicio: '11:25', horaFin: '11:40', ml: 90 });
  const f = ss.getSheetByName('Tomas').filas;
  assert.deepEqual(f[2], ['2026-12-17', 2, '11:00', '11:40', 90, 'toma-0002', '11:25']);
  assert.deepEqual(ss.getSheetByName('Mediciones').filas[1], ['2026-12-17', 2, 1, 1, 90, 90, '08:00', '11:40']);
});

test('editar la fecha mueve la toma a otro día y renumera ambos', () => {
  const { llamar, ss } = crearEntorno();
  llamar(toma('toma-0001', '08:00', 0));
  llamar(toma('toma-0002', '23:30', 0));
  llamar({ accion: 'editar', id: 'toma-0002', dia: '2026-12-16', horaInicio: '', horaFin: '23:30', ml: 0 });
  const f = ss.getSheetByName('Tomas').filas;
  assert.deepEqual(f.slice(1).map((x) => [x[5], x[0], x[1]]), [['toma-0001', '2026-12-17', 1], ['toma-0002', '2026-12-16', 1]]);
});

test('editar: se puede corregir una toma vieja sin cambiar su fecha, pero no mudarla a una fecha absurda', () => {
  const { llamar, ss } = crearEntorno();
  llamar({ accion: 'listar' });
  ss.getSheetByName('Tomas').filas.push(['2026-09-08', 1, '', '09:00', 30, 'toma-vieja', '']);
  assert.equal(llamar({ accion: 'editar', id: 'toma-vieja', dia: '2026-09-08', horaInicio: '', horaFin: '09:10', ml: 30 }).ok, true);
  const mala = llamar({ accion: 'editar', id: 'toma-vieja', dia: '2062-09-08', horaInicio: '', horaFin: '09:10', ml: 30 });
  assert.equal(mala.ok, false);
  assert.equal(mala.permanente, true);
});

test('editar con datos inválidos o una toma que no existe no toca la planilla', () => {
  const { llamar, ss } = crearEntorno();
  llamar(toma('toma-0001', '08:00', 0));
  const antes = JSON.stringify(ss.getSheetByName('Tomas').filas);
  for (const m of [
    { id: 'toma-0001', dia: '2026-12-17', horaFin: '25:00', ml: 0 },
    { id: 'toma-0001', dia: '2026-12-17', horaFin: '08:00', ml: 900 },
    { id: 'toma-0001', dia: '=1+1', horaFin: '08:00', ml: 0 },
  ]) assert.equal(llamar({ accion: 'editar', ...m }).ok, false);
  const fantasma = llamar({ accion: 'editar', id: 'toma-9999', dia: '2026-12-17', horaFin: '08:00', ml: 0 });
  assert.equal(fantasma.error, 'no_existe');
  assert.equal(fantasma.permanente, true);
  assert.equal(JSON.stringify(ss.getSheetByName('Tomas').filas), antes);
});

test('editar es idempotente: repetir la misma edición da el mismo resultado', () => {
  const { llamar } = crearEntorno();
  llamar(toma('toma-0001', '08:00', 0));
  const e = { accion: 'editar', id: 'toma-0001', dia: '2026-12-17', horaInicio: '07:50', horaFin: '08:05', ml: 30 };
  assert.deepEqual(llamar(e).tomas, llamar(e).tomas);
});

test('listar acepta la ventana de días y avisa si hay tomas más viejas', () => {
  const { llamar, ss } = crearEntorno();
  llamar(toma('toma-0001', '08:00'));
  ss.getSheetByName('Tomas').filas.push(['2026-09-08', 1, '', '09:00', 30, 'toma-vieja', '']); // 100 días atrás
  const corta = llamar({ accion: 'listar' });
  assert.equal(corta.hayMas, true);
  assert.equal(corta.desde, '2026-10-18');
  assert.deepEqual(corta.tomas.map((t) => t.id), ['toma-0001']);
  const larga = llamar({ accion: 'listar', dias: 200 });
  assert.equal(larga.hayMas, false);
  assert.deepEqual(larga.tomas.map((t) => t.id).sort(), ['toma-0001', 'toma-vieja']);
  assert.equal(llamar({ accion: 'listar', dias: 99999 }).desde, '2025-11-12'); // tope de 400 días
});
