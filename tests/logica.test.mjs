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
  assert.deepEqual(v.toma, { id: 'abc-12345', dia: '2026-12-17', horaInicio: '', horaFin: '14:10', ml: 60, lado: '', minI: 0, minD: 0 });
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

// ---------- Etapa 2: lado, intervalo sugerido, métricas, registros ----------
const T = (id, dia, horaFin, extra = {}) => ({ id, dia, horaInicio: '', horaFin, ml: 0, lado: '', minI: 0, minD: 0, ...extra });

test('ladoSugerido: el contrario al de la última toma con lado', () => {
  assert.equal(L.ladoSugerido([]), '');
  assert.equal(L.ladoSugerido([T('a', '2026-12-17', '08:00', { lado: 'I' })]), 'D');
  assert.equal(L.ladoSugerido([T('a', '2026-12-17', '08:00', { lado: 'I' }), T('b', '2026-12-17', '11:00', { lado: 'D' }), T('c', '2026-12-17', '14:00')]), 'I');
  assert.equal(L.ladoSugerido([T('a', '2026-12-17', '08:00', { lado: 'A', minI: 5, minD: 12 })]), 'I');
});

test('intervaloSugerido: mediana de los últimos 3 días a 15 min; null con pocos datos', () => {
  const hoy = '2026-12-17';
  const dia = (d, horas) => horas.map((h, i) => T(d + h, d, h));
  const pocos = dia('2026-12-17', ['08:00', '11:00', '14:00']);
  assert.equal(L.intervaloSugerido(pocos, hoy), null);
  const muchos = dia('2026-12-16', ['06:00', '08:40', '11:20', '14:00', '16:40']).concat(dia('2026-12-17', ['08:00', '10:40']));
  assert.equal(L.intervaloSugerido(muchos, hoy), 2.75);   // 160 min -> 165 min
  assert.equal(L.intervaloEfectivo({ intervaloModo: 'fijo', intervaloH: 3 }, muchos, hoy), 3);
  assert.equal(L.intervaloEfectivo({ intervaloModo: 'sugerido', intervaloH: 3 }, muchos, hoy), 2.75);
  assert.equal(L.intervaloEfectivo({ intervaloModo: 'sugerido', intervaloH: 3.5 }, pocos, hoy), 3.5);
});

test('porFranja cuenta por madrugada / mañana / tarde / noche', () => {
  const ts = [T('a', '2026-12-17', '03:00'), T('b', '2026-12-17', '07:00'), T('c', '2026-12-17', '13:00'), T('d', '2026-12-17', '19:59'), T('e', '2026-12-17', '20:00'), T('f', '2026-12-10', '08:00')];
  const r = L.porFranja(ts, '2026-12-17', '2026-12-17');
  assert.deepEqual(r.total, { madrugada: 1, manana: 1, tarde: 2, noche: 1 });
  assert.equal(r.dias, 1);
});

test('avisoRacha avisa cuando hoy lleva 2 o más tomas menos (o más) que el promedio a esa hora', () => {
  const horas = ['06:00', '09:00', '12:00', '15:00'];
  const previos = [];
  for (let d = 10; d <= 16; d++) horas.forEach((h) => previos.push(T('p' + d + h, '2026-12-' + d, h)));
  const ahora = { dia: '2026-12-17', hora: '16:00' };
  assert.deepEqual(L.avisoRacha(previos.concat([T('h1', '2026-12-17', '09:00')]), ahora), { tipo: 'menos', hoy: 1, esperado: 4 });
  assert.equal(L.avisoRacha(previos.concat(horas.map((h) => T('h' + h, '2026-12-17', h))), ahora), null);
  assert.equal(L.avisoRacha(previos.slice(0, 8), ahora), null);   // pocos días de datos
});

test('intervaloPorSemana', () => {
  const ts = [T('a', '2026-12-07', '08:00'), T('b', '2026-12-07', '11:00'), T('c', '2026-12-14', '08:00'), T('d', '2026-12-14', '10:00')];
  assert.deepEqual(L.intervaloPorSemana(ts), [{ semana: '2026-12-07', minutos: 180, n: 1 }, { semana: '2026-12-14', minutos: 120, n: 1 }]);
});

const R = (id, tipo, dia, extra = {}) => ({ id, tipo, dia, hora: '', horaFin: '', valor: 0, texto: '', texto2: '', ...extra });

