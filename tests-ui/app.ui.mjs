// Pruebas de interfaz: la app real en Chromium contra Codigo.gs real con una planilla falsa.
// Uso: npm install && npm run test:ui
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { crearEntorno } from '../tests/planilla-falsa.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const DOCS = new URL('../docs/', import.meta.url);
const API = 'https://script.google.com/macros/s/TEST/exec';
const TIPOS = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' };

let servidor, navegador, APP;
before(async () => {
  servidor = createServer(async (req, res) => {
    const ruta = new URL(req.url, 'http://x').pathname.replace(/^\/control\.tomas\//, '') || 'index.html';
    try {
      const cuerpo = await readFile(new URL(ruta, DOCS));
      res.writeHead(200, { 'Content-Type': TIPOS[ruta.split('.').pop()] || 'application/octet-stream' }).end(cuerpo);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok) => servidor.listen(0, ok));
  APP = `http://localhost:${servidor.address().port}/control.tomas/`;
  navegador = await chromium.launch();
});
after(async () => { await navegador.close(); servidor.close(); });

async function abrir(t, { sw = 'block', conectada = true, hash = '', preparar } = {}) {
  const planilla = crearEntorno({ hoy: new Date().toISOString() });
  const ctx = await navegador.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: sw });
  t.after(() => ctx.close());
  const red = { modo: 'ok', pedidos: [] };
  await ctx.route('https://script.google.com/**', (route) => {
    const cuerpo = JSON.parse(route.request().postData());
    red.pedidos.push({ url: route.request().url(), ...cuerpo });
    if (red.modo === 'sin-red') return route.abort();
    let resp;
    if (red.modo === 'error-al-guardar' && cuerpo.accion !== 'listar') resp = { ok: false, error: 'interno', detalle: 'planilla rota' };
    else if (red.modo === 'rechaza' && cuerpo.accion !== 'listar') resp = { ok: false, error: 'datos', detalle: 'Día fuera de rango', permanente: true };
    else resp = planilla.llamar({ ...cuerpo, clave: planilla.clave });
    return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(resp) });
  });
  if (conectada) {
    await ctx.addInitScript((url) => { if (!localStorage.getItem('tomas_cfg')) localStorage.setItem('tomas_cfg', JSON.stringify({ url, clave: 'k'.repeat(64) })); }, API);
  }
  const page = await ctx.newPage();
  const errores = [], dialogos = [];
  page.on('pageerror', (e) => errores.push(e.message));
  page.on('dialog', (d) => { dialogos.push(d.message()); d.dismiss(); });
  if (preparar) preparar(planilla);
  await page.goto(APP + hash);
  if (conectada) await alDia(page);
  return { page, ctx, planilla, red, errores, dialogos };
}
const alDia = (page) => page.waitForFunction(() => document.getElementById('chipTexto').textContent === 'Al día' && !sync.activo);
const hoy = (page) => page.evaluate(() => ahora().dia);
const ayer = (page) => page.evaluate(() => sumarMinutos(ahora().dia, '00:00', -1440).dia);
const tomas = (page) => page.evaluate(() => tomasVista().length);
const texto = (page, sel) => page.textContent(sel);
const esperar = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 12000 });

test('un enlace ajeno no cambia la planilla sin confirmación', async (t) => {
  const hash = '#u=' + encodeURIComponent('https://script.google.com/macros/s/OTRO/exec') + '&k=zzz';
  const { page, dialogos, red } = await abrir(t);
  await page.goto('about:blank');
  await page.goto(APP + hash);
  await alDia(page);
  assert.equal(dialogos.length, 1);
  assert.equal(await page.evaluate(() => cfg.url), API);
  assert.ok(red.pedidos.every((p) => !p.url.includes('OTRO')));
  assert.equal(await page.evaluate(() => location.hash), '');
});

test('un servidor hostil no puede inyectar código, ni hay errores de CSP', async (t) => {
  const { page, ctx } = await abrir(t);
  const consola = [];
  page.on('console', (m) => consola.push(m.text()));
  await ctx.unroute('https://script.google.com/**');
  await ctx.route('https://script.google.com/**', async (route) => {
    const dia = await hoy(page);
    route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({
      ok: true, desde: dia, registros: [], tomas: [{ id: 'x', dia, horaFin: '00:01', ml: '<img src=x onerror="window.__x=1">' }] }) });
  });
  await page.click('#chipEstado');
  await esperar(page, () => tomasVista().length === 1);
  await page.click('#tab-med');
  assert.equal(await page.evaluate(() => window.__x), undefined);
  assert.deepEqual(consola.filter((c) => /Content Security/i.test(c)), []);
});

