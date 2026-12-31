'use strict';
/* Control de Tomas — PWA. Las reglas de negocio están en logica.js. */

const TZ_AR = 'America/Argentina/Buenos_Aires';
const LS = { cfg: 'tomas_cfg', datos: 'tomas_datos', cola: 'tomas_cola', ajustes: 'tomas_ajustes', tema: 'tomas_tema', curso: 'tomas_curso', sueno: 'tomas_sueno', rechazados: 'tomas_rechazados' };
const RE_URL_API = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+\/|macros\/)s\/[\w-]+\/exec$/;
const ML_OPCIONES = [30, 60, 90, 120];
const DIAS_POR_PAGINA = 14;
const DIAS_VENTANA_MAX = 400;
const DIAS_SONDEO = 3;          // el sondeo de fondo solo mira los últimos días

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cargar = (k, def) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (_) { return def; } };
// false = no quedó guardado en el celular (almacenamiento lleno o bloqueado): sigue en memoria.
const guardarLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } };
const icono = (id, extra) => '<svg class="ic' + (extra ? ' ' + extra : '') + '" aria-hidden="true"><use href="#i-' + id + '"/></svg>';

// ---------- Estado ----------
let cfg = cargar(LS.cfg, null);                              // { url, clave }
const DATOS_VACIOS = () => ({ tomas: [], registros: [], config: null, calendario: false, hayMas: false });
function cargarDatos() {                                     // el caché también se revisa
  const d = Object.assign(DATOS_VACIOS(), cargar(LS.datos, {}));
  d.tomas = limpiarTomas(d.tomas);
  d.registros = limpiarRegistros(d.registros);
  d.config = limpiarConfig(d.config);
  return d;
}
let datos = cargarDatos();                                   // lo que confirmó la planilla
let cola = leerCola();                                       // operaciones que esperan red: crear / editar / borrar
let rechazados = cargar(LS.rechazados, []);                  // lo que el servidor no aceptó: se muestra en Ajustes
let almacenLleno = false;
let ajustes = Object.assign({ dias: 60, rango: 7, madrugada: 'auto' }, cargar(LS.ajustes, {})); // (intervaloH viejo: se migra a la planilla)
let enCurso = cargar(LS.curso, null);                        // { dia, hora, tramos }: toma empezada; tramos = cronómetro por lado [{ l, t0, t1 }]
let ladoSel = '';                                            // lado elegido para la toma que se va a guardar
let edLado = '';
let tipoSel = 'teta';                                        // lo que tomó: teta o mamadera (una cosa o la otra)
let edTipo = 'teta';
const expandidos = new Set();                                // días abiertos en el historial
const sync = { activo: false, otra: false, completa: false, error: false, servidor: '' };
let horaEditada = false;
let diasHistorial = DIAS_POR_PAGINA;
let editandoId = null;

