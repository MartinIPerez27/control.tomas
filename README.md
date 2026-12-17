# Control de Tomas

App para registrar las tomas del bebé desde el celular. Se instala como app (PWA), abre sin internet y guarda todo en tu planilla de Google.

```
docs/       La app (PWA). Es lo que se publica en GitHub Pages.
servidor/   La API en Google Apps Script (atada a tu planilla).
tests/      npm test
tools/      sync-logica (copia la lógica al servidor) · hacer-iconos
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
- Al tocar **Terminó la toma** se guarda en el celular al instante y se envía en segundo plano. Sin señal queda como *Sin enviar* y sale sola al volver internet; cada toma lleva un ID, así que un reintento nunca duplica.
- Borrar es por ID (no por número de fila) y tiene **Deshacer** por 5 segundos.
- La app se actualiza sola de fondo; la versión nueva aparece en la siguiente apertura.
- Planilla: pestaña `Tomas` (con columna `ID` nueva; las filas viejas la reciben solas) y `Mediciones` (se recalcula en cada cambio).

## Desarrollo
```bash
npm test                       # lógica + API contra una planilla simulada + estructura de la PWA
python3 -m http.server -d docs # probar la app en http://localhost:8000
```
