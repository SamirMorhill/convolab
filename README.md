# ConvoLab

Laboratorio educativo de **códigos convolucionales** (K=3, R=1/2, g1=111, g2=101, flushing) con canal BSC y decodificador de Viterbi de decisión dura. Es una **PWA** instalable que funciona sin conexión.

Comunicación de Datos 3K4 · UTN FRT · Juan Cruz Atencia / Iara Milagros Medina / Samir Morhill

Tres modos: **Aprender** (lección animada), **Experimentar** (laboratorio) y **Desafíos**.

## Estructura

```
convolab/
├── index.html              # Estructura de la interfaz
├── offline.html            # Respaldo si se abre sin haber visitado antes la app
├── manifest.webmanifest    # Manifest de la PWA (nombre, colores, íconos)
├── sw.js                   # Service worker (caché y modo offline)
├── vercel.json             # Cabeceras y configuración de Vercel
├── css/
│   └── styles.css          # Estilos, temas claro/oscuro, responsive
├── js/
│   ├── theme-init.js       # Aplica el tema antes de pintar (evita parpadeo)
│   ├── app.js              # Lógica: codificador, BSC, Viterbi, lección, desafíos
│   ├── ui.js               # Interruptor de tema, barra inferior móvil, scroll horizontal
│   └── pwa.js              # Registro del SW, botón Instalar, aviso de actualización
└── icons/                  # icon.svg, 192/512, maskable, apple-touch-icon, favicon
```

El orden de los scripts en `index.html` importa: `app.js` → `ui.js` → `pwa.js`.

## Probar en local

El service worker solo funciona en `localhost` o HTTPS (no abriendo el archivo con `file://`):

```bash
cd convolab
python3 -m http.server 8080      # o: npx serve .
# abrir http://localhost:8080
```

## Publicar en Vercel

**Opción A, desde el panel (sin instalar nada):**
1. Subí esta carpeta a un repositorio de GitHub.
2. En vercel.com → *Add New… → Project* → importá el repositorio.
3. *Framework Preset*: **Other**. Dejá vacíos *Build Command* y *Output Directory* (es un sitio estático; se publica la raíz).
4. *Deploy*.

**Opción B, con la CLI:**
```bash
npm i -g vercel
cd convolab
vercel --prod
```

`vercel.json` ya configura: `sw.js` sin caché (para que las actualizaciones lleguen), el tipo MIME del manifest y cabeceras de seguridad básicas.

## Cómo funciona el modo offline

- En la primera visita el service worker guarda en caché todos los archivos de la app y los dos archivos de Bootstrap (CDN jsDelivr).
- Desde entonces la app abre sin conexión. Con conexión, siempre intenta cargar la última versión del HTML.
- **Para que Bootstrap quede guardado, la primera visita debe hacerse con internet.**
- Si en esa primera visita el CDN no respondió, se guarda igual la próxima vez que se use con conexión.

### Opcional: Bootstrap local (100 % independiente del CDN)
```bash
mkdir -p vendor
curl -L -o vendor/bootstrap.min.css       https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css
curl -L -o vendor/bootstrap.bundle.min.js https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js
```
Luego, en `index.html` cambiá las dos URLs del CDN por `vendor/bootstrap.min.css` y `vendor/bootstrap.bundle.min.js`, y en `sw.js` agregá esos dos archivos a `SHELL` (y quitá la lista `CDN`).

## Publicar una nueva versión

1. Editá los archivos.
2. En `sw.js` cambiá `VERSION` (por ejemplo `v1.0.1`). Sin este paso los usuarios con la app instalada podrían seguir viendo los archivos viejos.
3. Hacé deploy. Los usuarios verán el aviso "Hay una nueva versión" y se actualiza al tocar *Actualizar*.

## Instalación en el celular

- **Android / Chrome:** botón *Instalar* en la barra superior (o menú ⋮ → Instalar aplicación).
- **iPhone / Safari:** Compartir → *Añadir a pantalla de inicio*.
- **Escritorio (Chrome/Edge):** ícono de instalar en la barra de direcciones.

## Tema claro / oscuro

El botón de la barra superior alterna el tema y recuerda la elección (`localStorage`, clave `convolab_theme`). Sin elección previa se usa el del sistema.
