'use strict';
/* Control de Tomas — PWA. Las reglas de negocio están en logica.js. */

const TZ_AR = 'America/Argentina/Buenos_Aires';
const LS = { cfg: 'tomas_cfg', datos: 'tomas_datos', cola: 'tomas_cola', ajustes: 'tomas_ajustes', tema: 'tomas_tema', curso: 'tomas_curso', sueno: 'tomas_sueno' };
const RE_URL_API = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+\/|macros\/)s\/[\w-]+\/exec$/;
const ML_OPCIONES = [30, 60, 90, 120];
const DIAS_POR_PAGINA = 14;
const DIAS_VENTANA_MAX = 400;
const DIAS_SONDEO = 3;          // el sondeo de fondo solo mira los últimos días

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cargar = (k, def) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (_) { return def; } };
const guardarLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* modo privado: sigue en memoria */ } };
const icono = (id, extra) => '<svg class="ic' + (extra ? ' ' + extra : '') + '" aria-hidden="true"><use href="#i-' + id + '"/></svg>';

// ---------- Estado ----------
let cfg = cargar(LS.cfg, null);                              // { url, clave }
let datos = Object.assign({ tomas: [], registros: [], config: null, calendario: false, hayMas: false }, cargar(LS.datos, {})); // lo que confirmó la planilla
let cola = cargar(LS.cola, []);                              // operaciones que esperan red: crear / editar / borrar
let ajustes = Object.assign({ dias: 60, rango: 7, madrugada: 'auto' }, cargar(LS.ajustes, {})); // (intervaloH viejo: se migra a la planilla)
let enCurso = cargar(LS.curso, null);                        // { dia, hora, tramos }: toma empezada; tramos = cronómetro por lado [{ l, t0, t1 }]
let ladoSel = '';                                            // lado elegido para la toma que se va a guardar
let edLado = '';
let tipoSel = 'teta';                                        // lo que tomó: teta o mamadera (una cosa o la otra)
let edTipo = 'teta';
const ocultas = new Set();                                   // borradas en la ventana de "Deshacer"
const expandidos = new Set();                                // días abiertos en el historial
const sync = { activo: false, otra: false, completa: false, error: false };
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
  return lista.filter((t) => !ocultas.has(t.id));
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
  return lista.filter((r) => !ocultas.has(r.id));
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
  return '<button type="button" class="fila" data-editar="' + esc(t.id) + '" aria-label="Editar la toma de las ' + esc(t.horaFin) + '">'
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
      const tt = g.reduce((a, x) => a + x.totalTomas, 0), mm = g.reduce((a, x) => a + x.totalMl, 0);
      html += '<h3 class="semana"><span>' + fechaMes(ini) + ' – ' + fechaMes(sumarMinutos(ini, '00:00', 6 * 1440).dia) + '</span>'
        + '<span class="num">' + num1(tt / g.length) + ' tomas/día · ' + Math.round(mm / g.length) + ' ml/día</span></h3>';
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

function renderEstado() {
  const p = cola.length;
  const pend = p + (p === 1 ? ' pendiente' : ' pendientes');
  let estado, texto;
  if (sync.activo) { estado = 'sync'; texto = 'Sincronizando…'; }
  else if (sync.error) { estado = 'off'; texto = p ? 'Sin conexión · ' + pend : 'Sin conexión'; }
  else if (p) { estado = 'pend'; texto = pend; }
  else { estado = 'ok'; texto = 'Al día'; }
  $('chipEstado').dataset.estado = estado;
  $('chipTexto').textContent = texto;
  $('ajEstado').textContent = estado === 'ok' ? 'Todo guardado en la planilla.'
    : estado === 'sync' ? 'Enviando datos…'
    : p ? p + (p === 1 ? ' cambio espera' : ' cambios esperan') + ' conexión. Se envían solos cuando vuelva internet.'
    : 'No se pudo conectar. Se reintenta solo.';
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

// ---------- Acciones ----------
function guardarCola() { guardarLS(LS.cola, cola); }
function nuevoId() {
  return (crypto.randomUUID && crypto.randomUUID()) || (Date.now().toString(36) + Math.random().toString(36).slice(2, 12));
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
  op.ml = v.toma.ml;
  cola.push(op);
  guardarCola();
  enCurso = null;
  localStorage.removeItem(LS.curso);
  setMl('mlPills', 'inputMl', '');
  ladoSel = '';
  horaEditada = false;
  $('detalles').open = false;
  renderTodo();
  aviso('Toma guardada');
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
  op.ml = v.toma.ml;
  cola.push(op);
  guardarCola();
  $('dlgEditar').close();
  renderTodo();
  aviso('Cambios guardados');
  sincronizar();
}

function borrar(id) {
  ocultas.add(id);
  renderTodo();
  const timer = setTimeout(() => {
    cola.push({ op: 'borrar', id, intervaloH: intervaloH() });  // primero a la cola, después se saca de "ocultas": nunca reaparece
    guardarCola();
    ocultas.delete(id);
    renderTodo();
    sincronizar();
  }, 5200);
  aviso('Toma eliminada', { texto: 'Deshacer', hacer: () => { clearTimeout(timer); ocultas.delete(id); renderTodo(); } });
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
    const r = await resp.json();
    if (!r.ok && r.error === 'clave') throw Object.assign(new Error('clave'), { clave: true });
    if (!r.ok && !r.permanente) throw new Error(r.detalle || r.error || 'error');
    return r;
  } finally {
    clearTimeout(corte);
  }
}

