'use strict';
/* Datos y cuentas de salud: curvas de crecimiento OMS y calendario de vacunación.
 * Curvas: OMS, Patrones de Crecimiento Infantil (parámetros LMS, mes 0 a 24; tablas oficiales cdn.who.int).
 * Son una referencia para conversar con el pediatra, no un diagnóstico. */

const OMS = {
  peso:  { M: [[0.3487,3.3464,0.14602],[0.2303,4.4525,0.13413],[0.1969,5.5714,0.12382],[0.174,6.369,0.11732],[0.1551,7.0069,0.11313],[0.1396,7.5077,0.11081],[0.1256,7.9389,0.10957],[0.1134,8.2963,0.10902],[0.1019,8.62,0.10882],[0.0917,8.9019,0.10881],[0.0821,9.1618,0.1089],[0.0729,9.4136,0.10906],[0.0645,9.646,0.10925],[0.0563,9.8772,0.10949],[0.0487,10.0944,0.10976],[0.0412,10.3139,0.11008],[0.0343,10.5228,0.11041],[0.0276,10.7289,0.11078],[0.021,10.9393,0.1112],[0.0149,11.1409,0.11163],[0.0087,11.3478,0.11212],[0.0029,11.5474,0.11261],[-0.0029,11.7528,0.11315],[-0.0083,11.951,0.11369],[-0.0136,12.1482,0.11425]], F: [[0.3809,3.2322,0.14171],[0.1727,4.1716,0.13738],[0.0959,5.1315,0.12998],[0.0407,5.8393,0.12622],[-0.0053,6.428,0.12401],[-0.0428,6.8959,0.12274],[-0.0759,7.3016,0.12204],[-0.1039,7.6416,0.12178],[-0.1292,7.9534,0.12181],[-0.1507,8.2259,0.12199],[-0.1698,8.4769,0.12222],[-0.1873,8.7207,0.12247],[-0.2022,8.9462,0.12267],[-0.216,9.1722,0.12283],[-0.2277,9.3861,0.12294],[-0.2385,9.6038,0.12299],[-0.2478,9.8124,0.12303],[-0.2561,10.0196,0.12305],[-0.2637,10.2324,0.12309],[-0.2702,10.4372,0.12315],[-0.2763,10.6481,0.12324],[-0.2814,10.8521,0.12335],[-0.2862,11.0633,0.12351],[-0.2903,11.2684,0.12369],[-0.294,11.4741,0.12389]] },   // kg
  talla: { M: [[1,49.8842,0.03795],[1,54.6645,0.03559],[1,58.4384,0.03423],[1,61.4013,0.03329],[1,63.9041,0.03257],[1,65.8912,0.03204],[1,67.6435,0.03165],[1,69.1615,0.03139],[1,70.6224,0.03124],[1,71.9714,0.03117],[1,73.2653,0.03118],[1,74.5464,0.03125],[1,75.7391,0.03137],[1,76.9304,0.03154],[1,78.0451,0.03174],[1,79.1613,0.03197],[1,80.2113,0.03222],[1,81.234,0.03249],[1,82.2628,0.03279],[1,83.2318,0.0331],[1,84.2074,0.03342],[1,85.1291,0.03375],[1,86.0589,0.0341],[1,86.9392,0.03445],[1,87.8018,0.03479]], F: [[1,49.1477,0.0379],[1,53.6326,0.03641],[1,57.0796,0.03568],[1,59.7773,0.0352],[1,62.1071,0.03486],[1,64.019,0.03463],[1,65.751,0.03448],[1,67.2842,0.03441],[1,68.7732,0.0344],[1,70.1463,0.03444],[1,71.4656,0.03452],[1,72.7788,0.03464],[1,74.0049,0.03479],[1,75.2297,0.03496],[1,76.377,0.03514],[1,77.5258,0.03534],[1,78.6055,0.03555],[1,79.6559,0.03576],[1,80.7121,0.03598],[1,81.708,0.0362],[1,82.7116,0.03643],[1,83.6595,0.03665],[1,84.6154,0.03689],[1,85.5184,0.03711],[1,86.4008,0.03733]] }, // cm (longitud)
  pc:    { M: [[1,34.4618,0.03686],[1,37.2435,0.03135],[1,39.1349,0.02997],[1,40.5008,0.02918],[1,41.6401,0.02868],[1,42.5524,0.02837],[1,43.3393,0.02817],[1,43.9791,0.02804],[1,44.5384,0.02796],[1,45.0007,0.02792],[1,45.4004,0.0279],[1,45.7593,0.02789],[1,46.0637,0.02789],[1,46.3421,0.02789],[1,46.5834,0.02791],[1,46.809,0.02792],[1,47.0088,0.02795],[1,47.1936,0.02797],[1,47.3718,0.028],[1,47.5341,0.02803],[1,47.6931,0.02806],[1,47.8399,0.0281],[1,47.985,0.02814],[1,48.1198,0.02817],[1,48.2494,0.02821]], F: [[1,33.8787,0.03496],[1,36.5163,0.03211],[1,38.258,0.03168],[1,39.521,0.0314],[1,40.5895,0.03119],[1,41.454,0.03102],[1,42.2079,0.03087],[1,42.8278,0.03075],[1,43.3753,0.03063],[1,43.8309,0.03053],[1,44.2273,0.03044],[1,44.5865,0.03035],[1,44.894,0.03027],[1,45.1779,0.03019],[1,45.4255,0.03012],[1,45.6582,0.03005],[1,45.865,0.02999],[1,46.0571,0.02993],[1,46.2431,0.02987],[1,46.4135,0.02982],[1,46.5814,0.02977],[1,46.7375,0.02972],[1,46.8931,0.02967],[1,47.0388,0.02962],[1,47.1799,0.02958]] }        // cm (perímetro cefálico)
};
const MES_DIAS = 30.4375;
const Z_BANDAS = { p3: -1.8808, p15: -1.0364, p50: 0, p85: 1.0364, p97: 1.8808 };

