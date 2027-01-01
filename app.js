/* musleta — personal Drive-backed music player
   Architecture: static PWA. Google sign-in (OAuth redirect, drive.readonly) → list one Drive folder →
   each subfolder is a project → tracks are downloaded whole with fetch(), kept in Cache Storage,
   and played from a local blob. Everything after the first play of a track is local and instant. */
(() => {
'use strict';

const BUILD = 'build 26 · jan 1';
const CFG = Object.assign({ CLIENT_ID: '', ROOT_FOLDER: 'musleta', APP_NAME: 'musleta', API_KEY: '' }, window.CONFIG || {});
const DEMO = !CFG.CLIENT_ID || new URLSearchParams(location.search).has('demo');
const SCOPE = 'https://www.googleapis.com/auth/drive';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const MARKS_FILE = 'musleta-marks.json'; // stars, colors, custom orders, sorts — kept in Drive so they survive reinstalls
const API = 'https://www.googleapis.com/drive/v3';
const TRACK_CACHE = 'tracks-v1', TEMP_CACHE = 'temp-v1', COVER_CACHE = 'covers-v1';
const KEY_BASE = new URL('./__cache/', location.href).href;

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const store = {
  get(k, d) { try { const v = localStorage.getItem('b:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('b:' + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem('b:' + k); } catch {} }
};
const fmt = s => { if (!isFinite(s) || s < 0) s = 0; s = Math.floor(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
class AuthError extends Error { constructor() { super('auth'); this.name = 'AuthError'; } }
class NoRootError extends Error { constructor() { super('noroot'); this.name = 'NoRootError'; } }
class ScopeError extends Error { constructor() { super('scope'); this.name = 'ScopeError'; } }

let toastT;
function toast(msg, ms = 2600) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), ms);
}

/* ---------- icons ---------- */
const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l12.5-7.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M7.5 4.5v15M16.5 4.5v15"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M5 5.5v13l10-6.5zM19 5.5v13"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="M19 5.5v13L9 12zM5 5.5v13"/></svg>',
  load: '<svg viewBox="0 0 24 24"><path class="spin" d="M12 3a9 9 0 1 0 9 9"/></svg>',
  playfill: '<svg viewBox="0 0 24 24"><path class="fill" d="M7 4.5v15l12.5-7.5z"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle class="fill" cx="5.5" cy="12" r="1.3"/><circle class="fill" cx="12" cy="12" r="1.3"/><circle class="fill" cx="18.5" cy="12" r="1.3"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 4.5 7.5 12l7.5 7.5"/></svg>',
  upload: '<svg viewBox="0 0 24 24"><path d="M12 15.5V4M7.5 8.5 12 4l4.5 4.5M5 14v5.5h14V14"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 4v11.5M7.5 11 12 15.5l4.5-4.5M5 14v5.5h14V14"/></svg>',
  saved: '<svg viewBox="0 0 24 24"><path d="M5 14v5.5h14V14M8 9.5l3 3 5.5-6"/></svg>',
  queue: '<svg viewBox="0 0 24 24"><path d="M4 6.5h16M4 12h16M4 17.5h9M16.5 15v5l4-2.5z"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24"><path d="M3.5 7h3.2c4.6 0 6 10 10.6 10h3.2M3.5 17h3.2c1.7 0 2.9-1.4 3.9-3.2M13.4 10.2c1-1.8 2.2-3.2 3.9-3.2h3.2M18 4.5 20.5 7 18 9.5M18 14.5l2.5 2.5-2.5 2.5"/></svg>',
  repeat: '<svg viewBox="0 0 24 24"><path d="M4.5 11V9.5a3 3 0 0 1 3-3h12M17 4l2.5 2.5L17 9M19.5 13v1.5a3 3 0 0 1-3 3h-12M7 20l-2.5-2.5L7 15"/></svg>',
  repeat1: '<svg viewBox="0 0 24 24"><path d="M4.5 11V9.5a3 3 0 0 1 3-3h12M17 4l2.5 2.5L17 9M19.5 13v1.5a3 3 0 0 1-3 3h-12M7 20l-2.5-2.5L7 15M11 10.5l1.5-1v5.5"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.6L12 16.7l-5.1 2.7 1-5.6-4.1-4 5.7-.8z"/></svg>',
  starfill: '<svg viewBox="0 0 24 24"><path class="fill" d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.6L12 16.7l-5.1 2.7 1-5.6-4.1-4 5.7-.8z"/></svg>',
  sort: '<svg viewBox="0 0 24 24"><path d="M5 7h14M7.5 12h9M10 17h4"/></svg>'
};
const paintIcons = (root = document) => $$('[data-icon]', root).forEach(el => { if (!el.dataset.painted) { el.innerHTML = ICON[el.dataset.icon] + (el.tagName === 'I' ? '' : ''); el.dataset.painted = 1; } });

/* ---------- auth (OAuth 2.0 redirect flow, token lives ~1h) ---------- */
const Auth = {
  // a token only counts if it carries the current permission (old read-only tokens need one re-sign-in)
  token() { const t = store.get('auth', null); return t && t.exp > Date.now() + 60e3 && (t.scope || '').split(' ').includes(SCOPE) ? t.access : null; },
  redirectUri() { return CFG.REDIRECT_URI || (location.origin + location.pathname); },
  begin(silent) {
    const state = Array.from(crypto.getRandomValues(new Uint32Array(3))).join('');
    store.set('oauth_state', state);
    const p = new URLSearchParams({
      client_id: CFG.CLIENT_ID, redirect_uri: this.redirectUri(), response_type: 'token',
      scope: SCOPE, include_granted_scopes: 'true', state
    });
    if (silent) { p.set('prompt', 'none'); const hint = store.get('email', ''); if (hint) p.set('login_hint', hint); }
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p);
  },
  consumeRedirect() {
    const h = location.hash;
    if (!h.includes('access_token=') && !h.includes('error=')) return null;
    const q = new URLSearchParams(h.slice(1));
    history.replaceState(null, '', location.pathname + location.search);
    const expected = store.get('oauth_state', null); store.del('oauth_state');
    if (!expected || q.get('state') !== expected) return { error: 'state_mismatch' };
    if (q.get('error')) return { error: q.get('error') };
    store.set('auth', { access: q.get('access_token'), scope: q.get('scope') || '', exp: Date.now() + (+q.get('expires_in') || 3600) * 1000 });
    store.set('signed_in', true);
    return { ok: true };
  },
  signOut() { store.del('auth'); store.del('signed_in'); store.del('email'); }
};

/* ---------- drive ---------- */
async function gapi(path, params = {}, raw = false) {
  const tok = Auth.token(); if (!tok) throw new AuthError();
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(API + path + (qs ? '?' + qs : ''), { headers: { Authorization: 'Bearer ' + tok } });
  if (res.status === 401) { store.del('auth'); throw new AuthError(); }
  if (!res.ok) throw new Error('Drive error ' + res.status);
  return raw ? res : res.json();
}
async function gsend(method, path, params = {}, body) {
  const tok = Auth.token(); if (!tok) throw new AuthError();
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(API + path + (qs ? '?' + qs : ''), { method,
    headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json; charset=UTF-8' }, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 401) { store.del('auth'); throw new AuthError(); }
  if (res.status === 403) { const j = await res.json().catch(() => ({})); if (JSON.stringify(j).includes('insufficient')) throw new ScopeError(); throw new Error('Drive said no (403)'); }
  if (!res.ok) throw new Error('Drive error ' + res.status);
  return res.status === 204 ? {} : res.json();
}
const TRACK_FIELDS = 'id,name,mimeType,size,createdTime,modifiedTime,md5Checksum';
const Drive = {
  rename: (id, name) => gsend('PATCH', '/files/' + id, { fields: 'id,name' }, { name }),
  move: (id, from, to) => gsend('PATCH', '/files/' + id, { addParents: to, removeParents: from, fields: 'id,parents' }, {}),
  trash: id => gsend('PATCH', '/files/' + id, { fields: 'id' }, { trashed: true }),
  mkdir: name => gsend('POST', '/files', { fields: 'id,name,modifiedTime' }, { name, mimeType: FOLDER_MIME, parents: [lib.rootId] }),
  // keeps the file's own date as Drive's "modified" date, so "file date" sorting stays true
  async upload(file, parentId, name, onProgress) {
    const tok = Auth.token(); if (!tok) throw new AuthError();
    const meta = { name, parents: [parentId] };
    if (file.lastModified) meta.modifiedTime = new Date(file.lastModified).toISOString();
    const type = file.type || 'application/octet-stream';
    const up = 'https://www.googleapis.com/upload/drive/v3/files?fields=' + TRACK_FIELDS + '&uploadType=';
    const init = await fetch(up + 'resumable', { method: 'POST', body: JSON.stringify(meta), headers: { Authorization: 'Bearer ' + tok,
      'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': type } });
    if (init.status === 401) { store.del('auth'); throw new AuthError(); }
    if (init.status === 403) throw new ScopeError();
    const loc = init.ok && init.headers.get('Location');
    const send = (url, body, headers) => new Promise((res, rej) => {
      const x = new XMLHttpRequest(); x.open(url === loc ? 'PUT' : 'POST', url);
      Object.entries(headers).forEach(([k, v]) => x.setRequestHeader(k, v));
      x.upload.onprogress = e => e.lengthComputable && onProgress?.(e.loaded / e.total);
      x.onload = () => x.status < 300 ? res(JSON.parse(x.responseText || '{}')) : rej(new Error('upload failed (' + x.status + ')'));
      x.onerror = () => rej(new Error('upload failed (network)')); x.send(body);
    });
    if (loc) return send(loc, file, { 'Content-Type': type });
    // fallback if the browser can't read the resumable upload address: single multipart request
    const b = 'musleta' + Math.random().toString(36).slice(2);
    const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${type}\r\n\r\n`, file, `\r\n--${b}--`]);
    return send(up + 'multipart', body, { Authorization: 'Bearer ' + tok, 'Content-Type': 'multipart/related; boundary=' + b });
  }
};
// song and cover bytes: use the sign-in if it's fresh, otherwise the API key (works on the link-shared folder, never expires)
async function mediaFetch(id) {
  if (Auth.token()) { try { return await gapi('/files/' + id, { alt: 'media' }, true); } catch (e) { if (!(e instanceof AuthError) || !CFG.API_KEY) throw e; } }
  if (!CFG.API_KEY) throw new AuthError();
  const res = await fetch(`${API}/files/${encodeURIComponent(id)}?alt=media&key=${encodeURIComponent(CFG.API_KEY)}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Drive error ' + res.status);
  return res;
}
async function listAll(q, fields) {
  const out = []; let pageToken;
  do {
    const p = { q, fields: 'nextPageToken,files(' + fields + ')', pageSize: 1000 };
    if (pageToken) p.pageToken = pageToken;
    const r = await gapi('/files', p); out.push(...r.files); pageToken = r.nextPageToken;
  } while (pageToken);
  return out;
}
const qEsc = s => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const AUDIO_EXT = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/mp4', mp4: 'audio/mp4', wav: 'audio/wav',
  aif: 'audio/aiff', aiff: 'audio/aiff', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg', alac: 'audio/mp4' };
const ext = n => (n.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
const isAudio = f => !!AUDIO_EXT[ext(f.name)] || (f.mimeType || '').startsWith('audio/');
const isImage = f => (f.mimeType || '').startsWith('image/');
const isFolder = f => f.mimeType === 'application/vnd.google-apps.folder';
const cleanTitle = n => n.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/^\d{1,3}\s*[-._)]\s*|^\d{1,3}\s+(?=\D)/, '').trim() || n;

function buildProject(folder, files) {
  const tracks = files.filter(f => !isFolder(f) && isAudio(f))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
    .map(f => ({ id: f.id, name: f.name, title: cleanTitle(f.name), mime: AUDIO_EXT[ext(f.name)] || f.mimeType || 'audio/mpeg',
      size: +f.size || 0, ver: f.md5Checksum || f.modifiedTime || '0', pid: folder.id,
      created: Date.parse(f.createdTime) || 0, modified: Date.parse(f.modifiedTime) || 0 }));
  const imgs = files.filter(isImage);
  const cov = imgs.find(f => /^(cover|folder|front|artwork|art)\b/i.test(f.name)) || imgs[0];
  const times = files.map(f => Date.parse(f.modifiedTime) || 0);
  return { id: folder.id, name: folder.name, tracks,
    cover: cov ? { id: cov.id, ver: cov.md5Checksum || cov.modifiedTime || '0' } : null,
    modified: Math.max(Date.parse(folder.modifiedTime) || 0, ...times, 0),
    added: Math.max(0, ...tracks.map(t => t.created)), first: Math.min(Infinity, ...tracks.map(t => t.created || Infinity)) };
}

async function scanDrive() {
  const root = (store.get('root', '') || CFG.ROOT_FOLDER).trim();
  const FOLDER = `mimeType='application/vnd.google-apps.folder' and trashed=false`;
  let roots = await listAll(`name='${qEsc(root)}' and ${FOLDER}`, 'id,name');
  if (!roots.length) { // same name, different capitalization
    roots = (await listAll(`name contains '${qEsc(root)}' and ${FOLDER}`, 'id,name'))
      .filter(f => f.name.trim().toLowerCase() === root.toLowerCase());
  }
  if (!roots.length) throw new NoRootError();
  const rootId = roots[0].id;
  const F = 'id,name,mimeType,size,createdTime,modifiedTime,md5Checksum';
  const top = await listAll(`'${rootId}' in parents and trashed=false`, F);
  const folders = top.filter(isFolder);
  const projects = [];
  // list subfolders, 6 at a time
  for (let i = 0; i < folders.length; i += 6) {
    const batch = folders.slice(i, i + 6);
    const kids = await Promise.all(batch.map(f => listAll(`'${f.id}' in parents and trashed=false`, F)));
    batch.forEach((f, j) => { const p = buildProject(f, kids[j]); if (p.tracks.length) projects.push(p); });
  }
  const loose = buildProject({ id: rootId, name: 'loose' }, top);
  loose.loose = true;
  if (loose.tracks.length) projects.push(loose);
  if (!store.get('email', '')) gapi('/about', { fields: 'user(emailAddress)' }).then(r => store.set('email', r.user.emailAddress)).catch(() => {});
  const marks = top.find(f => f.name === MARKS_FILE && !isFolder(f));
  return { root, rootId, projects, marksId: marks?.id || null, scanned: Date.now() };
}

/* ---------- demo source (generated audio, no network) ---------- */
const Demo = {
  lib() {
    const mk = (id, name, n, hue, cover = true) => ({ id, name, modified: Date.now() - id.length * 1e7,
      cover: cover ? { id: 'c' + id, ver: '1', hue } : null,
      tracks: Array.from({ length: n }, (_, i) => ({ id: id + i, name: '', title: DEMO_TITLES[(id.charCodeAt(0) + i * 3) % DEMO_TITLES.length],
        mime: 'audio/wav', size: 0, ver: '1', pid: id, seed: id.charCodeAt(0) * 7 + i,
        created: Date.now() - (id.charCodeAt(0) * 9 + i * 37) % 300 * 864e5, modified: Date.now() - (id.charCodeAt(0) * 5 + i * 53) % 400 * 864e5 })) });
    return { root: 'demo', scanned: Date.now(), projects: [
      mk('a', 'nuestra final invierno (wip)', 7, 350), mk('b', 'tapes 03', 5, 210), mk('c', 'voice memos', 4, 0, false),
      mk('d', 'bounce 11.12', 3, 40), mk('e', 'refs', 6, 120), Object.assign(mk('f', 'loose', 3, 0, false), { loose: true }) ] };
  },
  tone(seed, secs = 22) {
    const sr = 22050, n = sr * secs, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, n * 2, true);
    const scale = [0, 3, 5, 7, 10, 12, 15], base = 196 * Math.pow(2, (seed % 5) / 12), step = sr * (0.18 + (seed % 3) * 0.06);
    for (let i = 0; i < n; i++) {
      const k = Math.floor(i / step), ph = (i % step) / step;
      const f = base * Math.pow(2, scale[(k * (seed % 4 + 2)) % scale.length] / 12);
      const env = Math.exp(-ph * 4) * (0.6 + 0.4 * Math.sin(i / sr * 0.7));
      const pad = 0.12 * Math.sin(2 * Math.PI * base / 2 * i / sr) * (0.5 + 0.5 * Math.sin(i / sr * 0.4));
      const s = 0.32 * env * Math.sin(2 * Math.PI * f * i / sr) + pad;
      v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true);
    }
    return new Blob([buf], { type: 'audio/wav' });
  },
  async cover(c) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 600; const x = cv.getContext('2d');
    const g = x.createLinearGradient(0, 0, 600, 600);
    g.addColorStop(0, `hsl(${c.hue},70%,${c.hue === 350 ? 46 : 22}%)`); g.addColorStop(1, `hsl(${(c.hue + 40) % 360},30%,6%)`);
    x.fillStyle = g; x.fillRect(0, 0, 600, 600);
        return new Promise(r => cv.toBlob(r, 'image/jpeg', .9));
  }
};
const DEMO_TITLES = ['ghost in the rinse', 'pale starter', 'tuesday reprise', 'cold open', 'lucid (bounce 2)', 'rooftop demo',
  'parked 4', 'slow ferris', 'night bus idea', 'glass hymn', 'pocket loop', 'afterimage', 'velvet static', 'hold me (rough)'];

/* ---------- caches ---------- */
const Files = {
  progress: new Map(), inflight: new Map(), listeners: new Set(),
  key(t) { return KEY_BASE + 't/' + t.id + '/' + encodeURIComponent(t.ver); },
  emit(id) { this.listeners.forEach(fn => fn(id)); },
  _keys: null,
  keySet() { // downloaded songs, read once and reused until something changes
    if (DEMO) return Promise.resolve(new Set([...(Demo._mem?.keys() || [])].map(id => this.key({ id, ver: '1' }))));
    return this._keys || (this._keys = caches.open(TRACK_CACHE).then(c => c.keys()).then(ks => new Set(ks.map(r => r.url))).catch(() => new Set()));
  },
  async cached(t) { if (DEMO) return Demo._mem?.has(t.id) || false; try { return !!(await (await caches.open(TRACK_CACHE)).match(this.key(t))); } catch { return false; } },
  // keep=true saves it on the phone (a download you chose); keep=false is a one-off fetch held only in memory
  get(t, keep = false) {
    if (this.inflight.has(t.id)) { const p = this.inflight.get(t.id); return keep ? p.then(b => this.put(t, b).then(() => b)) : p; }
    const p = this._get(t, keep).finally(() => { this.inflight.delete(t.id); this.progress.delete(t.id); this.emit(t.id); });
    this.inflight.set(t.id, p); return p;
  },
  async put(t, blob) { this._keys = null; if (DEMO) return; try { await (await caches.open(TRACK_CACHE)).put(this.key(t), new Response(blob, { headers: { 'Content-Type': t.mime } })); } catch (e) { console.warn('cache put', e); } },
  // which cache holds this song: downloads, the automatic cache, or neither
  async where(t) {
    if (DEMO) return null;
    try {
      if (await (await caches.open(TRACK_CACHE)).match(this.key(t))) return TRACK_CACHE;
      if (await (await caches.open(TEMP_CACHE)).match(this.key(t))) return TEMP_CACHE;
    } catch {}
    return null;
  },
  async blobFrom(name, t) { try { const r = await (await caches.open(name)).match(this.key(t)); return r ? r.blob() : null; } catch { return null; } },
  async cachedBlob(t) { if (DEMO) return Demo._mem?.get(t.id) || null; try { const r = await (await caches.open(TRACK_CACHE)).match(this.key(t)); return r ? r.blob() : null; } catch { return null; } },
  async drop(t) { this._keys = null; if (DEMO) { Demo._mem?.delete(t.id); return; } try { await (await caches.open(TRACK_CACHE)).delete(this.key(t)); } catch {} },
  async _get(t, keep) {
    if (DEMO) {
      Demo._mem = Demo._mem || new Map();
      if (Demo._mem.has(t.id)) return Demo._mem.get(t.id);
      for (let i = 1; i <= 5; i++) { this.progress.set(t.id, i / 5); this.emit(t.id); await sleep(70); }
      const b = Demo.tone(t.seed); if (keep) Demo._mem.set(t.id, b); return b;
    }
    const hit = (await (await caches.open(TRACK_CACHE)).match(this.key(t))) || (await (await caches.open(TEMP_CACHE)).match(this.key(t)));
    if (hit) return hit.blob();
    const res = await mediaFetch(t.id);
    const total = t.size || +res.headers.get('Content-Length') || 0;
    let blob;
    if (res.body && total) {
      const reader = res.body.getReader(), chunks = []; let got = 0, last = 0;
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        chunks.push(value); got += value.length;
        const now = performance.now(); if (now - last > 80) { last = now; this.progress.set(t.id, got / total); this.emit(t.id); }
      }
      blob = new Blob(chunks, { type: t.mime });
    } else blob = new Blob([await res.arrayBuffer()], { type: t.mime });
    if (keep) await this.put(t, blob);
    return blob;
  },
  async prune(lib) {
    if (DEMO) return;
    // only songs you chose to download (or saved projects) stay on the phone
    const keep = new Set(lib.projects.flatMap(p => p.tracks.filter(t => Downloads.kept(t)).map(t => this.key(t))));
    try { const c = await caches.open(TRACK_CACHE); for (const r of await c.keys()) if (!keep.has(r.url)) c.delete(r); } catch {}
  },
  async clear() { this._keys = null; store.set('dl', []); await caches.delete(TRACK_CACHE); await caches.delete(COVER_CACHE); Covers.urls.clear(); Demo._mem?.clear(); }
};