// ---------- Hora de Argentina (no la del celular) ----------
const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: TZ_AR, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtHora = new Intl.DateTimeFormat('en-GB', { timeZone: TZ_AR, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function ahora() {
  const d = new Date();
  return { dia: fmtDia.format(d), hora: fmtHora.format(d) };
}

// ---------- Datos derivados ----------
// Lo confirmado + lo que está en cola (crear / editar / borrar) + lo que se está deshaciendo.
function tomasVista() {
  let lista = datos.tomas.map((t) => Object.assign({}, t));
  cola.forEach((o) => {
    if (o.op === 'crear') {
      if (!lista.some((t) => t.id === o.id)) {
        lista.push({ id: o.id, dia: o.dia, horaInicio: o.horaInicio || '', horaFin: o.horaFin, ml: Number(o.ml), lado: o.lado || '', minI: o.minI || 0, minD: o.minD || 0, pendiente: true });
      }
    } else if (o.op === 'editar') {
      const t = lista.find((x) => x.id === o.id);
      if (t) Object.assign(t, { dia: o.dia, horaInicio: o.horaInicio || '', horaFin: o.horaFin, ml: Number(o.ml), lado: o.lado || '', minI: o.minI || 0, minD: o.minD || 0, pendiente: true });
    } else if (o.op === 'borrar') {
      lista = lista.filter((t) => t.id !== o.id);
    }
  });
  return lista;
}

// Ajustes compartidos: lo de la planilla + los cambios que esperan red.
function configVista() {
  const c = Object.assign({}, CONFIG_DEFECTO, datos.config || {});
  cola.forEach((o) => { if (o.op === 'config') Object.assign(c, o.cambios); });
  return c;
}
// Tiempo entre tomas vigente: el fijo, o el sugerido si se eligió y hay datos suficientes.
function intervaloH() { return intervaloEfectivo(configVista(), tomasVista(), ahora().dia); }

const CAMPOS_REG = ['tipo', 'dia', 'hora', 'horaFin', 'valor', 'texto', 'texto2'];
function registrosVista() {
  let lista = datos.registros.map((r) => Object.assign({}, r));
  const campos = (o) => { const x = {}; CAMPOS_REG.forEach((k) => { x[k] = o[k]; }); return x; };
  cola.forEach((o) => {
    if (o.op === 'regCrear') {
      if (!lista.some((r) => r.id === o.id)) lista.push(Object.assign({ id: o.id, pendiente: true }, campos(o)));
    } else if (o.op === 'regEditar') {
      const r = lista.find((x) => x.id === o.id);
      if (r) Object.assign(r, campos(o), { pendiente: true });
    } else if (o.op === 'regBorrar') {
      lista = lista.filter((r) => r.id !== o.id);
    }
  });
  return lista;
}

function duracion(min) {
  min = Math.abs(Math.round(min));
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return m + ' min';
  return m ? h + ' h ' + m + ' min' : h + ' h';
}
const esNoche = (hhmm) => { const h = Number(hhmm.slice(0, 2)); return h >= 22 || h < 6; };
const fechaCorta = (iso) => { const p = iso.split('-'); return p[2] + '/' + p[1]; };
const fechaMes = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('es-AR', { day: 'numeric', month: 'short', timeZone: 'UTC' }).replace('.', '');
const num1 = (n) => n.toLocaleString('es-AR', { maximumFractionDigits: 1 });
function etiquetaDia(d, hoy) {
  if (d === hoy) return 'Hoy · ' + fechaCorta(d);
  if (d === sumarMinutos(hoy, '00:00', -1440).dia) return 'Ayer · ' + fechaCorta(d);
  const w = new Date(d + 'T12:00:00Z').toLocaleDateString('es-AR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');
  return w.charAt(0).toUpperCase() + w.slice(1) + ' ' + fechaCorta(d);
}

// ---------- Render ----------
function renderTodo() {
  renderHero();
  renderHoy();
  renderResumen();
  renderEstado();
  renderLado();
  renderTipo();
  renderBebe();
  renderSalud();
  renderMetricas();
  renderAjustesBebe();
  aplicarModoMadrugada();
}

function renderHero() {
  const tomas = tomasVista();
  const n = ahora();
  $('heroNum').textContent = tomas.filter((t) => t.dia === n.dia).length + 1;
  renderEnCurso(n);

  renderRacha(tomas, n);
  const hero = $('hero');
  const prox = proximaToma(tomas, intervaloH());
  if (!prox) {
    hero.classList.remove('tarde');
    $('heroHora').textContent = '--:--';
    $('heroSub').textContent = 'Registrá la primera toma';
    return;
  }
  const falta = minutosHasta(prox, n);
  const diaTxt = prox.dia > n.dia ? ' (mañana)' : prox.dia < n.dia ? ' (ayer)' : '';
  $('heroHora').textContent = prox.hora + diaTxt;
  hero.classList.toggle('tarde', falta < 0);
  $('heroSub').textContent = (falta >= 0 ? 'Faltan ' + duracion(falta) : 'Pasaron ' + duracion(falta) + ' de la hora')
    + ' · la última terminó a las ' + ultimaToma(tomas).horaFin;
}

function minutosLado(ms) {
  const r = { I: 0, D: 0 };
  ((enCurso && enCurso.tramos) || []).forEach((t) => { r[t.l] += ((t.t1 || ms) - t.t0) / 60000; });
  return r;
}
function renderEnCurso(n) {
  n = n || ahora();
  if (enCurso) {
    const min = minutosHasta(n, enCurso);
    if (min < 0 || min > DURACION_MAX_MIN) {   // se olvidó de terminarla: no sirve de inicio
      enCurso = null;
      localStorage.removeItem(LS.curso);
      aviso('Se descartó una toma en curso de hace más de 4 h');
    } else {
      $('enCursoTexto').textContent = 'En curso desde las ' + enCurso.hora + ' · ' + duracion(min);
      const m = minutosLado(Date.now());
      const abierto = (enCurso.tramos || []).find((t) => t.t1 == null);
      $('relojI').textContent = Math.floor(m.I) + ' min';
      $('relojD').textContent = Math.floor(m.D) + ' min';
      document.querySelectorAll('[data-lado-reloj]').forEach((b) => b.setAttribute('aria-pressed', String(!!abierto && abierto.l === b.dataset.ladoReloj)));
    }
  }
  $('enCurso').hidden = !enCurso;
  $('ladosReloj').hidden = !enCurso || tipoSel !== 'teta';
  $('ayudaReloj').hidden = !enCurso || tipoSel !== 'teta';
  $('btnEmpezar').hidden = !!enCurso;
}

const LADO_NOMBRE = { I: 'izquierda', D: 'derecha', A: 'ambas' };
function renderTipo() {
  document.querySelectorAll('#tipoPills .pill').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.tipo === tipoSel)));
  $('bloqueTeta').hidden = tipoSel !== 'teta';
  $('bloqueMama').hidden = tipoSel !== 'mama';
  renderEnCurso();
}
function renderTipoEd() {
  document.querySelectorAll('#edTipoPills .pill').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.tipo === edTipo)));
  $('edBloqueTeta').hidden = edTipo !== 'teta';
  $('edBloqueMama').hidden = edTipo !== 'mama';
}
function renderLado() {
  document.querySelectorAll('#ladoPills .pill').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.lado === ladoSel)));
  const sug = ladoSugerido(tomasVista());
  document.querySelectorAll('#ladoPills .pill').forEach((b) => b.classList.toggle('sugerido', !!sug && b.dataset.lado === sug));
  $('ladoHint').hidden = !sug;
  if (sug) $('ladoHint').textContent = 'Le toca la ' + LADO_NOMBRE[sug] + ' (la contraria a la última).';
}
// Lado según qué lados se usaron (no según los minutos redondeados): ambos = 'A'.
function ladoDeTramos() {
  const ts = (enCurso && enCurso.tramos) || [];
  const i = ts.some((t) => t.l === 'I'), d = ts.some((t) => t.l === 'D');
  return i && d ? 'A' : i ? 'I' : d ? 'D' : '';
}
function ladoReloj(l) {
  if (!enCurso) return;
  const ms = Date.now();
  enCurso.tramos = enCurso.tramos || [];
  const abierto = enCurso.tramos.find((t) => t.t1 == null);
  if (abierto) abierto.t1 = ms;
  if (!abierto || abierto.l !== l) enCurso.tramos.push({ l, t0: ms, t1: null });   // tocar el lado activo = pausa
  guardarLS(LS.curso, enCurso);
  ladoSel = ladoDeTramos() || ladoSel;
  renderEnCurso();
  renderLado();
}
function ladoTxt(t) {
  if (!t.lado) return '';
  if (t.minI || t.minD) return [t.minI ? 'Izq. ' + t.minI : '', t.minD ? 'Der. ' + t.minD : ''].filter(Boolean).join(' · ') + ' min';
  return { I: 'Izquierda', D: 'Derecha', A: 'Ambas' }[t.lado];
}

