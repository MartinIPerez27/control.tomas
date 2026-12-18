import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const S = createRequire(import.meta.url)('../docs/salud.js');

test('curvas OMS: la mediana del peso al año coincide con la tabla y el percentil es 50', () => {
  assert.ok(Math.abs(S.curvaOMS('peso', 'M', 12, 'p50') - 9.646) < 1e-6);
  assert.ok(Math.abs(S.percentilOMS('peso', 'M', 12, 9.646).p - 50) < 0.01);
  assert.ok(Math.abs(S.curvaOMS('talla', 'F', 0, 'p50') - 49.1477) < 1e-3);
});
test('percentiles: p3 y p97 de peso de varón a los 6 meses dan percentiles cercanos a 3 y 97', () => {
  const p3 = S.curvaOMS('peso', 'M', 6, 'p3'), p97 = S.curvaOMS('peso', 'M', 6, 'p97');
  assert.ok(Math.abs(S.percentilOMS('peso', 'M', 6, p3).p - 3) < 0.2);
  assert.ok(Math.abs(S.percentilOMS('peso', 'M', 6, p97).p - 97) < 0.2);
  assert.ok(p3 > 6.3 && p3 < 6.6 && p97 > 9.5 && p97 < 9.9); // tablas OMS: varón 6 meses, p3 ≈ 6,4 kg, p97 ≈ 9,7 kg
});
test('interpola entre meses y no responde fuera de rango', () => {
  const a = S.curvaOMS('peso', 'F', 3, 'p50'), b = S.curvaOMS('peso', 'F', 4, 'p50'), m = S.curvaOMS('peso', 'F', 3.5, 'p50');
  assert.ok(m > a && m < b);
  assert.equal(S.percentilOMS('peso', 'F', 30, 10), null);
  assert.equal(S.percentilOMS('peso', '', 3, 5), null);
});
test('las tablas están completas y el calendario de vacunas tiene lo básico', () => {
  for (const k of ['peso', 'talla', 'pc']) for (const x of ['M', 'F']) assert.equal(S.OMS[k][x].length, 25);
  assert.ok(S.VACUNAS.some((v) => v.vacuna.startsWith('Quíntuple') && v.m === 2));
  assert.ok(S.VACUNAS.every((v) => Number.isInteger(v.m) && v.m >= 0 && v.vacuna && v.dosis));
});
