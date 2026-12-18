# Hoja de ruta

Decisiones tomadas con Martín. Lo que está tachado ya está hecho; el resto, por hacer.
Última actualización: 2026-12-18.

## Hecho
- [x] PWA instalable, abre sin conexión, cola de envío, reintentos sin duplicar.
- [x] Próxima toma = hora de fin de la última + intervalo (configurable).
- [x] Inicio de toma opcional ("Empezó ahora"), duración, hora programada.
- [x] Editar y eliminar tomas (con Deshacer), también sin conexión.
- [x] Resumen: solo teta vs mamadera, gráficos 7/14/30 días, historial por semanas.
- [x] Íconos (Tabler, MIT).

## Decidido: se hace
### Registro
- [ ] **Lado de la teta** (izquierda / derecha) en cada toma; sugerir el lado contrario al de la última.
- [ ] **Pañales** (pis / caca / ambos) con un toque; conteo diario.
- [ ] **Sueño** (empezó / terminó, igual que las tomas); total de horas por día.
- [ ] **Peso y talla** con curva simple.
- [ ] **Vitaminas y medicación** con "ya se dio hoy".
- [ ] **Notas** cortas y fotos del carnet de salud.

### Métricas (con los datos que ya hay)
- [ ] Tomas por **franja** (madrugada / mañana / tarde / noche).
- [ ] **Aviso de racha**: hoy lleva menos (o más) tomas que su promedio.
- [ ] **Evolución del intervalo** entre tomas, semana a semana.
- [ ] **Resumen semanal para el pediatra** (para mostrar o compartir).

## Recordatorios
- Descartado: Telegram (no lo quiere instalar).
- **Pendiente de elegir canal.** Opciones sin Telegram, de más a menos recomendada:
  1. Google Calendar compartido (sin instalar nada).
  2. ntfy (app gratuita, sin cuenta).
  3. Email (Gmail).
  4. Push propio con Cloudflare Worker (más trabajo).
- Reglas previstas: aviso 10 min antes de la hora y otro si pasan 30 min sin registrar.

## Propuestas nuevas (a decidir)
Ver la conversación del 2026-12-18. Resumen:
- Tipo de mamadera (leche extraída / fórmula) y stock de fórmula.
- Papelera de tomas borradas (recuperables 30 días) y copia de seguridad mensual de la planilla.
- Atajos del ícono de la app ("Empezó ahora", "Terminó") y pantalla encendida durante una toma.
- Modo madrugada (pantalla tenue, botones grandes).
- Cronómetro por lado de teta.
- Curvas de crecimiento OMS (percentiles) y calendario de vacunación argentino.
- Episodios de llanto / cólicos / reflujo, y temperatura.
- Intervalo sugerido según los últimos días (en vez de un número fijo).
- Quién cargó cada toma y modo solo lectura para abuelos / niñera.

## Reglas del proyecto
- Siempre se actualiza **primero el servidor (Apps Script), después la app (`docs/`)**.
- La lógica compartida vive en `docs/logica.js`; después de tocarla, `npm run sync`.
- Todo cambio de datos tiene que pasar por `validarToma` y tener test.