// La respuesta reemplaza lo que cae dentro de su ventana (desde…hoy); lo más viejo ya cargado se conserva.
function aplicarRespuesta(r, ventanaCompleta) {
  datos.tomas = datos.tomas.filter((t) => t.dia < r.desde).concat(r.tomas);
  // Los registros "permanentes" (peso, vacunas, notas…) vienen siempre completos; el resto, solo los de la ventana.
  datos.registros = datos.registros.filter((x) => !(TIPOS_REG[x.tipo].permanente || x.dia >= r.desde)).concat(r.registros || []);
  if (r.config) datos.config = r.config;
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
    cola.push({ op: 'config', cambios: { intervaloH: h } });
    guardarCola();
  }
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
      while (cola.length) {
        const r = await llamar(cuerpoDe(cola[0]));
        cola.shift();
        guardarCola();
        if (r.ok) aplicarRespuesta(r, true);
        else aviso('No se pudo guardar: ' + r.detalle);
        renderTodo();
      }
      const total = sync.completa;
      sync.completa = false;
      const r = await llamar({ accion: 'listar', dias: total ? ajustes.dias : DIAS_SONDEO });
      aplicarRespuesta(r, total);
      migrarIntervalo();
      renderTodo();
    } while (sync.otra);
    sync.error = false;
  } catch (e) {
    if (e.clave) mostrarSetup('La clave no coincide. Revisala y volvé a conectar.');
    else sync.error = true;
  } finally {
    sync.activo = false;
    renderEstado();
  }
}

// ---------- Pantallas ----------
function mostrarSetup(error) {
  $('app').hidden = true;
  $('setup').hidden = false;
  if (cfg) $('setupUrl').value = cfg.url;
  $('setupError').hidden = !error;
  $('setupError').textContent = error || '';
}
function mostrarApp() {
  $('setup').hidden = true;
  $('app').hidden = false;
  renderTodo();
  sincronizar(true);
}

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

function leerEnlaceDeConfiguracion() {
  if (!location.hash) return;
  const p = new URLSearchParams(location.hash.slice(1));
  const url = p.get('u'), clave = p.get('k');
  if (url && clave && RE_URL_API.test(url)) {
    cfg = { url, clave };
    guardarLS(LS.cfg, cfg);
  }
  history.replaceState(null, '', location.pathname + location.search); // la clave no queda en la barra ni en el historial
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
  $('dlgEditar').addEventListener('click', (e) => {   // tocar afuera de la hoja la cierra
    const r = $('dlgEditar').getBoundingClientRect();
    if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) $('dlgEditar').close();
  });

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
    const btn = $('btnConectar');
    btn.disabled = true; btn.textContent = 'Conectando…'; err.hidden = true;
    try {
      const r = await llamar({ accion: 'listar', dias: ajustes.dias }, { url, clave });
      cfg = { url, clave };
      guardarLS(LS.cfg, cfg);
      datos = { tomas: [], registros: [], config: null, calendario: false, hayMas: false };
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