function filaHTML(t, nums, prog) {
  const teta = t.ml === 0;
  const dur = duracionMin(t);
  const arriba = [];
  if (dur !== null) arriba.push('<span>' + icono('cronometro', 'ic-s') + duracion(dur) + '</span>');
  if (t.lado) arriba.push('<span>' + icono('teta', 'ic-s') + esc(ladoTxt(t)) + '</span>');
  if (prog[t.id]) arriba.push('<span>' + icono('programada', 'ic-s') + 'Programada ' + esc(prog[t.id]) + '</span>');
  const horas = t.horaInicio ? esc(t.horaInicio) + ' → ' + esc(t.horaFin) : 'Terminó ' + esc(t.horaFin);
  return '<button type="button" class="fila" data-editar="' + esc(t.id) + '">'
    + '<span class="solo-lector">Editar la toma. </span>'
    + '<span class="fila-izq"><span class="nro num">' + nums[t.id] + '</span><span>'
    + (arriba.length ? '<span class="fila-top">' + arriba.join('') + '</span>' : '')
    + '<span class="fila-hora num">' + horas + (esNoche(t.horaFin) ? icono('noche') : '') + '</span></span></span>'
    + '<span class="fila-der">'
    + (t.pendiente ? '<span class="badge pend">Sin enviar</span>' : '')
    + (teta ? '<span class="badge teta">' + icono('teta') + 'Solo teta</span>'
            : '<span class="badge mama num">' + icono('mamadera') + esc(t.ml) + ' ml</span>')
    + '</span></button>';
}

function renderHoy() {
  const n = ahora();
  const tomas = tomasVista();
  const nums = numerar(tomas), prog = programadas(tomas, intervaloH());
  const lista = ordenar(tomas.filter((t) => t.dia === n.dia)).reverse();
  $('ayudaEditar').hidden = !lista.length;
  $('listaHoy').innerHTML = lista.length
    ? lista.map((t) => filaHTML(t, nums, prog)).join('')
    : '<p class="vacio">Todavía no registraste tomas hoy.</p>';
}

function renderResumen() {
  const n = ahora();
  const tomas = tomasVista();
  const resumen = resumenPorDia(tomas);
  const porDia = {};
  resumen.forEach((r) => { porDia[r.dia] = r; });

  // --- Hoy: solo teta vs mamadera ---
  const h = porDia[n.dia] || { totalTomas: 0, soloTeta: 0, conComplemento: 0, totalMl: 0, promedioMl: 0, duracionMediaMin: null, intervaloMedioMin: null };
  const pct = (x) => (h.totalTomas ? Math.round(x / h.totalTomas * 100) : 0);
  $('medTeta').textContent = h.soloTeta;
  $('medTetaSub').textContent = (h.soloTeta === 1 ? 'toma' : 'tomas') + ' · ' + pct(h.soloTeta) + '%';
  $('medMama').textContent = h.conComplemento;
  $('medMamaSub').textContent = (h.conComplemento === 1 ? 'toma' : 'tomas') + ' · ' + h.totalMl + ' ml';
  $('segTeta').style.flexGrow = h.soloTeta; $('segTeta').style.flexBasis = '0';
  $('segMama').style.flexGrow = h.conComplemento; $('segMama').style.flexBasis = '0';
  $('medSplit').setAttribute('aria-label', h.totalTomas
    ? 'Hoy: ' + h.soloTeta + ' solo teta y ' + h.conComplemento + ' con mamadera'
    : 'Sin tomas hoy');
  $('medMl').textContent = h.totalMl + ' ml';
  $('medProm').textContent = h.conComplemento ? h.promedioMl + ' ml' : '—';
  $('medInt').textContent = h.intervaloMedioMin === null ? '—' : duracion(h.intervaloMedioMin);
  $('medDur').textContent = h.duracionMediaMin === null ? '—' : duracion(h.duracionMediaMin);

  // --- Por día (7 / 14 / 30) ---
  document.querySelectorAll('#rango button').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.rango) === ajustes.rango)));
  const N = ajustes.rango;
  const dias = [];
  for (let i = N - 1; i >= 0; i--) dias.push(sumarMinutos(n.dia, '00:00', -i * 1440).dia);
  const etiqueta = (d, i) => {
    if (N === 7) return new Date(d + 'T12:00:00Z').toLocaleDateString('es-AR', { weekday: 'narrow', timeZone: 'UTC' }).toUpperCase();
    return N === 14 || i % 5 === 4 || d === n.dia ? Number(d.slice(8)) : '';
  };
  const maxT = Math.max(1, ...dias.map((d) => (porDia[d] ? porDia[d].totalTomas : 0)));
  const maxMl = Math.max(1, ...dias.map((d) => (porDia[d] ? porDia[d].totalMl : 0)));
  const ALTO = 86;
  const columna = (d, i, pila, valor) =>
    '<div class="bar' + (d === n.dia ? ' hoy' : '') + '"><b class="num">' + (N === 7 ? valor : '') + '</b>' + pila
    + '<span class="bar-dia num">' + etiqueta(d, i) + '</span></div>';
  $('barrasTomas').classList.toggle('denso', N > 7);
  $('barrasMl').classList.toggle('denso', N > 7);
  $('barrasTomas').innerHTML = dias.map((d, i) => {
    const r = porDia[d];
    const pila = r
      ? '<div class="bar-pila" style="height:' + Math.max(4, Math.round(r.totalTomas / maxT * ALTO)) + 'px"><span class="s-teta" style="flex:' + r.soloTeta + '"></span><span class="s-mama" style="flex:' + r.conComplemento + '"></span></div>'
      : '<div class="bar-pila vacia" style="height:3px"></div>';
    return columna(d, i, pila, r ? r.totalTomas : 0);
  }).join('');
  $('barrasMl').innerHTML = dias.map((d, i) => {
    const ml = porDia[d] ? porDia[d].totalMl : 0;
    const pila = '<div class="bar-pila' + (ml ? '' : ' vacia') + '" style="height:' + (ml ? Math.max(4, Math.round(ml / maxMl * ALTO)) : 3) + 'px"></div>';
    return columna(d, i, pila, ml);
  }).join('');
  $('barrasTomas').setAttribute('aria-label', 'Tomas por día: ' + dias.map((d) => fechaCorta(d) + ' ' + (porDia[d] ? porDia[d].soloTeta + ' solo teta, ' + porDia[d].conComplemento + ' con mamadera' : 'ninguna')).join('; '));
  $('barrasMl').setAttribute('aria-label', 'Complemento por día: ' + dias.map((d) => fechaCorta(d) + ' ' + (porDia[d] ? porDia[d].totalMl : 0) + ' ml').join('; '));

  renderHistorial(resumen, tomas, n);
}