const Covers = {
  urls: new Map(), inflight: new Map(),
  key(c) { return KEY_BASE + 'c/' + c.id + '/' + encodeURIComponent(c.ver); },
  url(c) {
    if (!c) return Promise.resolve(null);
    if (this.urls.has(c.id)) return Promise.resolve(this.urls.get(c.id));
    if (this.inflight.has(c.id)) return this.inflight.get(c.id);
    const p = this._load(c).then(b => { const u = b ? URL.createObjectURL(b) : null; this.urls.set(c.id, u); return u; })
      .catch(() => null).finally(() => this.inflight.delete(c.id));
    this.inflight.set(c.id, p); return p;
  },
  async _load(c) {
    if (DEMO) return Demo.cover(c);
    const cache = await caches.open(COVER_CACHE);
    const hit = await cache.match(this.key(c)); if (hit) return hit.blob();
    const res = await mediaFetch(c.id);
    let blob = await res.blob();
    try { // shrink big artwork once so the grid stays light
      const bmp = await createImageBitmap(blob); const s = Math.min(1, 700 / Math.max(bmp.width, bmp.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
      cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .88)) || blob;
    } catch {}
    try { await cache.put(this.key(c), new Response(blob)); } catch {}
    return blob;
  }
};

/* ---------- waveform peaks ---------- */
const Wave = {
  BARS: 120,
  get(t) { return store.get('w:' + t.id + ':' + t.ver, null); },
  async compute(t, blob) {
    if (this.get(t) || blob.size > 80e6) return;
    try {
      const ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100);
      const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
      const data = buf.getChannelData(0), per = Math.floor(data.length / this.BARS), peaks = [];
      for (let b = 0; b < this.BARS; b++) {
        let m = 0; const s = b * per;
        for (let i = 0; i < per; i += 16) { const v = Math.abs(data[s + i]); if (v > m) m = v; }
        peaks.push(m);
      }
      const max = Math.max(...peaks, .01);
      store.set('w:' + t.id + ':' + t.ver, peaks.map(p => Math.round(p / max * 100)));
      if (!durOf(t)) setDur(t, buf.duration);
      if (Player.current() === t) drawWave();
    } catch (e) { console.warn('wave', e); }
  }
};
const durs = store.get('durs', {});
const durOf = t => durs[t.id];
function setDur(t, d) { if (!isFinite(d) || !d) return; durs[t.id] = d; store.set('durs', durs);
  const el = $(`.track[data-id="${CSS.escape(t.id)}"] .d`); if (el) el.textContent = fmt(d);
  if (openPid && t.pid === openPid) projSub(); }
function projSub() {
  const p = lib?.projects.find(x => x.id === openPid); if (!p) return;
  const total = p.tracks.reduce((s, t) => s + (durOf(t) || 0), 0);
  $('#proj-sub').textContent = p.tracks.length + (p.tracks.length === 1 ? ' song' : ' songs') + (total >= 60 ? ' · ' + Math.round(total / 60) + ' min' : '');
}

/* ---------- song lengths from file headers (a few KB per song, no playing) ---------- */
// read(start, end) → Promise<Uint8Array> of bytes [start, end] inclusive. Returns seconds or null.
async function readDuration(read, size, ext) {
  const u32be = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
  const u32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 16777216;
  const str = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
  const head = await read(0, Math.min(size, 16384) - 1);
  const tag = str(head, 0, 4);

  if (tag === 'RIFF' && str(head, 8, 4) === 'WAVE') { // WAV
    let o = 12, byteRate = 0;
    while (o + 8 <= head.length) {
      const id = str(head, o, 4), len = u32le(head, o + 4);
      if (id === 'fmt ') byteRate = u32le(head, o + 16);
      if (id === 'data' && byteRate) return Math.min(len, size - o - 8) / byteRate;
      o += 8 + len + (len & 1);
    }
    return null;
  }
  if (tag === 'FORM' && (str(head, 8, 4) === 'AIFF' || str(head, 8, 4) === 'AIFC')) { // AIFF
    let o = 12;
    while (o + 8 <= head.length) {
      const id = str(head, o, 4), len = u32be(head, o + 4);
      if (id === 'COMM') {
        const frames = u32be(head, o + 10), e = ((head[o + 16] & 0x7f) << 8) | head[o + 17];
        const mant = u32be(head, o + 18) * 4294967296 + u32be(head, o + 22);
        const rate = mant * Math.pow(2, e - 16383 - 63);
        return rate ? frames / rate : null;
      }
      o += 8 + len + (len & 1);
    }
    return null;
  }
  if (tag === 'fLaC') { // FLAC STREAMINFO
    const o = 8 + 10, rate = (head[o] << 12) | (head[o + 1] << 4) | (head[o + 2] >> 4);
    const total = (head[o + 3] & 0x0f) * 4294967296 + u32be(head, o + 4);
    return rate && total ? total / rate : null;
  }
  if (str(head, 4, 4) === 'ftyp') { // MP4 / M4A: walk top-level boxes to moov → mvhd
    let o = 0;
    for (let guard = 0; guard < 64 && o < size; guard++) {
      const h = o + 16 <= head.length ? head.subarray(o, o + 16) : await read(o, Math.min(size, o + 16) - 1);
      let len = u32be(h, 0); const id = str(h, 4, 4), hdr = len === 1 ? 16 : 8;
      if (len === 1) len = u32be(h, 8) * 4294967296 + u32be(h, 12);
      if (len === 0) len = size - o;
      if (id === 'moov') {
        const m = await read(o + hdr, Math.min(size, o + hdr + 4096) - 1);
        let p = 0;
        while (p + 8 <= m.length) {
          const l = u32be(m, p);
          if (str(m, p + 4, 4) === 'mvhd') {
            const v = m[p + 8];
            if (v === 1) { const ts = u32be(m, p + 28), d = u32be(m, p + 32) * 4294967296 + u32be(m, p + 36); return ts ? d / ts : null; }
            const ts = u32be(m, p + 20), d = u32be(m, p + 24); return ts ? d / ts : null;
          }
          if (l < 8) break; p += l;
        }
        return null;
      }
      if (len < 8) return null;
      o += len;
    }
    return null;
  }
  // MP3: skip ID3v2, find the first frame, use Xing/Info/VBRI frame count, else constant bitrate
  let start = 0, buf = head;
  if (tag.startsWith('ID3')) {
    start = 10 + ((head[6] & 0x7f) << 21 | (head[7] & 0x7f) << 14 | (head[8] & 0x7f) << 7 | (head[9] & 0x7f)) + (head[5] & 0x10 ? 10 : 0);
    buf = start + 4096 <= head.length ? head.subarray(start) : await read(start, Math.min(size, start + 8192) - 1);
  }
  const BR = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
  const SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
  for (let i = 0; i + 4 < buf.length; i++) {
    if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) continue;
    const ver = (buf[i + 1] >> 3) & 3, layer = (buf[i + 1] >> 1) & 3, bri = buf[i + 2] >> 4, sri = (buf[i + 2] >> 2) & 3, mono = (buf[i + 3] >> 6) === 3;
    if (ver === 1 || layer !== 1 || bri === 0 || bri === 15 || sri === 3) continue; // layer III only
    const rate = SR[ver][sri], kbps = BR[ver === 3 ? 1 : 2][bri], spf = ver === 3 ? 1152 : 576;
    const side = ver === 3 ? (mono ? 17 : 32) : (mono ? 9 : 17);
    const x = i + 4 + side, xs = str(buf, x, 4);
    if ((xs === 'Xing' || xs === 'Info') && buf[x + 7] & 1) return u32be(buf, x + 8) * spf / rate;
    if (str(buf, i + 36, 4) === 'VBRI') return u32be(buf, i + 36 + 14) * spf / rate;
    return (size - start - i) * 8 / (kbps * 1000);
  }
  return null;
}

