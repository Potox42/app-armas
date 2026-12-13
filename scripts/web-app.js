// Prepara dist/ para usarla como app desde la pantalla de inicio del iPhone (Safari > Compartir >
// Añadir a pantalla de inicio): icono, nombre, pantalla completa y manifiesto.
// Uso: BASE_URL=/app-armas npx expo export -p web && BASE_URL=/app-armas node scripts/web-app.js
const fs = require('fs');
const path = require('path');

const base = process.env.BASE_URL ?? '';
const dist = path.join(__dirname, '..', 'dist');
// Iconos generados desde assets/icon.png (convert icon.png -resize NxN assets/web/icono-N.png).
const iconos = path.join(__dirname, '..', 'assets', 'web');

for (const f of fs.readdirSync(iconos)) fs.copyFileSync(path.join(iconos, f), path.join(dist, f));

// Un manifiesto por edición: icono y nombre distintos en la pantalla de inicio (plata Básica, oro Pro).
const manifiesto = (nombre, sufijo, ed) => JSON.stringify({
  name: nombre,
  short_name: nombre,
  start_url: ed ? `${base}/?ed=${ed}` : `${base}/`,
  scope: `${base}/`,
  display: 'standalone',
  background_color: '#03070B',
  theme_color: '#03070B',
  lang: 'es',
  icons: [192, 512].map((t) => ({ src: `${base}/icono-${sufijo}${t}.png`, sizes: `${t}x${t}`, type: 'image/png' })),
}, null, 2);
fs.writeFileSync(path.join(dist, 'manifest.json'), manifiesto('Tirador 360', ''));
fs.writeFileSync(path.join(dist, 'manifest-basica.json'), manifiesto('T360 Básica', 'basica-', 'basica'));
fs.writeFileSync(path.join(dist, 'manifest-pro.json'), manifiesto('T360 Pro', 'pro-', 'pro'));

// Avisos (Web Push, src/lib/notificaciones.web.ts): al recibir el «toque» del servidor de
// tirador360.es, recoge los avisos pendientes de este móvil y los muestra. Si no puede, enseña uno
// genérico (Safari quita el permiso si un toque no acaba en aviso).
fs.writeFileSync(path.join(dist, 'sw-avisos.js'), `const API = 'https://tirador360.es/wp-json/t360/v1';
const BASE = '${base}';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let avisos = [];
    try {
      const s = await self.registration.pushManager.getSubscription();
      const j = s && s.toJSON();
      if (j) {
        const r = await fetch(API + '/pendientes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: j.endpoint, auth: j.keys.auth }) });
        avisos = (await r.json()).avisos || [];
      }
    } catch (err) {}
    if (!avisos.length) avisos = [{ id: 'aviso', titulo: 'Tirador 360', cuerpo: 'Tienes un aviso pendiente. Abre la app para verlo.' }];
    for (const a of avisos) {
      await self.registration.showNotification(a.titulo || 'Tirador 360', { body: a.cuerpo || '', tag: a.id, icon: BASE + '/icono-192.png', badge: BASE + '/icono-192.png' });
    }
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (ventanas.length) return ventanas[0].focus();
    return self.clients.openWindow(BASE + '/');
  })());
});
`);

// Lectura de texto de documentos (src/lib/ocr.web.ts): motor y español servidos desde la propia web.
const ocr = path.join(dist, 'ocr');
fs.mkdirSync(ocr, { recursive: true });
const nm = path.join(__dirname, '..', 'node_modules');
for (const f of ['tesseract.min.js', 'worker.min.js']) fs.copyFileSync(path.join(nm, 'tesseract.js', 'dist', f), path.join(ocr, f));
for (const f of fs.readdirSync(path.join(nm, 'tesseract.js-core')).filter((x) => x.endsWith('-lstm.wasm.js'))) {
  fs.copyFileSync(path.join(nm, 'tesseract.js-core', f), path.join(ocr, f));
}
fs.copyFileSync(path.join(nm, '@tesseract.js-data', 'spa', '4.0.0_best_int', 'spa.traineddata.gz'), path.join(ocr, 'spa.traineddata.gz'));

