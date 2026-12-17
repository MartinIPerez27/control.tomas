// Copia docs/logica.js (fuente única) a servidor/Logica.gs para pegar en Apps Script.
import { readFileSync, writeFileSync } from 'node:fs';
const aqui = new URL('../', import.meta.url);
const src = readFileSync(new URL('docs/logica.js', aqui), 'utf8');
writeFileSync(new URL('servidor/Logica.gs', aqui), src);
console.log('servidor/Logica.gs actualizado');
