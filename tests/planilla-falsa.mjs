// Planilla falsa en memoria + Codigo.gs y Logica.gs reales. La usan los tests del servidor y los de interfaz.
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

export function crearEntorno({ clave = 'k'.repeat(64), hoy = '2026-12-17T15:00:00-03:00' } = {}) {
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
