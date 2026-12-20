// App shell for offline use. Network first (updates arrive at once), the
// cached copy when offline. Other origins (Steam covers, fonts) are untouched.
// Bump CACHE after changing any file of the site.
const CACHE = 'ogav-shell-v82';
const SHELL = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'icon.svg', 'privacy.html',
  'js/app.js', 'js/i18n.js', 'js/schema.js', 'js/logic.js', 'js/filters.js', 'js/store.js', 'js/ui.js', 'js/views.js', 'js/panel.js',
  'js/config.js', 'js/steam.js', 'js/steamsync.js', 'js/lists.js', 'js/pages.js', 'js/profiles.js', 'js/cloud.js', 'js/gdrive.js', 'js/stats.js', 'js/playlog.js', 'js/select.js', 'js/ru.js',
  'js/recs.js', 'js/deals.js', 'js/dealsync.js', 'js/dealsview.js', 'js/auth.js', 'js/epic.js', 'js/genres.js', 'js/taste.js', 'js/viewurl.js', 'js/fpanel.js', 'js/picker.js', 'js/ignoredview.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // the proxy is another origin: never cached here
  e.respondWith(
    // no-cache: always ask GitHub Pages whether the file changed (cheap, by
    // ETag); otherwise the browser's HTTP cache serves old code up to 10 min.
    fetch(e.request.url, { cache: 'no-cache' }).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
