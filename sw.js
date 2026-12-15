// App shell only. Audio and covers are cached by the page itself (Cache Storage);
// Google API requests are never touched here.
// Network-first: when online you always get the latest code; the saved copy is only for offline launches.
const SHELL = 'shell-v27';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'config.js', 'manifest.webmanifest',
  'icon-180.png?v=3', 'icon-192.png?v=3', 'icon-512.png?v=3'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => k.startsWith('shell-') && k !== SHELL).map(k => caches.delete(k))
  )).then(() => self.clients.claim()));
});

/* streaming: <audio> asks for ./__stream/<id>; this worker adds the sign-in and fetches
   just the requested byte range from Drive, so songs play while they load. */
let TOKEN = null;
self.addEventListener('message', e => {
  if (e.data?.type !== 'token') return;
  TOKEN = e.data;
  e.waitUntil(caches.open('musleta-auth').then(c => c.put('./__token', new Response(JSON.stringify(e.data)))));
});
async function token() {
  if (TOKEN && TOKEN.exp > Date.now()) return TOKEN.token;
  try { const r = await (await caches.open('musleta-auth')).match('./__token'); if (r) { TOKEN = await r.json(); if (TOKEN.exp > Date.now()) return TOKEN.token; } } catch {}
  return null;
}
async function stream(req, url) {
  const id = decodeURIComponent(url.pathname.split('/__stream/')[1] || '');
  const size = +url.searchParams.get('s') || 0, mime = url.searchParams.get('m') || 'audio/mpeg';
  const tok = await token(); if (!tok) return new Response('', { status: 401 });
  const range = req.headers.get('range'), h = { Authorization: 'Bearer ' + tok };
  if (range) h.Range = range;
  const res = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media', { headers: h });
  if (!res.ok) return new Response('', { status: res.status });
  const out = new Headers({ 'Content-Type': mime, 'Accept-Ranges': 'bytes' });
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (res.status === 206 && m && size) { // rebuild the range headers ourselves (Google's aren't always readable cross-origin)
    let start, end;
    if (m[1] === '') { start = Math.max(0, size - (+m[2])); end = size - 1; }
    else { start = +m[1]; end = m[2] === '' ? size - 1 : Math.min(+m[2], size - 1); }
    out.set('Content-Range', `bytes ${start}-${end}/${size}`); out.set('Content-Length', String(end - start + 1));
  } else if (size && res.status === 200) out.set('Content-Length', String(size));
  return new Response(res.body, { status: res.status, headers: out });
}

/* cached songs: serve straight from Cache Storage, in the byte ranges the player asks for */
async function local(req, url) {
  const r = await (await caches.open(url.searchParams.get('c'))).match(url.searchParams.get('k'));
  if (!r) return new Response('', { status: 404 });
  const blob = await r.blob(), size = blob.size, mime = url.searchParams.get('m') || 'audio/mpeg';
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  if (!m) return new Response(blob, { status: 200, headers: { 'Content-Type': mime, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } });
  let start, end;
  if (m[1] === '') { start = Math.max(0, size - (+m[2])); end = size - 1; }
  else { start = +m[1]; end = m[2] === '' ? size - 1 : Math.min(+m[2], size - 1); }
  if (start >= size) return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(blob.slice(start, end + 1), { status: 206, headers: { 'Content-Type': mime, 'Accept-Ranges': 'bytes',
    'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) } });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.includes('/__local/')) { e.respondWith(local(req, url)); return; }
  if (url.origin === location.origin && url.pathname.includes('/__stream/')) { e.respondWith(stream(req, url)); return; }
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/__')) return;
  e.respondWith((async () => {
    const cache = await caches.open(SHELL);
    try {
      const res = await fetch(req, { cache: 'no-cache' }); // revalidate past GitHub's 10-min browser cache
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      return (await cache.match(req, { ignoreSearch: true })) || Response.error();
    }
  })());
});