function renderHistorial(resumen, tomas, n) {
  const nums = numerar(tomas), prog = programadas(tomas, intervaloH());
  const visibles = resumen.slice(0, diasHistorial);
  let html = '', semana = null;
  const semanas = {};
  visibles.forEach((m) => { (semanas[inicioSemana(m.dia)] = semanas[inicioSemana(m.dia)] || []).push(m); });

  visibles.forEach((m) => {
    const ini = inicioSemana(m.dia);
    if (ini !== semana) {
      semana = ini;
      const g = semanas[ini];
      const completos = g.filter((x) => x.dia !== n.dia), prom = completos.length ? completos : g;   // hoy está incompleto
      const tt = prom.reduce((a, x) => a + x.totalTomas, 0), mm = prom.reduce((a, x) => a + x.totalMl, 0);
      html += '<h3 class="semana"><span>' + fechaMes(ini) + ' – ' + fechaMes(sumarMinutos(ini, '00:00', 6 * 1440).dia) + '</span>'
        + '<span class="num">' + num1(tt / prom.length) + ' tomas/día · ' + Math.round(mm / prom.length) + ' ml/día</span></h3>';
    }
    const abierto = expandidos.has(m.dia);
    html += '<div class="dia"><button type="button" class="dia-cab" data-dia="' + m.dia + '" aria-expanded="' + abierto + '" aria-controls="det-' + m.dia + '">'
      + '<span class="dia-fecha">' + esc(etiquetaDia(m.dia, n.dia)) + '</span>'
      + '<span class="dia-ml num">' + (m.totalMl ? m.totalMl + ' ml' : '') + '</span>' + icono('abajo')
      + '<span class="dia-tipos num"><span class="t-teta">' + icono('teta') + m.soloTeta + '</span><span class="t-mama">' + icono('mamadera') + m.conComplemento + '</span></span>'
      + '<span class="dia-barra"><span class="s-teta" style="flex:' + m.soloTeta + '"></span><span class="s-mama" style="flex:' + m.conComplemento + '"></span></span>'
      + '</button>';
    if (abierto) {
      const delDia = ordenar(tomas.filter((t) => t.dia === m.dia)).reverse();
      html += '<div class="dia-det" id="det-' + m.dia + '"><div class="dia-stats num">'
        + '<span>' + m.totalTomas + (m.totalTomas === 1 ? ' toma' : ' tomas') + '</span>'
        + (m.intervaloMedioMin !== null ? '<span>' + icono('intervalo', 'ic-s') + duracion(m.intervaloMedioMin) + ' entre tomas</span>' : '')
        + (m.duracionMediaMin !== null ? '<span>' + icono('cronometro', 'ic-s') + duracion(m.duracionMediaMin) + ' por toma</span>' : '')
        + '</div><div class="feed">' + delDia.map((t) => filaHTML(t, nums, prog)).join('') + '</div></div>';
    }
    html += '</div>';
  });
  $('historial').innerHTML = html || '<p class="vacio">Sin historial todavía.</p>';
  $('btnMas').hidden = !(resumen.length > diasHistorial || datos.hayMas);
}

const retenida = (o) => o.hasta > Date.now();   // borrado que todavía se puede deshacer
function renderEstado() {
  const p = cola.filter((o) => !retenida(o)).length;
  const pend = p + (p === 1 ? ' pendiente' : ' pendientes');
  let estado, texto;
  if (sync.activo) { estado = 'sync'; texto = 'Sincronizando…'; }
  else if (sync.servidor) { estado = 'off'; texto = p ? 'Error al enviar · ' + p : 'Error del servidor'; }
  else if (sync.error) { estado = 'off'; texto = p ? 'Sin conexión · ' + pend : 'Sin conexión'; }
  else if (p) { estado = 'pend'; texto = pend; }
  else if (rechazados.length) { estado = 'pend'; texto = 'Revisar Ajustes'; }
  else { estado = 'ok'; texto = 'Al día'; }
  $('chipEstado').dataset.estado = estado;
  $('chipTexto').textContent = texto;
  $('ajEstado').textContent = sync.activo ? 'Enviando datos…'
    : sync.servidor ? 'El servidor respondió con un error: ' + sync.servidor + '. Se reintenta solo.'
    : p ? p + (p === 1 ? ' cambio espera' : ' cambios esperan') + ' conexión. Se envían solos cuando vuelva internet.'
    : sync.error ? 'No se pudo conectar. Se reintenta solo.'
    : 'Todo guardado en la planilla.';

  // Un cambio que falla una y otra vez frena a los siguientes: se puede descartar a mano.
  const primero = cola[0];
  const trabado = !!(sync.servidor && primero && primero.intentos >= 3);
  $('colaTrabada').hidden = !trabado;
  if (trabado) $('colaTrabadaTexto').textContent = 'Este cambio no se puede enviar y frena a los demás: ' + describirOp(primero) + '.';
  $('rechazados').hidden = !rechazados.length;
  $('listaRechazados').innerHTML = rechazados.map((r) => '<li>' + esc(r.texto) + ' <span>(' + esc(r.detalle) + ')</span></li>').join('');
}

function describirOp(o) {
  const cuando = o.dia ? ' del ' + fechaCorta(o.dia) : '';
  if (o.op === 'crear' || o.op === 'editar') {
    return (o.op === 'crear' ? 'Toma' : 'Corrección de la toma') + cuando + ' a las ' + o.horaFin + (o.ml ? ' (' + o.ml + ' ml)' : ' (teta)');
  }
  if (o.op === 'borrar' || o.op === 'regBorrar') return o.op === 'borrar' ? 'Borrado de una toma' : 'Borrado de un registro';
  if (o.op === 'config') return 'Cambio de ajustes (' + Object.keys(o.cambios).join(', ') + ')';
  const valor = o.tipo === 'peso' ? ' ' + o.valor + ' g' : o.tipo === 'talla' ? ' ' + o.valor + ' mm' : o.tipo === 'temperatura' ? ' ' + o.valor / 10 + ' °C' : '';
  return 'Registro de ' + o.tipo + cuando + (o.hora ? ' a las ' + o.hora : '') + valor + (o.texto ? ': ' + o.texto : '');
}

