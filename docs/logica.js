/* Lógica pura de las tomas: sin DOM ni Apps Script.
 * FUENTE ÚNICA: este archivo. `npm run sync` lo copia a servidor/Logica.gs
 * y el test falla si las dos copias difieren. */

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const RE_ID = /^[A-Za-z0-9-]{8,64}$/;
const ML_MAX = 500;
const INTERVALO_DEFAULT_H = 3;
const VENTANA_DIAS = 30; // cuántos días atrás se acepta cargar una toma

function pad2(n) { return String(n).padStart(2, '0'); }

// ---- Fechas y horas como texto (sin zonas horarias: todo es "hora de pared") ----
function diaADias(dia) {
  const p = dia.split('-').map(Number);
  return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000);
}
function diasADia(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }
function esDia(s) { return typeof s === 'string' && RE_DIA.test(s) && diasADia(diaADias(s)) === s; }

function aMinutos(dia, hora) {
  const h = hora.split(':').map(Number);
  return diaADias(dia) * 1440 + h[0] * 60 + h[1];
}
function sumarMinutos(dia, hora, minutos) {
  const total = aMinutos(dia, hora) + minutos;
  const dias = Math.floor(total / 1440);
  const resto = total - dias * 1440;
  return { dia: diasADia(dias), hora: pad2(Math.floor(resto / 60)) + ':' + pad2(resto % 60) };
}
// Minutos que faltan para `objetivo` desde `ahora` (negativo = ya pasó). Ambos {dia, hora}.
function minutosHasta(objetivo, ahora) {
  return aMinutos(objetivo.dia, objetivo.hora) - aMinutos(ahora.dia, ahora.hora);
}

// ---- Lectura tolerante de lo que ya hay en la planilla ----
function leerDia(texto) {
  const s = String(texto == null ? '' : texto).trim();
  if (esDia(s)) return s;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // dd/mm/aaaa
  if (m) {
    const d = m[3] + '-' + pad2(m[2]) + '-' + pad2(m[1]);
    return esDia(d) ? d : '';
  }
  return '';
}
function leerHora(texto) {
  const s = String(texto == null ? '' : texto).trim();
  const m = s.match(/(\d{1,2}):(\d{2})/);
  if (!m) return '';
  let h = Number(m[1]);
  const ap = s.match(/\d\s*([ap])\.?\s?m/i);
  if (ap && ap[1].toLowerCase() === 'p' && h < 12) h += 12;
  if (ap && ap[1].toLowerCase() === 'a' && h === 12) h = 0;
  return h > 23 ? '' : pad2(h) + ':' + m[2];
}

// ---- Validación: lo único que entra a la planilla pasa por acá ----
// `hoyDias` (opcional) = diaADias(hoy): rechaza días fuera de [hoy-30, hoy+1].
function validarToma(p, hoyDias) {
  if (!p || typeof p !== 'object') return { ok: false, error: 'Datos inválidos' };
  if (typeof p.id !== 'string' || !RE_ID.test(p.id)) return { ok: false, error: 'ID inválido' };
  if (!esDia(p.dia)) return { ok: false, error: 'Día inválido' };
  if (typeof p.horaFin !== 'string' || !RE_HORA.test(p.horaFin)) return { ok: false, error: 'Hora inválida' };
  const ml = Number(p.ml);
  if (p.ml === '' || p.ml == null || !Number.isInteger(ml) || ml < 0 || ml > ML_MAX) {
    return { ok: false, error: 'Cantidad inválida (0 a ' + ML_MAX + ' ml)' };
  }
  if (hoyDias != null) {
    const d = diaADias(p.dia);
    if (d < hoyDias - VENTANA_DIAS || d > hoyDias + 1) return { ok: false, error: 'Día fuera de rango' };
  }
  let intervaloH = INTERVALO_DEFAULT_H;
  if (p.intervaloH != null) {
    intervaloH = Number(p.intervaloH);
    if (!(intervaloH >= 1 && intervaloH <= 8)) return { ok: false, error: 'Intervalo inválido' };
  }
  return { ok: true, toma: { id: p.id, dia: p.dia, horaFin: p.horaFin, ml: ml }, intervaloH: intervaloH };
}

// ---- Reglas de negocio ----
function claveOrden(t) { return t.dia + ' ' + t.horaFin; }
// Orden cronológico por fin de toma (estable: a igual hora, el orden de entrada).
function ordenar(tomas) {
  return tomas.slice().sort(function (a, b) {
    const ka = claveOrden(a), kb = claveOrden(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
}
function ultimaToma(tomas) {
  const o = ordenar(tomas);
  return o.length ? o[o.length - 1] : null;
}
// REGLA: la próxima toma es la HORA DE FINALIZACIÓN de la última + el intervalo.
// Devuelve {dia, hora} (puede caer en el día siguiente) o null si no hay tomas.
function proximaToma(tomas, intervaloH) {
  const u = ultimaToma(tomas);
  if (!u) return null;
  return sumarMinutos(u.dia, u.horaFin, Math.round(intervaloH * 60));
}
// "Hora calculada" de la columna C: fin de la toma anterior + intervalo ('' si no hay anterior).
function horaCalculada(tomas, nueva, intervaloH) {
  const k = claveOrden(nueva);
  const antes = ordenar(tomas).filter(function (t) { return claveOrden(t) <= k; });
  if (!antes.length) return '';
  const a = antes[antes.length - 1];
  return sumarMinutos(a.dia, a.horaFin, Math.round(intervaloH * 60)).hora;
}
// Número de toma dentro de su día, por orden cronológico: { id: n }
function numerar(tomas) {
  const cont = {}, out = {};
  ordenar(tomas).forEach(function (t) {
    cont[t.dia] = (cont[t.dia] || 0) + 1;
    out[t.id] = cont[t.dia];
  });
  return out;
}
function resumenPorDia(tomas) {
  const mapa = {};
  tomas.forEach(function (t) {
    const m = mapa[t.dia] || (mapa[t.dia] = { dia: t.dia, totalTomas: 0, soloTeta: 0, conComplemento: 0, totalMl: 0, horas: [] });
    m.totalTomas += 1;
    if (t.ml === 0) m.soloTeta += 1; else { m.conComplemento += 1; m.totalMl += t.ml; }
    m.horas.push(t.horaFin);
  });
  return Object.keys(mapa).sort().reverse().map(function (dia) {
    const m = mapa[dia];
    m.horas.sort();
    return {
      dia: dia,
      totalTomas: m.totalTomas,
      soloTeta: m.soloTeta,
      conComplemento: m.conComplemento,
      totalMl: m.totalMl,
      promedioMl: m.conComplemento ? Math.round(m.totalMl / m.conComplemento) : 0,
      primeraToma: m.horas[0],
      ultimaToma: m.horas[m.horas.length - 1]
    };
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    RE_DIA, RE_HORA, RE_ID, ML_MAX, INTERVALO_DEFAULT_H, VENTANA_DIAS,
    diaADias, diasADia, esDia, aMinutos, sumarMinutos, minutosHasta,
    leerDia, leerHora, validarToma, ordenar, ultimaToma, proximaToma,
    horaCalculada, numerar, resumenPorDia
  };
}
