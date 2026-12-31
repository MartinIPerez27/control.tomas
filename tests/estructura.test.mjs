// Cosas que rompen la app en silencio: archivos que faltan, copias desincronizadas, PWA mal armada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';

const raiz = new URL('../', import.meta.url);
const leer = (p) => readFileSync(new URL(p, raiz), 'utf8');
const existe = (p) => existsSync(new URL(p, raiz));

test('servidor/Logica.gs es copia exacta de docs/logica.js (corré `npm run sync`)', () => {
  assert.equal(leer('servidor/Logica.gs'), leer('docs/logica.js'));
});

test('el service worker precachea solo archivos que existen', () => {
  const sw = leer('docs/sw.js');
  const lista = [...sw.match(/const ARCHIVOS = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(lista.length > 5);
  for (const f of lista) assert.ok(existe('docs/' + (f === './' ? 'index.html' : f)), 'falta docs/' + f);
});

test('el manifest es instalable: nombre, start_url, standalone e íconos 192 y 512 que existen', () => {
  const m = JSON.parse(leer('docs/manifest.webmanifest'));
  assert.ok(m.name && m.short_name && m.start_url && m.scope);
  assert.equal(m.display, 'standalone');
  const tam = m.icons.map((i) => i.sizes);
  assert.ok(tam.includes('192x192') && tam.includes('512x512'));
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  for (const i of m.icons) assert.ok(existe('docs/' + i.src), 'falta ' + i.src);
});

test('index.html enlaza archivos que existen y no deja zoom bloqueado', () => {
  const html = leer('docs/index.html');
  for (const [, ref] of html.matchAll(/(?:href|src)="([^"#]+)"/g)) {
    if (/^(https?:|data:)/.test(ref)) assert.fail('recurso externo: ' + ref); // todo local → abre sin conexión
    assert.ok(existe('docs/' + ref), 'falta ' + ref);
  }
  assert.doesNotMatch(html, /user-scalable\s*=\s*no|maximum-scale/);
  assert.match(html, /viewport-fit=cover/);
});

test('la CSP autoriza exactamente el script de tema que está en el HTML', () => {
  const html = leer('docs/index.html');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const hash = createHash('sha256').update(script).digest('base64');
  assert.match(html, /http-equiv="Content-Security-Policy"/);
  assert.ok(html.includes(`'sha256-${hash}'`), 'actualizá el hash de la CSP a sha256-' + hash);
});

test('el service worker solo borra sus propias cachés', () => {
  assert.match(leer('docs/sw.js'), /startsWith\('tomas-'\)/);
});