// ---------- Aviso (con acción opcional) ----------
let toastTimer;
function aviso(texto, accion) {
  $('toastTexto').textContent = texto;
  const b = $('toastAccion');
  b.hidden = !accion;
  b.textContent = accion ? accion.texto : '';
  b.onclick = accion ? () => { accion.hacer(); ocultarAviso(); } : null;
  $('toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(ocultarAviso, accion ? 5000 : 2600);
}
function ocultarAviso() { $('toast').classList.remove('visible'); }

// Doble toque: la misma acción dos veces en menos de 1,5 s cuenta una sola.
const ultimoToque = {};
function repetido(clave) {
  const t = Date.now();
  if (t - (ultimoToque[clave] || 0) < 1500) return true;
  ultimoToque[clave] = t;
  return false;
}

// Solo un toque en el fondo cierra la hoja. Un clic "de teclado" sobre un botón interno llega con
// coordenadas 0,0: sin mirar el destino se confundía con un toque afuera.
function cerrarAlTocarAfuera(dlg, alCerrar) {
  dlg.addEventListener('click', (e) => {
    if (e.target !== dlg) return;
    const r = dlg.getBoundingClientRect();
    if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) {
      if (alCerrar) alCerrar();
      dlg.close();
    }
  });
}

// ---------- Acciones ----------
function leerCola() {
  const c = cargar(LS.cola, []);
  if (!Array.isArray(c)) return [];
  if (c.some((o) => !o.uid)) { c.forEach((o) => { o.uid = o.uid || nuevoId(); }); guardarLS(LS.cola, c); }
  return c;
}
function guardarCola() {
  let ok = guardarLS(LS.cola, cola);
  if (!ok) {   // el caché se puede volver a bajar; lo que falta enviar, no
    try { localStorage.removeItem(LS.datos); } catch (_) { /* bloqueado */ }
    ok = guardarLS(LS.cola, cola);
  }
  almacenLleno = !ok;
  $('avisoAlmacen').hidden = ok;
  return ok;
}
function encolar(op) { op.uid = nuevoId(); cola.push(op); guardarCola(); return op; }
function sacarDeCola(uid) { cola = cola.filter((o) => o.uid !== uid); guardarCola(); }
function rechazar(o, detalle) {
  rechazados = [{ texto: describirOp(o), detalle: String(detalle || 'sin detalle') }].concat(rechazados).slice(0, 30);
  guardarLS(LS.rechazados, rechazados);
}
function nuevoId() {
  return (crypto.randomUUID && crypto.randomUUID()) || (Date.now().toString(36) + Math.random().toString(36).slice(2, 12));
}

// El borrado queda en la cola (guardado) pero retenido 5 s: sobrevive a una recarga y se puede deshacer.
function borrarConDeshacer(op, texto) {
  op.hasta = Date.now() + 5200;
  encolar(op);
  renderTodo();
  setTimeout(() => sincronizar(), 5300);
  aviso(texto, { texto: 'Deshacer', hacer: () => { sacarDeCola(op.uid); renderTodo(); } });
}

function pintarPills(contenedor) {
  $(contenedor).innerHTML = ML_OPCIONES.map((v) =>
    '<button type="button" class="pill" role="radio" aria-checked="false" data-ml="' + v + '">'
    + icono('mamadera') + v + ' ml</button>').join('');
}
function setMl(contenedor, input, valor) {
  $(input).value = valor || '';
  $(contenedor).querySelectorAll('.pill').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.ml) === Number(valor))));
}
function enlazarPills(contenedor, input) {
  $(contenedor).addEventListener('click', (e) => { const b = e.target.closest('.pill'); if (b) setMl(contenedor, input, b.dataset.ml); });
  $(input).addEventListener('input', (e) => setMl(contenedor, input, e.target.value));
}

function empezar() {
  const n = ahora();
  enCurso = { dia: n.dia, hora: n.hora, tramos: [] };
  guardarLS(LS.curso, enCurso);
  horaEditada = false;
  renderEnCurso(n);
  aviso('Toma en curso desde las ' + n.hora);
}
function cancelarCurso() {
  const previa = enCurso;
  enCurso = null;
  localStorage.removeItem(LS.curso);
  renderEnCurso();
  aviso('Toma en curso cancelada', { texto: 'Deshacer', hacer: () => { enCurso = previa; guardarLS(LS.curso, previa); renderEnCurso(); } });
}

function guardar() {
  const n = ahora();
  let dia = n.dia, horaFin = n.hora, horaInicio = enCurso ? enCurso.hora : '';   // la hora se toma AL TOCAR, no al abrir la app
  if (horaEditada) { dia = $('inputDia').value; horaFin = $('inputHora').value; horaInicio = $('inputInicio').value; }
  let lado = '', minI = 0, minD = 0, ml = 0;
  if (tipoSel === 'mama') {
    ml = Number($('inputMl').value) || 0;
    if (!(ml > 0)) { aviso('Poné cuántos ml tomó en la mamadera'); return; }
  } else {
    lado = ladoSel;
  }
  if (tipoSel === 'teta' && enCurso && enCurso.tramos && enCurso.tramos.length) {
    const m = minutosLado(Date.now());
    minI = Math.min(DURACION_MAX_MIN, Math.round(m.I)); minD = Math.min(DURACION_MAX_MIN, Math.round(m.D));
    lado = ladoDeTramos() || ladoSel;
  }
  const op = {
    op: 'crear', id: nuevoId(), dia, horaInicio, horaFin,
    ml,
    lado, minI, minD,
    intervaloH: intervaloH(),
  };
  const v = validarToma(op, diaADias(n.dia));
  if (!v.ok) { aviso(v.error); return; }
  if (esFuturo(dia, horaFin, n)) { aviso('Esa hora todavía no pasó. ¿Fue ayer?'); return; }
  if (repetido('toma')) return;
  op.ml = v.toma.ml;
  encolar(op);
  enCurso = null;
  localStorage.removeItem(LS.curso);
  setMl('mlPills', 'inputMl', '');
  ladoSel = '';
  horaEditada = false;
  $('detalles').open = false;
  renderTodo();
  aviso('Toma guardada', { texto: 'Deshacer', hacer: () => borrar(op.id) });
  sincronizar();
}

