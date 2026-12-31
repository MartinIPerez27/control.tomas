'use strict';
/* Bebé, Salud y métricas extra: pañales, sueño, medicación, crecimiento, vacunas, pediatra, fotos.
 * Usa el estado y la cola de app.js; las reglas viven en logica.js y salud.js. */

const SUENO_MAX_MIN = 16 * 60;
const NOMBRE_PANAL = { pis: 'Pis', caca: 'Caca', ambos: 'Pis y caca' };
const NOMBRE_EPISODIO = { llanto: 'Llanto', colico: 'Cólico', reflujo: 'Reflujo' };
const HITOS_RAPIDOS = ['Sonrisa social', 'Sostiene la cabeza', 'Sigue con la mirada', 'Se da vuelta', 'Se sienta solo', 'Gatea', 'Primeras palabras', 'Camina'];
const TIPOS_DEL_DIA = ['panal', 'sueno', 'medicacion', 'temperatura', 'episodio', 'nota'];
let sueno = cargar(LS.sueno, null);            // { dia, hora }: durmiendo, todavía sin despertar
let regEdit = null;                            // { tipo, id|null, previo }
let fotoAbierta = null;
let medidaSel = 'peso';
let semanaPed = 0;
const fotosCache = new Map();
const abiertosBebe = new Set();                // días abiertos en el historial de Bebé
let diasBebe = DIAS_POR_PAGINA;

// ---------- Formato ----------
const fmtKg = (g) => (g / 1000).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 3 }) + ' kg';
const fmtCm = (mm) => num1(mm / 10) + ' cm';
const fmtGrados = (d) => num1(d / 10) + ' °C';
const fmtHM = (min) => Math.floor(min / 60) + ':' + String(Math.round(min % 60)).padStart(2, '0');

function descRegistro(r) {
  const f = fechaCorta(r.dia) + (r.hora ? ' · ' + r.hora : '');
  switch (r.tipo) {
    case 'panal': return { ic: r.texto === 'pis' ? 'gota' : r.texto === 'caca' ? 'caca' : 'panal', top: f, titulo: 'Pañal: ' + (NOMBRE_PANAL[r.texto] || 'sin dato').toLowerCase() };
    case 'sueno': return { ic: 'sueno', top: fechaCorta(r.dia), titulo: r.hora + ' → ' + r.horaFin, der: duracion(duracionMin({ horaInicio: r.hora, horaFin: r.horaFin })) };
    case 'peso': return { ic: 'peso', top: fechaCorta(r.dia), titulo: fmtKg(r.valor), der: r.pcTxt };
    case 'talla': return { ic: 'talla', top: fechaCorta(r.dia), titulo: fmtCm(r.valor), der: r.pcTxt };
    case 'temperatura': return { ic: 'temperatura', top: f, titulo: fmtGrados(r.valor), der: r.valor >= 380 ? 'Fiebre' : '' };
    case 'medicacion': return { ic: 'medicacion', top: f, titulo: r.texto, der: r.texto2 };
    case 'episodio': return { ic: 'llanto', top: f, titulo: NOMBRE_EPISODIO[r.texto], der: r.horaFin ? duracion(duracionMin({ horaInicio: r.hora, horaFin: r.horaFin })) : '' };
    case 'hito': return { ic: 'hito', top: fechaCorta(r.dia), titulo: r.texto };
    case 'nota': return { ic: 'nota', top: fechaCorta(r.dia), titulo: r.texto };
    case 'vacuna': return { ic: 'vacuna', top: fechaCorta(r.dia), titulo: r.texto, der: r.texto2 };
    case 'pregunta': return { ic: 'pregunta', top: fechaCorta(r.dia), titulo: r.texto };
    case 'turno': return { ic: 'turno', top: fechaCorta(r.dia) + ' · ' + r.hora, titulo: r.texto };
    case 'alimento': return { ic: 'alimento', top: fechaCorta(r.dia), titulo: r.texto, der: r.texto2 };
    default: return { ic: 'foto', top: fechaCorta(r.dia), titulo: r.texto2 || 'Foto' };
  }
}
function filaReg(r) {
  const d = descRegistro(r);
  return '<button type="button" class="fila fila-reg" data-reg="' + esc(r.id) + '">'
    + '<span class="fila-izq"><span class="nro nro-ic">' + icono(d.ic) + '</span><span class="fila-txt">'
    + '<span class="fila-top"><span class="num">' + esc(d.top) + '</span></span>'
    + '<span class="fila-hora fila-corta">' + esc(d.titulo) + '</span></span></span>'
    + '<span class="fila-der">' + (r.pendiente ? '<span class="badge pend">Sin enviar</span>' : '')
    + (d.der ? '<span class="badge neutro num">' + esc(d.der) + '</span>' : '') + '</span></button>';
}
const porFechaDesc = (a, b) => (a.dia + (a.hora || '')) < (b.dia + (b.hora || '')) ? 1 : -1;
const listaDe = (tipo) => registrosVista().filter((r) => r.tipo === tipo);

// ---------- Alta rápida / edición / borrado ----------
function crearRegistro(obj) {
  const v = validarRegistro(Object.assign({ id: nuevoId() }, obj), diaADias(ahora().dia));
  if (!v.ok) { aviso(v.error); return null; }
  encolar(Object.assign({ op: 'regCrear' }, v.reg));
  renderTodo();
  sincronizar();
  return v.reg.id;
}
function borrarRegistro(id, conDeshacer) {
  if (conDeshacer) { borrarConDeshacer({ op: 'regBorrar', id }, 'Registro eliminado'); return; }
  encolar({ op: 'regBorrar', id });
  renderTodo();
  sincronizar();
}

const CAMPOS = {
  panal: { titulo: 'Pañal', hora: 'Hora', texto: { etq: 'Qué fue', sel: [['pis', 'Pis'], ['caca', 'Caca'], ['ambos', 'Pis y caca']] } },
  sueno: { titulo: 'Sueño', hora: 'Se durmió', horaFin: 'Se despertó' },
  peso: { titulo: 'Peso', diaEtq: 'Fecha', valor: { etq: 'Peso (kg)', mult: 1000 } },
  talla: { titulo: 'Talla', diaEtq: 'Fecha', valor: { etq: 'Talla (cm)', mult: 10 } },
  temperatura: { titulo: 'Temperatura', hora: 'Hora', valor: { etq: 'Temperatura (°C)', mult: 10 } },
  medicacion: { titulo: 'Medicación', hora: 'Hora', texto: { etq: 'Medicamento o vitamina' }, texto2: 'Dosis (opcional)' },
  episodio: { titulo: 'Llanto, cólico o reflujo', hora: 'Empezó', horaFin: 'Terminó (opcional)', texto: { etq: 'Qué fue', sel: [['llanto', 'Llanto'], ['colico', 'Cólico'], ['reflujo', 'Reflujo']] } },
  hito: { titulo: 'Hito', diaEtq: 'Día', texto: { etq: '¿Qué logró?' } },
  nota: { titulo: 'Nota', nota: 'Nota' },
  vacuna: { titulo: 'Vacuna', diaEtq: 'Fecha de aplicación', texto: { etq: 'Vacuna' }, texto2: 'Lote o lugar (opcional)' },
  pregunta: { titulo: 'Pregunta', texto: { etq: 'Pregunta' } },
  turno: { titulo: 'Turno', diaEtq: 'Día', hora: 'Hora', texto: { etq: 'Motivo' } },
  alimento: { titulo: 'Alimento nuevo', diaEtq: 'Día', texto: { etq: 'Alimento' }, texto2: 'Cómo le cayó (opcional)' },
  foto: { titulo: 'Foto', diaEtq: 'Fecha', texto2: 'Descripción' },
};

