/* Lógica pura de las tomas: sin DOM ni Apps Script.
 * FUENTE ÚNICA: este archivo. `npm run sync` lo copia a servidor/Logica.gs
 * y el test falla si las dos copias difieren. */

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const RE_ID = /^[A-Za-z0-9-]{8,64}$/;
const ML_MAX = 500;
const INTERVALO_DEFAULT_H = 3;
const VENTANA_DIAS = 30; // cuántos días atrás se acepta cargar una toma
const DURACION_MAX_MIN = 240; // una toma no dura más de 4 h: si da más, es un error de tipeo
const LADOS = ['', 'I', 'D', 'A']; // lado de la teta: izquierda, derecha, ambos
const SALTO_MAX_MIN = 720; // entre tomas más de 12 h = hay un hueco en los datos, no se promedia

function pad2(n) { return String(n).padStart(2, '0'); }

// ---- Fechas y horas como texto (sin zonas horarias: todo es "hora de pared") ----
function diaADias(dia) {
  const p = dia.split('-').map(Number);
  return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000);
}
function diasADia(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }
// 0 = lunes … 6 = domingo (el 1/1/1970 fue jueves)
function diaSemana(dia) { return (diaADias(dia) + 3) % 7; }
function inicioSemana(dia) { return diasADia(diaADias(dia) - diaSemana(dia)); }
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
// `horaInicio` es opcional ('' = no se registró). Si es mayor que la de fin, empezó el día anterior.
function validarToma(p, hoyDias) {
  if (!p || typeof p !== 'object') return { ok: false, error: 'Datos inválidos' };
  if (typeof p.id !== 'string' || !RE_ID.test(p.id)) return { ok: false, error: 'ID inválido' };
  if (!esDia(p.dia)) return { ok: false, error: 'Día inválido' };
  if (typeof p.horaFin !== 'string' || !RE_HORA.test(p.horaFin)) return { ok: false, error: 'Hora de fin inválida' };
  const horaInicio = p.horaInicio == null ? '' : p.horaInicio;
  if (horaInicio !== '' && (typeof horaInicio !== 'string' || !RE_HORA.test(horaInicio))) {
    return { ok: false, error: 'Hora de inicio inválida' };
  }
  if (horaInicio !== '' && duracionMin({ horaInicio: horaInicio, horaFin: p.horaFin }) > DURACION_MAX_MIN) {
    return { ok: false, error: 'El inicio debe ser menos de 4 h antes del fin' };
  }
  const ml = Number(p.ml);
  if (p.ml === '' || p.ml == null || !Number.isInteger(ml) || ml < 0 || ml > ML_MAX) {
    return { ok: false, error: 'Cantidad inválida (0 a ' + ML_MAX + ' ml)' };
  }
  const lado = p.lado == null ? '' : p.lado;
  if (LADOS.indexOf(lado) < 0) return { ok: false, error: 'Lado inválido' };
  const minI = p.minI == null || p.minI === '' ? 0 : Number(p.minI);
  const minD = p.minD == null || p.minD === '' ? 0 : Number(p.minD);
  if (!Number.isInteger(minI) || !Number.isInteger(minD) || minI < 0 || minD < 0 || minI > DURACION_MAX_MIN || minD > DURACION_MAX_MIN) {
    return { ok: false, error: 'Minutos por lado inválidos' };
  }
  if (ml > 0 && (lado || minI || minD)) return { ok: false, error: 'Una toma es de teta o de mamadera, no las dos' };
  if (hoyDias != null) {
    const d = diaADias(p.dia);
    if (d < hoyDias - VENTANA_DIAS || d > hoyDias + 1) return { ok: false, error: 'Día fuera de rango' };
  }
  let intervaloH = INTERVALO_DEFAULT_H;
  if (p.intervaloH != null) {
    intervaloH = Number(p.intervaloH);
    if (!(intervaloH >= 1 && intervaloH <= 8)) return { ok: false, error: 'Intervalo inválido' };
  }
  return { ok: true, toma: { id: p.id, dia: p.dia, horaInicio: horaInicio, horaFin: p.horaFin, ml: ml, lado: lado, minI: minI, minD: minD }, intervaloH: intervaloH };
}