// ---- Editar ----
function abrirEditar(id) {
  const t = tomasVista().find((x) => x.id === id);
  if (!t) return;
  editandoId = id;
  $('edDia').value = t.dia;
  $('edInicio').value = t.horaInicio || '';
  $('edFin').value = t.horaFin;
  edTipo = t.ml > 0 ? 'mama' : 'teta';
  setMl('edPills', 'edMl', t.ml);
  edLado = t.ml > 0 ? '' : (t.lado || '');
  renderTipoEd();
  pintarLadoEd();
  $('edMinI').value = t.minI || 0;
  $('edMinD').value = t.minD || 0;
  $('dlgError').hidden = true;
  $('dlgEditar').showModal();
}
function pintarLadoEd() {
  document.querySelectorAll('#edLadoPills .pill').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.lado === edLado)));
}
function guardarEdicion(e) {
  e.preventDefault();
  const original = tomasVista().find((x) => x.id === editandoId);
  if (!original) { $('dlgEditar').close(); return; }
  const op = {
    op: 'editar', id: editandoId, dia: $('edDia').value, horaInicio: $('edInicio').value, horaFin: $('edFin').value,
    ml: edTipo === 'mama' ? Number($('edMl').value) || 0 : 0, intervaloH: intervaloH(),
    lado: edTipo === 'teta' ? edLado : '', minI: edTipo === 'teta' ? Number($('edMinI').value) || 0 : 0, minD: edTipo === 'teta' ? Number($('edMinD').value) || 0 : 0,
  };
  if (edTipo === 'mama' && !(op.ml > 0)) { $('dlgError').textContent = 'Poné cuántos ml tomó en la mamadera'; $('dlgError').hidden = false; return; }
  // La ventana de fechas solo cuenta si se cambia el día: corregir una toma vieja no la toca.
  const v = validarToma(op, op.dia === original.dia ? null : diaADias(ahora().dia));
  if (!v.ok) { $('dlgError').textContent = v.error; $('dlgError').hidden = false; return; }
  if ((op.dia !== original.dia || op.horaFin !== original.horaFin) && esFuturo(op.dia, op.horaFin, ahora())) {
    $('dlgError').textContent = 'Esa hora todavía no pasó. ¿Fue ayer?'; $('dlgError').hidden = false; return;
  }
  op.ml = v.toma.ml;
  encolar(op);
  $('dlgEditar').close();
  renderTodo();
  aviso('Cambios guardados');
  sincronizar();
}

function borrar(id) {
  borrarConDeshacer({ op: 'borrar', id, intervaloH: intervaloH() }, 'Toma eliminada');
}

// ---------- Red ----------
async function llamar(cuerpo, conf) {
  conf = conf || cfg;
  const ctl = new AbortController();
  const corte = setTimeout(() => ctl.abort(), 25000);
  try {
    // text/plain evita el "preflight" CORS, que Apps Script no responde.
    const resp = await fetch(conf.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({}, cuerpo, { clave: conf.clave })),
      signal: ctl.signal,
    });
    // Falla de red: fetch tira una excepción. Todo lo que sigue es el servidor respondiendo mal.
    const delServidor = (msg) => Object.assign(new Error(msg), { servidor: true });
    let r;
    try { r = await resp.json(); } catch (e) {
      if (ctl.signal.aborted) throw e;
      throw delServidor('respuesta ilegible (HTTP ' + resp.status + ')');
    }
    if (!r.ok && r.error === 'clave') throw Object.assign(new Error('clave'), { clave: true });
    if (!r.ok && !r.permanente) {
      throw delServidor(r.error === 'accion' ? 'falta actualizar Apps Script' : r.detalle || r.error || 'error');
    }
    return r;
  } finally {
    clearTimeout(corte);
  }
}

// La respuesta reemplaza lo que cae dentro de su ventana (desde…hoy); lo más viejo ya cargado se conserva.
function aplicarRespuesta(r, ventanaCompleta) {
  if (!esDia(r.desde)) throw Object.assign(new Error('respuesta incompleta'), { servidor: true });
  datos.tomas = datos.tomas.filter((t) => t.dia < r.desde).concat(limpiarTomas(r.tomas));
  // Los registros "permanentes" (peso, vacunas, notas…) vienen siempre completos; el resto, solo los de la ventana.
  datos.registros = datos.registros.filter((x) => !(TIPOS_REG[x.tipo].permanente || x.dia >= r.desde)).concat(limpiarRegistros(r.registros));
  if (r.config) datos.config = limpiarConfig(r.config);
  datos.calendario = !!r.calendario;
  if (ventanaCompleta) datos.hayMas = !!r.hayMas;
  guardarLS(LS.datos, datos);
}

function cuerpoDe(o) {
  const comun = { dias: ajustes.dias, intervaloH: o.intervaloH || intervaloH() };
  if (o.op === 'borrar') return Object.assign({ accion: 'borrar', id: o.id }, comun);
  if (o.op === 'regBorrar') return Object.assign({ accion: 'regBorrar', id: o.id }, comun);
  if (o.op === 'config') return Object.assign({ accion: 'config', cambios: o.cambios }, comun);
  if (o.op === 'regCrear' || o.op === 'regEditar') {
    const c = { accion: o.op, id: o.id };
    CAMPOS_REG.forEach((k) => { c[k] = o[k]; });
    return Object.assign(c, comun);
  }
  return Object.assign({ accion: o.op, id: o.id, dia: o.dia, horaInicio: o.horaInicio || '', horaFin: o.horaFin, ml: o.ml, lado: o.lado || '', minI: o.minI || 0, minD: o.minD || 0 }, comun);
}

// Versiones anteriores guardaban el tiempo entre tomas en cada celular: se pasa a la planilla una vez.
function migrarIntervalo() {
  if (ajustes.intervaloH == null || !datos.config) return;
  const h = Number(ajustes.intervaloH);
  delete ajustes.intervaloH;
  guardarLS(LS.ajustes, ajustes);
  if (h !== INTERVALO_DEFAULT_H && h >= 1 && h <= 8 && datos.config.intervaloH === INTERVALO_DEFAULT_H) {
    encolar({ op: 'config', cambios: { intervaloH: h } });
  }
}