async function rangeRead(t, s, e) {
  const tok = Auth.token(), headers = { Range: `bytes=${s}-${e}` }; let url;
  if (tok) { url = `${API}/files/${encodeURIComponent(t.id)}?alt=media`; headers.Authorization = 'Bearer ' + tok; }
  else if (CFG.API_KEY) url = `${API}/files/${encodeURIComponent(t.id)}?alt=media&key=${encodeURIComponent(CFG.API_KEY)}`;
  else throw new AuthError();
  const ctl = new AbortController(), res = await fetch(url, { headers, signal: ctl.signal });
  if (!res.ok) throw new Error('range ' + res.status);
  if (res.status === 200 && t.size > e - s + 1) { ctl.abort(); throw new Error('no range support'); } // never pull a whole song for this
  return new Uint8Array(await res.arrayBuffer());
}
const Lengths = { // fills in every song's length in the background, 3 at a time, then remembers it
  q: [], running: 0, tried: new Set(),
  want(tracks) {
    if (DEMO) return;
    for (const t of tracks) if (!durOf(t) && t.size && !this.tried.has(t.id)) { this.tried.add(t.id); this.q.push(t); }
    this.pump();
  },
  pump() {
    while (this.running < 3 && this.q.length) {
      const t = this.q.shift(); this.running++;
      readDuration((s, e) => rangeRead(t, s, e), t.size, ext(t.name))
        .then(d => { if (d && isFinite(d) && d > 0 && d < 86400) setDur(t, d); })
        .catch(() => {}).finally(() => { this.running--; this.pump(); });
    }
  }
};

/* ---------- automatic cache: what you play + the next few in the queue, size-capped, oldest cleared first ---------- */
const Temp = {
  idx: store.get('tempIdx', {}), busy: new Set(),
  cap() { return store.get('tempCap', 1e9); },
  save() { store.set('tempIdx', this.idx); },
  touch(t) { const k = Files.key(t); if (this.idx[k]) { this.idx[k].t = Date.now(); this.save(); } },
  async add(t) {
    if (DEMO || !this.cap() || Downloads.kept(t) || this.busy.has(t.id)) return;
    if (await Files.where(t)) { this.touch(t); return; }
    this.busy.add(t.id);
    try {
      const blob = await Files.get(t, false);
      await (await caches.open(TEMP_CACHE)).put(Files.key(t), new Response(blob, { headers: { 'Content-Type': t.mime } }));
      this.idx[Files.key(t)] = { t: Date.now(), s: blob.size }; this.save();
      await this.evict();
      if (!Wave.get(t)) setTimeout(() => Wave.compute(t, blob), 300);
    } catch (e) { /* background caching never nags; it just tries again next time */ }
    finally { this.busy.delete(t.id); }
  },
  async evict() {
    const cap = this.cap(), entries = Object.entries(this.idx); let total = entries.reduce((s, [, v]) => s + (v.s || 0), 0);
    if (total <= cap) return;
    const keep = Player.upcomingKeys(), c = await caches.open(TEMP_CACHE);
    entries.sort((a, b) => a[1].t - b[1].t);
    for (const [k, v] of entries) { if (total <= cap) break; if (keep.has(k)) continue; await c.delete(k); delete this.idx[k]; total -= v.s || 0; }
    this.save();
  },
  async clear() { try { await caches.delete(TEMP_CACHE); } catch {} this.idx = {}; this.save(); },
  async prune(lib) {
    if (DEMO) return;
    const keep = new Set(lib.projects.flatMap(p => p.tracks.map(t => Files.key(t))));
    try { const c = await caches.open(TEMP_CACHE); for (const k of Object.keys(this.idx)) if (!keep.has(k)) { c.delete(k); delete this.idx[k]; } } catch {}
    this.save();
  }
};
// cached songs play straight off the phone's storage through the app's worker, starting instantly
const Local = {
  ready() { return !DEMO && !!navigator.serviceWorker?.controller; },
  url(t, cache) { return new URL(`./__local/${encodeURIComponent(t.id)}?c=${cache}&k=${encodeURIComponent(Files.key(t))}&m=${encodeURIComponent(t.mime)}`, location.href).href; }
};

/* ---------- player ---------- */
const audio = $('#audio');
const Player = {
  queue: [], order: [], pos: -1, shuffle: store.get('shuffle', false), repeat: store.get('repeat', 'off'),
  rate: store.get('rate', 1), pitchFollow: store.get('pitchFollow', false), token: 0, url: null, loading: false,
  current() { return this.queue[this.order[this.pos]] || null; },
  project() { const t = this.current(); return t && lib?.projects.find(p => p.id === t.pid); },
  buildOrder(startIdx) {
    const idx = this.queue.map((_, i) => i);
    if (this.shuffle) {
      for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
      if (startIdx != null) { idx.splice(idx.indexOf(startIdx), 1); idx.unshift(startIdx); }
      this.order = idx; this.pos = 0;
    } else { this.order = idx; this.pos = startIdx ?? 0; }
  },
  playList(tracks, startIdx = 0, shuffle = null) {
    if (shuffle != null) { this.shuffle = shuffle; store.set('shuffle', shuffle); }
    this.queue = tracks.slice(); this.resume = null;
    this.buildOrder(shuffle && startIdx === -1 ? null : Math.max(0, startIdx));
    this.load(true);
  },
  // where a song plays from, decided instantly from what's already in memory (no waiting on storage checks)
  quickSrc(t) {
    if (DEMO || this.noLocal === t.id) return null;
    if (Local.ready()) {
      if (Downloads.kept(t)) return { src: Local.url(t, TRACK_CACHE), streaming: false };
      if (Temp.idx[Files.key(t)]) return { src: Local.url(t, TEMP_CACHE), streaming: false };
    }
    if (Stream.direct()) return { src: Stream.url(t), streaming: true };
    return null;
  },
  async load(autoplay) {
    const t = this.current(); if (!t) return;
    const my = ++this.token; this.loading = true;
    // fast path: switch the source and press play in the same instant the last song ended, so iOS never
    // sees a silent gap in the background (a gap is when it may stop letting the app play)
    const q = autoplay ? this.quickSrc(t) : null;
    if (q) {
      this.streaming = q.streaming; audio.src = q.src; this.applyRate();
      audio.play().catch(() => {});
      UI.nowPlaying(); UI.transport(); this.prefetch(my);
      if (!q.streaming) { Temp.touch(t); if (!Wave.get(t)) Files.where(t).then(w => w && Files.blobFrom(w, t)).then(b => b && Wave.compute(t, b)); }
      return;
    }
    UI.nowPlaying(); UI.transport();
    try {
      const where = await Files.where(t);
      if (my !== this.token) return;
      if (where && Local.ready() && this.noLocal !== t.id) {
        this.streaming = false; audio.src = Local.url(t, where); Temp.touch(t);
        if (!Wave.get(t)) Files.blobFrom(where, t).then(b => b && Wave.compute(t, b));
      } else if (where || !Stream.ready()) {
        // no worker available: load the saved copy (or fetch the file) into memory first
        const blob = (where && await Files.blobFrom(where, t)) || await Files.get(t, false);
        if (my !== this.token) return;
        if (this.url) URL.revokeObjectURL(this.url);
        this.url = URL.createObjectURL(blob); this.streaming = false;
        audio.src = this.url;
        setTimeout(() => Wave.compute(t, blob), 400);
      } else {
        this.streaming = true; Stream.sendToken();
        audio.src = Stream.url(t); // plays while it loads
      }
      this.applyRate(); this.prefetch(my); // start caching what's next right away, not after playback begins
      if (autoplay) await audio.play().catch(e => { if (e.name !== 'AbortError') throw e; });
      this.loading = false;
      UI.transport();
    } catch (e) {
      if (my !== this.token) return;
      this.loading = false; UI.transport();
      if (e instanceof AuthError) { UI.reconnect(); }
      else if (e.name === 'NotAllowedError') { toast('tap play to start'); }
      else { console.error(e); toast('couldn’t load “' + t.title + '”'); }
    }
  },
  // queue edits: flatten the current play order into the queue itself, so edits survive shuffle on/off
  normalize() { this.queue = this.order.map(i => this.queue[i]); this.order = this.queue.map((_, i) => i); },
  edited() { Session.save(); this.prefetch(this.token); Queue.render(); },
  enqueue(t, next) {
    const ts = [].concat(t);
    if (!this.current()) { this.playList(ts, 0, false); return; }
    this.normalize(); this.queue.splice(next ? this.pos + 1 : this.queue.length, 0, ...ts); this.order = this.queue.map((_, i) => i); this.edited();
  },
  moveUp(from, to) { this.normalize(); this.queue.splice(to, 0, this.queue.splice(from, 1)[0]); this.order = this.queue.map((_, i) => i); this.edited(); },
  removeAt(i) { this.normalize(); if (i <= this.pos) return; this.queue.splice(i, 1); this.order = this.queue.map((_, i) => i); this.edited(); },
  clearUpNext() { this.normalize(); this.queue.splice(this.pos + 1); this.order = this.queue.map((_, i) => i); this.edited(); },
  jumpTo(i) { this.normalize(); this.pos = i; this.load(true); Queue.render(); },
  upcomingKeys() { const ks = new Set(); for (let k = 0; k <= 3; k++) { const t = this.queue[this.order[this.pos + k]]; if (t) ks.add(Files.key(t)); } return ks; },
  // after a moment, quietly cache the current song (if it was streamed) and the next 3, one at a time
  async prefetch(my) {
    if (DEMO || !Temp.cap()) return;
    await sleep(2500);
    for (let k = 0; k <= 3; k++) {
      if (my !== this.token) return; // you moved on; the next song starts its own run
      const t = this.queue[this.order[this.pos + k]]; if (t) await Temp.add(t);
    }
  },
  // if streaming fails on this device, fetch the whole file once (not saved) and carry on from the same spot
  async fallback() {
    const t = this.current(); if (!t || !this.streaming) return;
    const wasDirect = audio.src.includes('key=');
    this.streaming = false; const at = audio.currentTime || 0, my = ++this.token;
    if (wasDirect) { toast('direct stream failed — is the folder shared by link?'); } else store.set('noStream', true);
    this.loading = true; UI.transport();
    try {
      const blob = await Files.get(t, false); if (my !== this.token) return;
      if (this.url) URL.revokeObjectURL(this.url); this.url = URL.createObjectURL(blob);
      audio.src = this.url; this.applyRate(); audio.currentTime = at; await audio.play().catch(() => {});
    } catch (e) { if (e instanceof AuthError) UI.reconnect(); else toast('couldn’t load “' + t.title + '”'); }
    this.loading = false; UI.transport();
  },
  toggle() { if (!this.current()) return; if (audio.paused) this.play(); else this.pause(); },
  pause() { this.want = false; clearTimeout(this._wd); audio.pause(); },
  // play, and if iOS has jammed the audio (it can after another app interrupts), reload this song at the same spot once
  play() {
    this.want = true; const t = this.current(), at = audio.currentTime; audio.play().catch(() => {});
    clearTimeout(this._wd);
    this._wd = setTimeout(() => {
      if (!this.want || this.current() !== t || this.loading) return;
      if (audio.paused || (audio.readyState < 2 && audio.currentTime === at)) { this.resume = { id: t.id, at }; this.load(true); }
    }, 4000);
  },
  next(auto = false) {
    if (!this.queue.length) return;
    if (this.pos < this.order.length - 1) this.pos++;
    else if (this.repeat === 'all') { if (this.shuffle) this.buildOrder(null); else this.pos = 0; }
    else { if (auto) { audio.pause(); audio.currentTime = 0; UI.transport(); } return; }
    this.load(true);
  },
  prev() {
    if (!this.queue.length) return;
    if (audio.currentTime > 3 || this.pos === 0) { audio.currentTime = 0; return; }
    this.pos--; this.load(true);
  },
  setShuffle(on) {
    this.shuffle = on; store.set('shuffle', on);
    if (!this.queue.length) return;
    const cur = this.order[this.pos]; this.buildOrder(cur); if (!on) this.pos = cur; this.prefetch();
  },
  cycleRepeat() { this.repeat = { off: 'all', all: 'one', one: 'off' }[this.repeat]; store.set('repeat', this.repeat); },
  applyRate() {
    audio.playbackRate = this.rate; audio.defaultPlaybackRate = this.rate;
    const keep = !this.pitchFollow;
    if ('preservesPitch' in audio) audio.preservesPitch = keep;
    if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = keep;
    if ('mozPreservesPitch' in audio) audio.mozPreservesPitch = keep;
  }
};

audio.addEventListener('ended', () => { if (Player.repeat === 'one') { audio.currentTime = 0; audio.play(); } else Player.next(true); });
audio.addEventListener('play', () => UI.transport());
audio.addEventListener('playing', () => { Player.loading = false; Player.want = true; clearTimeout(Player._wd); UI.transport(); });
audio.addEventListener('waiting', () => { if (Player.streaming) { Player.loading = true; UI.transport(); } });
audio.addEventListener('error', () => {
  if (audio.src.includes('/__local/')) { const t = Player.current(); if (t) { Player.noLocal = t.id; Player.load(true); } return; } // cache entry vanished: stream it instead
  if (Player.streaming && (audio.src.includes('/__stream/') || audio.src.includes('key='))) Player.fallback();
});
audio.addEventListener('pause', () => UI.transport());
audio.addEventListener('loadedmetadata', () => {
  const t = Player.current(); if (t) setDur(t, audio.duration);
  if (t && Player.resume?.id === t.id) { audio.currentTime = Math.min(Player.resume.at, (audio.duration || 1e9) - 1); Player.resume = null; }
  UI.time();
});
audio.addEventListener('timeupdate', () => { UI.time(); Session.tick(); });
audio.addEventListener('pause', () => Session.save());

