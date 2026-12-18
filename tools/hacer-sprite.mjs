// Arma el sprite de íconos de docs/index.html desde Tabler Icons (MIT).
// Uso: npm pack @tabler/icons@3 && tar -xzf tabler-icons-*.tgz package/icons/outline
//      node tools/hacer-sprite.mjs ruta/a/package/icons/outline
import { readFileSync, writeFileSync } from 'node:fs';

const carpeta = process.argv[2];
if (!carpeta) { console.error('Falta la carpeta de íconos outline de Tabler'); process.exit(1); }

// id en la app → nombre en Tabler
const ICONOS = {
  marca: 'baby-carriage', teta: 'heart', mamadera: 'baby-bottle', reloj: 'clock', grafico: 'chart-bar',
  ajustes: 'adjustments', empezar: 'player-play', listo: 'check', editar: 'pencil', borrar: 'trash',
  cerrar: 'x', sync: 'refresh', abajo: 'chevron-down', calendario: 'calendar', cronometro: 'stopwatch',
  intervalo: 'hourglass', programada: 'bell', noche: 'moon-stars', gota: 'droplet', historial: 'history',
  panal: 'diaper', caca: 'poo', sueno: 'zzz', medicacion: 'pill', vacuna: 'vaccine', temperatura: 'thermometer',
  talla: 'ruler-measure', peso: 'scale', camara: 'camera', nota: 'notes', llanto: 'mood-cry', mas: 'plus',
  alimento: 'apple', pregunta: 'message-question', pediatra: 'stethoscope', turno: 'calendar-event',
  compartir: 'share', copiar: 'copy', hito: 'flag', foto: 'photo', salud: 'heartbeat', alerta: 'alert-triangle', luna: 'moon',
};

const simbolos = Object.entries(ICONOS).map(([id, nombre]) => {
  const svg = readFileSync(`${carpeta}/${nombre}.svg`, 'utf8');
  const interior = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
    .replace(/<path stroke="none"[^>]*\/>/, '')      // el recuadro invisible de Tabler
    .replace(/\s+/g, ' ').replace(/> </g, '><').trim();
  return `    <symbol id="i-${id}" viewBox="0 0 24 24">${interior}</symbol>`;
}).join('\n');

const bloque = `<!-- sprite:inicio (generado por tools/hacer-sprite.mjs · Tabler Icons, MIT) -->
  <svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
${simbolos}
  </svg>
  <!-- sprite:fin -->`;

const ruta = new URL('../docs/index.html', import.meta.url);
const html = readFileSync(ruta, 'utf8');
const re = /<!-- sprite:inicio[\s\S]*?<!-- sprite:fin -->/;
if (!re.test(html)) { console.error('No encuentro los marcadores sprite:inicio/fin en index.html'); process.exit(1); }
writeFileSync(ruta, html.replace(re, () => bloque));
console.log(Object.keys(ICONOS).length + ' íconos escritos en docs/index.html');
