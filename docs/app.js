'use strict';
/* Control de Tomas — PWA. Las reglas de negocio están en logica.js. */

const TZ_AR = 'America/Argentina/Buenos_Aires';
const LS = { cfg: 'tomas_cfg', cache: 'tomas_cache', cola: 'tomas_cola', ajustes: 'tomas_ajustes', tema: 'tomas_tema' };
const RE_URL_API = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+\/|macros\/)s\/[\w-]+\/exec$/;
const DIAS_POR_PAGINA = 14;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cargar = (k, def) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (_) { return def; } };
const guardarLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* modo privado: sigue en memoria */ } };

// ---------- Estado ----------
let cfg = cargar(LS.cfg, null);                 // { url, clave }
let base = cargar(LS.cache, []);                // tomas confirmadas por la planilla
let cola = cargar(LS.cola, []);                 // operaciones que esperan red: crear / borrar
let ajustes = Object.assign({ intervaloH: INTERVALO_DEFAULT_H }, cargar(LS.ajustes, {}));
const ocultas = new Set();                      // borradas en la ventana de "Deshacer"
const sync = { activo: false, otra: false, error: false };
let horaEditada = false;
let diasHistorial = DIAS_POR_PAGINA;

// ---------- Hora de Argentina (no la del celular) ----------
const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: TZ_AR, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtHora = new Intl.DateTimeFormat('en-GB', { timeZone: TZ_AR, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function ahora() {
  const d = new Date();
  return { dia: fmtDia.format(d), hora: fmtHora.format(d) };
}

// ---------- Datos derivados ----------
function tomasVista() {
  const borradas = new Set(ocultas);
  cola.forEach((o) => { if (o.op === 'borrar') borradas.add(o.id); });
  const conocidas = new Set(base.map((t) => t.id));
  const nuevas = cola
    .filter((o) => o.op === 'crear' && !conocidas.has(o.id))
    .map((o) => ({ id: o.id, dia: o.dia, horaFin: o.horaFin, ml: Number(o.ml), pendiente: true }));
  return base.concat(nuevas).filter((t) => !borradas.has(t.id));
}

function duracion(min) {
  min = Math.abs(Math.round(min));
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return m + ' min';
  return m ? h + ' h ' + m + ' min' : h + ' h';
}

// ---------- Render ----------
function renderTodo() {
  renderHero();
  renderHoy();
  renderResumen();
  renderEstado();
}

function renderHero() {
  const tomas = tomasVista();
  const n = ahora();
  const hoy = tomas.filter((t) => t.dia === n.dia);
  $('heroNum').textContent = hoy.length + 1;

  const hero = $('hero');
  const prox = proximaToma(tomas, ajustes.intervaloH);
  if (!prox) {
    hero.classList.remove('tarde');
    $('heroHora').textContent = '--:--';
    $('heroSub').textContent = 'Registrá la primera toma';
    return;
  }
  const falta = minutosHasta(prox, n);
  const u = ultimaToma(tomas);
  const diaTxt = prox.dia > n.dia ? ' (mañana)' : prox.dia < n.dia ? ' (ayer)' : '';
  $('heroHora').textContent = prox.hora + diaTxt;
  hero.classList.toggle('tarde', falta < 0);
  $('heroSub').textContent = (falta >= 0 ? 'Faltan ' + duracion(falta) : 'Pasaron ' + duracion(falta) + ' de la hora')
    + ' · la última terminó a las ' + u.horaFin;
}

function renderHoy() {
  const n = ahora();
  const tomas = tomasVista();
  const nums = numerar(tomas);
  const lista = ordenar(tomas.filter((t) => t.dia === n.dia)).reverse();
  const cont = $('listaHoy');
  if (!lista.length) { cont.innerHTML = '<p class="vacio">Todavía no registraste tomas hoy.</p>'; return; }
  cont.innerHTML = lista.map((t) => {
    const teta = t.ml === 0;
    return '<div class="fila"><div class="fila-izq"><div class="nro num">' + nums[t.id] + '</div>'
      + '<div><div class="fila-top">Terminó</div><div class="fila-hora num">' + esc(t.horaFin) + ' hs</div></div></div>'
      + '<div class="fila-der">'
      + (t.pendiente ? '<span class="badge pend">Sin enviar</span>' : '')
      + '<span class="badge num ' + (teta ? 'teta' : '') + '">' + (teta ? 'Solo teta' : esc(t.ml) + ' ml') + '</span>'
      + '<button type="button" class="btn-del" data-borrar="' + esc(t.id) + '" aria-label="Eliminar la toma de las ' + esc(t.horaFin) + '">'
      + '<svg class="ic"><use href="#i-trash"/></svg></button></div></div>';
  }).join('');
}

function renderResumen() {
  const n = ahora();
  const resumen = resumenPorDia(tomasVista());
  const porDia = {};
  resumen.forEach((r) => { porDia[r.dia] = r; });

  const h = porDia[n.dia] || { totalTomas: 0, soloTeta: 0, conComplemento: 0, totalMl: 0, promedioMl: 0 };
  $('medTomas').textContent = h.totalTomas;
  $('medMix').textContent = h.soloTeta + ' · ' + h.conComplemento;
  $('medMl').textContent = h.totalMl + ' ml';
  $('medProm').textContent = h.promedioMl + ' ml';
  const pct = h.totalTomas ? Math.round(h.soloTeta / h.totalTomas * 100) : 0;
  $('medPct').textContent = pct + '%';
  $('medFill').style.width = pct + '%';
  $('medBarra').setAttribute('aria-label', pct + '% solo teta');

  // Últimos 7 días
  const dias = [];
  for (let i = 6; i >= 0; i--) dias.push(sumarMinutos(n.dia, '00:00', -i * 1440).dia);
  const max = Math.max(1, ...dias.map((d) => (porDia[d] ? porDia[d].totalMl : 0)));
  $('barras').innerHTML = dias.map((d) => {
    const ml = porDia[d] ? porDia[d].totalMl : 0;
    const letra = new Date(d + 'T12:00:00Z').toLocaleDateString('es-AR', { weekday: 'narrow', timeZone: 'UTC' });
    return '<div class="bar' + (d === n.dia ? ' hoy' : '') + '"><b class="num">' + ml + '</b>'
      + '<div class="bar-col" style="height:' + Math.round(ml / max * 100) + '%"></div>'
      + '<span class="bar-dia">' + esc(letra.toUpperCase()) + '</span></div>';
  }).join('');
  $('barras').setAttribute('aria-label', 'Complemento por día: ' + dias.map((d) => fechaCorta(d) + ' ' + (porDia[d] ? porDia[d].totalMl : 0) + ' ml').join(', '));

  // Historial acotado
  const cont = $('historial');
  const visibles = resumen.slice(0, diasHistorial);
  cont.innerHTML = visibles.length ? visibles.map((m) =>
    '<div class="dia"><div class="dia-top"><span class="num">' + fechaCorta(m.dia) + '</span><span class="badge num">' + m.totalTomas + (m.totalTomas === 1 ? ' toma' : ' tomas') + '</span></div>'
    + '<div class="dia-grid num"><div class="dia-dato"><span>Complemento</span><strong>' + m.totalMl + ' ml</strong></div>'
    + '<div class="dia-dato"><span>Solo teta</span><strong>' + m.soloTeta + '</strong></div>'
    + '<div class="dia-dato"><span>Última</span><strong>' + esc(m.ultimaToma) + '</strong></div></div></div>'
  ).join('') : '<p class="vacio">Sin historial todavía.</p>';
  $('btnMas').hidden = resumen.length <= diasHistorial;
}

function fechaCorta(iso) { const p = iso.split('-'); return p[2] + '/' + p[1]; }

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
    : p ? p + (p === 1 ? ' toma espera' : ' tomas esperan') + ' conexión. Se envían solas cuando vuelva internet.'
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

function setMl(valor) {
  $('inputMl').value = valor;
  document.querySelectorAll('#mlPills .pill').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.ml) === Number(valor))));
}