function abrirReg(tipo, id, previo) {
  const c = CAMPOS[tipo];
  const actual = id ? registrosVista().find((r) => r.id === id) : null;
  if (id && !actual) return;
  const r = actual || Object.assign({ tipo, dia: ahora().dia, hora: '', horaFin: '', valor: 0, texto: '', texto2: '' }, previo || {});
  regEdit = { tipo, id: id || null, actual };
  $('regTitulo').textContent = (id ? 'Editar · ' : 'Nuevo · ') + c.titulo.toLowerCase();
  $('lbRgDia').textContent = c.diaEtq || 'Día';
  const n = ahora();
  $('rgDia').value = r.dia;
  $('rgDia').min = tipo === 'turno' ? n.dia : '';
  $('rgDia').max = tipo === 'turno' ? sumarMinutos(n.dia, '00:00', REG_FUTURO_TURNO_DIAS_UI * 1440).dia : sumarMinutos(n.dia, '00:00', 1440).dia;
  $('fgHora').hidden = !c.hora;
  $('fgHoraFin').hidden = !c.horaFin;
  $('regFechas').classList.toggle('solo-dia', !c.hora && !c.horaFin);
  if (c.hora) { $('lbRgHora').textContent = c.hora; $('rgHora').value = r.hora || (id ? '' : n.hora); }
  if (c.horaFin) {
    $('lbRgHoraFin').textContent = c.horaFin;
    $('rgHoraFin').value = r.horaFin || '';
    $('rgHoraFin').required = c.horaFin === 'Se despertó';
  }
  $('fgValor').hidden = !c.valor;
  if (c.valor) { $('lbRgValor').textContent = c.valor.etq; $('rgValor').value = r.valor ? String(r.valor / c.valor.mult) : ''; }
  const sel = c.texto && c.texto.sel;
  $('fgTextoSel').hidden = !sel;
  if (sel) {
    $('lbRgTextoSel').textContent = c.texto.etq;
    $('rgTextoSel').innerHTML = sel.map((o) => '<option value="' + o[0] + '">' + o[1] + '</option>').join('');
    $('rgTextoSel').value = r.texto || sel[0][0];
  }
  const libre = c.texto && !sel;
  $('fgTexto').hidden = !libre;
  if (libre) { $('lbRgTexto').textContent = c.texto.etq; $('rgTexto').value = r.texto; }
  $('fgNota').hidden = !c.nota;
  if (c.nota) { $('lbRgNota').textContent = c.nota; $('rgNota').value = r.texto; }
  $('fgTexto2').hidden = !c.texto2;
  if (c.texto2) { $('lbRgTexto2').textContent = c.texto2; $('rgTexto2').value = r.texto2; }
  $('btnRegBorrar').hidden = !id;
  $('regError').hidden = true;
  $('dlgReg').showModal();
}
const REG_FUTURO_TURNO_DIAS_UI = 400;

function guardarReg(e) {
  e.preventDefault();
  const c = CAMPOS[regEdit.tipo];
  const obj = { id: regEdit.id || nuevoId(), tipo: regEdit.tipo, dia: $('rgDia').value, hora: '', horaFin: '', valor: 0, texto: '', texto2: '' };
  if (c.hora) obj.hora = $('rgHora').value;
  if (c.horaFin) obj.horaFin = $('rgHoraFin').value;
  if (c.valor) {
    const x = Number($('rgValor').value);
    obj.valor = $('rgValor').value === '' || !isFinite(x) ? '' : Math.round(x * c.valor.mult);
  }
  if (c.texto && c.texto.sel) obj.texto = $('rgTextoSel').value;
  else if (c.texto) obj.texto = $('rgTexto').value;
  if (c.nota) obj.texto = $('rgNota').value;
  if (c.texto2) obj.texto2 = $('rgTexto2').value;
  if (regEdit.tipo === 'foto' && regEdit.actual) obj.texto = regEdit.actual.texto;   // el archivo no cambia
  if (regEdit.tipo === 'pregunta' && regEdit.actual) obj.valor = regEdit.actual.valor; // sigue respondida
  const mismoDia = regEdit.actual && regEdit.actual.dia === obj.dia;
  const v = validarRegistro(obj, mismoDia ? null : diaADias(ahora().dia));
  if (!v.ok) { $('regError').textContent = v.error; $('regError').hidden = false; return; }
  encolar(Object.assign({ op: regEdit.id ? 'regEditar' : 'regCrear' }, v.reg));
  $('dlgReg').close();
  renderTodo();
  if (v.reg.tipo === 'temperatura' && v.reg.valor >= 380) alertaFiebre(v.reg);
  else aviso('Guardado');
  sincronizar();
}

// No se cierra solo. Sin fecha de nacimiento se muestra la advertencia de menores de 3 meses.
function alertaFiebre(reg) {
  const edad = edadDe(configVista().nacimiento, reg.dia);
  $('alertaTexto').textContent = !edad || edad.meses < 3
    ? REFERENCIAS.fiebre
    : 'Registraste ' + fmtGrados(reg.valor) + '. Consultá al pediatra.';
  $('dlgAlerta').showModal();
}

// ---------- Bebé: pañales, sueño, medicación ----------
function renderBebe() {
  const n = ahora();
  const regs = registrosVista();
  const hoy = regs.filter((r) => r.dia === n.dia);

  const pan = panalesPorDia(hoy)[n.dia] || { mojados: 0, sucios: 0, total: 0 };
  $('panalHoy').textContent = pan.total
    ? 'Hoy: ' + pan.total + (pan.total === 1 ? ' pañal' : ' pañales') + ' · ' + pan.mojados + ' con pis · ' + pan.sucios + ' con caca'
    : 'Todavía no registraste pañales hoy.';

  // Sueño
  if (sueno) {
    const min = minutosHasta(n, sueno);
    if (min < 0 || min > SUENO_MAX_MIN) { sueno = null; localStorage.removeItem(LS.sueno); aviso('Se descartó un sueño en curso de hace más de 16 h'); }
    else $('suenoCursoTexto').textContent = 'Durmiendo desde las ' + sueno.hora + ' · ' + duracion(min);
  }
  $('suenoCurso').hidden = !sueno;
  $('btnSuenoTexto').textContent = sueno ? 'Se despertó' : 'Se durmió';
  const min = suenoPorDia(hoy)[n.dia] || 0;
  $('suenoHoy').textContent = min ? 'Hoy durmió ' + duracion(min) + ' en total (sin contar el sueño en curso).' : 'Todavía no registraste sueño hoy.';

  // Medicación habitual: un toque = "ya se dio"
  const meds = configVista().meds;
  $('medsRapidas').innerHTML = meds.length ? meds.map((m) => {
    const dado = hoy.filter((r) => r.tipo === 'medicacion' && r.texto === m).sort(porFechaDesc)[0];
    return dado
      ? '<button type="button" class="pill hecho" data-reg="' + esc(dado.id) + '" aria-label="' + esc(m) + ': ya se dio hoy a las ' + esc(dado.hora) + '. Tocar para corregir">' + icono('listo') + esc(m) + ' · ' + esc(dado.hora) + '</button>'
      : '<button type="button" class="pill" data-med="' + esc(m) + '">' + icono('medicacion') + esc(m) + '</button>';
  }).join('') : '<p class="ayuda">Agregá la medicación habitual (por ejemplo, vitamina D) en Ajustes y la marcás acá con un toque.</p>';

  const lista = hoy.filter((r) => TIPOS_DEL_DIA.indexOf(r.tipo) >= 0).sort(porFechaDesc);
  $('ayudaHoyBebe').hidden = !lista.length;
  $('listaBebeHoy').innerHTML = lista.length ? lista.map(filaReg).join('') : '<p class="vacio">Sin registros hoy.</p>';
  renderHistorialBebe(regs, n.dia);
}

