import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('../docs/logica.js');

const toma = (id, dia, horaFin, ml = 0) => ({ id, dia, horaFin, ml });

test('sumarMinutos cruza la medianoche, el mes y el año', () => {
  assert.deepEqual(L.sumarMinutos('2026-12-17', '23:30', 180), { dia: '2026-12-18', hora: '02:30' });
  assert.deepEqual(L.sumarMinutos('2026-12-31', '22:00', 180), { dia: '2027-01-01', hora: '01:00' });
  assert.deepEqual(L.sumarMinutos('2028-02-28', '23:59', 1), { dia: '2028-02-29', hora: '00:00' });
  assert.deepEqual(L.sumarMinutos('2026-12-17', '00:10', -20), { dia: '2026-12-16', hora: '23:50' });
});

test('la próxima toma sale de la HORA DE FIN de la última, no del inicio', () => {
  // Empezó 13:40, terminó 14:10: la próxima es 17:10 (no 16:40).
  const t = [toma('a1234567', '2026-12-17', '14:10')];
  assert.deepEqual(L.proximaToma(t, 3), { dia: '2026-12-17', hora: '17:10' });
});

test('la última es la más reciente por fecha y hora, no la última fila', () => {
  const t = [
    toma('a1234567', '2026-12-17', '14:10'),
    toma('b1234567', '2026-12-16', '23:50'), // cargada tarde, es anterior
  ];
  assert.equal(L.ultimaToma(t).id, 'a1234567');
  assert.deepEqual(L.proximaToma(t, 3), { dia: '2026-12-17', hora: '17:10' });
});

test('próxima toma de una toma de la noche cae al día siguiente', () => {
  const t = [toma('a1234567', '2026-12-17', '23:30')];
  assert.deepEqual(L.proximaToma(t, 3), { dia: '2026-12-18', hora: '02:30' });
});

test('sin tomas no hay próxima', () => {
  assert.equal(L.proximaToma([], 3), null);
  assert.equal(L.ultimaToma([]), null);
});

test('minutosHasta: positivo antes de la hora, negativo después', () => {
  const p = { dia: '2026-12-17', hora: '17:10' };
  assert.equal(L.minutosHasta(p, { dia: '2026-12-17', hora: '16:00' }), 70);
  assert.equal(L.minutosHasta(p, { dia: '2026-12-17', hora: '17:30' }), -20);
  assert.equal(L.minutosHasta(p, { dia: '2026-12-16', hora: '23:10' }), 1080);
});

test('horaCalculada usa la toma anterior por fecha y hora', () => {
  const t = [toma('a1234567', '2026-12-17', '10:00'), toma('b1234567', '2026-12-17', '13:00')];
  assert.equal(L.horaCalculada(t, toma('c1234567', '2026-12-17', '13:20'), 3), '16:00');
  assert.equal(L.horaCalculada(t, toma('d1234567', '2026-12-17', '11:00'), 3), '13:00'); // se cargó tarde
  assert.equal(L.horaCalculada(t, toma('e1234567', '2026-12-17', '08:00'), 3), '');
});

test('numerar cuenta por día y en orden cronológico', () => {
  const t = [
    toma('a1234567', '2026-12-17', '13:00'),
    toma('b1234567', '2026-12-17', '10:00'),
    toma('c1234567', '2026-12-16', '23:00'),
  ];
  assert.deepEqual(L.numerar(t), { b1234567: 1, a1234567: 2, c1234567: 1 });
});

test('validarToma acepta una toma correcta y normaliza ml', () => {
  const v = L.validarToma({ id: 'abc-12345', dia: '2026-12-17', horaFin: '14:10', ml: '60', intervaloH: 2.5 }, L.diaADias('2026-12-17'));
  assert.equal(v.ok, true);
  assert.deepEqual(v.toma, { id: 'abc-12345', dia: '2026-12-17', horaFin: '14:10', ml: 60 });
  assert.equal(v.intervaloH, 2.5);
});

test('validarToma rechaza lo que podría romper la planilla o la pantalla', () => {
  const base = { id: 'abc-12345', dia: '2026-12-17', horaFin: '14:10', ml: 0 };
  const hoy = L.diaADias('2026-12-17');
  const malos = [
    { ...base, horaFin: '24:00' },
    { ...base, horaFin: '<img src=x onerror=alert(1)>' },
    { ...base, dia: '=IMPORTXML("http://x")' },
    { ...base, dia: '2026-02-31' },
    { ...base, ml: 501 },
    { ...base, ml: -5 },
    { ...base, ml: 'abc' },
    { ...base, ml: undefined },
    { ...base, ml: 2.5 },
    { ...base, id: 'x' },
    { ...base, id: '<script>alert(1)</script>' },
    { ...base, dia: '2062-12-17' },                // typo de año: rompería la "última toma"
    { ...base, dia: '2026-10-01' },                // más de 30 días atrás
    { ...base, intervaloH: 99 },
    null,
  ];
  for (const m of malos) assert.equal(L.validarToma(m, hoy).ok, false, JSON.stringify(m));
});

test('resumenPorDia cuenta solo-teta y complemento', () => {
  const r = L.resumenPorDia([
    toma('a1234567', '2026-12-17', '08:00', 0),
    toma('b1234567', '2026-12-17', '11:00', 60),
    toma('c1234567', '2026-12-17', '14:00', 90),
    toma('d1234567', '2026-12-16', '23:00', 0),
  ]);
  assert.deepEqual(r[0], { dia: '2026-12-17', totalTomas: 3, soloTeta: 1, conComplemento: 2, totalMl: 150, promedioMl: 75, primeraToma: '08:00', ultimaToma: '14:00' });
  assert.equal(r[1].dia, '2026-12-16'); // más nuevo primero
  assert.equal(r[1].promedioMl, 0);
});

test('leerHora entiende lo que Sheets muestra, 24 h o AM/PM', () => {
  assert.equal(L.leerHora('14:30'), '14:30');
  assert.equal(L.leerHora('14:30:00'), '14:30');
  assert.equal(L.leerHora('2:30:00 p. m.'), '14:30');
  assert.equal(L.leerHora('12:05 AM'), '00:05');
  assert.equal(L.leerHora('12:05 PM'), '12:05');
  assert.equal(L.leerHora('9:05'), '09:05');
  assert.equal(L.leerHora(''), '');
  assert.equal(L.leerHora('basura'), '');
  assert.equal(L.leerHora('25:00'), '');
});

test('leerDia entiende ISO y dd/mm/aaaa', () => {
  assert.equal(L.leerDia('2026-12-17'), '2026-12-17');
  assert.equal(L.leerDia('17/12/2026'), '2026-12-17');
  assert.equal(L.leerDia('1/2/2026'), '2026-02-01');
  assert.equal(L.leerDia('31/02/2026'), '');
  assert.equal(L.leerDia('hola'), '');
});