test('validarRegistro: reglas por tipo', () => {
  const hoy = L.diaADias('2026-12-17');
  const base = { id: 'reg-00001', dia: '2026-12-17' };
  assert.equal(L.validarRegistro({ ...base, tipo: 'panal', hora: '10:00', texto: 'caca' }, hoy).ok, true);
  assert.equal(L.validarRegistro({ ...base, tipo: 'sueno', hora: '22:00', horaFin: '06:00' }, hoy).ok, true);
  assert.equal(L.validarRegistro({ ...base, tipo: 'sueno', hora: '22:00', horaFin: '15:00' }, hoy).ok, false);   // 17 h
  assert.equal(L.validarRegistro({ ...base, tipo: 'episodio', hora: '22:00', texto: 'colico' }, hoy).ok, true);
  assert.equal(L.validarRegistro({ ...base, tipo: 'temperatura', hora: '22:00', valor: 385 }, hoy).reg.valor, 385);
  assert.equal(L.validarRegistro({ ...base, tipo: 'turno', dia: '2027-01-20', hora: '10:00', texto: 'Control' }, hoy).ok, true);
  assert.equal(L.validarRegistro({ ...base, tipo: 'turno', dia: '2029-01-20', hora: '10:00', texto: 'Control' }, hoy).ok, false);
  assert.equal(L.validarRegistro({ ...base, tipo: 'nota', texto: 'ok\u0007' }, hoy).ok, false);   // caracteres de control
  assert.equal(L.validarRegistro({ ...base, tipo: 'peso', valor: 3500, texto: 'x' }, hoy).ok, false);
  assert.equal(L.validarRegistro({ ...base, tipo: 'nota', texto: 'x', texto2: 'y' }, hoy).ok, false);
  assert.equal(L.validarRegistro({ ...base, tipo: 'constructor', texto: 'x' }, hoy).ok, false);
});

test('panalesPorDia y suenoPorDia', () => {
  const rs = [R('a', 'panal', '2026-12-17', { texto: 'pis' }), R('b', 'panal', '2026-12-17', { texto: 'ambos' }), R('c', 'panal', '2026-12-17', { texto: 'caca' }),
    R('d', 'sueno', '2026-12-17', { hora: '22:00', horaFin: '02:30' }), R('e', 'sueno', '2026-12-17', { hora: '13:00', horaFin: '14:00' })];
  assert.deepEqual(L.panalesPorDia(rs)['2026-12-17'], { pis: 1, caca: 1, ambos: 1, mojados: 2, sucios: 2, total: 3 });
  assert.deepEqual(L.suenoPorDia(rs), { '2026-12-17': 330 });
});

test('edadDe y medicadoHoy', () => {
  assert.deepEqual(L.edadDe('2026-10-17', '2026-12-17'), { dias: 61, meses: 2 });
  assert.deepEqual(L.edadDe('2026-10-18', '2026-12-17'), { dias: 60, meses: 1 });
  assert.equal(L.edadDe('', '2026-12-17'), null);
  assert.equal(L.medicadoHoy([R('a', 'medicacion', '2026-12-17', { texto: 'Vitamina D' })], 'Vitamina D', '2026-12-17'), true);
  assert.equal(L.medicadoHoy([R('a', 'medicacion', '2026-12-16', { texto: 'Vitamina D' })], 'Vitamina D', '2026-12-17'), false);
});

test('resumenSemana junta tomas, pañales, sueño y alimentos de lunes a domingo', () => {
  const ts = [T('a', '2026-12-14', '08:00'), T('b', '2026-12-14', '11:00', { ml: 60 }), T('c', '2026-12-15', '08:00')];
  const rs = [R('p1', 'panal', '2026-12-14', { texto: 'pis' }), R('p2', 'panal', '2026-12-14', { texto: 'caca' }),
    R('s1', 'sueno', '2026-12-14', { hora: '13:00', horaFin: '15:00' }), R('t1', 'temperatura', '2026-12-15', { valor: 376 }),
    R('al', 'alimento', '2026-12-16', { texto: 'Zapallo', texto2: 'Bien' }), R('q', 'pregunta', '2026-12-10', { texto: '¿Vitamina D?' }),
    R('w', 'peso', '2026-12-01', { valor: 5000 })];
  const r = L.resumenSemana(ts, rs, '2026-12-14');
  assert.equal(r.fin, '2026-12-20');
  assert.equal(r.tomasTotal, 3);
  assert.equal(r.pctSoloTeta, 67);
  assert.equal(r.tomasPorDia, 1.5);
  assert.equal(r.mojadosPorDia, 1); assert.equal(r.suciosPorDia, 1);
  assert.equal(r.suenoHorasPorDia, 2);
  assert.equal(r.tempMax, 376);
  assert.equal(r.pesoUltimo.valor, 5000);
  assert.deepEqual(r.alimentos, [{ alimento: 'Zapallo', reaccion: 'Bien' }]);
  assert.deepEqual(r.preguntas, ['¿Vitamina D?']);
});