// Pañales, sueño, medicación, temperatura, episodios y notas de días anteriores, un renglón por día.
function diasConRegistros(regs, hoy) {
  const porDia = {};
  regs.forEach((r) => { if (r.dia < hoy && TIPOS_DEL_DIA.indexOf(r.tipo) >= 0) (porDia[r.dia] = porDia[r.dia] || []).push(r); });
  return porDia;
}
function resumenDeRegistros(lista, dia) {
  const cuenta = (tipo) => lista.filter((r) => r.tipo === tipo).length;
  const panales = cuenta('panal'), meds = cuenta('medicacion'), ep = cuenta('episodio'), notas = cuenta('nota');
  const temps = lista.filter((r) => r.tipo === 'temperatura').map((r) => r.valor);
  const min = suenoPorDia(lista)[dia] || 0;
  return [
    temps.length && 'Máx. ' + fmtGrados(Math.max(...temps)),
    panales && panales + (panales === 1 ? ' pañal' : ' pañales'),
    min && duracion(min) + ' de sueño',
    meds && meds + ' de medicación',
    ep && ep + (ep === 1 ? ' episodio' : ' episodios'),
    notas && notas + (notas === 1 ? ' nota' : ' notas'),
  ].filter(Boolean).join(' · ');
}
function renderHistorialBebe(regs, hoy) {
  const porDia = diasConRegistros(regs, hoy);
  const dias = Object.keys(porDia).sort().reverse();
  $('histBebe').innerHTML = dias.length ? dias.slice(0, diasBebe).map((d) => {
    const abierto = abiertosBebe.has(d);
    return '<div class="dia"><button type="button" class="dia-cab" data-dia-bebe="' + d + '" aria-expanded="' + abierto + '">'
      + '<span class="dia-fecha">' + esc(etiquetaDia(d, hoy)) + '</span>' + icono('abajo')
      + '<span class="dia-resumen">' + esc(resumenDeRegistros(porDia[d], d)) + '</span></button>'
      + (abierto ? '<div class="dia-det"><div class="feed">' + porDia[d].sort(porFechaDesc).map(filaReg).join('') + '</div></div>' : '')
      + '</div>';
  }).join('') : '<p class="vacio">Todavía no hay registros de días anteriores.</p>';
  $('btnMasBebe').hidden = !(dias.length > diasBebe || datos.hayMas);
}

function alternarSueno() {
  if (repetido('sueno')) return;
  const n = ahora();
  if (!sueno) {
    sueno = { dia: n.dia, hora: n.hora };
    guardarLS(LS.sueno, sueno);
    renderBebe();
    aviso('Durmiendo desde las ' + n.hora);
    return;
  }
  const ini = sueno;
  sueno = null;
  localStorage.removeItem(LS.sueno);
  const id = crearRegistro({ tipo: 'sueno', dia: ini.dia, hora: ini.hora, horaFin: n.hora });
  if (id) aviso('Sueño guardado', { texto: 'Deshacer', hacer: () => borrarRegistro(id) });
  else renderBebe();
}

// ---------- Racha ----------
function renderRacha(tomas, n) {
  const a = avisoRacha(tomas, n);
  $('avisoRacha').hidden = !a;
  if (a) {
    $('avisoRachaTexto').textContent = a.tipo === 'menos'
      ? 'Hoy lleva ' + a.hoy + (a.hoy === 1 ? ' toma' : ' tomas') + '; a esta hora suele llevar ' + num1(a.esperado) + '. ¿Falta cargar alguna?'
      : 'Hoy lleva ' + a.hoy + ' tomas, más que lo habitual a esta hora (' + num1(a.esperado) + ').';
  }
}

// ---------- Salud: crecimiento ----------
const edadCurva = (cfg, dia) => edadCurvaMeses(cfg.nacimiento, cfg.semanas, dia);

const BANDAS = [['p3', 'p3'], ['p15', 'p15'], ['p50', 'p50'], ['p85', 'p85'], ['p97', 'p97']];
const edadTxt = (dias) => dias < 31 ? dias + (dias === 1 ? ' día' : ' días') : num1(dias / MES_DIAS) + ' meses';