test('una fila rara en la planilla no rompe la app', async (t) => {
  const { page, planilla, errores } = await abrir(t);
  const fila = ['manual-0001', 'panal', await hoy(page), '10:00', '', 0, 'Pis', '', ''];
  planilla.ss.getSheetByName('Registros').getRange(2, 1, 1, 9).setValues([fila]);
  await page.reload();
  await alDia(page);
  await page.reload();
  await alDia(page);
  assert.deepEqual(errores, []);
  assert.ok(await page.locator('#vacTodo .fila').count() > 10);
});

test('doble toque crea una sola toma y se puede deshacer', async (t) => {
  const { page } = await abrir(t);
  await page.click('#btnGuardar');
  await page.click('#btnGuardar');
  await alDia(page);
  assert.equal(await tomas(page), 1);
  await page.click('#toastAccion');
  await esperar(page, () => tomasVista().length === 0);
});

test('no deja guardar una toma en el futuro', async (t) => {
  const { page } = await abrir(t);
  await page.click('#detalles summary');
  const manana = await page.evaluate(() => sumarMinutos(ahora().dia, '00:00', 1440).dia);
  await page.fill('#inputDia', manana);
  await page.fill('#inputHora', '23:00');
  await page.click('#btnGuardar');
  assert.match(await texto(page, '#toastTexto'), /todavía no pasó/);
  assert.equal(await tomas(page), 0);
});

test('fiebre: la advertencia queda en pantalla y menciona a los menores de 3 meses', async (t) => {
  const { page } = await abrir(t);
  await page.click('#tab-bebe');
  await page.click('[data-nuevo="temperatura"]');
  await page.fill('#rgValor', '38.5');
  await page.click('#formReg [type=submit]');
  assert.equal(await page.isVisible('#dlgAlerta'), true);
  assert.match(await texto(page, '#alertaTexto'), /Menores de 3 meses/);
});

test('editar una pregunta respondida la deja respondida', async (t) => {
  const { page } = await abrir(t);
  await page.click('#tab-salud');
  await page.fill('#inPregunta', 'duda');
  await page.press('#inPregunta', 'Enter');
  await page.click('[data-pregunta]');
  await page.click('.pq-texto');
  await page.fill('#rgTexto', 'duda corregida');
  await page.click('#formReg [type=submit]');
  await alDia(page);
  assert.deepEqual(await page.evaluate(() => registrosVista().map((r) => [r.texto, r.valor])), [['duda corregida', 1]]);
});

test('con teclado se puede usar el diálogo sin que se cierre', async (t) => {
  const { page } = await abrir(t);
  await page.click('#btnGuardar');
  await page.click('#listaHoy .fila');
  await page.press('#edTipoPills [data-tipo=mama]', 'Enter');
  assert.equal(await page.isVisible('#dlgEditar'), true);
  assert.equal(await page.isVisible('#edBloqueMama'), true);
  await page.mouse.click(10, 10);   // tocar afuera sí cierra
  assert.equal(await page.isVisible('#dlgEditar'), false);
});

test('un error del servidor se muestra como tal, no frena la lectura y se puede descartar', async (t) => {
  const { page, red, planilla } = await abrir(t);
  red.modo = 'error-al-guardar';
  await page.click('#btnGuardar');
  await esperar(page, () => chipTexto.textContent === 'Error al enviar · 1');
  const dia = await hoy(page);
  planilla.llamar({ accion: 'crear', id: 'del-otro-cel', dia, horaInicio: '', horaFin: '00:00', ml: 0 });
  await page.click('#chipEstado');
  await esperar(page, () => datos.tomas.length === 1);
  await page.click('#chipEstado');
  await esperar(page, () => cola[0].intentos >= 3 && !sync.activo);
  await page.click('#tab-ajustes');
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => d.accept());
  await page.click('#btnDescartarCola');
  await esperar(page, () => cola.length === 0);
  assert.match(await texto(page, '#listaRechazados'), /descartado a mano/);
});

test('lo que el servidor rechaza queda anotado en Ajustes', async (t) => {
  const { page, red } = await abrir(t);
  red.modo = 'rechaza';
  await page.click('#btnGuardar');
  await esperar(page, () => chipTexto.textContent === 'Revisar Ajustes');
  await page.reload();
  await page.click('#tab-ajustes');
  assert.match(await texto(page, '#listaRechazados'), /Toma del .*Día fuera de rango/);
});

test('borrar y recargar enseguida no revive la toma', async (t) => {
  const { page } = await abrir(t);
  await page.click('#btnGuardar');
  await alDia(page);
  await page.click('#listaHoy .fila');
  await page.click('#btnDlgBorrar');
  await page.reload();
  assert.equal(await tomas(page), 0);
  await esperar(page, () => cola.length === 0 && datos.tomas.length === 0);
});