// Manda la cola en orden. Se detiene en un borrado retenido o en un error del servidor.
async function vaciarCola() {
  while (cola.length) {
    const o = cola[0];
    if (retenida(o)) { setTimeout(() => sincronizar(), o.hasta - Date.now() + 100); return; }
    let r;
    try {
      r = await llamar(cuerpoDe(o));
    } catch (e) {
      if (!e.servidor) throw e;
      const actual = cola.find((x) => x.uid === o.uid);
      if (actual) { actual.intentos = (actual.intentos || 0) + 1; guardarCola(); }
      sync.servidor = e.message;
      return;
    }
    sacarDeCola(o.uid);
    if (r.ok) aplicarRespuesta(r, true);
    else { rechazar(o, r.detalle); aviso('No se pudo guardar: ' + r.detalle + '. Quedó anotado en Ajustes.'); }
    renderTodo();
  }
}
// Con la app abierta dos veces (pestaña + instalada), solo una envía a la vez.
function conCandado(fn) {
  return navigator.locks ? navigator.locks.request('tomas-sync', fn) : fn();
}

// completa = true: pide toda la ventana de días. Si no, solo los últimos días (sondeo barato).
async function sincronizar(completa) {
  if (!cfg) return;
  if (sync.activo) { sync.otra = true; sync.completa = sync.completa || !!completa; return; }
  sync.activo = true;
  sync.completa = !!completa;
  renderEstado();
  try {
    do {
      sync.otra = false;
      await conCandado(async () => {
        if (!almacenLleno) cola = leerCola();
        sync.servidor = '';
        await vaciarCola();
        const total = sync.completa;   // aunque la cola esté trabada, se ve lo que cargó el otro celular
        sync.completa = false;
        const r = await llamar({ accion: 'listar', dias: total ? ajustes.dias : DIAS_SONDEO });
        aplicarRespuesta(r, total);
        migrarIntervalo();
        renderTodo();
      });
    } while (sync.otra);
    sync.error = false;
  } catch (e) {
    if (e.clave) mostrarSetup('La clave no coincide. Revisala y volvé a conectar.');
    else if (e.servidor) sync.servidor = e.message;
    else sync.error = true;
  } finally {
    sync.activo = false;
    renderEstado();
  }
}

// ---------- Pantallas ----------
function mostrarSetup(error) {
  if ($('setup').hidden && cfg) $('setupUrl').value = cfg.url;   // no pisar lo que se está escribiendo
  $('app').hidden = true;
  $('setup').hidden = false;
  $('btnCancelarSetup').hidden = !cfg;
  $('setupError').hidden = !error;
  $('setupError').textContent = error || '';
}
function verApp() {
  $('setup').hidden = true;
  $('app').hidden = false;
  renderTodo();
}
function mostrarApp() { verApp(); sincronizar(true); }

// Cambiar de planilla: nada de la anterior (ni lo pendiente) viaja a la nueva.
function conectar(nueva) {
  const otra = !cfg || cfg.url !== nueva.url;
  cfg = nueva;
  guardarLS(LS.cfg, cfg);
  if (!otra) return;
  datos = DATOS_VACIOS();
  rechazados = [];
  guardarLS(LS.datos, datos);
  guardarLS(LS.rechazados, rechazados);
  if (cola.length) { cola = []; guardarLS(LS.cola, cola); }
}
const avisoPendientes = () => (cola.length ? ' Hay ' + cola.length + ' cambio(s) sin enviar que se van a descartar.' : '');

const TABS = ['tomas', 'bebe', 'med', 'salud', 'ajustes'];
function cambiarTab(nombre) {
  TABS.forEach((t) => {
    const activa = t === nombre;
    $('vista-' + t).hidden = !activa;
    const b = $('tab-' + t);
    b.setAttribute('aria-selected', String(activa));
    b.tabIndex = activa ? 0 : -1;
  });
}

// El enlace puede venir de cualquiera: nunca cambia de planilla sin preguntar.
function leerEnlaceDeConfiguracion() {
  if (!location.hash) return;
  const p = new URLSearchParams(location.hash.slice(1));
  const url = p.get('u'), clave = p.get('k');
  history.replaceState(null, '', location.pathname + location.search); // la clave no queda en la barra ni en el historial
  if (!url || !clave || !RE_URL_API.test(url)) return;
  if (!cfg || cfg.url !== url) {
    const pregunta = cfg
      ? 'Este enlace CAMBIA la planilla conectada en este celular.' + avisoPendientes()
      : '¿Conectar este celular con la planilla del enlace?';
    if (!confirm(pregunta + ' Aceptá solo si te lo pasó alguien de tu familia.')) return;
  }
  conectar({ url, clave });
}