// Gráfico: banda p3–p97, mediana, medidas del bebé con su valor escrito. Ejes con unidades.
function svgCrecimiento(medida, sexo, puntos, edadActual) {
  const W = 340, H = 250, L = 44, R = 30, T = 22, B = 40;
  const ult = puntos.length ? puntos[puntos.length - 1].m : 0;
  const xmax = Math.min(24, Math.max(6, Math.ceil(Math.max(edadActual, ult) + 1)));
  const unidad = medida === 'peso' ? 'kg' : 'cm';
  const banda = (b) => { const o = []; for (let m = 0; m <= xmax; m += 0.5) o.push([m, curvaOMS(medida, sexo, m, b)]); return o; };
  const p3 = banda('p3'), p50 = banda('p50'), p97 = banda('p97');
  const vals = p3.concat(p97).map((x) => x[1]).concat(puntos.map((p) => p.v));
  const paso = medida === 'peso' ? (Math.max.apply(null, vals) > 10 ? 2 : 1) : (Math.max.apply(null, vals) > 80 ? 10 : 5);
  const y0 = Math.floor(Math.min.apply(null, vals) / paso) * paso, y1 = Math.ceil(Math.max.apply(null, vals) / paso) * paso;
  const X = (m) => L + (m / xmax) * (W - L - R), Y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const linea = (a) => a.map((q, i) => (i ? 'L' : 'M') + X(q[0]).toFixed(1) + ' ' + Y(q[1]).toFixed(1)).join(' ');
  const area = linea(p97) + ' ' + p3.slice().reverse().map((q) => 'L' + X(q[0]).toFixed(1) + ' ' + Y(q[1]).toFixed(1)).join(' ') + ' Z';
  let rejilla = '';
  for (let v = y0; v <= y1 + 1e-9; v += paso) {
    rejilla += '<line class="crec-grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '"/>'
      + '<text x="' + (L - 6) + '" y="' + (Y(v) + 3.5).toFixed(1) + '" text-anchor="end">' + v + '</text>';
  }
  const pasoX = xmax > 12 ? 3 : xmax > 6 ? 2 : 1;
  for (let m = 0; m <= xmax; m += pasoX) rejilla += '<text x="' + X(m).toFixed(1) + '" y="' + (H - B + 16) + '" text-anchor="middle">' + m + '</text>';
  const ejes = '<text class="crec-tit" x="' + L + '" y="12">' + (medida === 'peso' ? 'Peso (kg)' : 'Talla (cm)') + '</text>'
    + '<text class="crec-tit" x="' + ((L + W - R) / 2) + '" y="' + (H - 8) + '" text-anchor="middle">Edad (meses)</text>';
  const fin = (a, etq) => '<text class="crec-etq" x="' + (W - R + 4) + '" y="' + (Y(a[a.length - 1][1]) + 3.5).toFixed(1) + '">' + etq + '</text>';
  const trazo = puntos.length > 1 ? '<path class="crec-real" d="' + puntos.map((p, i) => (i ? 'L' : 'M') + X(p.m).toFixed(1) + ' ' + Y(p.v).toFixed(1)).join(' ') + '"/>' : '';
  const conEtq = puntos.length <= 6;
  const dots = puntos.map((p, i) => {
    const x = X(p.m), y = Y(p.v), ultimo = i === puntos.length - 1;
    const texto = medida === 'peso' ? num1(p.v) : num1(p.v);
    const ancla = x > W - R - 24 ? 'end' : 'middle';
    return '<circle class="crec-pt' + (ultimo ? ' ult' : '') + '" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (ultimo ? 6 : 4.5) + '"/>'
      + (conEtq || ultimo ? '<text class="crec-val" x="' + x.toFixed(1) + '" y="' + (y - 10).toFixed(1) + '" text-anchor="' + ancla + '">' + texto + '</text>' : '');
  }).join('');
  const desc = puntos.length ? 'Curva de ' + medida + ' de la OMS. Última medida: ' + num1(puntos[puntos.length - 1].v) + ' ' + unidad + '. El detalle está en la tabla de abajo.' : 'Curva de ' + medida + ' de la OMS sin medidas cargadas.';
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(desc) + '">'
    + '<g class="crec-eje">' + rejilla + ejes + '</g>'
    + '<path class="crec-banda" d="' + area + '"/><path class="crec-p" d="' + linea(p3) + '"/><path class="crec-p" d="' + linea(p97) + '"/><path class="crec-p50" d="' + linea(p50) + '"/>'
    + '<g class="crec-eje">' + fin(p97, 'p97') + fin(p50, 'p50') + fin(p3, 'p3') + '</g>'
    + trazo + dots + '</svg>'
    + '<div class="leyenda crec-ley"><span class="ley"><i class="l-banda"></i>Zona habitual (p3 a p97)</span><span class="ley"><i class="l-pt"></i>' + (medida === 'peso' ? 'Peso' : 'Talla') + ' del bebé</span></div>';
}

function textoPercentil(p) {
  const x = Math.round(p);
  return 'Percentil ' + x + (p < 3 ? ' · por debajo del p3: comentalo en la consulta' : p > 97 ? ' · por encima del p97: comentalo en la consulta' : ' · dentro de lo habitual');
}

