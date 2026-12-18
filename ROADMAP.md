# Hoja de ruta

Decisiones tomadas con Martín. Lo que está tachado ya está hecho; el resto, por hacer.
Última actualización: 2026-12-18 (todo lo decidido está implementado en la rama de desarrollo; falta actualizar el servidor y publicar).

## Hecho
- [x] PWA instalable, abre sin conexión, cola de envío, reintentos sin duplicar.
- [x] Próxima toma = hora de fin de la última + intervalo (configurable).
- [x] Inicio de toma opcional ("Empezó ahora"), duración, hora programada.
- [x] Editar y eliminar tomas (con Deshacer), también sin conexión.
- [x] Resumen: solo teta vs mamadera, gráficos 7/14/30 días, historial por semanas.
- [x] Íconos (Tabler, MIT).

## Decidido: se hace
### Registro
- [x] **Lado de la teta** (izquierda / derecha) en cada toma; sugerir el lado contrario al de la última.
- [x] **Pañales** (pis / caca / ambos) con un toque; conteo diario.
- [x] **Sueño** (empezó / terminó, igual que las tomas); total de horas por día.
- [x] **Peso y talla** con curva simple.
- [x] **Vitaminas y medicación** con "ya se dio hoy".
- [x] **Notas** cortas y fotos del carnet de salud.

### Métricas (con los datos que ya hay)
- [x] Tomas por **franja** (madrugada / mañana / tarde / noche).
- [x] **Aviso de racha**: hoy lleva menos (o más) tomas que su promedio.
- [x] **Evolución del intervalo** entre tomas, semana a semana.
- [x] **Resumen semanal para el pediatra** (para mostrar o compartir).

## Recordatorios
- Descartado: Telegram (no lo quiere instalar).
- **Elegido: Google Calendar compartido.** El servidor crea/mueve un evento "Próxima toma" (aviso 10 min antes) cada vez que se guarda una toma, y otro a +30 min ("¿se registró la toma?") que se borra al registrarla.
- Requisitos: autorizar el permiso de Calendar en Apps Script; la esposa acepta la invitación y activa las notificaciones de ese calendario.

## Decidido en la segunda ronda
- [x] **Intervalo FIJO o SUGERIDO** (a elección en Ajustes; el sugerido sale de los últimos días). Hoy el pediatra exige el fijo.
- [x] **Salud y desarrollo, pensado para Argentina:** peso/talla con curvas OMS, calendario nacional de vacunación, episodios de llanto/cólicos/reflujo, temperatura, pañales mojados vs. referencia, hitos. El contenido médico se verifica con fuentes oficiales argentinas y con el pediatra antes de publicarlo.
- [x] **Uso diario:** modo madrugada, cronómetro por lado de teta, pantalla encendida durante la toma y el resto de lo propuesto.
- Rechazado: quién cargó cada toma / modo solo lectura; aviso de "hay versión nueva".

## Descartado (no lo pidió)
- Atajos del ícono, papelera de tomas borradas, copia de seguridad mensual, pantalla encendida durante la toma, tipo de mamadera y stock de fórmula, PIN de la app.

## Extras aceptados
- [x] **Preguntas y turnos del pediatra:** anotar dudas durante la semana; el turno se agenda en Google Calendar.
- [x] **Introducción de alimentos** (desde los 6 meses): qué probó y cómo reaccionó.

## Etapas previstas (para actualizar el servidor pocas veces)
1. Lado de teta, cronómetro por lado, intervalo fijo/sugerido.
2. Recordatorios con Google Calendar.
3. Pañales, sueño, métricas (franjas, racha, evolución del intervalo, resumen para el pediatra), modo madrugada.
4. Salud: peso/talla y curvas, vacunas, medicación, temperatura, episodios, hitos, notas y fotos, preguntas/turnos del pediatra, introducción de alimentos.

## Reglas del proyecto
- Siempre se actualiza **primero el servidor (Apps Script), después la app (`docs/`)**.
- La lógica compartida vive en `docs/logica.js`; después de tocarla, `npm run sync`.
- Todo cambio de datos tiene que pasar por `validarToma` y tener test.