let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
html = html.replace('<html lang="en">', '<html lang="es">');
html = html.replace(/<title>[^<]*<\/title>/, '<title>Tirador 360</title>');
html = html.replace('</head>', `  <link rel="manifest" href="${base}/manifest.json">
  <link rel="apple-touch-icon" href="${base}/icono-180.png">
  <script>
  // Icono y nombre según la edición (el iPhone los toma al «Añadir a pantalla de inicio»):
  // ?ed=pro / ?ed=basica (enlace del correo de compra) o la licencia ya activada en este navegador.
  window.t360Icono = function (ed) {
    if (ed !== 'pro' && ed !== 'basica') return;
    var b = '${base}', nombre = ed === 'pro' ? 'T360 Pro' : 'T360 Básica';
    document.querySelector('link[rel="manifest"]').href = b + '/manifest-' + ed + '.json';
    document.querySelector('link[rel="apple-touch-icon"]').href = b + '/icono-' + ed + '-180.png';
    var t = document.querySelector('meta[name="apple-mobile-web-app-title"]'); if (t) t.content = nombre;
  };
  (function () {
    var ed = null;
    try { ed = new URLSearchParams(location.search).get('ed'); } catch (e) {}
    if (!ed) { try { ed = (JSON.parse(localStorage.getItem('t360.activacion') || 'null') || {}).edicion; } catch (e) {} }
    document.addEventListener('DOMContentLoaded', function () { window.t360Icono(ed); });
  })();
  </script>
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="apple-mobile-web-app-title" content="Tirador 360">
  <meta name="theme-color" content="#03070B">
  <style>body { background: #03070B; }</style>
</head>`);
// Pantalla completa sin márgenes bajo la barra de estado del iPhone.
html = html.replace(/<meta name="viewport" content="([^"]*)"/, (m, c) =>
  c.includes('viewport-fit') ? m : `<meta name="viewport" content="${c}, viewport-fit=cover"`);
// Al abrir la app (o volver a ella) mira si hay una versión publicada más nueva y, si la hay,
// recarga. GitHub Pages deja la página en caché unos minutos y el iPhone no la renovaba.
const version = String(Date.now());
fs.writeFileSync(path.join(dist, 'version.json'), JSON.stringify({ version }));
html = html.replace('</body>', `<script>
(function () {
  var actual = '${version}', base = '${base}';
  function mirar() {
    fetch(base + '/version.json', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (v) {
        if (!v.version || v.version === actual) return;
        try { if (sessionStorage.getItem('recargado') === v.version) return; sessionStorage.setItem('recargado', v.version); } catch (e) {}
        return Promise.all([fetch(base + '/', { cache: 'reload' }), fetch(location.href, { cache: 'reload' })])
          .catch(function () {})
          .then(function () { location.reload(); });
      })
      .catch(function () {});
  }
  mirar();
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') mirar(); });
})();
</script>
</body>`);
fs.writeFileSync(path.join(dist, 'index.html'), html);
// Una página por edición con su icono y nombre ya escritos: el iPhone no recoge los cambios hechos con
// JavaScript al «Añadir a pantalla de inicio». En tirador360.es el .htaccess sirve index-pro.html con ?ed=pro.
for (const [ed, nombre] of [['pro', 'T360 Pro'], ['basica', 'T360 Básica']]) {
  fs.writeFileSync(path.join(dist, `index-${ed}.html`), html
    .replace(`href="${base}/manifest.json"`, `href="${base}/manifest-${ed}.json"`)
    .replace(`rel="apple-touch-icon" href="${base}/icono-180.png"`, `rel="apple-touch-icon" href="${base}/icono-${ed}-180.png"`)
    .replace('<meta name="apple-mobile-web-app-title" content="Tirador 360">', `<meta name="apple-mobile-web-app-title" content="${nombre}">`));
}
if (base === '/app') fs.copyFileSync(path.join(__dirname, 'htaccess-app'), path.join(dist, '.htaccess'));
// GitHub Pages: cualquier ruta (por ejemplo al recargar en /cartera) abre la app.
fs.writeFileSync(path.join(dist, '404.html'), html);
fs.writeFileSync(path.join(dist, '.nojekyll'), '');
console.log('dist/ lista como app web en', base || '/');