function renderCrecimiento() {
  const cfg = configVista();
  const n = ahora();
  const peso = medidaSel === 'peso';
  const fmt = (r) => (peso ? fmtKg(r.valor) : fmtCm(r.valor));
  document.querySelectorAll('#medidaSel button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.medida === medidaSel)));
  const regs = listaDe(medidaSel).sort((a, b) => (a.dia < b.dia ? -1 : 1));
  const listo = cfg.nacimiento && cfg.sexo;
  const valorDe = (r) => (peso ? r.valor / 1000 : r.valor / 10);
  const edadHoy = listo ? edadCurva(cfg, n.dia) : null;
  const corregida = cfg.semanas && cfg.semanas < 37;
  const info = [];

  if (!listo) {
    $('crecResumen').innerHTML = '<p class="ayuda">Completá la fecha de nacimiento y el sexo en <strong>Ajustes</strong> para ver las curvas y los percentiles.</p>';
    $('crecGrafico').innerHTML = '';
    $('crecRef').innerHTML = '';
  } else {
    const pts = regs.map((r) => ({ m: edadCurva(cfg, r.dia), v: valorDe(r), r: r })).filter((p) => p.m >= 0);
    const ult = pts[pts.length - 1];
    const pc = ult ? percentilOMS(medidaSel, cfg.sexo, ult.m, ult.v) : null;
    let cambio = '';
    if (regs.length > 1) {
      const a = regs[regs.length - 2], b = regs[regs.length - 1];
      const dias = diaADias(b.dia) - diaADias(a.dia);
      const dif = b.valor - a.valor;
      if (dias > 0) cambio = peso
        ? (dif >= 0 ? '+' : '−') + Math.abs(dif) + ' g en ' + dias + (dias === 1 ? ' día' : ' días') + ' (' + (dif >= 0 ? '+' : '−') + num1(Math.abs(dif) / dias) + ' g por día)'
        : (dif >= 0 ? '+' : '−') + num1(Math.abs(dif) / 10) + ' cm en ' + dias + (dias === 1 ? ' día' : ' días');
    }
    $('crecResumen').innerHTML = ult
      ? '<div class="crec-ult"><span class="num crec-val-g">' + fmt(ult.r) + '</span><span class="crec-fecha">' + fechaCorta(ult.r.dia) + ' · ' + edadTxt(diaADias(ult.r.dia) - diaADias(cfg.nacimiento)) + '</span></div>'
        + '<p class="crec-pc">' + (pc ? esc(textoPercentil(pc.p)) : 'Las curvas llegan hasta los 24 meses.') + '</p>'
        + (cambio ? '<p class="crec-cambio">Desde la medida anterior: ' + esc(cambio) + '</p>' : '')
      : '<p class="ayuda">Todavía no cargaste ' + (peso ? 'el peso' : 'la talla') + '.</p>';
    $('crecGrafico').innerHTML = svgCrecimiento(medidaSel, cfg.sexo, pts.filter((p) => p.m <= 24.5), Math.max(0, edadHoy || 0));

    // Valores de referencia a la edad de hoy
    if (edadHoy !== null && edadHoy >= 0 && edadHoy <= 24) {
      $('crecRef').innerHTML = '<div class="grafico-tit">Valores de la OMS a la edad de hoy (' + num1(edadHoy) + ' meses' + (corregida ? ', edad corregida' : '') + ')</div>'
        + '<div class="refs">' + BANDAS.map((b) => {
          const v = curvaOMS(medidaSel, cfg.sexo, edadHoy, b[0]);
          return '<div class="ref' + (b[0] === 'p50' ? ' med' : '') + '"><span class="ref-p">' + b[1] + '</span><span class="num ref-v">' + (peso ? num1(Math.round(v * 100) / 100) + ' kg' : num1(v) + ' cm') + '</span></div>';
        }).join('') + '</div>';
    } else $('crecRef').innerHTML = '';
  }
  if (corregida) info.push('Las curvas usan edad corregida: nació de ' + cfg.semanas + ' semanas.');

  // Tabla con todas las medidas
  const fila = (r) => {
    const m = listo ? edadCurva(cfg, r.dia) : null;
    const pc = listo && m !== null && m >= 0 ? percentilOMS(medidaSel, cfg.sexo, m, valorDe(r)) : null;
    const edad = cfg.nacimiento ? edadTxt(Math.max(0, diaADias(r.dia) - diaADias(cfg.nacimiento))) : '';
    return '<tr><td><button type="button" class="tabla-btn num" data-reg="' + esc(r.id) + '" aria-label="Corregir la medida del ' + fechaCorta(r.dia) + '">' + fechaCorta(r.dia) + '</button></td>'
      + '<td>' + esc(edad) + '</td><td class="num"><strong>' + fmt(r) + '</strong></td><td class="num">' + (pc ? 'p' + Math.round(pc.p) : '—') + '</td></tr>';
  };
  $('listaCrec').innerHTML = regs.length
    ? '<table class="tabla"><thead><tr><th>Fecha</th><th>Edad</th><th>' + (peso ? 'Peso' : 'Talla') + '</th><th>Percentil</th></tr></thead><tbody>' + regs.slice().reverse().map(fila).join('') + '</tbody></table>'
      + (info.length ? '<p class="ayuda">' + esc(info.join(' ')) + '</p>' : '')
    : '';
}

// ---------- Salud: vacunas ----------
const claveVacuna = (v) => v.vacuna + ' · ' + v.dosis;
function etiquetaEdad(m) { return m === 0 ? 'Al nacer' : m + (m === 1 ? ' mes' : ' meses'); }
function renderVacunas() {
  const cfg = configVista(), n = ahora();
  const edad = edadDe(cfg.nacimiento, n.dia);
  const aplicadas = {};
  listaDe('vacuna').forEach((r) => { aplicadas[r.texto] = r; });
  const item = (v, i) => {
    const ap = aplicadas[claveVacuna(v)];
    const estado = ap ? '<span class="badge teta">' + icono('listo') + 'Aplicada ' + fechaCorta(ap.dia) + '</span>'
      : edad && v.maxDias && edad.dias > v.maxDias ? '<span class="badge pend">Fuera de plazo: consultá</span>'
      : edad && v.m <= edad.meses ? '<span class="badge neutro">Toca ahora</span>' : '<span class="badge gris">' + etiquetaEdad(v.m) + '</span>';
    return '<button type="button" class="fila fila-vac" data-vac="' + i + '"><span class="fila-txt"><span class="fila-hora fila-corta">' + esc(v.vacuna) + '</span>'
      + '<span class="fila-top"><span>' + esc(v.dosis) + '</span></span>' + (v.nota ? '<span class="vac-nota">' + esc(v.nota) + '</span>' : '') + '</span>'
      + '<span class="fila-der">' + estado + '</span></button>';
  };
  const idx = VACUNAS.map((v, i) => i);
  const pend = edad ? idx.filter((i) => !aplicadas[claveVacuna(VACUNAS[i])] && VACUNAS[i].m <= edad.meses + 2) : [];
  $('vacProx').innerHTML = !edad ? '<p class="ayuda">Cargá la fecha de nacimiento en <strong>Ajustes</strong> para ver cuáles le tocan.</p>'
    : pend.length ? '<div class="feed">' + pend.map((i) => item(VACUNAS[i], i)).join('') + '</div>'
    : '<p class="vacio">No hay vacunas pendientes por ahora.</p>';
  let html = '', grupo = null;
  idx.slice().sort((a, b) => VACUNAS[a].m - VACUNAS[b].m).forEach((i) => {
    if (VACUNAS[i].m !== grupo) { grupo = VACUNAS[i].m; html += '<h3 class="semana"><span>' + etiquetaEdad(grupo) + '</span></h3>'; }
    html += '<div class="feed vac-g">' + item(VACUNAS[i], i) + '</div>';
  });
  const claves = VACUNAS.map(claveVacuna);
  const otras = listaDe('vacuna').filter((r) => claves.indexOf(r.texto) < 0).sort(porFechaDesc);
  if (otras.length) html += '<h3 class="semana"><span>Otras aplicadas</span></h3><div class="feed">' + otras.map(filaReg).join('') + '</div>';
  $('vacTodo').innerHTML = html;
  $('vacFuente').textContent = 'Calendario Nacional de Vacunación 2026 del Ministerio de Salud de la Nación. Confirmalo con tu pediatra o vacunatorio: se actualiza y hay esquemas especiales.';
}

// ---------- Salud: pediatra, hitos, alimentos, notas, fotos ----------
function renderSalud() {
  const n = ahora();
  renderCrecimiento();
  renderVacunas();

  const turnos = listaDe('turno').filter((r) => r.dia >= n.dia).sort((a, b) => ((a.dia + a.hora) < (b.dia + b.hora) ? -1 : 1));
  $('listaTurnos').innerHTML = turnos.length ? turnos.map(filaReg).join('') : '<p class="vacio">No hay turnos agendados.</p>';
  $('ayudaTurno').textContent = datos.calendario
    ? 'Cada turno se agrega al calendario "Control de Tomas" con aviso un día y una hora antes.'
    : 'Si activás los recordatorios (ver Ajustes), los turnos también quedan en Google Calendar.';

  const preg = listaDe('pregunta').sort(porFechaDesc);
  const fila = (r) => '<div class="fila-pq' + (r.valor ? ' hecha' : '') + '"><button type="button" class="check" data-pregunta="' + esc(r.id) + '" role="checkbox" aria-checked="' + !!r.valor + '" aria-label="Marcar como hecha: ' + esc(r.texto) + '">' + (r.valor ? icono('listo') : '') + '</button>'
    + '<button type="button" class="pq-texto" data-reg="' + esc(r.id) + '">' + esc(r.texto) + '</button></div>';
  const pend = preg.filter((r) => !r.valor), hechas = preg.filter((r) => r.valor).slice(0, 5);
  $('listaPreguntas').innerHTML = preg.length ? pend.map(fila).concat(hechas.map(fila)).join('') : '<p class="vacio">Sin preguntas anotadas.</p>';

  const hitos = listaDe('hito').sort(porFechaDesc);
  $('listaHitos').innerHTML = hitos.length ? hitos.map(filaReg).join('') : '<p class="vacio">Todavía no anotaste hitos.</p>';
  const hechosTxt = hitos.map((h) => h.texto.toLowerCase());
  $('chipsHito').innerHTML = HITOS_RAPIDOS.filter((h) => hechosTxt.indexOf(h.toLowerCase()) < 0)
    .map((h) => '<button type="button" class="pill" data-hito="' + esc(h) + '">' + esc(h) + '</button>').join('');

  const al = listaDe('alimento').sort(porFechaDesc);
  $('listaAlimentos').innerHTML = al.length ? al.map(filaReg).join('') : '<p class="vacio">Todavía no anotaste alimentos.</p>';
  const notas = listaDe('nota').sort(porFechaDesc);
  $('listaNotas').innerHTML = notas.length ? notas.map(filaReg).join('') : '<p class="vacio">Sin notas.</p>';

  const fotos = listaDe('foto').sort(porFechaDesc);
  $('listaFotos').innerHTML = fotos.length ? fotos.map((r) => '<button type="button" class="foto-tile" data-foto="' + esc(r.id) + '">' + icono('foto') + '<span>' + esc(r.texto2 || 'Foto') + '</span><span class="num">' + fechaCorta(r.dia) + '</span></button>').join('')
    : '<p class="vacio">Sin fotos. Podés guardar el carnet de vacunación o estudios.</p>';
}

async function abrirFoto(id) {
  const r = registrosVista().find((x) => x.id === id);
  if (!r) return;
  fotoAbierta = id;
  $('fotoTitulo').textContent = (r.texto2 || 'Foto') + ' · ' + fechaCorta(r.dia);
  $('fotoGrande').innerHTML = '<p class="vacio">Cargando…</p>';
  $('dlgFoto').showModal();
  try {
    let datosFoto = fotosCache.get(id);
    if (!datosFoto) {
      const resp = await llamar({ accion: 'fotoVer', id });
      if (!resp.ok) throw new Error(resp.detalle);
      datosFoto = resp.datos;
      if (!/^[A-Za-z0-9+\/=]+$/.test(datosFoto)) throw new Error('foto inválida');
      fotosCache.set(id, datosFoto);
    }
    if (fotoAbierta === id) $('fotoGrande').innerHTML = '<img alt="' + esc(r.texto2 || 'Foto del carnet') + '" src="data:image/jpeg;base64,' + datosFoto + '">';
  } catch (_) {
    if (fotoAbierta === id) $('fotoGrande').innerHTML = '<p class="error">No se pudo cargar la foto. Revisá la conexión.</p>';
  }
}

// Achica la foto antes de subirla (el celular saca 4000 px): ~1280 px, JPEG.
async function comprimirImagen(archivo) {
  const bmp = await createImageBitmap(archivo);
  for (const [lado, q] of [[1280, 0.8], [1280, 0.65], [1000, 0.6], [800, 0.55]]) {
    const k = Math.min(1, lado / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const b64 = c.toDataURL('image/jpeg', q).split(',')[1];
    if (b64.length <= 850000) return b64;
  }
  throw new Error('La imagen es demasiado grande');
}
async function subirFoto(archivo) {
  aviso('Subiendo foto…');
  try {
    const datosB64 = await comprimirImagen(archivo);
    const r = await llamar({ accion: 'fotoSubir', id: nuevoId(), dia: ahora().dia, desc: 'Carnet', datos: datosB64, dias: ajustes.dias });
    if (!r.ok) { aviso('No se pudo subir: ' + r.detalle); return; }
    aplicarRespuesta(r, true);
    renderTodo();
    aviso('Foto guardada. Tocala para cambiar la descripción.');
  } catch (e) {
    aviso(e && e.message && e.message.indexOf('grande') >= 0 ? e.message : 'No se pudo subir la foto. Revisá la conexión.');
  }
}

// ---------- Resumen: métricas extra ----------
function barrasDe(contenedor, dias, valor, fmt, n, pila) {
  const max = Math.max(1, ...dias.map(valor));
  const ALTO = 86, N = dias.length;
  $(contenedor).classList.toggle('denso', N > 7);
  $(contenedor).innerHTML = dias.map((d, i) => {
    const v = valor(d);
    const alto = v ? Math.max(4, Math.round(v / max * ALTO)) : 3;
    const etq = N === 7 ? new Date(d + 'T12:00:00Z').toLocaleDateString('es-AR', { weekday: 'narrow', timeZone: 'UTC' }).toUpperCase()
      : N === 14 || i % 5 === 4 || d === n.dia ? Number(d.slice(8)) : '';
    return '<div class="bar' + (d === n.dia ? ' hoy' : '') + '"><b class="num">' + (N === 7 && v ? fmt(v) : '') + '</b>'
      + '<div class="bar-pila' + (v ? '' : ' vacia') + '" style="height:' + alto + 'px">' + (v && pila ? pila(d) : '') + '</div>'
      + '<span class="bar-dia num">' + etq + '</span></div>';
  }).join('');
}

function renderMetricas() {
  const n = ahora();
  const tomas = tomasVista();
  const regs = registrosVista();

  // Franjas (últimos 7 días)
  const f = porFranja(tomas, sumarMinutos(n.dia, '00:00', -6 * 1440).dia, n.dia);
  const franjas = [['madrugada', 'Madrugada', '0 a 6 h'], ['manana', 'Mañana', '6 a 12 h'], ['tarde', 'Tarde', '12 a 20 h'], ['noche', 'Noche', '20 a 24 h']];
  const maxF = Math.max(0.1, ...franjas.map((x) => f.porDia[x[0]]));
  $('franjas').innerHTML = f.dias ? franjas.map((x) => '<div class="franja"><span class="franja-n">' + x[1] + '<small>' + x[2] + '</small></span>'
    + '<span class="franja-b"><span style="width:' + Math.round(f.porDia[x[0]] / maxF * 100) + '%"></span></span><span class="num franja-v">' + num1(f.porDia[x[0]]) + '</span></div>').join('')
    : '<p class="vacio">Todavía no hay tomas en los últimos 7 días.</p>';

  // Intervalo semana a semana
  const sem = intervaloPorSemana(tomas).slice(-8);
  const maxI = Math.max(1, ...sem.map((s) => s.minutos));
  $('barrasInt').innerHTML = sem.length ? sem.map((s) => '<div class="bar"><b class="num">' + fmtHM(s.minutos) + '</b><div class="bar-pila" style="height:' + Math.max(4, Math.round(s.minutos / maxI * 86)) + 'px"></div><span class="bar-dia num">' + fechaCorta(s.semana) + '</span></div>').join('')
    : '<p class="vacio">Hace falta al menos una semana de tomas.</p>';
  $('barrasInt').setAttribute('aria-label', 'Tiempo medio entre tomas por semana: ' + sem.map((s) => 'semana del ' + fechaCorta(s.semana) + ' ' + duracion(s.minutos)).join('; '));

  // Pañales y sueño
  const N = ajustes.rango;
  const dias = [];
  for (let i = N - 1; i >= 0; i--) dias.push(sumarMinutos(n.dia, '00:00', -i * 1440).dia);
  const pan = panalesPorDia(regs), sue = suenoPorDia(regs);
  barrasDe('barrasPanal', dias, (d) => (pan[d] ? pan[d].total : 0), (v) => v, n,
    (d) => '<span class="s-sucio" style="flex:' + (pan[d].caca + pan[d].ambos) + '"></span><span class="s-mojado" style="flex:' + pan[d].pis + '"></span>');
  barrasDe('barrasSueno', dias, (d) => sue[d] || 0, (v) => num1(v / 60), n);
  $('barrasPanal').setAttribute('aria-label', 'Pañales por día: ' + dias.map((d) => fechaCorta(d) + ' ' + (pan[d] ? pan[d].total : 0)).join('; '));
  $('barrasSueno').setAttribute('aria-label', 'Horas de sueño por día: ' + dias.map((d) => fechaCorta(d) + ' ' + num1((sue[d] || 0) / 60)).join('; '));
  const conPan = dias.filter((d) => pan[d]);
  $('panalRef').textContent = conPan.length
    ? 'Promedio: ' + num1(conPan.reduce((a, d) => a + pan[d].mojados, 0) / conPan.length) + ' con pis por día. ' + REFERENCIAS.panales
    : REFERENCIAS.panales;
}

// ---------- Resumen para el pediatra ----------
function textoSemana(r, cfg) {
  const edad = edadDe(cfg.nacimiento, r.fin < ahora().dia ? r.fin : ahora().dia);
  const L = ['Resumen de la semana' + (cfg.nombre ? ' de ' + cfg.nombre : '') + ' · ' + fechaMes(r.inicio) + ' al ' + fechaMes(r.fin)];
  if (edad) L.push('Edad: ' + edad.meses + (edad.meses === 1 ? ' mes' : ' meses') + ' (' + edad.dias + ' días)' + (cfg.semanas ? ' · nació de ' + cfg.semanas + ' semanas' : ''));
  L.push('');
  if (r.tomasTotal) {
    L.push('TOMAS' + (r.parcial ? ' (día en curso, incompleto)' : ''));
    L.push('• ' + num1(r.tomasPorDia) + ' por día · ' + r.pctSoloTeta + '% solo teta · complemento ' + r.mlPorDia + ' ml por día');
    if (r.intervaloMedioMin !== null) L.push('• Entre tomas: ' + duracion(r.intervaloMedioMin) + ' en promedio' + (cfg.intervaloModo === 'fijo' ? ' (esquema indicado: cada ' + num1(cfg.intervaloH) + ' h)' : ''));
    if (r.duracionMediaMin) L.push('• Duración media: ' + duracion(r.duracionMediaMin));
  } else L.push('Sin tomas registradas esta semana.');
  if (r.mojadosPorDia !== null) L.push('', 'PAÑALES', '• ' + num1(r.mojadosPorDia) + ' con pis y ' + num1(r.suciosPorDia) + ' con caca por día');
  if (r.suenoHorasPorDia !== null) L.push('', 'SUEÑO', '• ' + num1(r.suenoHorasPorDia) + ' h por día (solo lo registrado)');
  const extra = [];
  if (r.pesoUltimo) extra.push('• Último peso: ' + fmtKg(r.pesoUltimo.valor) + ' (' + fechaCorta(r.pesoUltimo.dia) + ')');
  if (r.tallaUltima) extra.push('• Última talla: ' + fmtCm(r.tallaUltima.valor) + ' (' + fechaCorta(r.tallaUltima.dia) + ')');
  if (r.tempMax !== null) extra.push('• Temperatura máxima: ' + fmtGrados(r.tempMax));
  if (r.llantos + r.colicos + r.reflujos) extra.push('• Episodios: ' + [r.llantos && r.llantos + ' llanto', r.colicos && r.colicos + ' cólico', r.reflujos && r.reflujos + ' reflujo'].filter(Boolean).join(', '));
  Object.keys(r.medicaciones).forEach((m) => extra.push('• ' + m + ': ' + r.medicaciones[m] + (r.medicaciones[m] === 1 ? ' vez' : ' veces')));
  r.alimentos.forEach((a) => extra.push('• Alimento nuevo: ' + a.alimento + (a.reaccion ? ' (' + a.reaccion + ')' : '')));
  if (extra.length) L.push('', 'OTROS', ...extra);
  if (r.preguntas.length) L.push('', 'PREGUNTAS', ...r.preguntas.map((q) => '• ' + q));
  return L.join('\n');
}
function renderPediatra() {
  const n = ahora();
  const ini = diasADia(diaADias(inicioSemana(n.dia)) - 7 * semanaPed);
  document.querySelectorAll('#pedSemana button').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.sem) === semanaPed)));
  $('pedTexto').textContent = textoSemana(resumenSemana(tomasVista(), registrosVista(), ini, n.dia), configVista());
}