/* ---------- queue: swaps in for the cover art inside the full player ---------- */
const Queue = {
  shown() { return $('#full').classList.contains('show-queue'); },
  toggle(on = !this.shown()) {
    $('#full').classList.toggle('show-queue', on); $('#full-queue').classList.toggle('on', on);
    $('#full-queue').classList.toggle('on', on);
    if (on) { this.render(); $('#queue-body').scrollTop = 0; }
  },
  render() {
    if (!this.shown() || this.dragging) return;
    const P = Player, cur = P.current(), body = $('#queue-body'); if (!cur) { body.innerHTML = ''; return; }
    const up = P.order.slice(P.pos + 1).map(i => P.queue[i]), pname = t => projById(t.pid)?.name || '';
    body.innerHTML = `<div class="qhead"><span>up next · ${up.length}${P.shuffle ? ' · shuffled' : ''}</span>${up.length ? '<button class="txt" id="q-clear">clear</button>' : ''}</div>` +
      (up.length ? `<ol class="tracks custom qlist" id="q-list">${up.map((t, k) => `
        <li class="track${Tags.cls(t.id)}"${Tags.css(t.id)} data-i="${P.pos + 1 + k}"><span class="n">${String(k + 1).padStart(2, '0')}</span>
        <span class="tt"><span class="t">${Tags.html(t.id)}${esc(t.title)}${Tags.star(t.id)}</span><span class="dt">${esc(pname(t))}</span></span>
        <span class="d">${durOf(t) ? fmt(durOf(t)) : ''}</span><button class="qx" aria-label="remove">✕</button><span class="handle" aria-label="drag">≡</span></li>`).join('')}</ol>`
      : '<p class="qempty">nothing up next. hold a song (or use opts) → play next / add to queue.</p>');
    $('#q-clear') && ($('#q-clear').onclick = () => P.clearUpNext());
    const ol = $('#q-list'); if (!ol) return;
    enableReorder(ol, (a, b) => P.moveUp(P.pos + 1 + a, P.pos + 1 + b), () => this.render());
    $$('.track', ol).forEach(li => li.onclick = e => {
      if (e.target.closest('.handle')) return;
      if (e.target.closest('.qx')) { P.removeAt(+li.dataset.i); return; }
      P.jumpTo(+li.dataset.i);
    });
  }
};
$('#full-queue').onclick = () => Queue.toggle();

/* ---------- remember what was playing (queue, order, spot in the song) across reopens ---------- */
const Session = {
  last: 0,
  tick() { const now = Date.now(); if (now - this.last > 3000) { this.last = now; this.save(); } },
  save() {
    const t = Player.current(); if (!t) return;
    store.set('session', { q: Player.queue.map(x => x.id), o: Player.order, pos: Player.pos,
      at: Player.resume?.id === t.id ? Player.resume.at : (audio.currentTime || 0) });
  },
  restore() {
    const s = store.get('session', null); if (!s || !lib || Player.current()) return;
    const byId = new Map(lib.projects.flatMap(p => p.tracks).map(t => [t.id, t]));
    const old = s.q.map(id => byId.get(id)), cur = old[s.o[s.pos]]; if (!cur) return; // song gone from Drive
    const kept = old.map((t, i) => t ? i : -1).filter(i => i >= 0), remap = new Map(kept.map((o, n) => [o, n]));
    Player.queue = kept.map(i => old[i]);
    Player.order = s.o.filter(i => remap.has(i)).map(i => remap.get(i));
    Player.pos = Player.order.indexOf(remap.get(s.o[s.pos]));
    Player.resume = { id: cur.id, at: s.at || 0 };
    Player.load(false); // paused, ready: tap play to continue
  }
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { Session.save(); return; }
  if (!DEMO && store.get('signed_in', false) && !Auth.token() && audio.paused) { Session.save(); trySilent(); return; } // renew quietly while paused
  // back in the app: make the buttons and position match what the audio is really doing
  Player.loading = Player.loading && !audio.paused; UI.transport(); UI.time(); Stream.sendToken();
});
window.addEventListener('pagehide', () => Session.save());
audio.addEventListener('ratechange', () => { if (audio.playbackRate !== Player.rate && audio.src) audio.playbackRate = Player.rate; });

// iOS only allows play() inside a tap. Playing silence on the first tap marks this <audio> as
// user-started, so later play() calls (after a download, on auto-advance) are allowed.
let unlocked = false;
const SILENT = (() => { const b = new ArrayBuffer(46), v = new DataView(b); const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 38, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, 2, true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); })();
document.addEventListener('click', () => {
  if (unlocked) return; unlocked = true;
  if (audio.src) return;
  audio.src = SILENT;
  audio.play().then(() => { if (audio.src === SILENT) audio.pause(); }).catch(() => {});
}, true);

/* media session (lock screen / control center / headphones) */
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession, set = (a, f) => { try { ms.setActionHandler(a, f); } catch {} };
  set('play', () => Player.play()); set('pause', () => Player.pause());
  set('nexttrack', () => Player.next()); set('previoustrack', () => Player.prev());
  set('seekto', d => { audio.currentTime = d.seekTime; });
  set('seekbackward', null); set('seekforward', null);
}
async function updateMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const t = Player.current(), p = Player.project(); if (!t) return;
  const art = p?.cover ? await Covers.url(p.cover) : null;
  if (Player.current() !== t) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: p?.name || '', album: p?.name || '',
    artwork: art ? [{ src: art, sizes: '700x700', type: 'image/jpeg' }] : [] });
}

/* ---------- library state ---------- */
let lib = DEMO ? Demo.lib() : store.get('lib', null);
let openPid = null;

/* folder sorting. stored under the pseudo-project "~home", so it travels in the same Drive marks file as song orders */
const HOME = '~home';
const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const byColor = (a, b) => { const ks = Object.keys(COLORS), r = x => { const i = ks.indexOf(Tags.of(x.id).color); return i < 0 ? 99 : i; }; return r(a) - r(b); };
// numbers we don't have yet (never played, length not read) go last in either direction
const byNum = (f, dir) => (a, b) => { const x = f(a) || 0, y = f(b) || 0; return !x || !y ? (x ? -1 : y ? 1 : 0) : (x - y) * dir; };
const played = store.get('played', {}); // folder id → last time something in it played
const FolderSort = {
  groups: [
    { label: 'custom order', opts: [['custom', 'yours']] },
    { label: 'songs added', opts: [['recent', 'newest first'], ['oldest', 'oldest first']] },
    { label: 'last changed', opts: [['changed', 'newest first'], ['changed-asc', 'oldest first']] },
    { label: 'last played', opts: [['played', 'recent first'], ['played-asc', 'longest ago first']] },
    { label: 'name', opts: [['az', 'a–z'], ['za', 'z–a']] },
    { label: 'number of songs', opts: [['count', 'most first'], ['count-asc', 'fewest first']] },
    { label: 'total length', opts: [['length', 'longest first'], ['length-asc', 'shortest first']] },
    { label: 'color', opts: [['color', 'grouped']] }
  ],
  mode() { const k = store.get('tsort:' + HOME, null) || store.get('sort', 'recent'); return this.groups.some(g => g.opts.some(o => o[0] === k)) ? k : 'recent'; },
  set(k) {
    if (k === 'custom' && !store.get('order:' + HOME, null)) setOrder(HOME, sortedProjects().map(p => p.id)); // start from what you see
    store.set('tsort:' + HOME, k); Sync.touch('tsort:' + HOME);
  },
  starFirst() { return !!store.get('tsort:' + HOME + '-star', false); },
  setStar(on) { const k = 'tsort:' + HOME + '-star'; on ? store.set(k, true) : store.del(k); Sync.touch(k); },
  // folders that are hidden right now (empty, for example) keep their place next to the same neighbor
  saveOrder(ids) {
    const old = store.get('order:' + HOME, []), seen = new Set(ids), out = ids.slice();
    old.forEach((id, i) => { if (!seen.has(id)) { out.splice(i ? out.indexOf(old[i - 1]) + 1 : 0, 0, id); } });
    setOrder(HOME, out);
  }
};
function sortedProjects() {
  const ps = (lib?.projects || []).slice(), mode = FolderSort.mode();
  const newest = p => p.added || p.modified || 0, oldest = p => (isFinite(p.first) && p.first) || p.modified || 0;
  const recent = (a, b) => newest(b) - newest(a);
  if (mode === 'custom') {
    const pos = new Map(store.get('order:' + HOME, []).map((id, i) => [id, i]));
    const at = p => pos.has(p.id) ? pos.get(p.id) : p.loose ? 1e9 : -1; // folders you haven't placed yet show up first
    return ps.sort((a, b) => at(a) - at(b) || recent(a, b));
  }
  const loose = ps.filter(p => p.loose), rest = ps.filter(p => !p.loose);
  const secs = p => p.tracks.reduce((n, t) => n + (durOf(t) || 0), 0), az = (a, b) => natural(a.name, b.name);
  const cmp = { recent, oldest: (a, b) => oldest(a) - oldest(b), az, za: (a, b) => az(b, a),
    changed: byNum(p => p.modified, -1), 'changed-asc': byNum(p => p.modified, 1),
    played: byNum(p => played[p.id], -1), 'played-asc': byNum(p => played[p.id], 1),
    count: byNum(p => p.tracks.length, -1), 'count-asc': byNum(p => p.tracks.length, 1),
    length: byNum(secs, -1), 'length-asc': byNum(secs, 1), color: byColor }[mode];
  const star = FolderSort.starFirst() ? (a, b) => !!Tags.of(b.id).star - !!Tags.of(a.id).star : () => 0;
  rest.sort((a, b) => star(a, b) || cmp(a, b) || recent(a, b));
  return rest.concat(loose);
}
audio.addEventListener('playing', () => { const t = Player.current(); if (!t) return; played[t.pid] = Date.now(); store.set('played', played); store.set('syncDirty', true); });

/* ---------- sort picker (folders on home, songs in a project) ---------- */
// tap an option to use it; tap the one you're on to flip its direction
function openSort(pid) {
  const home = pid === HOME, groups = home ? FolderSort.groups : TrackSort.groups;
  const cur = home ? FolderSort.mode() : TrackSort.get(pid).k;
  item = null; $('#tag-name').textContent = home ? 'sort folders' : 'sort songs';
  const star = home ? FolderSort.starFirst() : TrackSort.starFirst(pid);
  $('#item-body').innerHTML = groups.map((g, i) => {
    const o = g.opts.find(x => x[0] === cur);
    return `<button class="field sortopt${o ? ' on' : ''}" data-g="${i}"><span>${g.label}</span><span>${o ? o[1] + (g.opts.length > 1 ? ' ⇅' : ' ✓') : ''}</span></button>`;
  }).join('') +
    `<button class="field sortopt${star && cur !== 'custom' ? ' on' : ''}" data-star><span>★ starred on top</span><span>${cur === 'custom' ? 'not used in custom' : star ? 'on ✓' : 'off'}</span></button>` +
    (home ? '<button class="pill sheet-wide" data-arrange>arrange folders</button>' : '');
  const redraw = () => { if (home) UI.home(); else UI.project(pid, true); openSort(pid); };
  $$('[data-g]', $('#item-body')).forEach(b => b.onclick = () => {
    const os = groups[+b.dataset.g].opts, i = os.findIndex(x => x[0] === cur), k = os[(i + 1) % os.length][0];
    if (home) FolderSort.set(k); else TrackSort.set(pid, k); redraw();
  });
  $('[data-star]', $('#item-body')).onclick = () => { if (cur === 'custom') return; home ? FolderSort.setStar(!star) : TrackSort.setStar(pid, !star); redraw(); };
  const ar = $('[data-arrange]', $('#item-body')); if (ar) ar.onclick = () => { closeItem(); Arrange.start(); };
  openSheet('#tagsheet');
}

/* ---------- arrange mode: drag folders around the home grid ---------- */
const Arrange = {
  on: false, dragging: false,
  start() {
    if (this.on || !lib?.projects.length) return;
    FolderSort.set('custom'); this.on = true; document.body.classList.add('arranging'); $('#arrbar').hidden = false;
    UI._homeSig = null; UI.home();
  },
  end() { if (!this.on) return; this.on = false; document.body.classList.remove('arranging'); $('#arrbar').hidden = true; UI._homeSig = null; UI.home(); },
  wire(grid) { $$('.card .handle', grid).forEach(h => h.addEventListener('pointerdown', e => this.grab(e, h, grid))); },
  grab(e, h, grid) {
    if (this.dragging) return;
    e.preventDefault(); e.stopPropagation();
    const view = $('#home'), cards = $$('.card', grid), el = h.closest('.card'), start = cards.indexOf(el);
    const slots = cards.map(c => ({ x: c.offsetLeft, y: c.offsetTop })); // measured before anything moves
    const x0 = e.clientX, y0 = e.clientY, s0 = view.scrollTop, maxScroll = view.scrollHeight - view.clientHeight;
    let px = x0, py = y0, target = start, raf = 0, last = performance.now();
    this.dragging = true; el.classList.add('lifted'); h.setPointerCapture(e.pointerId);
    const draw = () => {
      const dx = px - x0, dy = py - y0 + view.scrollTop - s0, me = slots[start];
      el.style.transform = `translate(${dx}px, ${dy}px) scale(1.04)`;
      let best = Infinity, t = target;
      slots.forEach((s, i) => { const d = Math.hypot(s.x - me.x - dx, s.y - me.y - dy); if (d < best) { best = d; t = i; } });
      if (t === target) return; target = t;
      cards.forEach((c, i) => { if (c === el) return;
        const to = start < t && i > start && i <= t ? i - 1 : start > t && i < start && i >= t ? i + 1 : i;
        c.style.transform = to === i ? '' : `translate(${slots[to].x - slots[i].x}px, ${slots[to].y - slots[i].y}px)`; });
    };
    const tick = now => { // hold near the top or bottom edge to scroll a long list
      const r = view.getBoundingClientRect(), k = Math.min(40, now - last) / 16; last = now;
      const up = r.top + 120 - py, down = py - (r.bottom - 130), v = up > 0 ? -Math.min(14, up / 6) : down > 0 ? Math.min(14, down / 6) : 0;
      if (v) { view.scrollTop = Math.max(0, Math.min(maxScroll, view.scrollTop + v * k)); draw(); }
      raf = requestAnimationFrame(tick);
    };
    const move = ev => { px = ev.clientX; py = ev.clientY; draw(); };
    const drop = ev => {
      cancelAnimationFrame(raf); ['pointermove', 'pointerup', 'pointercancel'].forEach((n, i) => h.removeEventListener(n, i ? drop : move));
      if (ev.type === 'pointercancel') target = start; // interrupted (a call, a system swipe): leave things as they were
      this.dragging = false; const ids = cards.map(c => c.dataset.pid); ids.splice(target, 0, ids.splice(start, 1)[0]);
      if (target !== start) FolderSort.saveOrder(ids);
      grid.classList.add('still'); cards.forEach(c => { c.style.transform = ''; }); el.classList.remove('lifted');
      const before = cards.filter(c => c !== el)[target] || null; if (target !== start) grid.insertBefore(el, before);
      void grid.offsetWidth; grid.classList.remove('still');
      UI.home(); // picks up anything that changed mid-drag
    };
    h.addEventListener('pointermove', move); h.addEventListener('pointerup', drop); h.addEventListener('pointercancel', drop);
    raf = requestAnimationFrame(tick);
  }
};