test('dos pestañas comparten la cola sin pisarse', async (t) => {
  const { page, ctx, red } = await abrir(t);
  const otra = await ctx.newPage();
  await otra.goto(APP);
  await alDia(otra);
  red.modo = 'sin-red';
  await page.click('#btnGuardar');
  await otra.click('#tab-bebe');
  await otra.click('[data-panal="pis"]');
  await esperar(page, () => cola.length === 2);
  assert.deepEqual(await otra.evaluate(() => JSON.parse(localStorage.getItem('tomas_cola')).map((o) => o.op)), ['crear', 'regCrear']);
});

test('avisa cuando el celular no puede guardar', async (t) => {
  const { page, red } = await abrir(t);
  red.modo = 'sin-red';
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('QuotaExceededError'); }; });
  await page.click('#btnGuardar');
  assert.equal(await page.isVisible('#avisoAlmacen'), true);
  assert.equal(await tomas(page), 1);
});

test('"Cambiar dirección o clave" se puede cancelar', async (t) => {
  const { page } = await abrir(t);
  await page.click('#tab-ajustes');
  await page.click('#btnReconectar');
  await page.click('#btnCancelarSetup');
  assert.equal(await page.isVisible('#app'), true);
});

test('los registros de días anteriores se ven y se pueden editar', async (t) => {
  const { page, planilla } = await abrir(t);
  planilla.llamar({ accion: 'regCrear', id: 'sueno-ayer-1', tipo: 'sueno', dia: await ayer(page), hora: '23:00', horaFin: '07:00' });
  await page.reload();
  await alDia(page);
  await page.click('#tab-bebe');
  assert.match(await texto(page, '#histBebe'), /8 h de sueño/);
  await page.click('[data-dia-bebe]');
  await page.click('#histBebe [data-reg="sueno-ayer-1"]');
  assert.equal(await page.isVisible('#dlgReg'), true);
});

test('vacunas con edad máxima vencida no dicen "Toca ahora"', async (t) => {
  const { page } = await abrir(t);
  await page.click('#tab-ajustes');
  await page.fill('#cfNacimiento', await page.evaluate(() => sumarMinutos(ahora().dia, '00:00', -240 * 1440).dia));
  await page.press('#cfNacimiento', 'Tab');
  await page.click('#tab-salud');
  const rota = page.locator('#vacProx .fila', { hasText: 'Rotavirus' }).first();
  assert.match(await rota.textContent(), /Fuera de plazo/);
});

test('contraste suficiente en claro, oscuro y madrugada', async (t) => {
  const { page } = await abrir(t);
  await page.click('#btnGuardar');
  await alDia(page);
  await page.click('[data-tipo="teta"]');
  await page.addStyleTag({ content: '*{transition:none!important;animation:none!important}' }).catch(() => {});
  const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
  await page.evaluate(await readFile(axe, 'utf8'));
  const malos = [];
  for (const tema of ['light', 'dark']) for (const modo of ['', 'madrugada']) for (const vista of ['tomas', 'bebe', 'med', 'salud', 'ajustes']) {
    await page.evaluate(([tema, modo, vista]) => {
      const r = document.documentElement;
      r.dataset.theme = tema;
      if (modo) r.dataset.modo = modo; else delete r.dataset.modo;
      cambiarTab(vista);
      document.getAnimations().forEach((a) => a.finish());
    }, [tema, modo, vista]);
    const v = await page.evaluate(async () => (await axe.run(document, { runOnly: ['color-contrast'] })).violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ') + ' ' + n.any[0].data.contrastRatio)));
    malos.push(...v.map((x) => `${tema}/${modo}/${vista}: ${x}`));
  }
  assert.deepEqual(malos, []);
});

test('el service worker no toca cachés ajenas y la app abre sin conexión', async (t) => {
  const { page, ctx, red } = await abrir(t, { sw: 'allow' });
  await page.evaluate(async () => {
    await caches.open('otra-app-v1');
    await (await navigator.serviceWorker.getRegistration()).unregister();
  });
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  assert.ok((await page.evaluate(() => caches.keys())).includes('otra-app-v1'));
  red.modo = 'sin-red';
  await ctx.setOffline(true);
  await page.reload();
  assert.equal(await page.isVisible('#app'), true);
});

test('en un celular nuevo, aceptar el enlace lo deja conectado', async (t) => {
  const planilla = crearEntorno({ hoy: new Date().toISOString() });
  const ctx = await navegador.newContext({ serviceWorkers: 'block' });
  t.after(() => ctx.close());
  await ctx.route('https://script.google.com/**', (route) => route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify(planilla.llamar({ ...JSON.parse(route.request().postData()), clave: planilla.clave })) }));
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  await page.goto(APP + '#u=' + encodeURIComponent(API) + '&k=' + 'k'.repeat(64));
  await alDia(page);
  assert.equal(await page.isVisible('#app'), true);
});