// Margen de 5 min por diferencias de reloj entre celulares.
function esFuturo(dia, hora, ahora) {
  return aMinutos(dia, hora) > aMinutos(ahora.dia, ahora.hora) + 5;
}

// ---- Respuesta del servidor: no se confía en ella (ni en el caché del celular) ----
// Todo número sale como número, fechas y horas con formato válido, y lo que no se entiende se descarta.
function limpiarTomas(lista) {
  return (Array.isArray(lista) ? lista : []).filter(function (t) {
    return t && esDia(t.dia) && typeof t.horaFin === 'string' && RE_HORA.test(t.horaFin);
  }).map(function (t) {
    const out = {
      id: String(t.id), dia: t.dia, horaFin: t.horaFin,
      horaInicio: typeof t.horaInicio === 'string' && RE_HORA.test(t.horaInicio) ? t.horaInicio : '',
      ml: Number(t.ml) || 0, lado: LADOS.indexOf(t.lado) >= 0 ? t.lado : '',
      minI: Number(t.minI) || 0, minD: Number(t.minD) || 0
    };
    if (t.pendiente) out.pendiente = true;
    return out;
  });
}
function limpiarRegistros(lista) {
  const out = [];
  (Array.isArray(lista) ? lista : []).forEach(function (r) {
    if (!r) return;
    const v = validarRegistro(Object.assign({}, r, { id: 'revision-0' }), null);
    if (!v.ok) return;
    v.reg.id = String(r.id);
    out.push(v.reg);
  });
  return out;
}
function limpiarConfig(c) {
  if (!c || typeof c !== 'object') return null;
  const out = Object.assign({}, CONFIG_DEFECTO);
  Object.keys(CONFIG_DEFECTO).forEach(function (k) {
    if (!(k in c)) return;
    const o = {};
    o[k] = c[k];
    const v = validarConfig(o);
    if (v.ok) out[k] = v.config[k];
  });
  return out;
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
// Minutos que duró la toma, o null si no se registró el inicio.
function duracionMin(t) {
  if (!t.horaInicio) return null;
  const i = t.horaInicio.split(':').map(Number), f = t.horaFin.split(':').map(Number);
  return (((f[0] * 60 + f[1]) - (i[0] * 60 + i[1])) % 1440 + 1440) % 1440;
}
// Hora programada de cada toma = fin de la anterior + intervalo ('' la primera): { id: 'HH:mm' }.
// Es la columna "HORA CALCULADA" de la planilla.
function programadas(tomas, intervaloH) {
  const out = {};
  ordenar(tomas).forEach(function (t, i, o) {
    out[t.id] = i ? sumarMinutos(o[i - 1].dia, o[i - 1].horaFin, Math.round(intervaloH * 60)).hora : '';
  });
  return out;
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
function promedio(lista) {
  return lista.length ? Math.round(lista.reduce(function (a, b) { return a + b; }, 0) / lista.length) : null;
}
function resumenPorDia(tomas) {
  const mapa = {};
  const dia = function (d) {
    return mapa[d] || (mapa[d] = { totalTomas: 0, soloTeta: 0, conComplemento: 0, totalMl: 0, horas: [], duraciones: [], saltos: [] });
  };
  const o = ordenar(tomas);
  o.forEach(function (t, i) {
    const m = dia(t.dia);
    m.totalTomas += 1;
    if (t.ml === 0) m.soloTeta += 1; else { m.conComplemento += 1; m.totalMl += t.ml; }
    m.horas.push(t.horaFin);
    const dur = duracionMin(t);
    if (dur !== null) m.duraciones.push(dur);
    if (i) {
      const salto = aMinutos(t.dia, t.horaFin) - aMinutos(o[i - 1].dia, o[i - 1].horaFin);
      if (salto > 0 && salto <= SALTO_MAX_MIN) m.saltos.push(salto);
    }
  });
  return Object.keys(mapa).sort().reverse().map(function (d) {
    const m = mapa[d];
    m.horas.sort();
    return {
      dia: d,
      totalTomas: m.totalTomas,
      soloTeta: m.soloTeta,
      conComplemento: m.conComplemento,
      totalMl: m.totalMl,
      promedioMl: m.conComplemento ? Math.round(m.totalMl / m.conComplemento) : 0,
      primeraToma: m.horas[0],
      ultimaToma: m.horas[m.horas.length - 1],
      duracionMediaMin: promedio(m.duraciones),   // null si ninguna toma tiene inicio
      intervaloMedioMin: promedio(m.saltos)       // null si no hay dos tomas seguidas
    };
  });
}

// ---- Lado de la teta ----
// Sugiere el lado contrario al de la última toma con lado. Tras "ambos": el que menos minutos tuvo.
function ladoSugerido(tomas) {
  const o = ordenar(tomas).filter(function (t) { return t.lado; });
  if (!o.length) return '';
  const u = o[o.length - 1];
  if (u.lado === 'I') return 'D';
  if (u.lado === 'D') return 'I';
  if (u.minI || u.minD) return u.minI <= u.minD ? 'I' : 'D';
  return '';
}

// ---- Intervalo sugerido: mediana de los últimos 3 días, a múltiplo de 15 min, entre 1 y 6 h. null si hay pocos datos ----
function intervaloSugerido(tomas, hoy) {
  const desde = diasADia(diaADias(hoy) - 3);
  const o = ordenar(tomas);
  const saltos = [];
  o.forEach(function (t, i) {
    if (!i || t.dia < desde) return;
    const s = aMinutos(t.dia, t.horaFin) - aMinutos(o[i - 1].dia, o[i - 1].horaFin);
    if (s > 0 && s <= SALTO_MAX_MIN) saltos.push(s);
  });
  if (saltos.length < 4) return null;
  saltos.sort(function (a, b) { return a - b; });
  const m = saltos.length;
  const med = m % 2 ? saltos[(m - 1) / 2] : (saltos[m / 2 - 1] + saltos[m / 2]) / 2;
  return Math.min(360, Math.max(60, Math.round(med / 15) * 15)) / 60;
}
// Intervalo que usa la app: el fijo, o el sugerido si se eligió y hay datos.
function intervaloEfectivo(config, tomas, hoy) {
  const fijo = config.intervaloH || INTERVALO_DEFAULT_H;
  if (config.intervaloModo !== 'sugerido') return fijo;
  const s = intervaloSugerido(tomas, hoy);
  return s === null ? fijo : s;
}

// ---- Métricas con los datos de tomas ----
function franjaDe(hora) {
  const h = Number(hora.slice(0, 2));
  return h < 6 ? 'madrugada' : h < 12 ? 'manana' : h < 20 ? 'tarde' : 'noche';
}
// Tomas por franja entre dos días (inclusive): { madrugada, manana, tarde, noche, dias } con promedios por día.
function porFranja(tomas, desde, hasta) {
  const r = { madrugada: 0, manana: 0, tarde: 0, noche: 0 };
  const dias = {};
  tomas.forEach(function (t) {
    if (t.dia < desde || t.dia > hasta) return;
    r[franjaDe(t.horaFin)] += 1;
    dias[t.dia] = true;
  });
  const n = Object.keys(dias).length;
  const prom = function (x) { return n ? Math.round(x / n * 10) / 10 : 0; };
  return { total: r, porDia: { madrugada: prom(r.madrugada), manana: prom(r.manana), tarde: prom(r.tarde), noche: prom(r.noche) }, dias: n };
}
// ¿Hoy lleva menos o más tomas que su promedio a esta hora? Necesita 3 días previos con datos y una diferencia de 2 o más.
function avisoRacha(tomas, ahora) {
  const previos = {};
  for (let i = 1; i <= 7; i++) previos[diasADia(diaADias(ahora.dia) - i)] = 0;
  const conDatos = {};
  tomas.forEach(function (t) {
    if (t.dia in previos) {
      conDatos[t.dia] = true;
      if (t.horaFin <= ahora.hora) previos[t.dia] += 1;
    }
  });
  const dias = Object.keys(conDatos);
  if (dias.length < 3) return null;
  const esperado = dias.reduce(function (a, d) { return a + previos[d]; }, 0) / dias.length;
  const hoy = tomas.filter(function (t) { return t.dia === ahora.dia && t.horaFin <= ahora.hora; }).length;
  if (esperado < 3) return null;
  const dif = hoy - esperado;
  if (dif <= -2) return { tipo: 'menos', hoy: hoy, esperado: Math.round(esperado * 10) / 10 };
  if (dif >= 2) return { tipo: 'mas', hoy: hoy, esperado: Math.round(esperado * 10) / 10 };
  return null;
}
// Intervalo medio entre tomas por semana (lunes), de la más vieja a la más nueva: [{ semana, minutos, n }]
function intervaloPorSemana(tomas) {
  const o = ordenar(tomas);
  const g = {};
  o.forEach(function (t, i) {
    if (!i) return;
    const s = aMinutos(t.dia, t.horaFin) - aMinutos(o[i - 1].dia, o[i - 1].horaFin);
    if (s <= 0 || s > SALTO_MAX_MIN) return;
    const k = inicioSemana(t.dia);
    (g[k] = g[k] || []).push(s);
  });
  return Object.keys(g).sort().map(function (k) { return { semana: k, minutos: promedio(g[k]), n: g[k].length }; });
}

// ---- Registros (pañales, sueño, peso, etc.): una sola hoja "Registros" para todo lo que no es una toma ----
const REG_LARGO = 500;
const REG_VENTANA_DIAS = 1100;   // hasta 3 años atrás
const REG_FUTURO_TURNO_DIAS = 400;
const RE_CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/;
const EPISODIOS = ['llanto', 'colico', 'reflujo'];
const PANALES = ['pis', 'caca', 'ambos'];
// hora / horaFin: 'si' obligatoria, 'op' opcional, '' no aplica. valor: [min, max] o null. texto: lista cerrada, 'libre' o ''.
const TIPOS_REG = {
  panal:       { hora: 'si', horaFin: '',   valor: null,         texto: PANALES,  texto2: false, permanente: false },
  sueno:       { hora: 'si', horaFin: 'si', valor: null,         texto: '',       texto2: false, permanente: false },
  peso:        { hora: '',   horaFin: '',   valor: [500, 30000], texto: '',       texto2: false, permanente: true },   // gramos
  talla:       { hora: '',   horaFin: '',   valor: [300, 1300],  texto: '',       texto2: false, permanente: true },   // milímetros
  temperatura: { hora: 'si', horaFin: '',   valor: [340, 430],   texto: '',       texto2: false, permanente: false },  // décimas de °C
  medicacion:  { hora: 'si', horaFin: '',   valor: null,         texto: 'libre', texto2: true,  permanente: false },
  episodio:    { hora: 'si', horaFin: 'op', valor: null,         texto: EPISODIOS, texto2: false, permanente: false },
  hito:        { hora: '',   horaFin: '',   valor: null,         texto: 'libre', texto2: false, permanente: true },
  nota:        { hora: '',   horaFin: '',   valor: null,         texto: 'libre', texto2: false, permanente: true },
  vacuna:      { hora: '',   horaFin: '',   valor: null,         texto: 'libre', texto2: true,  permanente: true },
  pregunta:    { hora: '',   horaFin: '',   valor: [0, 1],       texto: 'libre', texto2: false, permanente: true },
  turno:       { hora: 'si', horaFin: '',   valor: null,         texto: 'libre', texto2: false, permanente: true },
  alimento:    { hora: '',   horaFin: '',   valor: null,         texto: 'libre', texto2: true,  permanente: true },
  foto:        { hora: '',   horaFin: '',   valor: null,         texto: 'libre', texto2: true,  permanente: true }
};
const TIPOS_SOLO_SERVIDOR = ['foto']; // se crean con su propia acción

function validarRegistro(p, hoyDias) {
  if (!p || typeof p !== 'object') return { ok: false, error: 'Datos inválidos' };
  if (typeof p.id !== 'string' || !RE_ID.test(p.id)) return { ok: false, error: 'ID inválido' };
  const def = TIPOS_REG.hasOwnProperty(p.tipo) ? TIPOS_REG[p.tipo] : null;
  if (!def) return { ok: false, error: 'Tipo inválido' };
  if (!esDia(p.dia)) return { ok: false, error: 'Día inválido' };
  const horaDe = function (v, modo, nombre) {
    const x = v == null ? '' : v;
    if (!modo) return x === '' ? '' : null;
    if (x === '') return modo === 'si' ? null : '';
    return typeof x === 'string' && RE_HORA.test(x) ? x : null;
  };
  const hora = horaDe(p.hora, def.hora);
  if (hora === null) return { ok: false, error: 'Hora inválida' };
  const horaFin = horaDe(p.horaFin, def.horaFin);
  if (horaFin === null) return { ok: false, error: 'Hora de fin inválida' };
  if (p.tipo === 'sueno' && duracionMin({ horaInicio: hora, horaFin: horaFin }) > 16 * 60) {
    return { ok: false, error: 'Un sueño no dura más de 16 h' };
  }
  if (p.tipo === 'episodio' && horaFin && duracionMin({ horaInicio: hora, horaFin: horaFin }) > 12 * 60) {
    return { ok: false, error: 'Un episodio no dura más de 12 h' };
  }
  let valor = 0;
  if (def.valor) {
    valor = Number(p.valor);
    if (p.valor === '' || p.valor == null || !Number.isInteger(valor) || valor < def.valor[0] || valor > def.valor[1]) {
      return { ok: false, error: 'Valor fuera de rango' };
    }
  } else if (p.valor != null && p.valor !== '' && Number(p.valor) !== 0) {
    return { ok: false, error: 'Valor inválido' };
  }
  const limpiar = function (t, max) {
    const x = t == null ? '' : t;
    if (typeof x !== 'string' || x.length > max || RE_CONTROL.test(x)) return null;
    return x.trim();
  };
  let texto = limpiar(p.texto, p.tipo === 'nota' ? REG_LARGO : 120);
  if (texto === null) return { ok: false, error: 'Texto inválido' };
  if (Array.isArray(def.texto)) {
    if (def.texto.indexOf(texto) < 0) return { ok: false, error: 'Opción inválida' };
  } else if (def.texto === 'libre') {
    if (!texto && p.tipo !== 'foto') return { ok: false, error: 'Falta el texto' };
  } else if (texto) {
    return { ok: false, error: 'Texto no permitido' };
  }
  const texto2 = limpiar(p.texto2, 120);
  if (texto2 === null || (texto2 && !def.texto2)) return { ok: false, error: 'Texto inválido' };
  if (hoyDias != null) {
    const d = diaADias(p.dia);
    const min = p.tipo === 'turno' ? hoyDias - 1 : hoyDias - REG_VENTANA_DIAS;
    const max = p.tipo === 'turno' ? hoyDias + REG_FUTURO_TURNO_DIAS : hoyDias + 1;
    if (d < min || d > max) return { ok: false, error: 'Día fuera de rango' };
  }
  return { ok: true, reg: { id: p.id, tipo: p.tipo, dia: p.dia, hora: hora, horaFin: horaFin, valor: valor, texto: texto, texto2: texto2 } };
}

// ---- Configuración compartida (la guarda la planilla: la ven los dos celulares) ----
function validarConfig(c) {
  if (!c || typeof c !== 'object') return { ok: false, error: 'Datos inválidos' };
  const out = {};
  if ('intervaloModo' in c) {
    if (c.intervaloModo !== 'fijo' && c.intervaloModo !== 'sugerido') return { ok: false, error: 'Modo de intervalo inválido' };
    out.intervaloModo = c.intervaloModo;
  }
  if ('intervaloH' in c) {
    const h = Number(c.intervaloH);
    if (!(h >= 1 && h <= 8)) return { ok: false, error: 'Intervalo inválido' };
    out.intervaloH = h;
  }
  if ('sexo' in c) {
    if (c.sexo !== '' && c.sexo !== 'M' && c.sexo !== 'F') return { ok: false, error: 'Sexo inválido' };
    out.sexo = c.sexo;
  }
  if ('nacimiento' in c) {
    if (c.nacimiento !== '' && !esDia(c.nacimiento)) return { ok: false, error: 'Fecha de nacimiento inválida' };
    out.nacimiento = c.nacimiento;
  }
  if ('nombre' in c) {
    if (typeof c.nombre !== 'string' || c.nombre.length > 30 || RE_CONTROL.test(c.nombre)) return { ok: false, error: 'Nombre inválido' };
    out.nombre = c.nombre.trim();
  }
  if ('semanas' in c) {
    const w = c.semanas === '' ? '' : Number(c.semanas);
    if (w !== '' && !(Number.isInteger(w) && w >= 24 && w <= 42)) return { ok: false, error: 'Semanas de gestación entre 24 y 42' };
    out.semanas = w;
  }
  if ('meds' in c) {
    if (!Array.isArray(c.meds) || c.meds.length > 10) return { ok: false, error: 'Medicación inválida' };
    for (let i = 0; i < c.meds.length; i++) {
      if (typeof c.meds[i] !== 'string' || !c.meds[i].trim() || c.meds[i].length > 40 || RE_CONTROL.test(c.meds[i])) return { ok: false, error: 'Medicación inválida' };
    }
    out.meds = c.meds.map(function (m) { return m.trim(); });
  }
  return { ok: true, config: out };
}
const CONFIG_DEFECTO = { intervaloModo: 'fijo', intervaloH: INTERVALO_DEFAULT_H, sexo: '', nacimiento: '', semanas: '', nombre: '', meds: [] };

// ---- Métricas de registros ----
// Pañales por día: { dia: { pis, caca, ambos, mojados, sucios, total } }
function panalesPorDia(regs) {
  const m = {};
  regs.forEach(function (r) {
    if (r.tipo !== 'panal') return;
    const d = m[r.dia] || (m[r.dia] = { pis: 0, caca: 0, ambos: 0, mojados: 0, sucios: 0, total: 0 });
    d[r.texto] += 1;
    d.total += 1;
    if (r.texto !== 'caca') d.mojados += 1;
    if (r.texto !== 'pis') d.sucios += 1;
  });
  return m;
}
// Minutos de sueño por día (se cuenta en el día en que empezó): { dia: minutos }
function suenoPorDia(regs) {
  const m = {};
  regs.forEach(function (r) {
    if (r.tipo === 'sueno') m[r.dia] = (m[r.dia] || 0) + duracionMin({ horaInicio: r.hora, horaFin: r.horaFin });
  });
  return m;
}
// Edad en meses cumplidos y en días (null si no hay fecha de nacimiento).
function edadDe(nacimiento, hoy) {
  if (!nacimiento || !esDia(nacimiento)) return null;
  const dias = diaADias(hoy) - diaADias(nacimiento);
  if (dias < 0) return null;
  const a = nacimiento.split('-').map(Number), b = hoy.split('-').map(Number);
  let meses = (b[0] - a[0]) * 12 + (b[1] - a[1]);
  if (b[2] < a[2]) meses -= 1;
  return { dias: dias, meses: Math.max(0, meses) };
}
// Edad en meses para las curvas de crecimiento: si nació antes de las 37 semanas se usa la edad corregida
// (se descuentan las semanas que le faltaron para las 40). Puede dar negativo si todavía no llegó a la fecha probable de parto.
function edadCurvaMeses(nacimiento, semanas, dia) {
  if (!nacimiento || !esDia(nacimiento)) return null;
  let dias = diaADias(dia) - diaADias(nacimiento);
  if (semanas && semanas < 37) dias -= (40 - semanas) * 7;
  return dias / 30.4375;
}
function medicadoHoy(regs, nombre, hoy) {
  return regs.some(function (r) { return r.tipo === 'medicacion' && r.dia === hoy && r.texto === nombre; });
}

// Resumen de una semana (lunes a domingo) para llevar al pediatra.
// `hoy` (opcional): el día en curso está incompleto y no entra en los promedios si hay otros días.
function resumenSemana(tomas, regs, inicio, hoy) {
  const fin = diasADia(diaADias(inicio) + 6);
  const enSemana = function (x) { return x.dia >= inicio && x.dia <= fin; };
  const t = tomas.filter(enSemana);
  const rs = regs.filter(enSemana);
  let resumen = resumenPorDia(tomas).filter(enSemana);
  const completos = resumen.filter(function (r) { return r.dia !== hoy; });
  const parcial = resumen.length > 0 && completos.length === 0;   // solo hay datos de hoy
  const sinHoy = completos.length > 0;
  if (sinHoy) resumen = completos;
  const tomasProm = resumen.reduce(function (a, r) { return a + r.totalTomas; }, 0);
  const diasT = resumen.length;
  const suma = function (f) { return resumen.reduce(function (a, r) { return a + f(r); }, 0); };
  const dur = [], sal = [];
  resumen.forEach(function (r) { if (r.duracionMediaMin !== null) dur.push(r.duracionMediaMin); if (r.intervaloMedioMin !== null) sal.push(r.intervaloMedioMin); });
  const pan = panalesPorDia(rs), sue = suenoPorDia(rs);
  const promediables = function (m) {
    const k = Object.keys(m), sin = k.filter(function (d) { return d !== hoy; });
    return sin.length ? sin : k;
  };
  const dPan = promediables(pan), dSue = promediables(sue);
  const temps = rs.filter(function (r) { return r.tipo === 'temperatura'; }).map(function (r) { return r.valor; });
  const cuenta = function (tipo, txt) { return rs.filter(function (r) { return r.tipo === tipo && (!txt || r.texto === txt); }).length; };
  const ultimo = function (tipo) {
    const l = regs.filter(function (r) { return r.tipo === tipo && r.dia <= fin; }).sort(function (a, b) { return a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : 0; });
    return l.length ? l[l.length - 1] : null;
  };
  return {
    inicio: inicio, fin: fin,
    parcial: parcial,
    diasConTomas: diasT,
    tomasTotal: t.length,
    tomasPorDia: diasT ? Math.round(tomasProm / diasT * 10) / 10 : null,
    pctSoloTeta: tomasProm ? Math.round(suma(function (r) { return r.soloTeta; }) / tomasProm * 100) : null,
    mlPorDia: diasT ? Math.round(suma(function (r) { return r.totalMl; }) / diasT) : null,
    intervaloMedioMin: promedio(sal),
    duracionMediaMin: promedio(dur),
    mojadosPorDia: dPan.length ? Math.round(dPan.reduce(function (a, d) { return a + pan[d].mojados; }, 0) / dPan.length * 10) / 10 : null,
    suciosPorDia: dPan.length ? Math.round(dPan.reduce(function (a, d) { return a + pan[d].sucios; }, 0) / dPan.length * 10) / 10 : null,
    suenoHorasPorDia: dSue.length ? Math.round(dSue.reduce(function (a, d) { return a + sue[d]; }, 0) / dSue.length / 6) / 10 : null,
    tempMax: temps.length ? Math.max.apply(null, temps) : null,
    llantos: cuenta('episodio', 'llanto'), colicos: cuenta('episodio', 'colico'), reflujos: cuenta('episodio', 'reflujo'),
    medicaciones: rs.filter(function (r) { return r.tipo === 'medicacion'; }).reduce(function (a, r) { a[r.texto] = (a[r.texto] || 0) + 1; return a; }, {}),
    pesoUltimo: ultimo('peso'), tallaUltima: ultimo('talla'),
    alimentos: rs.filter(function (r) { return r.tipo === 'alimento'; }).map(function (r) { return { alimento: r.texto, reaccion: r.texto2 }; }),
    preguntas: regs.filter(function (r) { return r.tipo === 'pregunta' && !r.valor; }).map(function (r) { return r.texto; })
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    RE_DIA, RE_HORA, RE_ID, ML_MAX, INTERVALO_DEFAULT_H, VENTANA_DIAS, DURACION_MAX_MIN, LADOS, TIPOS_REG, TIPOS_SOLO_SERVIDOR, CONFIG_DEFECTO,
    esFuturo, limpiarTomas, limpiarRegistros, limpiarConfig, ladoSugerido, intervaloSugerido, intervaloEfectivo, franjaDe, porFranja, avisoRacha, intervaloPorSemana,
    validarRegistro, validarConfig, panalesPorDia, suenoPorDia, edadDe, edadCurvaMeses, medicadoHoy, resumenSemana,
    diaADias, diasADia, diaSemana, inicioSemana, esDia, aMinutos, sumarMinutos, minutosHasta,
    leerDia, leerHora, validarToma, ordenar, ultimaToma, proximaToma,
    duracionMin, programadas, numerar, resumenPorDia
  };
}