// ---------- Ajustes del bebé ----------
function cambiarConfig(cambios) {
  const v = validarConfig(cambios);
  if (!v.ok) { aviso(v.error); renderAjustesBebe(); return; }
  encolar({ op: 'config', cambios: v.config });
  renderTodo();
  sincronizar();
}
function renderAjustesBebe() {
  const cfg = configVista();
  const libre = (el) => document.activeElement !== el;
  document.querySelectorAll('#modoPills .pill').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.modo === cfg.intervaloModo)));
  const sel = $('selIntervalo');
  if (!Array.from(sel.options).some((o) => Number(o.value) === cfg.intervaloH)) {
    const o = document.createElement('option');
    o.value = String(cfg.intervaloH); o.textContent = duracion(cfg.intervaloH * 60);
    sel.appendChild(o);
  }
  sel.value = String(cfg.intervaloH);
  $('campoFijo').querySelector('label').textContent = cfg.intervaloModo === 'sugerido' ? 'Si no hay datos suficientes (fijo)' : 'Cada cuánto (fijo)';
  const sug = intervaloSugerido(tomasVista(), ahora().dia);
  $('ayudaModo').textContent = cfg.intervaloModo === 'sugerido'
    ? (sug === null ? 'Todavía faltan tomas de los últimos 3 días: por ahora se usa el fijo.' : 'Ahora sugiere ' + duracion(sug * 60) + ', según los últimos 3 días. Se cuenta desde que terminó la última toma.')
    : 'Se cuenta desde que terminó la última toma.';
  if (libre($('cfNombre'))) $('cfNombre').value = cfg.nombre;
  if (libre($('cfNacimiento'))) $('cfNacimiento').value = cfg.nacimiento;
  if (libre($('cfSemanas'))) $('cfSemanas').value = cfg.semanas;
  $('cfSexo').value = cfg.sexo;
  $('cfMeds').innerHTML = cfg.meds.length ? cfg.meds.map((m, i) => '<button type="button" class="pill" data-med-quitar="' + i + '" aria-label="Quitar ' + esc(m) + '">' + esc(m) + icono('cerrar') + '</button>').join('') : '<p class="ayuda">Ninguna todavía.</p>';
  $('ayudaCalendario').innerHTML = datos.calendario
    ? 'Activos. Cada vez que se guarda una toma se mueve el evento <strong>"Próxima toma"</strong> en el calendario "Control de Tomas" de Google Calendar, y 30 minutos después queda un aviso <strong>"¿Se registró la toma?"</strong>. Para recibirlos en el celular, activá las notificaciones de ese calendario en la app de Google Calendar. En el celular que no creó el calendario, revisá que ese calendario tenga puesta una notificación de 10 minutos antes: Google puede no compartir las de cada evento.'
    : 'Sin activar. Para recibir avisos de la próxima toma y de los turnos en Google Calendar, en Apps Script ejecutá una vez la función <strong>configurarCalendario</strong> y compartí el calendario "Control de Tomas" con quien quiera recibirlos (pasos en el README).';
}
function aplicarModoMadrugada() {
  const h = Number(ahora().hora.slice(0, 2));
  const on = ajustes.madrugada === 'si' || (ajustes.madrugada === 'auto' && (h >= 22 || h < 6));
  if (on) document.documentElement.dataset.modo = 'madrugada'; else delete document.documentElement.dataset.modo;
}
function tickBebe() { renderHero(); aplicarModoMadrugada(); if (sueno) renderBebe(); }