function lmsEn(medida, sexo, meses) {
  const t = OMS[medida] && OMS[medida][sexo];
  if (!t) return null;
  const m = Math.min(24, Math.max(0, meses));
  const i = Math.min(23, Math.floor(m)), f = m - i;
  return [0, 1, 2].map(function (k) { return t[i][k] + (t[i + 1][k] - t[i][k]) * f; });
}
function cdfNormal(z) {   // Abramowitz-Stegun 7.1.26
  const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + (z < 0 ? -y : y));
}
// { z, p } con p = percentil 0-100; null si no hay datos para esa edad (más de 24 meses) o sexo.
function percentilOMS(medida, sexo, meses, valor) {
  if (meses > 24.5 || meses < 0) return null;
  const lms = lmsEn(medida, sexo, meses);
  if (!lms || !(valor > 0)) return null;
  const L = lms[0], M = lms[1], S = lms[2];
  const z = L === 0 ? Math.log(valor / M) / S : (Math.pow(valor / M, L) - 1) / (L * S);
  return { z: z, p: Math.min(99.9, Math.max(0.1, cdfNormal(z) * 100)) };
}
// Valor de la curva (p3, p15, p50, p85, p97) a cierta edad.
function curvaOMS(medida, sexo, meses, banda) {
  const lms = lmsEn(medida, sexo, meses);
  if (!lms) return null;
  const z = Z_BANDAS[banda];
  return lms[0] === 0 ? lms[1] * Math.exp(lms[2] * z) : lms[1] * Math.pow(1 + lms[0] * lms[2] * z, 1 / lms[0]);
}

