import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('../docs/logica.js');

const toma = (id, dia, horaFin, ml = 0, horaInicio = '') => ({ id, dia, horaInicio, horaFin, ml });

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

test('programadas: cada toma = fin de la anterior + intervalo (la primera, vacía)', () => {
  const t = [toma('a1234567', '2026-12-17', '10:00'), toma('b1234567', '2026-12-17', '13:00'), toma('c1234567', '2026-12-17', '23:30')];
  assert.deepEqual(L.programadas(t, 3), { a1234567: '', b1234567: '13:00', c1234567: '16:00' });
  // una toma cargada tarde se intercala por hora, no por orden de carga
  const tarde = [...t, toma('d1234567', '2026-12-17', '11:00')];
  assert.deepEqual(L.programadas(tarde, 3), { a1234567: '', d1234567: '13:00', b1234567: '14:00', c1234567: '16:00' });
  assert.equal(L.programadas([toma('e1234567', '2026-12-18', '01:00'), toma('f1234567', '2026-12-17', '23:30')], 3).e1234567, '02:30'); // cruza la medianoche
});

test('duracionMin: sin inicio es null; cruza la medianoche', () => {
  assert.equal(L.duracionMin(toma('a1234567', '2026-12-17', '14:20', 0, '14:02')), 18);
  assert.equal(L.duracionMin(toma('a1234567', '2026-12-18', '00:10', 0, '23:50')), 20);
  assert.equal(L.duracionMin(toma('a1234567', '2026-12-17', '14:20')), null);
});

test('inicioSemana y diaSemana (semana de lunes a domingo)', () => {
  assert.equal(L.diaSemana('2026-12-14'), 0); // lunes
  assert.equal(L.diaSemana('2026-12-20'), 6); // domingo
  assert.equal(L.inicioSemana('2026-12-17'), '2026-12-14');
  assert.equal(L.inicioSemana('2026-12-14'), '2026-12-14');
  assert.equal(L.inicioSemana('2027-01-01'), '2026-12-28'); // cruza el año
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
  assert.deepEqual(v.toma, { id: 'abc-12345', dia: '2026-12-17', horaInicio: '', horaFin: '14:10', ml: 60 });
  assert.equal(v.intervaloH, 2.5);
});

test('validarToma: el inicio es opcional y puede ser del día anterior', () => {
  const base = { id: 'abc-12345', dia: '2026-12-18', horaFin: '00:10', ml: 0 };
  assert.equal(L.validarToma({ ...base, horaInicio: '23:50' }).toma.horaInicio, '23:50');
  assert.equal(L.validarToma({ ...base, horaInicio: '' }).ok, true);
  assert.equal(L.validarToma({ ...base }).toma.horaInicio, '');
  // editar una toma vieja sin tocar su fecha: sin ventana de fechas
  assert.equal(L.validarToma({ ...base, dia: '2026-01-05' }).ok, true);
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
    { ...base, horaInicio: '25:00' },
    { ...base, horaInicio: '<b>' },
    { ...base, horaInicio: '08:00' },              // 6 h 10 min antes del fin: tipeo
    null,
  ];
  for (const m of malos) assert.equal(L.validarToma(m, hoy).ok, false, JSON.stringify(m));
});

test('resumenPorDia: solo-teta vs complemento, duración e intervalo medio', () => {
  const r = L.resumenPorDia([
    toma('a1234567', '2026-12-17', '08:00', 0, '07:40'),
    toma('b1234567', '2026-12-17', '11:00', 60, '10:50'),
    toma('c1234567', '2026-12-17', '14:00', 90),
    toma('d1234567', '2026-12-16', '23:00', 0),
  ]);
  assert.deepEqual(r[0], {
    dia: '2026-12-17', totalTomas: 3, soloTeta: 1, conComplemento: 2, totalMl: 150, promedioMl: 75,
    primeraToma: '08:00', ultimaToma: '14:00',
    duracionMediaMin: 15,    // (20 + 10) / 2: solo cuentan las tomas que tienen inicio
    intervaloMedioMin: 300,  // (23:00→08:00 = 540, 180, 180) / 3
  });
  assert.equal(r[1].dia, '2026-12-16'); // más nuevo primero
  assert.equal(r[1].promedioMl, 0);
  assert.equal(r[1].duracionMediaMin, null);
  assert.equal(r[1].intervaloMedioMin, null);
});

test('intervalo medio ignora huecos de más de 12 h', () => {
  const r = L.resumenPorDia([toma('a1234567', '2026-12-15', '08:00'), toma('b1234567', '2026-12-17', '08:00'), toma('c1234567', '2026-12-17', '11:00')]);
  assert.equal(r[0].intervaloMedioMin, 180); // el salto de 48 h no entra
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