test('edadCurvaMeses corrige la edad de los prematuros (menos de 37 semanas)', () => {
  const m = (sem) => L.edadCurvaMeses('2026-06-01', sem, '2026-12-01');
  assert.ok(Math.abs(m('') - 183 / 30.4375) < 1e-9);          // de término
  assert.ok(Math.abs(m(38) - 183 / 30.4375) < 1e-9);          // 37 o más: no se corrige
  assert.ok(Math.abs(m(32) - (183 - 56) / 30.4375) < 1e-9);   // 8 semanas antes
  assert.ok(L.edadCurvaMeses('2026-12-01', 30, '2026-12-10') < 0);
  assert.equal(L.edadCurvaMeses('', 32, '2026-12-01'), null);
});
test('validarConfig acepta semanas de gestación entre 24 y 42 o vacío', () => {
  assert.equal(L.validarConfig({ semanas: 32 }).config.semanas, 32);
  assert.equal(L.validarConfig({ semanas: '36' }).config.semanas, 36);
  assert.equal(L.validarConfig({ semanas: '' }).config.semanas, '');
  for (const x of [20, 45, 33.5, 'abc']) assert.equal(L.validarConfig({ semanas: x }).ok, false);
});

test('una toma es de teta o de mamadera: con ml no puede tener lado ni minutos de teta', () => {
  const base = { id: 'abc-12345', dia: '2026-12-17', horaFin: '14:10' };
  assert.equal(L.validarToma({ ...base, ml: 60, lado: 'I' }).ok, false);
  assert.equal(L.validarToma({ ...base, ml: 60, minD: 5 }).ok, false);
  assert.equal(L.validarToma({ ...base, ml: 60 }).ok, true);
  assert.equal(L.validarToma({ ...base, ml: 0, lado: 'I', minI: 9 }).ok, true);
});

test('esFuturo: 23:50 de hoy cargado a las 00:10 es futuro; la de ayer no', () => {
  const ahora = { dia: '2026-12-18', hora: '00:10' };
  assert.equal(L.esFuturo('2026-12-18', '23:50', ahora), true);
  assert.equal(L.esFuturo('2026-12-17', '23:50', ahora), false);
  assert.equal(L.esFuturo('2026-12-18', '00:14', ahora), false); // margen de reloj
});

test('lo que llega del servidor se limpia: sin HTML en números ni filas ilegibles', () => {
  const [t, ...resto] = L.limpiarTomas([
    { id: 'a', dia: '2026-12-17', horaFin: '08:00', ml: '<img src=x>', minI: '<b>', lado: '<i>' },
    { id: 'b', dia: '<script>', horaFin: '08:00' },
  ]);
  assert.equal(resto.length, 0);
  assert.deepEqual([t.ml, t.minI, t.lado], [0, 0, '']);
  const regs = L.limpiarRegistros([
    { id: '7', tipo: 'panal', dia: '2026-12-17', hora: '10:00', texto: 'pis' },
    { id: '8', tipo: 'inventado', dia: '2026-12-17' },
  ]);
  assert.deepEqual(regs.map((r) => r.id), ['7']);
  assert.equal(L.limpiarConfig({ intervaloH: '<x>', sexo: 'F' }).intervaloH, 3);
});

test('resumen semanal: el día en curso no baja los promedios', () => {
  const toma = (dia, i) => ({ id: dia + i, dia, horaInicio: '', horaFin: `0${i}:00`, ml: 0 });
  const tomas = [1, 2, 3, 4].map((i) => toma('2026-12-14', i)).concat([toma('2026-12-15', 1)]);
  assert.equal(L.resumenSemana(tomas, [], '2026-12-14', '2026-12-15').tomasPorDia, 4);
  const soloHoy = L.resumenSemana([toma('2026-12-15', 1)], [], '2026-12-14', '2026-12-15');
  assert.deepEqual([soloHoy.tomasPorDia, soloHoy.parcial], [1, true]);
});
