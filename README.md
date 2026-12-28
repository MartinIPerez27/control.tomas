# Control de Tomas

App para registrar las tomas del bebé desde el celular. Se instala como app (PWA), abre sin internet y guarda todo en tu planilla de Google.

```
docs/       La app (PWA). Es lo que se publica en GitHub Pages.
servidor/   La API en Google Apps Script (atada a tu planilla).
tests/      npm test (lógica, API y estructura)
tests-ui/   npm run test:ui (la app en un navegador real)
tools/      sync-logica (copia la lógica al servidor) · hacer-iconos · hacer-sprite
```

Las reglas (próxima toma = **hora en que terminó la última + 3 h**, validaciones, numeración, resumen) viven en **un solo archivo**: `docs/logica.js`.
Después de tocarlo corré `npm run sync` y pegá de nuevo `servidor/Logica.gs` en Apps Script (`npm test` avisa si se te olvida).

## Puesta en marcha (una sola vez)

### 1. Servidor (Google Apps Script)
1. Abrí tu planilla → **Extensiones → Apps Script**.
2. **Borrá** los archivos viejos (`Index`, `JavaScript`, `Estilos`) y pegá `servidor/Codigo.gs`, `servidor/Logica.gs` y el contenido de `servidor/appsscript.json` (Configuración del proyecto → "Mostrar el archivo appsscript.json").
3. Elegí la función **`generarClave`** → **Ejecutar** → aceptá los permisos → copiá la `CLAVE: …` del registro de ejecución.
4. **Implementar → Nueva implementación → Aplicación web**: *Ejecutar como*: yo · *Quién tiene acceso*: cualquier persona.
   (Si ya tenías una: **Administrar implementaciones → editar → Nueva versión**.)
5. Copiá la URL que termina en `/exec`.

> La URL es pública pero **toda petición exige la clave**. No la compartas por canales abiertos.

### 2. App (GitHub Pages)
1. En el repo: **Settings → Pages → Branch: `main` / carpeta `/docs`** → Save.
   (Pages en un repo privado requiere plan de pago; alternativa gratuita: subir la carpeta `docs/` a Cloudflare Pages o Netlify.)
2. La app queda en `https://martiniperez27.github.io/control.tomas/`.

### 3. En cada celular
1. Abrí la dirección, pegá la URL `/exec` y la clave → **Conectar**.
   Para el segundo celular: en **Ajustes → Copiar enlace para configurar otro celular** y abrilo allá.
2. Instalar:
   - **Android (Chrome):** menú ⋮ → *Instalar app* (o el botón en Ajustes).
   - **iPhone (Safari):** Compartir → *Agregar a inicio*.

## Cómo funciona
- **Terminó la toma** guarda al instante en el celular y se envía en segundo plano. **Empezó ahora** marca el inicio real (queda guardado en el celular, aunque cierres la app) y al terminar se calcula cuánto duró.
- Sin señal, los cambios quedan como *Sin enviar* y salen solos al volver internet. Cada toma lleva un ID: un reintento nunca duplica ni pisa.
- **Editar:** tocá una toma (de hoy o dentro del historial) para corregir día, inicio, fin o ml, o eliminarla. Eliminar tiene **Deshacer** por 5 segundos.
- **Resumen:** hoy separa *solo teta* (verde) de *con mamadera* (violeta); gráficos de 7, 14 o 30 días; historial por semanas, un renglón por día (tocá un día para ver sus tomas). "Ver más días" va pidiendo a la planilla días más viejos.
- La app se actualiza sola de fondo; la versión nueva aparece en la siguiente apertura.
- Planilla: `Tomas` (columnas: DIA, TOMA NUMERO, HORA CALCULADA, HORA FINALIZACION, CANTIDAD, ID, **HORA INICIO**) y `Mediciones` (se recalcula en cada cambio). Las filas viejas reciben su ID solas; el inicio queda vacío.
- `HORA CALCULADA` = hora en que terminó la toma anterior + el intervalo de Ajustes.

## Actualizar una instalación que ya funciona
Siempre **primero el servidor, después la app**: el servidor nuevo entiende a la app vieja, pero la app nueva necesita el servidor nuevo.
1. En Apps Script reemplazá `Codigo.gs` y `Logica.gs` por los de `servidor/`.
2. **Implementar → Administrar implementaciones → ✏️ → Versión: Nueva versión → Implementar.** La URL `/exec` no cambia.
3. Recién ahí publicá `docs/` (merge a `main`).

Si la app ya estaba instalada antes del cambio de identificador (`id` del manifest), desinstalala y volvé a instalarla en cada celular. Antes, abrila y esperá a que diga **Al día**, para no perder cambios sin enviar.

## Funciones extra (pañales, salud, recordatorios)

La planilla ahora tiene dos hojas nuevas que la app crea sola: **Registros** (pañales, sueño, peso, talla, medicación, vacunas, notas, etc.) y **Config** (intervalo, datos del bebé y medicación habitual, compartidos por todos los celulares). La hoja **Tomas** suma tres columnas (lado y minutos por lado); las tomas viejas siguen funcionando.

- **Tiempo entre tomas fijo o sugerido:** en Ajustes. El sugerido sale de la mediana de los últimos 3 días.
- **Curvas de crecimiento:** son las de la OMS (0 a 24 meses). Cargá fecha de nacimiento y sexo en Ajustes.
- **Calendario de vacunación:** Calendario Nacional de Vacunación 2026 (Ministerio de Salud de la Nación). Confirmalo con el pediatra.
- **Fotos del carnet:** se guardan en una carpeta de tu Drive ("Control de Tomas - fotos"). Al actualizar el servidor, Google va a pedir permiso para Drive y Calendar: aceptalo desde la cuenta dueña de la planilla.

### Recordatorios con Google Calendar (opcional)
1. En el editor de Apps Script, ejecutá una vez la función `configurarCalendario`. Crea el calendario "Control de Tomas".
2. En Google Calendar (web): configuración del calendario "Control de Tomas" → *Compartir con personas específicas* → agregá a quien quiera recibir los avisos.
3. Esa persona acepta la invitación y, en su app de Google Calendar, activa las notificaciones de ese calendario.

Los avisos puestos en cada evento pueden no compartirse con las otras personas del calendario: quien no lo creó tiene que agregar en la configuración de ese calendario una notificación de eventos (10 minutos antes) y probar que le llegue.

Cada vez que se guarda una toma, el evento "Próxima toma" se mueve a la hora que corresponde y 30 minutos después queda "¿Se registró la toma?". Los turnos del pediatra también se agendan ahí, con aviso un día y una hora antes. Si no ejecutás `configurarCalendario`, nada de esto se activa.

## Desarrollo
```bash
npm test                       # lógica + API contra una planilla simulada + estructura de la PWA
npm install && npm run test:ui # interfaz en Chromium (la primera vez: npx playwright install chromium)
python3 -m http.server -d docs # probar la app en http://localhost:8000
```

Si tocás el script de tema que está dentro de `index.html`, actualizá su hash en la CSP (`npm test` te dice cuál es).

## Créditos
Íconos de la interfaz: [Tabler Icons](https://tabler.io/icons) (licencia MIT, en `docs/icons/TABLER-LICENSE.txt`). Se regeneran con `tools/hacer-sprite.mjs`.
