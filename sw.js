// MGI PRO — Service Worker
// Cache para funcionamento offline + atualização automática

// IMPORTANTE: ao publicar nova versão do app, incremente este número.
// Isso força todos os dispositivos a baixarem a versão nova (limpa cache antigo).
const CACHE_NAME = 'mgi-pro-v120';

const ASSETS = [
  './manifest.json',
  './manual.html',
  './icons/icon-192x192.png',
  './icons/icon-512x512.png',
  './sigi/ajuda.mp3',
  './sigi/aperto.webp',
  './sigi/apresentando.webp',
  './sigi/bom-dia.mp3',
  './sigi/assinatura.mp3',
  './sigi/aviso.png',
  './sigi/boa-noite.mp3',
  './sigi/boa-tarde.mp3',
  './sigi/boas-vindas-1.mp3',
  './sigi/boas-vindas-2.mp3',
  './sigi/boas-vindas-3.mp3',
  './sigi/boas-vindas-4.mp3',
  './sigi/celular.webp',
  './sigi/certificado.mp3',
  './sigi/certificado.webp',
  './sigi/comemorando.webp',
  './sigi/conforme.mp3',
  './sigi/dds.mp3',
  './sigi/joinha.webp',
  './sigi/lupa.webp',
  './sigi/nc.mp3',
  './sigi/obrigado.mp3',
  './sigi/offline.mp3',
  './sigi/ola.webp',
  './sigi/pastas.webp',
  './sigi/pensativo.webp',
  './sigi/pergunte.mp3',
  './sigi/prancheta.webp',
  './sigi/prazo.mp3',
  './sigi/rascunho.mp3',
  './sigi/relogio.webp',
  './sigi/tonto.webp',
  './sigi/usando-celular.webp',
  './sigi/vazio.mp3',
];

// Instalação: pré-cacheia só assets estáticos (NÃO o HTML)
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

// Ativação: limpa TODOS os caches antigos
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  try { const u = new URL(event.request.url); if (/\/(admin|login|demo)\.html$/.test(u.pathname) || /\/version\.json$/.test(u.pathname)) return; } catch(e) {}

  const req = event.request;

  // v117: vídeos (aulas) vão direto pela rede, com suporte a avanço/retrocesso; não entram no cache
  if (/\.mp4(\?|$)/.test(req.url) || req.headers.has('range')) return;

  // Nunca intercepta chamadas externas (API, Firebase, Google)
  if (req.url.includes('api.anthropic.com') ||
      req.url.includes('googleapis.com') ||
      req.url.includes('gstatic.com') ||
      req.url.includes('firebaseio.com') ||
      req.url.includes('cloudfunctions.net') ||
      req.url.includes('open-meteo.com')) {
    return;
  }

  // HTML/navegação: SEMPRE network first (nunca serve HTML velho havendo rede)
  if (req.mode === 'navigate' ||
      req.destination === 'document' ||
      req.url.endsWith('.html') ||
      req.url.endsWith('/')) {
    // sempre confere com o servidor (ignora o cache do navegador de até 10 min)
    const fresca = req.method === 'GET' ? new Request(req.url, {cache:'no-cache', credentials:'same-origin'}) : req;
    event.respondWith(
      fetch(fresca).then(res => {
        // guarda a última versão para abrir sem internet (manual e app)
        if (res.ok && req.method === 'GET' && new URL(req.url).origin === location.origin) {
          const copy = res.clone(); caches.open(CACHE_NAME).then(c => c.put(req, copy));
        }
        return res;
      }).catch(() => caches.match(req, {ignoreSearch:true}).then(c => c || caches.match('./app.html')))
    );
    return;
  }

  // Demais recursos: cache first
  event.respondWith(
    caches.match(req).then(cached => cached || fetch(req).then(res => {
      const copy = res.clone();
      caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
      return res;
    }))
  );
});

// ─── Notificações (v81): aviso que chega com o app fechado ───
self.addEventListener('push', event => {
  let d = {};
  try { const j = event.data ? event.data.json() : {}; d = Object.assign({}, j.notification || {}, j.data || {}); } catch (e) { try { d = { body: event.data.text() }; } catch (x) {} }
  const titulo = d.title || d.titulo || 'MGI PRO';
  const opt = {
    body: d.body || d.corpo || '',
    icon: './sigi/aviso.png',
    badge: './icons/icon-192x192.png',
    tag: d.tag || d.chave || undefined,
    data: { url: d.url || 'app.html', wa: d.wa || '' },
    actions: d.wa ? [{ action: 'abrir', title: 'Abrir' }, { action: 'wa', title: '📲 WhatsApp' }] : []
  };
  event.waitUntil(self.registration.showNotification(titulo, opt));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const d = event.notification.data || {};
  let url = new URL(d.url || 'app.html', self.registration.scope).href;
  if (event.action === 'wa' && d.wa) url = 'https://wa.me/?text=' + encodeURIComponent(d.wa);
  event.waitUntil((async () => {
    if (event.action !== 'wa') {
      const abertos = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of abertos) { if (c.url.includes('app.html') && 'focus' in c) { try { await c.focus(); return; } catch (e) {} } }
    }
    if (self.clients.openWindow) await self.clients.openWindow(url);
  })());
});