// ---------- Arranque ----------
document.addEventListener('DOMContentLoaded', () => {
  $('selMadrugada').value = ajustes.madrugada;
  $('selMadrugada').addEventListener('change', (e) => { ajustes.madrugada = e.target.value; guardarLS(LS.ajustes, ajustes); aplicarModoMadrugada(); });

  document.addEventListener('click', (e) => {
    const t = e.target;
    let b;
    if ((b = t.closest('[data-panal]'))) {
      if (repetido('panal:' + b.dataset.panal)) return;
      const n = ahora();
      const id = crearRegistro({ tipo: 'panal', dia: n.dia, hora: n.hora, texto: b.dataset.panal });
      if (id) aviso('Pañal registrado', { texto: 'Deshacer', hacer: () => borrarRegistro(id) });
    } else if ((b = t.closest('[data-med]'))) {
      if (repetido('med:' + b.dataset.med)) return;
      const n = ahora();
      const id = crearRegistro({ tipo: 'medicacion', dia: n.dia, hora: n.hora, texto: b.dataset.med });
      if (id) aviso(b.dataset.med + ': registrado', { texto: 'Deshacer', hacer: () => borrarRegistro(id) });
    } else if ((b = t.closest('[data-nuevo]'))) {
      abrirReg(b.dataset.nuevo);
    } else if ((b = t.closest('[data-reg]'))) {
      const r = registrosVista().find((x) => x.id === b.dataset.reg);
      if (r) { if (r.tipo === 'foto') abrirFoto(r.id); else abrirReg(r.tipo, r.id); }
    } else if ((b = t.closest('[data-vac]'))) {
      const v = VACUNAS[Number(b.dataset.vac)];
      const ap = listaDe('vacuna').find((r) => r.texto === claveVacuna(v));
      if (ap) abrirReg('vacuna', ap.id); else abrirReg('vacuna', null, { texto: claveVacuna(v) });
    } else if ((b = t.closest('[data-hito]'))) {
      abrirReg('hito', null, { texto: b.dataset.hito });
    } else if ((b = t.closest('[data-foto]'))) {
      abrirFoto(b.dataset.foto);
    } else if ((b = t.closest('[data-pregunta]'))) {
      const r = registrosVista().find((x) => x.id === b.dataset.pregunta);
      if (r) { encolar(Object.assign({ op: 'regEditar' }, r, { valor: r.valor ? 0 : 1 })); renderTodo(); sincronizar(); }
    } else if ((b = t.closest('[data-med-quitar]'))) {
      const meds = configVista().meds.slice();
      meds.splice(Number(b.dataset.medQuitar), 1);
      cambiarConfig({ meds });
    }
  });

  // Historial de Bebé
  $('histBebe').addEventListener('click', (e) => {
    const b = e.target.closest('[data-dia-bebe]');
    if (!b) return;
    const d = b.dataset.diaBebe;
    abiertosBebe.has(d) ? abiertosBebe.delete(d) : abiertosBebe.add(d);
    renderBebe();
    const nuevo = document.querySelector('[data-dia-bebe="' + d + '"]');
    if (nuevo) nuevo.focus();
  });
  $('btnMasBebe').addEventListener('click', () => {
    diasBebe += DIAS_POR_PAGINA;
    const cargados = Object.keys(diasConRegistros(registrosVista(), ahora().dia)).length;
    if (diasBebe > cargados && datos.hayMas && ajustes.dias < DIAS_VENTANA_MAX) {
      ajustes.dias = Math.min(DIAS_VENTANA_MAX, ajustes.dias + 60);
      guardarLS(LS.ajustes, ajustes);
      sincronizar(true);
    }
    renderBebe();
  });

  // Registro genérico
  $('formReg').addEventListener('submit', guardarReg);
  $('btnRegX').addEventListener('click', () => $('dlgReg').close());
  $('btnRegBorrar').addEventListener('click', () => { const id = regEdit.id; $('dlgReg').close(); borrarRegistro(id, true); });
  cerrarAlTocarAfuera($('dlgReg'));
  $('btnAlertaOk').addEventListener('click', () => $('dlgAlerta').close());
  $('btnSueno').addEventListener('click', alternarSueno);
  $('btnCancelarSueno').addEventListener('click', () => { sueno = null; localStorage.removeItem(LS.sueno); renderBebe(); aviso('Sueño en curso cancelado'); });

  // Salud
  document.querySelectorAll('#medidaSel button').forEach((b) => b.addEventListener('click', () => { medidaSel = b.dataset.medida; renderCrecimiento(); }));
  $('formPregunta').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = $('inPregunta').value.trim();
    if (!t) return;
    if (crearRegistro({ tipo: 'pregunta', dia: ahora().dia, valor: 0, texto: t })) $('inPregunta').value = '';
  });
  $('inFoto').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) subirFoto(f); });
  $('btnFotoX').addEventListener('click', () => { fotoAbierta = null; $('dlgFoto').close(); });
  $('btnFotoBorrar').addEventListener('click', () => { const id = fotoAbierta; fotoAbierta = null; $('dlgFoto').close(); fotosCache.delete(id); borrarRegistro(id, true); });
  cerrarAlTocarAfuera($('dlgFoto'), () => { fotoAbierta = null; });
  $('fotoTitulo').addEventListener('click', () => { if (fotoAbierta) { const id = fotoAbierta; fotoAbierta = null; $('dlgFoto').close(); abrirReg('foto', id); } });

  // Pediatra
  $('btnResumenPed').addEventListener('click', () => { semanaPed = 0; renderPediatra(); $('dlgPed').showModal(); });
  $('btnPedX').addEventListener('click', () => $('dlgPed').close());
  cerrarAlTocarAfuera($('dlgPed'));
  document.querySelectorAll('#pedSemana button').forEach((b) => b.addEventListener('click', () => { semanaPed = Number(b.dataset.sem); renderPediatra(); }));
  $('btnPedCopiar').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('pedTexto').textContent); aviso('Resumen copiado'); } catch (_) { aviso('No se pudo copiar'); }
  });
  $('btnPedCompartir').addEventListener('click', async () => {
    const texto = $('pedTexto').textContent;
    if (navigator.share) { try { await navigator.share({ title: 'Resumen semanal', text: texto }); } catch (_) { /* canceló */ } }
    else { try { await navigator.clipboard.writeText(texto); aviso('Resumen copiado'); } catch (_) { aviso('No se pudo compartir'); } }
  });

  // Ajustes
  document.querySelectorAll('#modoPills .pill').forEach((b) => b.addEventListener('click', () => cambiarConfig({ intervaloModo: b.dataset.modo })));
  $('selIntervalo').addEventListener('change', (e) => cambiarConfig({ intervaloH: Number(e.target.value) }));
  $('cfNombre').addEventListener('change', (e) => cambiarConfig({ nombre: e.target.value }));
  $('cfNacimiento').addEventListener('change', (e) => cambiarConfig({ nacimiento: e.target.value }));
  $('cfSemanas').addEventListener('change', (e) => cambiarConfig({ semanas: e.target.value })); 
  $('cfSexo').addEventListener('change', (e) => cambiarConfig({ sexo: e.target.value }));
  $('formMed').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = $('inMed').value.trim();
    if (!t) return;
    const meds = configVista().meds.filter((m) => m.toLowerCase() !== t.toLowerCase()).concat([t]);
    cambiarConfig({ meds });
    $('inMed').value = '';
  });
});