// Calendario Nacional de Vacunación 2026 (Ministerio de Salud de la Nación, Argentina), 0 a 24 meses.
// Fuente: argentina.gob.ar/sites/default/files/2025-12-23_calendario_nacional_vacunacion.pdf (cuadro del 23/12/2025).
// Confirmar siempre con el pediatra o el vacunatorio: el calendario se actualiza.
const VACUNAS = [ { "m": 0, "vacuna": "BCG", "dosis": "Única dosis", "protege": "Formas graves de tuberculosis", "nota": "Antes de egresar de la maternidad." },
  { "m": 0, "vacuna": "Hepatitis B", "dosis": "Dosis neonatal", "protege": "Hepatitis B", "nota": "En las primeras 12 horas de vida." },
  { "m": 2, "vacuna": "Neumococo conjugada", "dosis": "1ª dosis", "protege": "Meningitis, neumonía y sepsis por neumococo", "nota": "" },
  { "m": 4, "vacuna": "Neumococo conjugada", "dosis": "2ª dosis", "protege": "Meningitis, neumonía y sepsis por neumococo", "nota": "" },
  { "m": 12, "vacuna": "Neumococo conjugada", "dosis": "Refuerzo", "protege": "Meningitis, neumonía y sepsis por neumococo", "nota": "" },
  { "m": 2, "vacuna": "Quíntuple (pentavalente)", "dosis": "1ª dosis", "protege": "Difteria, tétanos, tos convulsa, hepatitis B y Haemophilus influenzae b", "nota": "" },
  { "m": 4, "vacuna": "Quíntuple (pentavalente)", "dosis": "2ª dosis", "protege": "Difteria, tétanos, tos convulsa, hepatitis B y Haemophilus influenzae b", "nota": "" },
  { "m": 6, "vacuna": "Quíntuple (pentavalente)", "dosis": "3ª dosis", "protege": "Difteria, tétanos, tos convulsa, hepatitis B y Haemophilus influenzae b", "nota": "" },
  { "m": 15, "vacuna": "Quíntuple (pentavalente)", "dosis": "1º refuerzo", "protege": "Difteria, tétanos, tos convulsa, hepatitis B y Haemophilus influenzae b", "nota": "Calendario indica 15 a 18 meses." },
  { "m": 2, "vacuna": "IPV (Salk)", "dosis": "1ª dosis", "protege": "Poliomielitis", "nota": "" },
  { "m": 4, "vacuna": "IPV (Salk)", "dosis": "2ª dosis", "protege": "Poliomielitis", "nota": "" },
  { "m": 6, "vacuna": "IPV (Salk)", "dosis": "3ª dosis", "protege": "Poliomielitis", "nota": "" },
  { "m": 2, "vacuna": "Rotavirus", "dosis": "1ª dosis", "protege": "Gastroenteritis grave por rotavirus", "maxDias": 104, "nota": "Debe administrarse antes de las 14 semanas y 6 días (3 meses y medio de vida)." },
  { "m": 4, "vacuna": "Rotavirus", "dosis": "2ª dosis", "protege": "Gastroenteritis grave por rotavirus", "maxDias": 168, "nota": "Debe administrarse antes de las 24 semanas o los 6 meses de vida." },
  { "m": 3, "vacuna": "Meningococo ACYW", "dosis": "1ª dosis", "protege": "Enfermedad meningocócica invasiva (serogrupos A, C, Y, W)", "nota": "" },
  { "m": 5, "vacuna": "Meningococo ACYW", "dosis": "2ª dosis", "protege": "Enfermedad meningocócica invasiva (serogrupos A, C, Y, W)", "nota": "" },
  { "m": 15, "vacuna": "Meningococo ACYW", "dosis": "Refuerzo", "protege": "Enfermedad meningocócica invasiva (serogrupos A, C, Y, W)", "nota": "" },
  { "m": 6, "vacuna": "Antigripal", "dosis": "Dosis anual (2 dosis en la primera vacunación)", "protege": "Gripe (influenza)", "nota": "Calendario 2026: dosis anual desde los 6 meses; quienes la reciben por primera vez deben recibir 2 dosis separadas al menos por 4 semanas. Se repite cada año." },
  { "m": 12, "vacuna": "Hepatitis A", "dosis": "Única dosis", "protege": "Hepatitis A", "nota": "" },
  { "m": 12, "vacuna": "Triple viral", "dosis": "1ª dosis", "protege": "Sarampión, rubéola y paperas", "nota": "" },
  { "m": 15, "vacuna": "Triple viral", "dosis": "2ª dosis", "protege": "Sarampión, rubéola y paperas", "nota": "En el cuadro figura entre los 15 y 18 meses. Aclaración: la nota (J) indica que quienes nacieron en 2021-2024 reciben la 2ª dosis a los 5 años." },
  { "m": 15, "vacuna": "Varicela", "dosis": "1ª dosis", "protege": "Varicela", "nota": "" },
  { "m": 18, "vacuna": "Fiebre amarilla", "dosis": "1ª dosis", "protege": "Fiebre amarilla", "nota": "Exclusivo para residentes en zonas de riesgo; consultar contraindicaciones con el equipo de salud." } ];
const REFERENCIAS = {
  panales: 'Orientativo (Gobierno de la Ciudad de Buenos Aires): un bebé amamantado puede mojar entre 5 y 8 pañales de pis por día.',
  fiebre: 'Ministerio de Salud de la Nación: fiebre alta (más de 38 °C) en el primer mes es señal de alarma; consultar a la brevedad. Menores de 3 meses con fiebre siempre necesitan evaluación médica (Sociedad Argentina de Pediatría).'
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { VACUNAS, REFERENCIAS, OMS, MES_DIAS, percentilOMS, curvaOMS, lmsEn, cdfNormal };
}