async function refresh(manual = false) {
  if (DEMO) { if (manual) toast('demo library — connect Drive to see yours'); return; }
  if (!Auth.token()) {
    if (store.get('signed_in', false)) return trySilent();
    UI.home(); if (lib) UI.reconnect(); return;
  }
  if (manual) toast('refreshing…', 1200);
  try {
    lib = await scanDrive(); store.set('lib', lib); UI._homeSig = null; UI.home(); Session.restore();
    Sync.fileId = lib.marksId; await Sync.pull().catch(e => console.warn('marks pull', e)); Sync.push();
    if (openPid) { if (lib.projects.some(p => p.id === openPid)) UI.project(openPid, true); else UI.closeProject(); }
    Files.prune(lib); Temp.prune(lib); Lengths.want(lib.projects.flatMap(p => p.tracks));
    if (store.get('pinAll', false)) Offline.fillAll();
    else for (const id of store.get('pinned', [])) { const p = lib.projects.find(x => x.id === id); if (p) Offline.fill(p); }
  } catch (e) {
    if (e instanceof AuthError) UI.reconnect();
    else if (e instanceof NoRootError) { lib = null; store.del('lib'); UI.home('noroot'); }
    else { console.error(e); toast(navigator.onLine ? 'couldn’t reach Drive' : 'offline — showing saved library'); }
  }
}
function trySilent() {
  // a quick bounce through Google that comes straight back if you're still signed in.
  // never while music plays: playback doesn't need the sign-in, so it just waits for a paused moment
  if (!audio.paused) return;
  const last = store.get('silent_at', 0);
  if (Date.now() - last < 20e3) { UI.reconnect(); return; }
  store.set('silent_at', Date.now()); Auth.begin(true);
}

/* ---------- streaming through the service worker ---------- */
const Stream = {
  // direct: link-shared files + API key → Safari streams straight from Google. worker: private relay inside the app.
  direct() { return !DEMO && !!CFG.API_KEY && !store.get('noDirect', false); },
  ready() { return this.direct() || (!DEMO && !!navigator.serviceWorker?.controller && !!Auth.token() && !store.get('noStream', false)); },
  url(t) {
    if (this.direct()) return `${API}/files/${encodeURIComponent(t.id)}?alt=media&key=${encodeURIComponent(CFG.API_KEY)}`;
    return new URL(`./__stream/${encodeURIComponent(t.id)}?s=${t.size || 0}&m=${encodeURIComponent(t.mime)}`, location.href).href;
  },
  sendToken() { // the token goes only to this app's own background worker, never into a URL
    const a = store.get('auth', null), tok = Auth.token(); if (!tok) return;
    navigator.serviceWorker?.controller?.postMessage({ type: 'token', token: tok, exp: a.exp });
  }
};
navigator.serviceWorker?.addEventListener('controllerchange', () => Stream.sendToken());

/* ---------- per-song downloads ---------- */
const Downloads = {
  list() { return store.get('dl', []); },
  has(id) { return this.list().includes(id); },
  kept(t) { return this.has(t.id) || Offline.pinned(t.pid); },
  async toggle(t) {
    if (this.has(t.id)) {
      store.set('dl', this.list().filter(x => x !== t.id));
      if (!Offline.pinned(t.pid)) await Files.drop(t);
      toast('removed from phone'); UI.trackState(t.id); return;
    }
    store.set('dl', [...this.list(), t.id]); navigator.storage?.persist?.().catch(() => {});
    try { await Files.get(t, true); toast('downloaded “' + t.title + '”'); } catch (e) { if (e instanceof AuthError) UI.reconnect(); else toast('download failed'); }
    UI.trackState(t.id);
  }
};

/* ---------- offline pinning ---------- */
const Offline = {
  pinned(id) { return store.get('pinAll', false) || store.get('pinned', []).includes(id); },
  progress: null, // { done, total } while the whole library is downloading
  async setAll(on) {
    store.set('pinAll', on);
    if (on) { await navigator.storage?.persist?.().catch(() => {}); this.fillAll(); }
    UI.home(); if (openPid) UI.project(openPid, true);
  },
  async fillAll() {
    if (this._running || !lib || !store.get('pinAll', false)) return; this._running = true;
    try {
      const all = lib.projects.flatMap(p => p.tracks), todo = [];
      for (const t of all) if (!(await Files.cached(t))) todo.push(t);
      if (!todo.length) return;
      this.progress = { done: 0, total: todo.length }; UI.allState();
      let i = 0, stop = false;
      const worker = async () => {
        while (!stop && i < todo.length && store.get('pinAll', false)) {
          const t = todo[i++];
          try { await Files.get(t, true); } catch (e) { if (e instanceof AuthError) { stop = true; UI.reconnect(); } }
          this.progress.done++; UI.allState();
        }
      };
      await Promise.all([worker(), worker()]); // two at a time
      if (!stop && store.get('pinAll', false)) toast('whole library downloaded');
    } finally { this._running = false; this.progress = null; UI.allState(); }
  },
  async toggle(p) {
    let pins = store.get('pinned', []);
    if (pins.includes(p.id)) { pins = pins.filter(x => x !== p.id); store.set('pinned', pins); UI.pin(p); toast('removed from offline (played songs stay cached)'); return; }
    pins.push(p.id); store.set('pinned', pins); UI.pin(p); navigator.storage?.persist?.(); this.fill(p);
  },
  async fill(p) {
    for (const t of p.tracks) {
      if (!this.pinned(p.id)) return;
      if (await Files.cached(t)) continue;
      try { await Files.get(t, true); } catch (e) { if (e instanceof AuthError) { UI.reconnect(); return; } }
    }
    if (openPid === p.id) UI.pin(p);
  }
};

/* ---------- stars + colors (saved on this device) ---------- */
const COLORS = { red: '#e1001a', orange: '#ff7a00', yellow: '#f2c400', green: '#22a559', blue: '#1f6bff', purple: '#8e44e0', pink: '#ff2fb4', gray: '#8a8a8a' };
const Tags = {
  all: store.get('tags', {}),
  of(id) { return this.all[id] || {}; },
  set(id, patch) {
    const t = Object.assign({}, this.of(id), patch);
    if (!t.star) delete t.star; if (!t.color) { delete t.color; delete t.style; } if (!t.style) delete t.style;
    if (Object.keys(t).length) this.all[id] = t; else delete this.all[id];
    store.set('tags', this.all); Sync.touch('tag:' + id);
  },
  html() { return ''; }, // colors show as a tinted row or colored text, no dots
  style(id) { const t = this.of(id); return t.color ? (t.style || store.get('tagStyle', 'row')) : null; },
  cls(id) { const s = this.style(id); return s ? ' tag' + s : ''; },
  css(id) { const t = this.of(id); if (!t.color) return ''; const h = COLORS[t.color], n = parseInt(h.slice(1), 16);
    return ` style="--tag:${h};--tagbg:rgba(${n >> 16},${(n >> 8) & 255},${n & 255},.22)"`; },
  star(id) { return this.of(id).star ? '<span class="star">★</span>' : ''; }
};
/* ---------- hold menu: star, color, rename, move, cover, trash ---------- */
let item = null; // { kind: 'track'|'project'|'new', id, title, track, project, mode }
const projById = id => lib?.projects.find(p => p.id === id);
function openItem(o) { item = Object.assign({ mode: 'main' }, o); renderItem(); openSheet('#tagsheet'); }
function closeItem() { closeSheet('#tagsheet'); item = null; }
let rrPending = false;
function rerender() { // many quick changes → one redraw on the next frame
  if (rrPending) return; rrPending = true;
  requestAnimationFrame(() => { rrPending = false; store.set('lib', lib); UI.home();
    if (openPid) { if (projById(openPid)) UI.project(openPid, true); else UI.closeProject(); } UI.starBtn?.(); });
}
const actRow = (a, label, cls = '') => `<button class="field act ${cls}" data-a="${a}"><span>${label}</span><span>›</span></button>`;
function renderItem() {
  const body = $('#item-body'); $('#tag-name').textContent = item.title;
  if (item.mode === 'main') {
    const ids = itemIds(), tags = ids.map(id => Tags.of(id)), multi = item.kind === 'multi';
    const allStar = tags.every(x => x.star), colors = new Set(tags.map(x => x.color || '')), color = colors.size === 1 ? [...colors][0] : null;
    const styles = new Set(ids.map(id => Tags.style(id)).filter(Boolean)), style = styles.size === 1 ? [...styles][0] : (styles.size ? null : store.get('tagStyle', 'row'));
    const real = item.kind === 'project' ? !item.project.loose : true;
    body.innerHTML = `<button class="field star-row" data-a="star"><span>${multi ? (allStar ? '★ unstar all' : '☆ star all') : (allStar ? '★ starred' : '☆ star')}</span><span class="dim">${!multi && allStar ? 'tap to unstar' : ''}</span></button>
      <div class="field"><span class="dim">color</span><div class="swatches"><button data-c="" class="${color === '' ? 'on' : ''}" aria-label="no color">✕</button>${
        Object.entries(COLORS).map(([k, v]) => `<button data-c="${k}" class="${color === k ? 'on' : ''}" style="background:${v}" aria-label="${k}"></button>`).join('')}</div></div>
      <div class="field"><span class="dim">color shows as</span><div class="seg"><button data-st="row" class="${style === 'row' ? 'on' : ''}">row</button><button data-st="text" class="${style === 'text' ? 'on' : ''}">text</button></div></div>` +
      (multi ? actRow('playnext', 'play next') + actRow('enqueue', 'add to queue') + actRow('download', 'download all to phone') + actRow('move', 'move to…') + actRow('trash', `move ${ids.length} to trash`, 'danger') : '') +
      (item.kind === 'track' ? actRow('select', 'select (bulk edit)') + actRow('playnext', 'play next') + actRow('enqueue', 'add to queue') + actRow('download', Downloads.has(item.id) ? 'remove download' : (Offline.pinned(item.track.pid) ? 'downloaded (project saved offline)' : 'download to phone')) + actRow('rename', 'rename') + actRow('move', 'move to…') + actRow('trash', 'move to trash', 'danger') : '') +
      (item.kind === 'project' && real ? actRow('rename', 'rename') + actRow('cover', item.project.cover ? 'change cover' : 'add cover') + actRow('trash', 'move project to trash', 'danger') : '');
    if (item.kind === 'project' && !openPid) { body.insertAdjacentHTML('beforeend', actRow('arrange', 'arrange folders'));
      const tr = $('[data-a=trash]', body); if (tr) body.append(tr); } // trash stays last
    $$('.swatches button', body).forEach(b => b.onclick = () => { const c = b.dataset.c;
      itemIds().forEach(id => Tags.set(id, { color: c, style: c ? (Tags.of(id).style || store.get('tagStyle', 'row')) : '' })); renderItem(); rerender(); Sel.repaint(); });
    $$('[data-st]', body).forEach(b => b.onclick = () => { store.set('tagStyle', b.dataset.st); itemIds().forEach(id => Tags.set(id, { style: b.dataset.st })); renderItem(); rerender(); Sel.repaint(); });
  } else if (item.mode === 'rename' || item.mode === 'newproject') {
    const isTrack = item.kind === 'track', base = item.mode === 'newproject' ? '' : isTrack ? item.track.name.replace(/\.[a-z0-9]{2,5}$/i, '') : item.project.name;
    body.innerHTML = `<input class="sheet-input" id="item-input" value="${esc(base)}" placeholder="${item.mode === 'newproject' ? 'project name' : 'name'}" autocomplete="off" spellcheck="false">
      ${isTrack ? '<p class="dim sheet-note">a leading number like “01 ” sets track order and is hidden from the title.</p>' : ''}
      <div class="sheet-row"><button class="txt" data-a="back">cancel</button><button class="pill" data-a="save">${item.mode === 'newproject' ? 'create' : 'save'}</button></div>`;
    const inp = $('#item-input'); setTimeout(() => { inp.focus(); inp.select(); }, 350);
    inp.onkeydown = e => { if (e.key === 'Enter') doSave(); };
  } else if (item.mode === 'move') {
    const others = sortedProjects().filter(p => p.id !== (item.track?.pid || item.pid));
    body.innerHTML = `<div class="movelist">${others.map(p => `<button class="field act" data-to="${esc(p.id)}"><span>${Tags.html(p.id)}${esc(p.name)}</span><span>${p.tracks.length}</span></button>`).join('')}
      ${actRow('movenew', '+ new project')}</div><div class="sheet-row"><button class="txt" data-a="back">cancel</button></div>`;
    $$('[data-to]', body).forEach(b => b.onclick = () => doMove(projById(b.dataset.to)));
  } else if (item.mode === 'confirm') {
    const what = item.kind === 'multi' ? `${item.tracks.length} songs` : item.kind === 'track' ? `“${esc(item.track.title)}”` : `the whole project “${esc(item.project.name)}” and its ${item.project.tracks.length} songs`;
    body.innerHTML = `<p class="sheet-note">move ${what} to Google Drive's trash? you can restore it from Drive's trash for 30 days.</p>
      <div class="sheet-row"><button class="txt" data-a="back">cancel</button><button class="pill" data-a="dotrash">move to trash</button></div>`;
  } else if (item.mode === 'busy') {
    body.innerHTML = `<p class="sheet-note dim">${esc(item.msg || 'working…')}</p>`;
  }
  $$('[data-a]', body).forEach(b => b.onclick = () => itemAction(b.dataset.a));
}
const itemIds = () => item.kind === 'multi' ? item.tracks.map(t => t.id) : [item.id];
const itemTracks = () => item.kind === 'multi' ? item.tracks : [item.track];