function guardar() {
  const n = ahora();
  const op = {
    op: 'crear',
    id: nuevoId(),
    dia: horaEditada ? $('inputDia').value : n.dia,   // la hora se toma AL TOCAR, no al abrir la app
    horaFin: horaEditada ? $('inputHora').value : n.hora,
    ml: $('inputMl').value === '' ? 0 : Number($('inputMl').value),
    intervaloH: ajustes.intervaloH,
  };
  const v = validarToma(op, diaADias(n.dia));
  if (!v.ok) { aviso(v.error); return; }
  op.ml = v.toma.ml;
  cola.push(op);
  guardarCola();
  setMl(0);
  horaEditada = false;
  $('detalles').open = false;
  renderTodo();
  aviso('Toma guardada');
  sincronizar();
}

function borrar(id) {
  ocultas.add(id);
  renderTodo();
  const timer = setTimeout(() => {
    cola.push({ op: 'borrar', id });  // primero a la cola, después se saca de "ocultas": nunca reaparece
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

async function sincronizar() {
  if (!cfg) return;
  if (sync.activo) { sync.otra = true; return; }
  sync.activo = true;
  renderEstado();
  try {
    do {
      sync.otra = false;
      while (cola.length) {
        const o = cola[0];
        const r = await llamar(o.op === 'crear'
          ? { accion: 'crear', id: o.id, dia: o.dia, horaFin: o.horaFin, ml: o.ml, intervaloH: o.intervaloH }
          : { accion: 'borrar', id: o.id });
        cola.shift();
        guardarCola();
        if (r.ok) { base = r.tomas; guardarLS(LS.cache, base); }
        else aviso('No se pudo guardar una toma: ' + r.detalle);
        renderTodo();
      }
      const r = await llamar({ accion: 'listar' });
      base = r.tomas;
      guardarLS(LS.cache, base);
      renderTodo();
    } while (sync.otra);
    sync.error = false;
  } catch (e) {
    if (e.clave) { mostrarSetup('La clave no coincide. Revisala y volvé a conectar.'); }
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
  if (cfg) { $('setupUrl').value = cfg.url; }
  $('setupError').hidden = !error;
  $('setupError').textContent = error || '';
}
function mostrarApp() {
  $('setup').hidden = true;
  $('app').hidden = false;
  renderTodo();
  sincronizar();
}

function cambiarTab(nombre) {
  ['tomas', 'med', 'ajustes'].forEach((t) => {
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

  // Tomas
  document.querySelectorAll('#mlPills .pill').forEach((b) => b.addEventListener('click', () => setMl(b.dataset.ml)));
  $('inputMl').addEventListener('input', (e) => setMl(e.target.value));
  $('btnGuardar').addEventListener('click', guardar);
  $('listaHoy').addEventListener('click', (e) => {
    const b = e.target.closest('[data-borrar]');
    if (b) borrar(b.dataset.borrar);
  });
  $('detalles').addEventListener('toggle', () => {
    if ($('detalles').open && !horaEditada) {
      const n = ahora();
      $('inputDia').value = n.dia;
      $('inputHora').value = n.hora;
      $('inputDia').min = sumarMinutos(n.dia, '00:00', -VENTANA_DIAS * 1440).dia;
      $('inputDia').max = sumarMinutos(n.dia, '00:00', 1440).dia;
    }
  });
  ['inputDia', 'inputHora'].forEach((id) => $(id).addEventListener('input', () => { horaEditada = true; }));

  // Pestañas (con flechas del teclado)
  const tabs = ['tomas', 'med', 'ajustes'];
  tabs.forEach((t, i) => {
    $('tab-' + t).addEventListener('click', () => cambiarTab(t));
    $('tab-' + t).addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const sig = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      cambiarTab(sig);
      $('tab-' + sig).focus();
    });
  });
  $('btnMas').addEventListener('click', () => { diasHistorial += DIAS_POR_PAGINA; renderResumen(); });

  // Ajustes
  $('selIntervalo').value = String(ajustes.intervaloH);
  $('selIntervalo').addEventListener('change', (e) => { ajustes.intervaloH = Number(e.target.value); guardarLS(LS.ajustes, ajustes); renderHero(); });
  $('selTema').value = localStorage.getItem(LS.tema) || 'auto';
  $('selTema').addEventListener('change', (e) => { localStorage.setItem(LS.tema, e.target.value); window.aplicarTema(); });
  $('chipEstado').addEventListener('click', sincronizar);
  $('btnSync').addEventListener('click', sincronizar);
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
      const r = await llamar({ accion: 'listar' }, { url, clave });
      cfg = { url, clave };
      guardarLS(LS.cfg, cfg);
      base = r.tomas; guardarLS(LS.cache, base);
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
  window.addEventListener('online', sincronizar);
  setInterval(() => { if (document.visibilityState === 'visible') renderHero(); }, 30000);
  setInterval(() => { if (document.visibilityState === 'visible') sincronizar(); }, 60000);

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sin SW sigue funcionando, solo que no abre sin conexión */ });
  }

  cfg ? mostrarApp() : mostrarSetup('');
});