// ---------- Arranque ----------
document.addEventListener('DOMContentLoaded', () => {
  leerEnlaceDeConfiguracion();

  // Registrar
  pintarPills('mlPills'); pintarPills('edPills');
  setMl('mlPills', 'inputMl', '');
  enlazarPills('mlPills', 'inputMl'); enlazarPills('edPills', 'edMl');
  $('tipoPills').addEventListener('click', (e) => { const b = e.target.closest('.pill'); if (b) { tipoSel = b.dataset.tipo; renderTipo(); } });
  $('edTipoPills').addEventListener('click', (e) => { const b = e.target.closest('.pill'); if (b) { edTipo = b.dataset.tipo; renderTipoEd(); } });
  $('ladoPills').addEventListener('click', (e) => { const b = e.target.closest('.pill'); if (b) { ladoSel = ladoSel === b.dataset.lado ? '' : b.dataset.lado; renderLado(); } });
  $('ladosReloj').addEventListener('click', (e) => { const b = e.target.closest('[data-lado-reloj]'); if (b) ladoReloj(b.dataset.ladoReloj); });
  $('edLadoPills').addEventListener('click', (e) => { const b = e.target.closest('.pill'); if (b) { edLado = b.dataset.lado; pintarLadoEd(); } });
  $('btnGuardar').addEventListener('click', guardar);
  $('btnEmpezar').addEventListener('click', empezar);
  $('btnCancelarCurso').addEventListener('click', cancelarCurso);
  $('detalles').addEventListener('toggle', () => {
    if ($('detalles').open && !horaEditada) {
      const n = ahora();
      $('inputDia').value = n.dia;
      $('inputInicio').value = enCurso ? enCurso.hora : '';
      $('inputHora').value = n.hora;
      $('inputDia').min = sumarMinutos(n.dia, '00:00', -VENTANA_DIAS * 1440).dia;
      $('inputDia').max = sumarMinutos(n.dia, '00:00', 1440).dia;
    }
  });
  ['inputDia', 'inputInicio', 'inputHora'].forEach((id) => $(id).addEventListener('input', () => { horaEditada = true; }));

  // Tocar una toma (hoy o dentro del historial) abre la edición
  document.addEventListener('click', (e) => {
    const f = e.target.closest('[data-editar]');
    if (f) abrirEditar(f.dataset.editar);
  });
  $('formEditar').addEventListener('submit', guardarEdicion);
  $('btnDlgX').addEventListener('click', () => $('dlgEditar').close());
  $('btnDlgBorrar').addEventListener('click', () => { $('dlgEditar').close(); borrar(editandoId); });
  cerrarAlTocarAfuera($('dlgEditar'));

  // Resumen
  document.querySelectorAll('#rango button').forEach((b) => b.addEventListener('click', () => {
    ajustes.rango = Number(b.dataset.rango); guardarLS(LS.ajustes, ajustes); renderResumen();
  }));
  $('historial').addEventListener('click', (e) => {
    const b = e.target.closest('[data-dia]');
    if (!b) return;
    const d = b.dataset.dia;
    expandidos.has(d) ? expandidos.delete(d) : expandidos.add(d);
    renderResumen();
    const nuevo = document.querySelector('[data-dia="' + d + '"]');
    if (nuevo) nuevo.focus();
  });
  $('btnMas').addEventListener('click', () => {
    diasHistorial += DIAS_POR_PAGINA;
    const conDatos = resumenPorDia(tomasVista()).length;
    if (diasHistorial > conDatos && datos.hayMas && ajustes.dias < DIAS_VENTANA_MAX) {   // se acabó lo cargado: pedir más viejo
      ajustes.dias = Math.min(DIAS_VENTANA_MAX, ajustes.dias + 60);
      guardarLS(LS.ajustes, ajustes);
      sincronizar(true);
    }
    renderResumen();
  });

  // Pestañas (con flechas del teclado)
  const tabs = TABS;
  tabs.forEach((t, i) => {
    $('tab-' + t).addEventListener('click', () => cambiarTab(t));
    $('tab-' + t).addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const sig = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      cambiarTab(sig);
      $('tab-' + sig).focus();
    });
  });

  // Ajustes
  $('selTema').value = localStorage.getItem(LS.tema) || 'auto';
  $('selTema').addEventListener('change', (e) => { localStorage.setItem(LS.tema, e.target.value); window.aplicarTema(); });
  $('chipEstado').addEventListener('click', () => sincronizar(true));
  $('btnSync').addEventListener('click', () => sincronizar(true));
  $('btnReconectar').addEventListener('click', () => mostrarSetup(''));
  $('btnCopiar').addEventListener('click', async () => {
    const enlace = location.origin + location.pathname + '#u=' + encodeURIComponent(cfg.url) + '&k=' + encodeURIComponent(cfg.clave);
    try { await navigator.clipboard.writeText(enlace); aviso('Enlace copiado. Contiene la clave: mandalo solo a quien confíes.'); }
    catch (_) { aviso('No se pudo copiar'); }
  });

  // Conexión inicial
  $('formSetup').addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = $('setupUrl').value.trim(), clave = $('setupClave').value.trim();
    const err = $('setupError');
    if (!RE_URL_API.test(url)) { err.hidden = false; err.textContent = 'La dirección debe empezar con https://script.google.com/ y terminar en /exec.'; return; }
    if (cfg && cfg.url !== url && cola.length && !confirm('Vas a cambiar de planilla.' + avisoPendientes() + ' ¿Seguir?')) return;
    const btn = $('btnConectar');
    btn.disabled = true; btn.textContent = 'Conectando…'; err.hidden = true;
    try {
      const r = await llamar({ accion: 'listar', dias: ajustes.dias }, { url, clave });
      conectar({ url, clave });
      aplicarRespuesta(r, true);
      $('setupClave').value = '';
      mostrarApp();
    } catch (ex) {
      err.hidden = false;
      err.textContent = ex.clave ? 'La clave no coincide.' : 'No se pudo conectar. Revisá la dirección y tu conexión.';
    } finally {
      btn.disabled = false; btn.textContent = 'Conectar';
    }
  });

  $('btnCancelarSetup').addEventListener('click', verApp);
  $('btnDescartarCola').addEventListener('click', () => {
    const o = cola[0];
    if (!o || !confirm('¿Descartar este cambio? No se va a guardar en la planilla.')) return;
    rechazar(o, 'descartado a mano');
    sacarDeCola(o.uid);
    renderTodo();
    sincronizar();
  });
  $('btnLimpiarRechazados').addEventListener('click', () => { rechazados = []; guardarLS(LS.rechazados, rechazados); renderEstado(); });

  // La app abierta dos veces comparte el almacenamiento: tomar lo que guardó la otra.
  window.addEventListener('storage', (e) => {
    if (e.key === LS.cola) cola = leerCola();
    else if (e.key === LS.datos) datos = cargarDatos();
    else if (e.key === LS.cfg) cfg = cargar(LS.cfg, null);
    else if (e.key === LS.curso) enCurso = cargar(LS.curso, null);
    else if (e.key === LS.sueno) sueno = cargar(LS.sueno, null);
    else if (e.key === LS.rechazados) rechazados = cargar(LS.rechazados, []);
    else return;
    if (cfg && !$('app').hidden) renderTodo();
  });

  // Instalar
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (!standalone && ios) { $('cardInstalar').hidden = false; $('ayudaIos').hidden = false; }
  let promptInstalar;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    promptInstalar = e;
    $('cardInstalar').hidden = false;
    $('btnInstalar').hidden = false;
  });
  $('btnInstalar').addEventListener('click', async () => {
    if (!promptInstalar) return;
    promptInstalar.prompt();
    await promptInstalar.userChoice;
    promptInstalar = null;
    $('cardInstalar').hidden = true;
  });

  // Al volver a la app: refrescar (la hora y lo que cargó el otro celular)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { renderTodo(); sincronizar(); } });
  window.addEventListener('online', () => sincronizar());
  setInterval(() => { if (document.visibilityState === 'visible') tickBebe(); }, 30000);
  setInterval(() => { if (document.visibilityState === 'visible') sincronizar(); }, 120000);

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sin SW sigue funcionando, solo que no abre sin conexión */ });
  }

  cfg ? mostrarApp() : mostrarSetup('');
});