/* ---------- select mode (bulk edit) ---------- */
const Sel = {
  on: false, pid: null, ids: new Set(),
  start(t) { this.on = true; this.pid = t.pid; this.ids = new Set([t.id]); document.body.classList.add('selecting'); this.bar(); UI.project(t.pid, true); },
  end(quiet) { if (!this.on) return; this.on = false; this.ids.clear(); document.body.classList.remove('selecting'); this.bar(); if (!quiet && openPid) UI.project(openPid, true); },
  toggle(id) { this.ids.has(id) ? this.ids.delete(id) : this.ids.add(id); $(`.track[data-id="${CSS.escape(id)}"]`)?.classList.toggle('picked', this.ids.has(id)); this.bar(); },
  all() { const shown = UI._shown || []; const every = shown.every(t => this.ids.has(t.id)); this.ids = every ? new Set() : new Set(shown.map(t => t.id)); UI.project(this.pid, true); this.bar(); },
  tracks() { return (UI._shown || []).filter(t => this.ids.has(t.id)); },
  repaint() { if (this.on && openPid) UI.project(openPid, true); },
  bar() { $('#selbar').hidden = !this.on; if (this.on) $('#sel-count').textContent = this.ids.size + ' selected'; }
};
$('#sel-done').onclick = () => Sel.end();
$('#sel-all').onclick = () => Sel.all();
$('#sel-edit').onclick = () => { const ts = Sel.tracks(); if (!ts.length) return toast('tap songs to select them');
  openItem({ kind: 'multi', id: null, title: ts.length === 1 ? ts[0].title : `${ts.length} songs`, tracks: ts, pid: Sel.pid }); };

function needsDrive() { if (DEMO) return false; if (!Auth.token()) { UI.reconnect(); toast('sign in to change Drive'); return true; } return false; }
function itemAction(a) {
  if (a === 'arrange') { closeItem(); Arrange.start(); return; }
  if (a === 'star') { const ids = itemIds(), all = ids.every(id => Tags.of(id).star); ids.forEach(id => Tags.set(id, { star: !all })); renderItem(); rerender(); Sel.repaint(); return; }
  if (a === 'select') { const t = item.track; closeItem(); Sel.start(t); return; }
  if (a === 'back') { item.mode = item.kind === 'new' ? 'main' : 'main'; if (item.kind === 'new') return closeItem(); item.moveAfter = false; renderItem(); return; }
  if (a === 'download' && item.kind === 'multi') { const ts = item.tracks.filter(t => !Downloads.has(t.id)); closeItem(); Sel.end();
    toast(`downloading ${ts.length}…`); (async () => { for (const t of ts) await Downloads.toggle(t); })(); return; }
  if (a === 'download') { Downloads.toggle(item.track); renderItem(); return; }
  if (a === 'playnext' || a === 'enqueue') { Player.enqueue(item.kind === 'multi' ? item.tracks : item.track, a === 'playnext'); if (item.kind === 'multi') Sel.end(); toast(a === 'playnext' ? 'plays next' : 'added to queue'); closeItem(); return; }
  if (['rename', 'move', 'trash', 'cover', 'movenew'].includes(a) && needsDrive()) return;
  if (a === 'rename') { item.mode = 'rename'; renderItem(); }
  else if (a === 'move') { item.mode = 'move'; renderItem(); }
  else if (a === 'movenew') { item.mode = 'newproject'; item.moveAfter = true; renderItem(); }
  else if (a === 'trash') { item.mode = 'confirm'; renderItem(); }
  else if (a === 'cover') { coverFor = item.project; closeItem(); $('#pick-cover').value = ''; $('#pick-cover').click(); }
  else if (a === 'save') doSave();
  else if (a === 'dotrash') doTrash();
}
function driveError(e) {
  if (e instanceof AuthError || e instanceof ScopeError) { UI.reconnect(); toast('sign in again to change Drive'); }
  else { console.error(e); toast(e.message || 'something went wrong'); }
}
async function busy(msg, fn) {
  const it = item; it.mode = 'busy'; it.msg = msg; renderItem();
  try { await fn(); closeItem(); } catch (e) { driveError(e); if (item === it) { it.mode = 'main'; renderItem(); } }
}
async function newFolder(name) {
  if (DEMO) { const p = { id: 'n' + Date.now(), name, tracks: [], cover: null, modified: Date.now(), added: Date.now(), first: Infinity }; lib.projects.unshift(p); return p; }
  const f = await Drive.mkdir(name);
  const p = { id: f.id, name: f.name, tracks: [], cover: null, modified: Date.now(), added: Date.now(), first: Infinity }; lib.projects.unshift(p); return p;
}
async function doSave() {
  const v = ($('#item-input')?.value || '').trim(); if (!v) return;
  if (/[\/\\]/.test(v)) { toast('names can’t contain / or \\'); return; }
  if (item.mode === 'newproject') {
    const moveAfter = item.moveAfter;
    return busy('creating “' + v + '”…', async () => {
      const p = await newFolder(v);
      if (moveAfter) { for (const t of itemTracks()) await moveTrack(t, p, true); toast('moved to ' + p.name); Sel.end(); } else { rerender(); UI.project(p.id); }
      rerender();
    });
  }
  if (item.kind === 'track') {
    const t = item.track, ext = (t.name.match(/\.[a-z0-9]{2,5}$/i) || [''])[0], name = v + ext;
    if (name === t.name) return closeItem();
    return busy('renaming…', async () => { if (!DEMO) await Drive.rename(t.id, name); t.name = name; t.title = cleanTitle(name);
      const p = projById(t.pid); if (p) p.tracks.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })); rerender(); UI.nowPlaying(); });
  }
  const p = item.project; if (v === p.name) return closeItem();
  return busy('renaming…', async () => { if (!DEMO) await Drive.rename(p.id, v); p.name = v; rerender(); });
}
async function moveTrack(t, to, quiet) {
  const from = projById(t.pid);
  if (!DEMO) await Drive.move(t.id, t.pid, to.id);
  if (from) from.tracks = from.tracks.filter(x => x.id !== t.id);
  t.pid = to.id; to.tracks.push(t); to.tracks.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  to.added = Math.max(to.added || 0, t.created || 0);
  if (!quiet) toast('moved to ' + to.name);
}
function doMove(to) { const ts = itemTracks(); return busy(ts.length > 1 ? `moving ${ts.length} songs…` : 'moving…', async () => {
  for (const t of ts) await moveTrack(t, to, true); toast(`moved ${ts.length > 1 ? ts.length + ' songs ' : ''}to ${to.name}`); Sel.end(); rerender(); }); }
function doTrash() {
  if (item.kind === 'track' || item.kind === 'multi') {
    const ts = itemTracks();
    return busy(ts.length > 1 ? `moving ${ts.length} songs to trash…` : 'moving to trash…', async () => {
      for (const t of ts) {
        if (!DEMO) await Drive.trash(t.id);
        const p = projById(t.pid); if (p) p.tracks = p.tracks.filter(x => x.id !== t.id);
        if (Player.current()?.id === t.id) Player.next();
      }
      Sel.end(); rerender(); toast('in Drive trash (restorable for 30 days)');
    });
  }
  const p = item.project;
  return busy('moving project to trash…', async () => {
    if (!DEMO) await Drive.trash(p.id);
    lib.projects = lib.projects.filter(x => x.id !== p.id);
    if (openPid === p.id) UI.closeProject();
    rerender(); toast('project in Drive trash (restorable for 30 days)');
  });
}

/* uploads: songs into a project, or a new cover */
let coverFor = null, addTo = null;
async function uploadSongs(files, p) {
  const list = [...files].filter(f => isAudio({ name: f.name, mimeType: f.type }));
  if (!list.length) { toast('no audio files picked'); return; }
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    try {
      await Drive.upload(f, p.id, f.name, pr => toast(`uploading ${i + 1}/${list.length} · ${Math.round(pr * 100)}%`, 4000));
    } catch (e) { driveError(e); return; }
  }
  toast(list.length === 1 ? 'added 1 song' : `added ${list.length} songs`);
  await refresh();
}
$('#pick-audio').onchange = e => { const p = addTo; if (p && e.target.files.length) uploadSongs(e.target.files, p); };
$('#pick-cover').onchange = async e => {
  const f = e.target.files[0], p = coverFor; if (!f || !p) return;
  try {
    toast('uploading cover…', 4000);
    const ext = (f.name.match(/\.[a-z0-9]{2,5}$/i) || ['.jpg'])[0].toLowerCase();
    if (p.cover) await Drive.trash(p.cover.id); // old cover goes to Drive trash, so the new one is the only image
    await Drive.upload(f, p.id, 'cover' + ext, pr => toast(`uploading cover · ${Math.round(pr * 100)}%`, 4000));
    if (p.cover) Covers.urls.delete(p.cover.id);
    toast('cover updated'); await refresh();
  } catch (err) { driveError(err); }
};

// hold ~half a second on a song or project to tag it
function longPress(el, fn) {
  let timer = null, x0 = 0, y0 = 0;
  el.addEventListener('pointerdown', e => { if (e.target.closest('.handle')) return; x0 = e.clientX; y0 = e.clientY;
    el.classList.add('holding');
    timer = setTimeout(() => { timer = null; el.classList.remove('holding'); el.dataset.held = '1'; navigator.vibrate?.(10); fn(); }, 480); });
  const cancel = () => { clearTimeout(timer); timer = null; el.classList.remove('holding'); };
  el.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 8) cancel(); });
  el.addEventListener('pointerup', cancel); el.addEventListener('pointercancel', cancel);
  el.addEventListener('contextmenu', e => e.preventDefault());
}
const wasHeld = el => { if (el.dataset.held) { delete el.dataset.held; return true; } return false; };
const filterBy = {}; // per project, this session: 'all' | 'star' | color

/* ---------- marks sync: one small JSON file in the musleta folder ----------
   every change is time-stamped per item; on load the newer side wins, item by item, so nothing is lost either way */
