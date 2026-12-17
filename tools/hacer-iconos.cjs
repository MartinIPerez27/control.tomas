// Genera los PNG de docs/icons/ desde icon.svg. Uso: node tools/hacer-iconos.cjs
// Necesita Playwright (require('playwright')).
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'docs', 'icons');
const svg = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8');
// Versión a sangre (sin esquinas redondeadas) para íconos que el sistema recorta solo.
const sangre = svg.replace(' rx="112"', '');
// Maskable: el corazón dentro del 80% central (zona segura), fondo a sangre.
const maskable = sangre.replace('<path fill="#fff"', '<g transform="translate(51.2 51.2) scale(.8)"><path fill="#fff"')
  .replace('/>\n</svg>', '/></g>\n</svg>');

const trabajos = [
  ['icon-192.png', 192, svg],
  ['icon-512.png', 512, svg],
  ['icon-maskable-512.png', 512, maskable],
  ['apple-touch-icon.png', 180, sangre],
];

(async () => {
  const browser = await chromium.launch();
  for (const [nombre, tam, contenido] of trabajos) {
    const page = await browser.newPage({ viewport: { width: tam, height: tam } });
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${tam}px;height:${tam}px}</style>${contenido}`);
    await page.screenshot({ path: path.join(dir, nombre), omitBackground: true });
    await page.close();
    console.log('✔', nombre);
  }
  await browser.close();
})();