const setOrder = (pid, ids) => { store.set('order:' + pid, ids); Sync.touch('order:' + pid); };
const Sync = {
  t: store.get('syncT', null), fileId: null, timer: null,
  init() {
    if (this.t) return;
    // first run on a device: older local marks get a tiny timestamp so anything already in Drive wins
    this.t = {};
    for (const id of Object.keys(store.get('tags', {}))) this.t['tag:' + id] = 1;
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i);
      if (k.startsWith('b:order:') || k.startsWith('b:tsort:')) this.t[k.slice(2)] = 1; }
    store.set('syncT', this.t); if (Object.keys(this.t).length) store.set('syncDirty', true);
  },
  touch(k) { this.t[k] = Date.now(); store.set('syncT', this.t); store.set('syncDirty', true); clearTimeout(this.timer); this.timer = setTimeout(() => this.push(), 2500); },
  doc() {
    const d = { app: 'musleta', v: 1, saved: new Date().toISOString(), t: this.t, tags: {}, orders: {}, sorts: {}, tagStyle: store.get('tagStyle', 'row'), durs, played };
    for (const k of Object.keys(this.t)) {
      if (k.startsWith('tag:')) { const v = Tags.all[k.slice(4)]; if (v) d.tags[k.slice(4)] = v; }
      else if (k.startsWith('order:')) { const v = store.get(k, null); if (v) d.orders[k.slice(6)] = v; }
      else if (k.startsWith('tsort:')) { const v = store.get(k, null); if (v) d.sorts[k.slice(6)] = v; }
    }
    return d;
  },
  async pull() {
    if (DEMO || !this.fileId) return;
    const res = await mediaFetch(this.fileId); const d = await res.json();
    if (d?.app !== 'musleta') return;
    let changed = false, localNewer = false; const rt = d.t || {};
    for (const k of new Set([...Object.keys(rt), ...Object.keys(this.t)])) {
      const a = this.t[k] || 0, b = rt[k] || 0;
      if (b > a) {
        changed = true; this.t[k] = b;
        if (k.startsWith('tag:')) { const id = k.slice(4); if (d.tags?.[id]) Tags.all[id] = d.tags[id]; else delete Tags.all[id]; }
        else if (k.startsWith('order:')) { const v = d.orders?.[k.slice(6)]; v ? store.set(k, v) : store.del(k); }
        else if (k.startsWith('tsort:')) { const v = d.sorts?.[k.slice(6)]; v ? store.set(k, v) : store.del(k); }
      } else if (a > b) localNewer = true;
    }
    for (const [id, s] of Object.entries(d.durs || {})) if (!durs[id]) { durs[id] = s; changed = true; }
    for (const [id, at] of Object.entries(d.played || {})) if (at > (played[id] || 0)) { played[id] = at; changed = true; }
    if (changed) { store.set('played', played); store.set('tags', Tags.all); store.set('syncT', this.t); store.set('durs', durs); UI._homeSig = null; rerender(); }
    if (localNewer) store.set('syncDirty', true);
  },
  async push() {
    if (DEMO || !store.get('syncDirty', false) || !lib?.rootId) return;
    const tok = Auth.token(); if (!tok) return; // tries again after the next sign-in
    const body = new Blob([JSON.stringify(this.doc())], { type: 'application/json' });
    try {
      if (this.fileId) {
        const r = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${this.fileId}?uploadType=media&fields=id`,
          { method: 'PATCH', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body });
        if (r.status === 404) { this.fileId = null; return this.push(); }
        if (!r.ok) throw new Error('marks save ' + r.status);
      } else {
        const f = await Drive.upload(body, lib.rootId, MARKS_FILE); this.fileId = f.id; lib.marksId = f.id; store.set('lib', lib);
      }
      store.set('syncDirty', false);
    } catch (e) { console.warn(e); }
  }
};
Sync.init();

/* ---------- track sorting ---------- */
const fmtDate = ms => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const TrackSort = {
  groups: [
    { label: 'custom order (drag ≡)', short: 'custom', opts: [['custom', 'yours']] },
    { label: 'file date', f: 'modified', opts: [['file-desc', 'newest first'], ['file-asc', 'oldest first']] },
    { label: 'added to Drive', f: 'created', opts: [['added-desc', 'newest first'], ['added-asc', 'oldest first']] },
    { label: 'track # / file name', short: 'track #', opts: [['name', 'up'], ['name-desc', 'down']] },
    { label: 'title', opts: [['title', 'a–z'], ['title-desc', 'z–a']] },
    { label: 'length', opts: [['length', 'longest first'], ['length-asc', 'shortest first']] },
    { label: 'color', opts: [['color', 'grouped']] }
  ],
  // each project remembers its own sort; new projects start on the last one you picked
  get(pid) {
    const k = store.get('tsort:' + pid, null) || store.get('tsort', 'file-desc');
    const g = this.groups.find(g => g.opts.some(o => o[0] === k)); if (!g) return { k: 'file-desc', f: 'modified', label: 'file date, newest first' };
    return { k, f: g.f, label: (g.short || g.label) + (g.opts.length > 1 ? ', ' + g.opts.find(o => o[0] === k)[1] : '') };
  },
  field(pid) { return this.get(pid).f; },
  starFirst(pid) { return !!store.get('tsort:' + pid + '-star', false); },
  setStar(pid, on) { const k = 'tsort:' + pid + '-star'; on ? store.set(k, true) : store.del(k); Sync.touch(k); },
  set(pid, k) {
    const p = projById(pid);
    if (k === 'custom' && p && !store.get('order:' + pid, null)) setOrder(pid, this.apply(pid, p.tracks).map(t => t.id)); // start from what you see
    store.set('tsort:' + pid, k); store.set('tsort', k); Sync.touch('tsort:' + pid);
  },
  apply(pid, tracks) {
    const { k } = this.get(pid), list = tracks.slice(); // arrives in natural file-name order
    if (k === 'custom') {
      const order = store.get('order:' + pid, []), pos = new Map(order.map((id, i) => [id, i]));
      // songs added since you arranged it go to the end, newest file date last
      return list.sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 1e6 + (a.modified || 0) / 1e13) - (pos.has(b.id) ? pos.get(b.id) : 1e6 + (b.modified || 0) / 1e13));
    }
    if (k === 'name-desc') list.reverse();
    const date = (f, dir) => (a, b) => ((a[f] || 0) - (b[f] || 0)) * dir;
    const cmp = { 'file-desc': date('modified', -1), 'file-asc': date('modified', 1), 'added-desc': date('created', -1), 'added-asc': date('created', 1),
      title: (a, b) => natural(a.title, b.title), 'title-desc': (a, b) => natural(b.title, a.title),
      length: byNum(durOf, -1), 'length-asc': byNum(durOf, 1), color: byColor }[k] || (() => 0);
    const star = this.starFirst(pid) ? (a, b) => !!Tags.of(b.id).star - !!Tags.of(a.id).star : () => 0;
    return list.sort((a, b) => star(a, b) || cmp(a, b));
  }
};

/* drag to reorder (custom sort) */
function enableReorder(ol, onMove, done) {
  $$('.handle', ol).forEach(h => h.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    const li = h.closest('.track'), rows = $$('.track', ol), start = rows.indexOf(li);
    const step = li.getBoundingClientRect().height, y0 = e.clientY; let target = start;
    h.setPointerCapture(e.pointerId); li.classList.add('lifted');
    const move = ev => {
      const dy = ev.clientY - y0; li.style.transform = `translateY(${dy}px)`;
      target = Math.max(0, Math.min(rows.length - 1, start + Math.round(dy / step)));
      rows.forEach((r, i) => {
        if (r === li) return;
        const s = start < target && i > start && i <= target ? -step : start > target && i < start && i >= target ? step : 0;
        r.style.transform = s ? `translateY(${s}px)` : '';
      });
    };
    const up = () => {
      h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
      rows.forEach(r => { r.style.transform = ''; }); li.classList.remove('lifted');
      if (target !== start) onMove(start, target, rows);
      done();
    };
    h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  }));
}

/* ---------- page navigation (home ⇄ project) ---------- */
const Nav = {
  token: 0,
  // slide, then settle: at rest neither page is transformed and the page underneath is hidden
  push() {
    const pr = $('#project'), hm = $('#home'), my = ++this.token;
    if (!pr.classList.contains('hidden') && !pr.classList.contains('right')) return;
    pr.classList.remove('anim'); pr.classList.add('right'); pr.classList.remove('hidden');
    void pr.offsetWidth; // start offscreen
    pr.classList.add('anim'); hm.classList.add('anim');
    pr.classList.remove('right'); hm.classList.add('left');
    setTimeout(() => { if (my !== this.token) return; pr.classList.remove('anim'); hm.classList.remove('anim', 'left'); hm.classList.add('hidden'); }, 380);
  },
  pop() {
    const pr = $('#project'), hm = $('#home'), my = ++this.token;
    hm.classList.remove('anim', 'hidden'); hm.classList.add('left'); void hm.offsetWidth;
    hm.classList.add('anim'); pr.classList.add('anim');
    hm.classList.remove('left'); pr.classList.add('right');
    setTimeout(() => { if (my !== this.token) return; pr.classList.remove('anim', 'right'); pr.classList.add('hidden'); hm.classList.remove('anim'); }, 380);
  }
};
// swipe right from the left edge of a project to go back
(() => {
  const pr = $('#project'); let x0 = null, y0 = 0;
  pr.addEventListener('touchstart', e => { const t = e.touches[0]; x0 = t.clientX < 28 ? t.clientX : null; y0 = t.clientY; }, { passive: true });
  pr.addEventListener('touchend', e => { if (x0 == null) return; const t = e.changedTouches[0];
    if (t.clientX - x0 > 70 && Math.abs(t.clientY - y0) < 60 && !Sel.on) $('#btn-back').click(); x0 = null; }, { passive: true });
})();

/* ---------- ui ---------- */
const UI = {
  async home(state) {
    const grid = $('#grid'), empty = $('#empty'), notice = $('#notice');
    if (Arrange.dragging) return; // never redraw under a finger
    $('#logo').textContent = CFG.APP_NAME; $('#homebar').hidden = true;
    notice.hidden = !DEMO;
    if (DEMO) notice.innerHTML = '<b>demo</b> — generated tones, not your Drive. add your Google client ID in <b>config.js</b> to connect.';
    if (!DEMO && !Auth.token() && !lib) {
      grid.innerHTML = ''; empty.hidden = false;
      empty.innerHTML = `<h2>${esc(CFG.APP_NAME)}</h2><p>your songs, from your Google Drive.<br><span class="dim">plays and organizes what's in your <b>${esc((store.get('root', '') || CFG.ROOT_FOLDER).trim())}</b> folder. deleting always goes to Drive's trash.</span></p>
        <button class="pill" id="btn-connect">connect Google Drive</button>`;
      $('#btn-connect').onclick = () => Auth.begin(false); return;
    }
    if (state === 'noroot' || (!DEMO && lib && !lib.projects.length)) {
      grid.innerHTML = ''; empty.hidden = false;
      const root = esc((store.get('root', '') || CFG.ROOT_FOLDER).trim());
      empty.innerHTML = state === 'noroot'
        ? `<p>no folder named <code>${root}</code> in your Drive.</p><p class="dim">make one, put a folder per project inside it with the songs (and a cover image if you want), then refresh. you can change the folder name in settings.</p>`
        : `<p><code>${root}</code> is empty.</p><p class="dim">add a folder per project with songs inside, then refresh.</p>`;
      return;
    }
    empty.hidden = true;
    const cur = Player.current(), list = sortedProjects(), arr = Arrange.on, mode = FolderSort.mode();
    const group = FolderSort.groups.find(g => g.opts.some(o => o[0] === mode)), dir = group.opts.find(o => o[0] === mode)[1];
    $('#homebar').hidden = arr; $('#btn-hsort').innerHTML = ICON.sort + (group.opts.length > 1 ? `${group.label}, ${dir}` : group.label);
    grid.classList.toggle('arr', arr);
    const sig = JSON.stringify([arr, list.map(p => [p.id, p.name, p.tracks.length, p.cover?.id, Tags.of(p.id), Tags.style(p.id), Offline.pinned(p.id)]), cur?.pid]);
    if (sig === UI._homeSig && grid.children.length) return;
    UI._homeSig = sig;
    grid.innerHTML = list.map(p => `
      <${arr ? 'div' : 'button'} class="card${Tags.cls(p.id)}"${Tags.css(p.id)} data-pid="${esc(p.id)}">
        <div class="cover">${p.cover ? (Covers.urls.get(p.cover.id) ? `<img alt="" class="in" src="${Covers.urls.get(p.cover.id)}">` : '<img alt="">') : `<div class="type">${esc(p.name)}</div>`}${arr ? `<span class="handle" aria-label="drag ${esc(p.name)}">≡</span>` : ''}</div>
        <div class="card-name">${Tags.html(p.id)}${esc(p.name)}${Tags.star(p.id)}</div>
        <div class="card-sub">${cur && cur.pid === p.id ? '<i class="playing-dot"></i>' : ''}${p.tracks.length} ${p.tracks.length === 1 ? 'song' : 'songs'}${Offline.pinned(p.id) ? ' · offline' : ''}</div>
      </${arr ? 'div' : 'button'}>`).join('');
    if (arr) Arrange.wire(grid);
    $$('.card', grid).forEach(el => {
      const p = lib.projects.find(x => x.id === el.dataset.pid);
      if (!arr) { el.onclick = () => { if (wasHeld(el)) return; UI.project(p.id); };
        longPress(el, () => openItem({ kind: 'project', id: p.id, title: p.name, project: p })); }
      if (p.cover && !Covers.urls.get(p.cover.id)) Covers.url(p.cover).then(u => { const img = $('img', el); if (u && img) { img.onload = () => img.classList.add('in'); img.src = u; } });
    });
  },
  async project(pid, silent = false) {
    const p = lib.projects.find(x => x.id === pid); if (!p) return;
    openPid = pid;
    if (!silent && location.hash !== '#p') history.pushState({ p: pid }, '', '#p');
    $('#proj-name').textContent = p.name;
    const total = p.tracks.reduce((s, t) => s + (durOf(t) || 0), 0);
    $('#proj-sub').textContent = p.tracks.length + (p.tracks.length === 1 ? ' song' : ' songs') + (total >= 60 ? ' · ' + Math.round(total / 60) + ' min' : '');
    const pc = $('#proj-cover');
    const pcKey = p.id + '|' + (p.cover?.id || '') + '|' + p.name;
    if (pc.dataset.k !== pcKey) {
      pc.dataset.k = pcKey; const known = p.cover && Covers.urls.get(p.cover.id);
      pc.innerHTML = `<div class="cover">${p.cover ? (known ? `<img alt="" class="in" src="${known}">` : '<img alt="">') : `<div class="type">${esc(p.name)}</div>`}</div>`;
      if (p.cover && !known) Covers.url(p.cover).then(u => { const img = $('img', pc); if (u && img) { img.onload = () => img.classList.add('in'); img.src = u; } });
    }
    const cur = Player.current(), sort = TrackSort.get(pid), list = TrackSort.apply(pid, p.tracks), field = TrackSort.field(pid) || 'modified';
    const custom = sort.k === 'custom';
    const used = new Set(p.tracks.map(t => Tags.of(t.id).color).filter(Boolean)), anyStar = p.tracks.some(t => Tags.of(t.id).star);
    let f = filterBy[pid] || 'all';
    if ((f === 'star' && !anyStar) || (f !== 'all' && f !== 'star' && !used.has(f))) f = filterBy[pid] = 'all';
    const fl = $('#filters'); fl.hidden = !anyStar && !used.size;
    fl.innerHTML = `<button data-f="all" class="${f === 'all' ? 'on' : ''}">all</button>` + (anyStar ? `<button data-f="star" class="${f === 'star' ? 'on' : ''}">★</button>` : '') +
      Object.keys(COLORS).filter(c => used.has(c)).map(c => `<button data-f="${c}" class="${f === c ? 'on' : ''}" aria-label="${c}"><i class="tag-dot" style="background:${COLORS[c]}"></i></button>`).join('');
    $$('button', fl).forEach(b => b.onclick = () => { filterBy[pid] = b.dataset.f; UI.project(pid, true); });
    const shown = f === 'all' ? list : list.filter(t => f === 'star' ? Tags.of(t.id).star : Tags.of(t.id).color === f);
    const dragOk = custom && f === 'all' && !Sel.on;
    UI._shown = shown; $('#tracks').classList.toggle('selecting', Sel.on);
    $('#btn-sort').innerHTML = ICON.sort + esc(sort.label);
    $('#btn-sort').onclick = () => { openSort(pid); };
    $('#tracks').innerHTML = shown.map((t, i) => `
      <li class="track${cur && cur.id === t.id ? ' now' : ''}${Tags.cls(t.id)}${Sel.on && Sel.ids.has(t.id) ? ' picked' : ''}"${Tags.css(t.id)} data-id="${esc(t.id)}" data-i="${i}">
        <span class="n">${Sel.on ? '<i class="chk"></i>' : String(i + 1).padStart(2, '0')}</span>
        <span class="tt"><span class="t">${Tags.html(t.id)}${esc(t.title)}${Tags.star(t.id)}</span>${t[field] ? `<span class="dt">${field === 'created' ? 'added ' : ''}${fmtDate(t[field])}</span>` : ''}</span>
        <span class="d">${durOf(t) ? fmt(durOf(t)) : ''}</span><i class="state"></i>${dragOk ? '<span class="handle" aria-label="drag to reorder">≡</span>' : ''}</li>`).join('');
    $('#tracks').classList.toggle('custom', dragOk);
    if (dragOk) enableReorder($('#tracks'), (a, b, rows) => { const ids = rows.map(r => r.dataset.id); ids.splice(b, 0, ids.splice(a, 1)[0]); setOrder(pid, ids); }, () => UI.project(pid, true));
    $$('.track').forEach(li => longPress(li, () => { if (Sel.on) return; const t = shown[+li.dataset.i]; openItem({ kind: 'track', id: t.id, title: t.title, track: t }); }));
    $('#btn-add').hidden = DEMO;
    $('#btn-add').onclick = () => { if (needsDrive()) return; addTo = p; $('#pick-audio').value = ''; $('#pick-audio').click(); };
    $$('.track').forEach(li => li.onclick = e => {
      if (e.target.closest('.handle') || wasHeld(li)) return;
      if (Sel.on) { Sel.toggle(li.dataset.id); return; }
      const i = +li.dataset.i;
      if (Player.current()?.id === shown[i].id) { UI.openFull(); return; }
      Player.playList(shown, i, false); UI.markNow();
    });
    $('#btn-play-all').onclick = () => { if (shown.length) { Player.playList(shown, 0, false); UI.markNow(); } };
    $('#btn-shuffle-all').onclick = () => { if (shown.length) { Player.playList(shown, -1, true); UI.markNow(); } };
    $('#btn-pin').onclick = () => Offline.toggle(p);
    UI.pin(p); p.tracks.forEach(t => UI.trackState(t.id)); Lengths.want(p.tracks);
    if (!silent) $('#project').scrollTop = 0;
    if (!silent || $('#project').classList.contains('hidden')) Nav.push();
  },
  closeProject() { Sel.end(true); openPid = null; Nav.pop(); UI.home(); },
  pin(p) { const on = Offline.pinned(p.id), b = $('#btn-pin'); b.innerHTML = on ? ICON.saved : ICON.download; b.classList.toggle('tog', true); b.classList.toggle('on', on);
    b.setAttribute('aria-label', on ? 'saved offline' : 'save offline'); },
  async trackState(id) {
    const li = $(`.track[data-id="${CSS.escape(id)}"]`); if (!li) return;
    const dot = $('.state', li), p = lib?.projects.find(x => x.id === openPid), t = p?.tracks.find(x => x.id === id); if (!t) return;
    if (Files.progress.has(id)) { dot.className = 'state loading'; dot.style.setProperty('--p', Math.round(Files.progress.get(id) * 100) + '%'); return; }
    dot.className = 'state' + ((await Files.keySet()).has(Files.key(t)) ? ' cached' : '');
  },
  markNow() { const cur = Player.current(); $$('.track').forEach(li => li.classList.toggle('now', !!cur && li.dataset.id === cur.id)); },
  async nowPlaying() {
    const t = Player.current(), p = Player.project(); if (!t) return;
    const mini = $('#mini'); mini.hidden = false; requestAnimationFrame(() => mini.classList.remove('hide'));
    $('#mini-title').textContent = t.title; $('#mini-proj').textContent = p?.name || '';
    $('#full-title').textContent = t.title; $('#full-proj').textContent = p?.name || '';
    const fallback = `<div class="type">${esc(p?.name || '')}</div>`;
    const artKey = (p?.id || '') + '|' + (p?.cover?.id || '');
    if ($('#full-art').dataset.k !== artKey) {
      $('#full-art').dataset.k = artKey;
      $('#mini-art').innerHTML = ''; $('#full-art').innerHTML = p?.cover ? '' : fallback;
      if (p?.cover) Covers.url(p.cover).then(u => { if (Player.project() !== p || !u) return;
        $('#mini-art').innerHTML = `<img src="${u}" alt="">`; $('#full-art').innerHTML = `<img src="${u}" alt="">`; });
    }
    UI.markNow(); UI.starBtn(); drawWave(); UI.time(); updateMediaSession(); Queue.render();
    UI.home();
  },
  transport() {
    const playing = !audio.paused && !Player.loading;
    const ico = Player.loading ? ICON.load : playing ? ICON.pause : ICON.play;
    $('#mini-play').innerHTML = ico; $('#btn-play').innerHTML = ico;
    $('#btn-shuffle').classList.toggle('on', Player.shuffle);
    const r = $('#btn-repeat'); r.classList.toggle('on', Player.repeat !== 'off'); r.innerHTML = Player.repeat === 'one' ? ICON.repeat1 : ICON.repeat;
    $('#btn-pitch').classList.toggle('on', Player.pitchFollow);
    $$('#speed-chips button').forEach(b => b.classList.toggle('on', +b.dataset.r === Player.rate));
    $('#t-state').textContent = Player.loading ? 'loading' : '';
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
  },
  time() {
    const d = audio.duration || durOf(Player.current() || {}) || 0, c = scrub.active ? scrub.t : audio.currentTime;
    $('#mini-bar').style.width = d ? (c / d * 100) + '%' : '0';
    $('#t-cur').textContent = fmt(c); $('#t-dur').textContent = fmt(d);
    if (sheetOpen('#full')) drawWave();
    if ('mediaSession' in navigator && d && isFinite(d) && !scrub.active) {
      const now = performance.now(); if (now - (UI._ps || 0) > 1000) { UI._ps = now;
        try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(c, d), playbackRate: audio.playbackRate || 1 }); } catch {} }
    }
  },
  reconnect() {
    const n = $('#notice'); n.hidden = false;
    const t = store.get('auth', null), upgrade = t && !(t.scope || '').split(' ').includes(SCOPE);
    n.innerHTML = (upgrade ? 'musleta needs one re-sign-in to organize your Drive (move, rename, covers, uploads).' : 'refreshing and editing need a quick re-sign-in. playback isn’t affected.') +
      ' <button class="txt" id="btn-reauth"><b>' + (upgrade ? 'sign in' : 'reconnect') + '</b></button>';
    $('#btn-reauth').onclick = () => Auth.begin(false);
  },
  openFull() { openSheet('#full'); requestAnimationFrame(drawWave); },
  allState() {
    const el = $('#set-all-state'); if (!el) return;
    const pr = Offline.progress;
    el.textContent = pr ? `${pr.done} / ${pr.total}` : store.get('pinAll', false) ? 'on ✓' : 'off';
  },
  starBtn() { const t = Player.current(), b = $('#full-star'); if (!t) return; const on = !!Tags.of(t.id).star;
    b.innerHTML = on ? ICON.starfill : ICON.star; b.classList.toggle('on', on); },
};
Files.listeners.add(id => UI.trackState(id));

/* ---------- waveform drawing + scrubbing ---------- */
const canvas = $('#wave'); const scrub = { active: false, t: 0 };
function drawWave() {
  const t = Player.current(); const r = canvas.getBoundingClientRect(); if (!r.width) return;
  const dpr = devicePixelRatio || 1; if (canvas.width !== Math.round(r.width * dpr)) { canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr); }
  const x = canvas.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, r.width, r.height);
  const peaks = (t && Wave.get(t)) || null, n = Wave.BARS, gap = 1.5, bw = (r.width - gap * (n - 1)) / n;
  const d = audio.duration || durOf(t || {}) || 0, frac = d ? (scrub.active ? scrub.t : audio.currentTime) / d : 0;
  const fg = getComputedStyle(document.body).color;
  for (let i = 0; i < n; i++) {
    const v = peaks ? Math.max(4, peaks[i]) / 100 : 0.06, h = Math.max(1.5, v * r.height);
    x.globalAlpha = (i + 0.5) / n <= frac ? 1 : 0.22; x.fillStyle = fg;
    x.fillRect(i * (bw + gap), (r.height - h) / 2, bw, h);
  }
}
function scrubAt(e) { const r = canvas.getBoundingClientRect(); const d = audio.duration || 0;
  scrub.t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * d; UI.time(); drawWave(); }
canvas.addEventListener('pointerdown', e => { if (!audio.duration) return; scrub.active = true; canvas.setPointerCapture(e.pointerId); scrubAt(e); });
canvas.addEventListener('pointermove', e => { if (scrub.active) scrubAt(e); });
const endScrub = () => { if (!scrub.active) return; audio.currentTime = scrub.t; scrub.active = false; UI.time(); };
canvas.addEventListener('pointerup', endScrub); canvas.addEventListener('pointercancel', endScrub);

/* ---------- sheets (drag down to close) ---------- */
const sheetOpen = s => $(s).classList.contains('open');
function scrimSync() {
  const any = $$('.sheet.open').length > 0, over = sheetOpen('#full') && ($$('#tagsheet.open, #settings.open').length > 0);
  $('#scrim').classList.toggle('on', any); $('#scrim').classList.toggle('top', over);
}
function openSheet(s) { $(s).classList.add('open'); $(s).setAttribute('aria-hidden', 'false'); scrimSync(); }
function closeSheet(s) { const el = $(s); el.classList.remove('open'); el.style.transform = ''; el.setAttribute('aria-hidden', 'true');
  scrimSync(); }
function draggable(sheetSel, handles) {
  const el = $(sheetSel); let y0 = null, dy = 0, t0 = 0;
  handles.forEach(h => {
    h.addEventListener('pointerdown', e => { y0 = e.clientY; dy = 0; t0 = performance.now(); el.classList.add('dragging'); h.setPointerCapture(e.pointerId); });
    h.addEventListener('pointermove', e => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); el.style.transform = `translateY(${dy}px)`; });
    const end = () => { if (y0 == null) return; el.classList.remove('dragging'); const v = dy / (performance.now() - t0);
      if (dy > 110 || v > 0.6) closeSheet(sheetSel); else el.style.transform = ''; y0 = null; };
    h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
  });
}
draggable('#full', [$('#full-grab'), $('#full-art')]);
draggable('#settings', [$('#settings-grab')]);
draggable('#tagsheet', [$('#tag-grab')]);
$('#scrim').onclick = () => { if (sheetOpen('#tagsheet')) { closeItem(); return; } if (sheetOpen('#settings')) { closeSheet('#settings'); return; } closeSheet('#full'); closeSheet('#settings'); };
$('#full-opts').onclick = () => { const t = Player.current(); if (t) openItem({ kind: 'track', id: t.id, title: t.title, track: t }); };
$('#full-star').onclick = () => { const t = Player.current(); if (!t) return; Tags.set(t.id, { star: !Tags.of(t.id).star }); UI.starBtn();
  if (openPid) UI.project(openPid, true); };

/* ---------- wiring ---------- */
$('#mini-open').onclick = e => { if (e.target.closest('button')) return; UI.openFull(); };
$('#mini-play').onclick = () => Player.toggle();
$('#mini-next').onclick = () => Player.next();
$('#mini-next').innerHTML = ICON.next; $('#btn-next').innerHTML = ICON.next; $('#btn-prev').innerHTML = ICON.prev;
$('#btn-play').onclick = () => Player.toggle();
$('#btn-next').onclick = () => Player.next();
$('#btn-prev').onclick = () => Player.prev();
$('#btn-shuffle').onclick = () => { Player.setShuffle(!Player.shuffle); UI.transport(); };
$('#btn-repeat').onclick = () => { Player.cycleRepeat(); UI.transport(); };
$('#btn-pitch').onclick = () => { Player.pitchFollow = !Player.pitchFollow; store.set('pitchFollow', Player.pitchFollow); Player.applyRate(); UI.transport();
  toast(Player.pitchFollow ? 'pitch now follows speed (sped up / slowed)' : 'pitch stays the same at any speed'); };
$('#speed-chips').innerHTML = [0.75, 0.85, 1, 1.15, 1.25, 1.5].map(r => `<button data-r="${r}">${r}×</button>`).join('');
$$('#speed-chips button').forEach(b => b.onclick = () => { Player.rate = +b.dataset.r; store.set('rate', Player.rate); Player.applyRate(); UI.transport(); });
$('#btn-back').onclick = () => history.state?.p ? history.back() : UI.closeProject();
window.addEventListener('popstate', () => { if (openPid) UI.closeProject(); });
$('#btn-refresh').onclick = () => refresh(true);
$('#btn-new').onclick = () => { if (needsDrive()) return; if (!lib) return toast('connect Drive first'); openItem({ kind: 'new', id: null, title: 'new project', mode: 'newproject' }); };
$('#btn-settings').onclick = async () => {
  $('#set-root').value = store.get('root', '') || CFG.ROOT_FOLDER;
  $('#set-account').textContent = (DEMO ? 'demo mode' : (store.get('email', '') ? 'signed in as ' + store.get('email', '') : '')) + ' · ' + BUILD;
  $('#set-usage').textContent = '…'; UI.allState(); openSheet('#settings');
  $$('#set-cap button').forEach(b => b.classList.toggle('on', +b.dataset.cap === Temp.cap()));
  try { const est = await navigator.storage.estimate(); $('#set-usage').textContent = (est.usage / 1e6).toFixed(0) + ' MB'; } catch { $('#set-usage').textContent = '—'; }
  try { $('#set-persist').textContent = (await navigator.storage.persisted()) ? 'yes' : 'not granted'; } catch { $('#set-persist').textContent = 'unknown'; }
};
$('#set-root').addEventListener('change', e => { const v = e.target.value.trim(); if (!v) return; store.set('root', v); store.del('lib'); lib = null; closeSheet('#settings'); refresh(true); });
$('#btn-hsort').onclick = () => openSort(HOME);
$('#btn-arrange').onclick = () => Arrange.start();
$('#arr-done').onclick = () => Arrange.end();
$('#set-all').onclick = () => Offline.setAll(!store.get('pinAll', false));
$$('#set-cap button').forEach(b => b.onclick = async () => { store.set('tempCap', +b.dataset.cap); $$('#set-cap button').forEach(x => x.classList.toggle('on', x === b));
  if (!Temp.cap()) await Temp.clear(); else await Temp.evict(); });
$('#btn-clear-cache').onclick = async () => { await Temp.clear(); toast('cache cleared (downloads kept)'); try { const est = await navigator.storage.estimate(); $('#set-usage').textContent = (est.usage / 1e6).toFixed(0) + ' MB'; } catch {} };
$('#btn-clear').onclick = async () => { await Files.clear(); store.set('pinned', []); store.set('pinAll', false); UI.allState(); toast('downloads cleared'); $('#set-usage').textContent = '0 MB'; UI.home(); if (openPid) UI.project(openPid, true); };
$('#btn-signout').onclick = () => { Auth.signOut(); store.del('lib'); lib = DEMO ? Demo.lib() : null; closeSheet('#settings'); UI.home(); };
window.addEventListener('resize', drawWave);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !DEMO && lib && Auth.token() && Date.now() - (lib.scanned || 0) > 5 * 60e3) refresh(); });

/* ---------- boot ---------- */
paintIcons(); $$('.pill [data-icon]').forEach(i => { i.innerHTML = ICON[i.dataset.icon]; });
UI.transport();
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !DEMO_PREVIEW()) navigator.serviceWorker.register('sw.js').catch(() => {});
function DEMO_PREVIEW() { return /claudeusercontent|claude\.ai/.test(location.hostname); }

if (!DEMO) {
  const r = Auth.consumeRedirect();
  if (r?.error && r.error !== 'state_mismatch') { if (r.error === 'interaction_required' || r.error === 'login_required' || r.error === 'consent_required') store.del('signed_in'); }
  if (r?.error === 'access_denied') toast('Google sign-in was cancelled');
}
if (location.hostname === 'localhost') window.__m = { Player, Temp, Files, store, UI }; // local testing only
UI.home();
Stream.sendToken();
Session.restore();
navigator.serviceWorker?.ready.then(() => Stream.sendToken());
refresh();
})();
