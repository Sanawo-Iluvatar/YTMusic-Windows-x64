'use strict';
/*
 * YouTube Music pour Windows — processus principal
 *  - fenêtre « moteur » cachée : music.youtube.com (connexion, API, lecture audio)
 *  - fenêtre principale : interface maison (src/ui)
 *  - overlay : mini-lecteur permanent, redimensionnable, toujours au premier plan (src/overlay)
 *  - la file d'attente est gérée ici, c'est la seule source de vérité
 */
const { app, BrowserWindow, ipcMain, globalShortcut, Tray, Menu, nativeImage, session, shell, net, screen, clipboard, Notification } = require('electron');
const path = require('path');
const fs = require('fs');

const MOCK = process.env.YTM_MOCK === '1';
const HOME_URL = 'https://music.youtube.com/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';
const ROOT = path.join(__dirname, '..');
const ICON = path.join(ROOT, 'assets', 'icon.png');

// Google refuse la connexion si on se présente comme Electron/Chromium
// (et on laisse les touches multimédia à l'appli, pour éviter un double déclenchement)
app.commandLine.appendSwitch('disable-features', 'UserAgentClientHint,HardwareMediaKeyHandling');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

/* ================= Réglages ================= */
const DEFAULTS = {
  accent: '#ff2d46', overlayKey: 'Control+Alt+M', closeToTray: true, startWithWindows: false,
  overlayAutoHide: true, notifications: false, volume: 80, muted: false,
  bounds: { width: 1360, height: 860 }, maximized: false, overlayPos: null, overlayPinned: false,
  overlayVisible: false, overlayBounds: null, overlayOnTop: true,
  sidebarCollapsed: false, rightPanel: null,
};
let settings = { ...DEFAULTS };
const file = (n) => path.join(app.getPath('userData'), n);
function loadJSON(n, d) { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return d; } }
const saveSettings = debounce(() => { try { fs.writeFileSync(file('reglages.json'), JSON.stringify(settings)); } catch {} }, 400);
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

/* ================= Fenêtres ================= */
let engine, mainWin, overlay, tray, quitting = false;
let engineReady = null, engineReadyResolve;
const resetEngineReady = () => { engineReady = new Promise((r) => (engineReadyResolve = r)); };
resetEngineReady();

const ENGINE_SRC = fs.readFileSync(path.join(__dirname, 'engine.js'), 'utf8');

function createEngine() {
  engine = new BrowserWindow({
    show: false, width: 520, height: 720, title: 'Connexion à YouTube Music', icon: ICON, autoHideMenuBar: true,
    backgroundColor: '#0f0f0f',
    webPreferences: { partition: 'persist:ytm', contextIsolation: true, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  engine.webContents.setUserAgent(UA);
  engine.webContents.setAudioMuted(false);
  engine.webContents.setWindowOpenHandler(({ url }) => { engine.loadURL(url); return { action: 'deny' }; });
  const inject = async () => {
    const url = engine.webContents.getURL();
    if (!url.startsWith('https://music.youtube.com')) return;
    try {
      await engine.webContents.executeJavaScript(ENGINE_SRC);
      await waitFor(() => engine.webContents.executeJavaScript('!!document.getElementById("movie_player")'), 15000);
      await engine.webContents.executeJavaScript(`__ytm.player.volume(${settings.volume}); ${settings.muted ? '__ytm.player.mute(true)' : ''}`);
      engineReadyResolve(true);
      if (engine.isVisible()) { engine.hide(); broadcast('auth', await safeApi('status')); }
      broadcast('engine', { ready: true });
    } catch (e) { console.error('injection', e); }
  };
  engine.webContents.on('did-finish-load', inject);
  engine.webContents.on('did-navigate', (e, url) => {
    if (!url.startsWith('https://music.youtube.com')) resetEngineReady();
    // Google refuse les connexions dans les applis : on bascule sur l'import depuis le navigateur
    if (/accounts\.google\.com\/.*(rejected|disallowed|unsupported)/i.test(url)) {
      engine.hide(); engine.loadURL(HOME_URL);
      showMain(); broadcast('login-blocked', {});
    }
  });
  engine.webContents.on('render-process-gone', () => { resetEngineReady(); setTimeout(() => engine.loadURL(HOME_URL), 1000); });
  engine.on('close', (e) => { if (!quitting) { e.preventDefault(); engine.hide(); if (!engine.webContents.getURL().startsWith('https://music.youtube.com')) engine.loadURL(HOME_URL); } });
  // la page de consentement des cookies : on refuse tout automatiquement (option la plus respectueuse)
  engine.webContents.on('did-finish-load', () => {
    if (engine.webContents.getURL().startsWith('https://consent.')) {
      engine.webContents.executeJavaScript(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/tout refuser|reject all/i.test(x.textContent)); b&&b.click(); })()`).catch(() => {});
    }
  });
  engine.loadURL(HOME_URL);
}

async function waitFor(fn, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (await fn()) return true; } catch {} await sleep(250); }
  throw new Error('délai dépassé');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function createMain() {
  const b = settings.bounds || DEFAULTS.bounds;
  mainWin = new BrowserWindow({
    ...b, minWidth: 900, minHeight: 600, show: false, title: 'YouTube Music', icon: ICON, backgroundColor: '#000000',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#000000', symbolColor: '#b3b3b3', height: 64 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  if (settings.maximized) mainWin.maximize();
  mainWin.loadFile(path.join(__dirname, 'ui', 'index.html'));
  mainWin.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) mainWin.show(); });
  const keep = debounce(() => { if (!mainWin.isMaximized() && !mainWin.isMinimized()) settings.bounds = mainWin.getBounds(); settings.maximized = mainWin.isMaximized(); saveSettings(); }, 300);
  mainWin.on('resize', keep); mainWin.on('move', keep);
  mainWin.on('close', (e) => { if (!quitting && settings.closeToTray) { e.preventDefault(); mainWin.hide(); } });
  mainWin.on('closed', () => { if (!quitting) { quitting = true; app.quit(); } });
  mainWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  mainWin.webContents.on('will-navigate', (e) => e.preventDefault());
  updateThumbar();
}

function createOverlay() {
  const wa = screen.getPrimaryDisplay().workArea;
  const b = settings.overlayBounds || { width: 380, height: 600, x: wa.x + wa.width - 404, y: wa.y + 24 };
  overlay = new BrowserWindow({
    ...b, minWidth: 280, minHeight: 96, show: false, frame: false, transparent: false, resizable: true, maximizable: false,
    minimizable: false, fullscreenable: false, skipTaskbar: !!settings.overlayOnTop, alwaysOnTop: settings.overlayOnTop, backgroundColor: '#121212',
    roundedCorners: true, title: 'Overlay YouTube Music', icon: ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  if (settings.overlayOnTop) overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.loadFile(path.join(__dirname, 'overlay', 'overlay.html'));
  const keep = debounce(() => { if (!overlay.isDestroyed()) { settings.overlayBounds = overlay.getBounds(); saveSettings(); } }, 300);
  overlay.on('resize', keep); overlay.on('move', keep);
  overlay.on('close', (e) => { if (!quitting) { e.preventDefault(); hideOverlay(); } });
  overlay.once('ready-to-show', () => { if (settings.overlayVisible) showOverlay(); });
}
function showOverlay() {
  if (!overlay) return;
  // si l'overlay est hors de tous les écrans (écran débranché…), on le ramène sur l'écran principal
  const b = overlay.getBounds();
  const onScreen = screen.getAllDisplays().some((d) => { const w = d.workArea; return b.x + 60 > w.x && b.x < w.x + w.width - 60 && b.y + 20 > w.y && b.y < w.y + w.height - 40; });
  if (!onScreen) { const w = screen.getPrimaryDisplay().workArea; overlay.setPosition(w.x + w.width - b.width - 24, w.y + 24); }
  overlay.showInactive();
  lastTrayKey = ''; setTimeout(updateTray, 0);
  overlay.webContents.send('overlay', { visible: true });
  if (!settings.overlayVisible) { settings.overlayVisible = true; saveSettings(); }
}
function hideOverlay() { if (!overlay) return; overlay.hide(); lastTrayKey = ''; setTimeout(updateTray, 0); overlay.webContents.send('overlay', { visible: false }); settings.overlayVisible = false; saveSettings(); }
// s'il est caché derrière d'autres fenêtres (pas au premier plan), le bouton le ramène devant au lieu de le masquer
function toggleOverlay() {
  if (!overlay) return;
  if (!overlay.isVisible()) return showOverlay();
  if (!settings.overlayOnTop && !overlay.isFocused()) { overlay.show(); overlay.moveTop(); overlay.focus(); return; }
  hideOverlay();
}
function applyOverlayOnTop() {
  if (!overlay) return;
  const on = !!settings.overlayOnTop;
  overlay.setAlwaysOnTop(on, 'screen-saver');
  overlay.setSkipTaskbar(on);            // pas au premier plan → visible dans la barre des tâches pour le retrouver
  if (overlay.isVisible()) { overlay.show(); overlay.moveTop(); }
}
function showMain(route) {
  if (!mainWin) return;
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show(); mainWin.focus();
  if (route) mainWin.webContents.send('navigate', route);
}

function broadcast(ch, data) {
  for (const w of [mainWin, overlay]) if (w && !w.isDestroyed()) w.webContents.send(ch, data);
}

/* ================= API (whitelist) ================= */
const API = ['status', 'account', 'history', 'home', 'browse', 'search', 'suggest', 'next', 'nextCont', 'lyrics', 'like', 'moods', 'libraryPlaylists', 'library', 'addToPlaylist', 'subscribe'];
let mock = null;
async function safeApi(method, ...args) {
  if (!API.includes(method)) throw new Error('méthode inconnue');
  if (MOCK) { mock = mock || require('./mock'); return mock(method, ...args); }
  await Promise.race([engineReady, sleep(20000).then(() => { throw new Error('YouTube Music ne répond pas'); })]);
  return engine.webContents.executeJavaScript(`__ytm.api.${method}(...${JSON.stringify(args)})`);
}
const playerCmd = (js) => (MOCK ? Promise.resolve(null) : engineReady.then(() => engine.webContents.executeJavaScript(`__ytm.player.${js}`)));

/* ================= Écoutés récemment ================= */
let recent = [];
const kindOfId = (id) => /^UC/.test(id) ? 'artist' : /^MPRE/.test(id) ? 'album' : 'playlist';
function addRecent(t) {
  const src = Q.source;
  let e;
  if (src?.route?.id) e = { key: src.route.id, type: src.type || kindOfId(src.route.id), title: String(src.title || '').replace(/^Radio · /, ''), browseId: src.route.id, thumb: src.thumb || t.thumb, subtitle: src.type === 'artist' || kindOfId(src.route.id) === 'artist' ? 'Artiste' : (src.subtitle || '') };
  else e = { key: 'v:' + t.videoId, ...trackLite(t), type: 'song', subtitle: t.artistText };
  if (recent[0]?.key === e.key) return;
  recent = [e, ...recent.filter((x) => x.key !== e.key)].slice(0, 30);
  saveRecent(); broadcast('recent', recent);
}
const saveRecent = debounce(() => { try { fs.writeFileSync(file('recents.json'), JSON.stringify(recent)); } catch {} }, 1000);

/* ================= File d'attente & lecture ================= */
const Q = {
  items: [], index: -1, original: null, shuffle: false, repeat: 'off',
  source: null,          // { title, route } : d'où vient la lecture
  radio: null,           // { playlistId, cont } pour prolonger automatiquement
};
const P = { playing: false, t: 0, d: 0, ad: false, buffering: false, vol: settings.volume, muted: false, like: 'INDIFFERENT', lyricsId: null, at: 0 };
let loadedId = null, endedFor = null, lastT = -1, stuckCount = 0, loadedAt = 0;

const current = () => Q.items[Q.index] || null;
const trackLite = (t) => t && ({ videoId: t.videoId, title: t.title, artistText: t.artistText, artists: t.artists, album: t.album, duration: t.duration, thumb: t.thumb, explicit: t.explicit, video: t.video, uid: t.uid });
let uidSeq = 1;
const withUid = (list) => list.filter((t) => t && t.videoId).map((t) => ({ ...t, uid: uidSeq++ }));

function sendQueue() {
  broadcast('queue', { items: Q.items.map(trackLite), index: Q.index, shuffle: Q.shuffle, repeat: Q.repeat, source: Q.source });
  persistQueue();
}
const persistQueue = debounce(() => {
  try { fs.writeFileSync(file('file-attente.json'), JSON.stringify({ items: Q.items.slice(Math.max(0, Q.index - 50), Q.index + 300).map(trackLite), index: Math.min(Q.index, 50), shuffle: Q.shuffle, repeat: Q.repeat, source: Q.source, radio: Q.radio, t: P.t })); } catch {}
}, 1500);
function sendPlayer() {
  broadcast('player', { playing: P.playing, t: P.t, d: P.d, ad: P.ad, buffering: P.buffering, vol: P.vol, muted: P.muted, like: P.like, lyricsId: P.lyricsId, at: Date.now(), track: trackLite(current()) });
}

async function loadIndex(i, { autoplay = true } = {}) {
  if (i < 0 || i >= Q.items.length) return;
  Q.index = i;
  const t = current();
  loadedId = t.videoId; endedFor = null; lastT = -1; stuckCount = 0; loadedAt = Date.now();
  Object.assign(P, { t: 0, d: parseDur(t.duration), playing: autoplay, like: 'INDIFFERENT', lyricsId: null, ad: false });
  sendQueue(); sendPlayer(); updateTray(); updateThumbar();
  if (autoplay) await playerCmd(`load(${JSON.stringify(t.videoId)})`);
  else await playerCmd(`load(${JSON.stringify(t.videoId)})`).then(() => sleep(600)).then(() => playerCmd('pause()'));
  notifyTrack(t);
  if (autoplay) addRecent(t);
  // infos du titre (j'aime, paroles) + prolongation de la radio
  safeApi('next', t.videoId).then((n) => {
    if (current() !== t) return;
    P.like = n.like || 'INDIFFERENT'; P.lyricsId = n.lyricsId || null; sendPlayer();
  }).catch(() => {});
  if (Q.index >= Q.items.length - 3) extendRadio();
}
let extending = false;
async function extendRadio() {
  if (extending || !Q.radio?.cont) return;
  extending = true;
  try {
    const r = await safeApi('nextCont', Q.radio.playlistId, Q.radio.cont);
    Q.radio.cont = r.cont;
    const have = new Set(Q.items.map((x) => x.videoId));
    const add = withUid(r.items.filter((x) => !have.has(x.videoId)));
    Q.items.push(...add); if (Q.original) Q.original.push(...add);
    sendQueue();
  } catch {} finally { extending = false; }
}
function parseDur(s) { if (!s) return 0; return s.split(':').reduce((a, b) => a * 60 + (+b || 0), 0); }

const queue = {
  // lit une liste (album, playlist, résultats) à partir de l'élément i
  async playList(list, i = 0, source = null) {
    Q.items = withUid(list); Q.original = null; Q.shuffle = false; Q.source = source; Q.radio = null;
    const start = Math.max(0, Math.min(i, Q.items.length - 1));
    await loadIndex(start);
  },
  // lit à partir d'un lien YouTube (titre seul → radio, playlist → toute la playlist)
  async playEndpoint(nav, source = null, opts = {}) {
    const videoId = nav.videoId;
    const playlistId = nav.playlistId || (videoId ? 'RDAMVM' + videoId : undefined);
    const params = nav.params || (videoId && !nav.playlistId ? 'wAEB' : undefined);
    const r = await safeApi('next', videoId, playlistId, params);
    if (!r.items.length) throw new Error('Rien à lire ici');
    Q.items = withUid(r.items); Q.original = null; Q.shuffle = false; Q.source = source;
    Q.radio = r.cont ? { playlistId: r.playlistId || playlistId, cont: r.cont } : null;
    let start = Math.max(0, r.items.findIndex((x) => x.selected));
    if (videoId) { const j = r.items.findIndex((x) => x.videoId === videoId); if (j >= 0) start = j; }
    if (opts.shuffle) { Q.index = -1; queue.setShuffle(true, true); start = 0; }
    await loadIndex(start);
  },
  async playSong(track, source = null) { return queue.playEndpoint({ videoId: track.videoId }, source || { title: 'Radio · ' + track.title }); },
  next(auto = false) {
    if (!Q.items.length) return;
    if (auto && Q.repeat === 'one') { endedFor = null; stuckCount = 0; lastT = -1; P.t = 0; sendPlayer(); playerCmd('seek(0)'); playerCmd('play()'); return; }
    if (Q.index < Q.items.length - 1) return loadIndex(Q.index + 1);
    if (Q.radio?.cont) return extendRadio().then(() => Q.index < Q.items.length - 1 && loadIndex(Q.index + 1));
    if (Q.repeat === 'all') return loadIndex(0);
    P.playing = false; sendPlayer(); playerCmd('pause()');
  },
  prev() {
    if (P.t > 4 || Q.index <= 0) { playerCmd('seek(0)'); P.t = 0; sendPlayer(); return; }
    loadIndex(Q.index - 1);
  },
  jump(i) { return loadIndex(i); },
  toggle() {
    if (!current()) return;
    if (loadedId !== current().videoId) return loadIndex(Q.index);
    P.playing = !P.playing; sendPlayer(); updateTray(); updateThumbar();
    playerCmd(P.playing ? 'play()' : 'pause()');
  },
  play() { if (current()) { P.playing = true; sendPlayer(); playerCmd('play()'); } },
  pause() { P.playing = false; sendPlayer(); playerCmd('pause()'); },
  seek(t) { if (P.ad) return; P.t = t; P.at = Date.now(); sendPlayer(); playerCmd(`seek(${+t})`); },
  volume(v) { P.vol = Math.max(0, Math.min(100, +v)); P.muted = false; settings.volume = P.vol; settings.muted = false; saveSettings(); sendPlayer(); playerCmd(`volume(${P.vol})`); },
  mute(m) { P.muted = m == null ? !P.muted : !!m; settings.muted = P.muted; saveSettings(); sendPlayer(); playerCmd(`mute(${P.muted})`); },
  setShuffle(on, silent) {
    on = on == null ? !Q.shuffle : !!on;
    if (on === Q.shuffle && !silent) return;
    const cur = current();
    if (on) {
      Q.original = Q.items.slice();
      const rest = Q.items.filter((x, i) => i !== Q.index);
      for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      Q.items = cur ? [cur, ...rest] : rest; Q.index = cur ? 0 : -1;
    } else if (Q.original) {
      Q.items = Q.original; Q.original = null; Q.index = Math.max(0, Q.items.findIndex((x) => x.uid === cur?.uid));
    }
    Q.shuffle = on; if (!silent) sendQueue();
  },
  setRepeat(mode) { Q.repeat = mode || (Q.repeat === 'off' ? 'all' : Q.repeat === 'all' ? 'one' : 'off'); sendQueue(); },
  addNext(tracks) { const add = withUid([].concat(tracks)); Q.items.splice(Q.index + 1, 0, ...add); if (Q.original) Q.original.push(...add); if (Q.index < 0) loadIndex(0); else sendQueue(); },
  add(tracks) { const add = withUid([].concat(tracks)); Q.items.push(...add); if (Q.original) Q.original.push(...add); if (Q.index < 0) loadIndex(0); else sendQueue(); },
  remove(uid) {
    const i = Q.items.findIndex((x) => x.uid === uid); if (i < 0 || i === Q.index) return;
    Q.items.splice(i, 1); if (i < Q.index) Q.index--; if (Q.original) Q.original = Q.original.filter((x) => x.uid !== uid); sendQueue();
  },
  move(uid, to) {
    const i = Q.items.findIndex((x) => x.uid === uid); if (i < 0) return;
    if (i < to) to--;
    const [it] = Q.items.splice(i, 1); Q.items.splice(to, 0, it);
    const cur = Q.items.findIndex((x) => x.uid === (i === Q.index ? uid : current()?.uid));
    Q.index = i === Q.index ? to : (cur >= 0 ? cur : Q.index);
    sendQueue();
  },
  clear() { const cur = current(); Q.items = cur ? [cur] : []; Q.index = cur ? 0 : -1; Q.original = null; Q.radio = null; sendQueue(); },
  async like(status) {
    const t = current(); if (!t) return;
    const s = status || (P.like === 'LIKE' ? 'INDIFFERENT' : 'LIKE');
    const before = P.like; P.like = s; sendPlayer();
    try { await safeApi('like', t.videoId, s); } catch (e) { P.like = before; sendPlayer(); broadcast('toast', { text: 'Connecte-toi pour aimer des titres' }); }
  },
};

// boucle d'état : lit la position du lecteur, détecte la fin d'un titre
async function poll() {
  if (MOCK || !engine) return;
  try {
    const s = await engine.webContents.executeJavaScript('window.__ytm ? __ytm.player.state() : null');
    if (s && current()) {
      const mine = s.id === loadedId;
      const playing = s.s === 1 || s.s === 3;
      const changed = Math.abs(s.t - P.t) > 1.2 || playing !== P.playing || s.ad !== P.ad || (s.d && Math.abs(s.d - P.d) > 1);
      if (mine || s.ad) {
        P.t = s.ad ? 0 : s.t; if (!s.ad && s.d) P.d = s.d; P.ad = s.ad; P.buffering = s.s === 3;
        if (s.s === 1 || s.s === 2) P.playing = s.s === 1;
        P.vol = s.vol; P.muted = s.muted;
      }
      // fin du titre : état « terminé », ou position bloquée tout au bout
      if (mine && !s.ad && endedFor !== loadedId) {
        const atEnd = s.d > 0 && s.t >= s.d - 0.6;
        if (atEnd && Math.abs(s.t - lastT) < 0.01) stuckCount++; else stuckCount = 0;
        if (s.s === 0 || (atEnd && stuckCount >= 2)) { endedFor = loadedId; queue.next(true); }
      }
      // titre illisible (indisponible dans le pays, supprimé…) ou bloqué au chargement
      const unplayable = s.err && s.err !== 'OK' && Date.now() - loadedAt > 2500;
      if (mine && !s.ad && endedFor !== loadedId && P.playing && (unplayable || (s.s === -1 && Date.now() - loadedAt > 15000))) {
        endedFor = loadedId;
        broadcast('toast', { text: `« ${current().title} » est indisponible, titre suivant` });
        queue.next();
      }
      lastT = s.t;
      if (changed) { sendPlayer(); updateThumbar(); updateTray(); }
    }
  } catch {}
  setTimeout(poll, 400);
}

/* ================= Couleur dominante d'une pochette ================= */
const colorCache = new Map();
async function dominantColor(url) {
  if (!url || !/^https:\/\//.test(url)) return null;
  if (colorCache.has(url)) return colorCache.get(url);
  try {
    const small = url.replace(/=w\d+-h\d+[^&]*$/, '=w64-h64').replace(/=s\d+$/, '=s64');
    const res = await net.fetch(small, { session: session.fromPartition('persist:ytm') });
    const img = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer())).resize({ width: 24, height: 24, quality: 'good' });
    const px = img.toBitmap(); // BGRA
    let best = null, bins = new Map();
    for (let i = 0; i < px.length; i += 4) {
      const b = px[i], g = px[i + 1], r = px[i + 2];
      const max = Math.max(r, g, b), min = Math.min(r, g, b), sat = max ? (max - min) / max : 0, lum = (max + min) / 2;
      if (lum < 25 || lum > 235) continue;
      const key = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5);
      const e = bins.get(key) || { r: 0, g: 0, b: 0, n: 0, w: 0 };
      e.r += r; e.g += g; e.b += b; e.n++; e.w += 0.4 + sat * 1.6;
      bins.set(key, e);
    }
    for (const e of bins.values()) if (!best || e.w > best.w) best = e;
    let c = best ? [best.r / best.n, best.g / best.n, best.b / best.n] : [83, 83, 83];
    // couleur exploitable en fond : saturée mais pas trop claire
    const [h, s, l] = rgb2hsl(...c);
    const out = hsl2rgb(h, Math.min(0.75, s * 1.1 + 0.05), Math.max(0.22, Math.min(0.42, l)));
    const hex = '#' + out.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
    colorCache.set(url, hex);
    return hex;
  } catch { return null; }
}
function rgb2hsl(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2; if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; } return [h, s, l]; }
function hsl2rgb(h, s, l) { const f = (p, q, t) => { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; }; if (!s) return [l * 255, l * 255, l * 255]; const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255]; }

/* ================= Barre des tâches, zone de notification, touches ================= */
const icons = {};
const ico = (n) => (icons[n] = icons[n] || nativeImage.createFromPath(path.join(ROOT, 'assets', 'thumbar', n + '.png')));
function updateThumbar() {
  if (!mainWin || process.platform !== 'win32') return;
  try {
    mainWin.setThumbarButtons([
      { tooltip: 'Précédent', icon: ico('prev'), click: () => queue.prev() },
      { tooltip: P.playing ? 'Pause' : 'Lecture', icon: ico(P.playing ? 'pause' : 'play'), click: () => queue.toggle() },
      { tooltip: 'Suivant', icon: ico('next'), click: () => queue.next() },
    ]);
  } catch {}
}
let lastTrayKey = '';
function updateTray() {
  if (!tray) return;
  const t = current();
  const key = (t?.uid || '') + P.playing;
  if (key === lastTrayKey) return; lastTrayKey = key;
  tray.setToolTip(t ? `${t.title} — ${t.artistText || ''}`.slice(0, 127) : 'YouTube Music');
  tray.setContextMenu(Menu.buildFromTemplate([
    ...(t ? [{ label: `${t.title}`.slice(0, 60), enabled: false }, { type: 'separator' }] : []),
    { label: P.playing ? 'Pause' : 'Lecture', click: () => queue.toggle() },
    { label: 'Suivant', click: () => queue.next() },
    { label: 'Précédent', click: () => queue.prev() },
    { type: 'separator' },
    { label: overlay?.isVisible() ? "Masquer l'overlay" : "Afficher l'overlay", click: () => { overlay?.isVisible() ? hideOverlay() : showOverlay(); lastTrayKey = ''; updateTray(); } },
    { label: 'Ouvrir YouTube Music', click: () => showMain() },
    { type: 'separator' },
    { label: 'Quitter', click: () => { quitting = true; app.quit(); } },
  ]));
}
const prettyKey = (k) => k.replace('CommandOrControl', 'Ctrl').replace('Control', 'Ctrl').replace(/\+/g, ' + ');
function registerKeys() {
  globalShortcut.unregisterAll();
  const ok = {};
  safeReg('MediaPlayPause', () => queue.toggle());
  safeReg('MediaNextTrack', () => queue.next());
  safeReg('MediaPreviousTrack', () => queue.prev());
  return ok;
}
function safeReg(k, fn) { try { return globalShortcut.register(k, fn); } catch { return false; } }
let lastNotified = null;
function notifyTrack(t) {
  if (!settings.notifications || !Notification.isSupported() || lastNotified === t.uid) return;
  if (mainWin?.isFocused()) return;
  lastNotified = t.uid;
  try { new Notification({ title: t.title, body: t.artistText || '', silent: true, icon: ICON }).show(); } catch {}
}

/* ================= IPC ================= */
function setupIpc() {
  ipcMain.handle('api', (e, method, ...args) => safeApi(method, ...args));
  ipcMain.handle('color', (e, url) => dominantColor(url));
  ipcMain.handle('getRecent', () => recent);
  ipcMain.handle('getState', () => ({
    queue: { items: Q.items.map(trackLite), index: Q.index, shuffle: Q.shuffle, repeat: Q.repeat, source: Q.source },
    player: { playing: P.playing, t: P.t, d: P.d, ad: P.ad, vol: P.vol, muted: P.muted, like: P.like, lyricsId: P.lyricsId, at: Date.now(), track: trackLite(current()) },
    settings, mock: MOCK, version: app.getVersion(), keyLabel: prettyKey(settings.overlayKey),
  }));
  ipcMain.handle('cmd', async (e, name, ...args) => {
    if (!Object.prototype.hasOwnProperty.call(queue, name)) throw new Error('commande inconnue');
    return queue[name](...args);
  });
  ipcMain.handle('settings', (e, patch) => {
    const allowed = Object.keys(DEFAULTS);
    for (const k of Object.keys(patch || {})) if (allowed.includes(k)) settings[k] = patch[k];
    saveSettings();
    let keyOk = true;
    if ('startWithWindows' in (patch || {})) app.setLoginItemSettings({ openAtLogin: !!settings.startWithWindows, args: ['--hidden'] });
    if ('overlayOnTop' in (patch || {})) applyOverlayOnTop();
    lastTrayKey = ''; updateTray();
    broadcast('settings', { ...settings, keyLabel: prettyKey(settings.overlayKey) });
    return { ok: true, keyOk };
  });
  ipcMain.handle('login', async () => {
    if (MOCK) return;
    engine.loadURL('https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&passive=true&continue=' + encodeURIComponent('https://www.youtube.com/signin?action_handle_signin=true&next=' + encodeURIComponent(HOME_URL)));
    engine.setSize(520, 720); engine.center(); engine.show();
  });
  // Connexion fiable : l'utilisateur colle l'en-tête « cookie » copié depuis son navigateur, où il est déjà connecté.
  // Les cookies restent uniquement dans la session de l'appli, sur ce PC.
  ipcMain.handle('import-cookies', async (e, raw) => {
    if (MOCK) return { ok: true, loggedIn: true };
    let text = String(raw || '').trim().replace(/^cookie:\s*/i, '').replace(/^["']|["']$/g, '');
    const pairs = text.split(/;\s*/).map((p) => { const i = p.indexOf('='); return i > 0 ? [p.slice(0, i).trim(), p.slice(i + 1).trim()] : null; })
      .filter((p) => p && /^[\w.\-]+$/.test(p[0]) && p[1] && !/[\s;]/.test(p[1]));
    const names = new Set(pairs.map((p) => p[0]));
    if (!(names.has('SAPISID') || names.has('__Secure-3PAPISID')) || !(names.has('SID') || names.has('__Secure-3PSID'))) {
      return { ok: false, error: "Ce texte ne ressemble pas aux cookies d'une session YouTube Music connectée. Vérifie que tu as copié la valeur « cookie » d'une requête vers music.youtube.com, en étant connecté." };
    }
    const ses = session.fromPartition('persist:ytm');
    const exp = Math.floor(Date.now() / 1000) + 3600 * 24 * 400;
    for (const [name, value] of pairs) {
      const host = name.startsWith('__Host-');
      const c = { url: 'https://music.youtube.com/', name, value, path: '/', secure: true, sameSite: 'no_restriction', expirationDate: exp, httpOnly: !/APISID$/.test(name) };
      if (!host) c.domain = '.youtube.com';
      try { await ses.cookies.set(c); } catch {}
    }
    try { await ses.cookies.flushStore(); } catch {}
    resetEngineReady();
    engine.loadURL(HOME_URL);
    await Promise.race([engineReady, sleep(25000)]);
    const st = await safeApi('status').catch(() => ({ loggedIn: false }));
    broadcast('auth', st);
    return st.loggedIn ? { ok: true, loggedIn: true } : { ok: false, error: "Les cookies ont été importés mais YouTube ne reconnaît pas la session. Recopie-les depuis une page music.youtube.com fraîchement rechargée." };
  });
  ipcMain.on('open-ytm-browser', () => shell.openExternal(HOME_URL));
  ipcMain.handle('logout', async () => {
    if (MOCK) return;
    await session.fromPartition('persist:ytm').clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'cachestorage'] });
    resetEngineReady(); engine.loadURL(HOME_URL);
    await engineReady; broadcast('auth', await safeApi('status'));
  });
  ipcMain.on('win', (e, a) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (a === 'overlay-toggle') { toggleOverlay(); lastTrayKey = ''; updateTray(); }
    else if (a === 'overlay-hide') hideOverlay();
    else if (a === 'open-main') showMain();
    else if (w && a === 'minimize') w.minimize();
  });
  ipcMain.on('navigate-main', (e, route) => showMain(route));
  ipcMain.on('copy', (e, text) => clipboard.writeText(String(text).slice(0, 500)));
  ipcMain.on('external', (e, url) => { if (/^https:\/\/(music\.youtube\.com|www\.youtube\.com|youtu\.be)\//.test(url)) shell.openExternal(url); });
}

/* ================= Démarrage ================= */
app.on('second-instance', (e, argv) => showMain());
app.whenReady().then(async () => {
  settings = { ...DEFAULTS, ...loadJSON('reglages.json', {}) };
  P.vol = settings.volume; P.muted = settings.muted;
  recent = loadJSON('recents.json', []);
  const ses = session.fromPartition('persist:ytm');
  ses.setUserAgent(UA);
  ses.webRequest.onBeforeSendHeaders((d, cb) => {
    const h = d.requestHeaders;
    for (const k of Object.keys(h)) if (/^sec-ch-ua/i.test(k)) delete h[k];
    h['User-Agent'] = UA;
    cb({ requestHeaders: h });
  });
  // l'interface n'a besoin que des images de YouTube : on bloque tout le reste
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => {
    const ok = d.url.startsWith('file:') || d.url.startsWith('devtools:') || d.url.startsWith('data:') || /^https:\/\/([a-z0-9-]+\.)*(googleusercontent|ggpht|ytimg)\.com\//.test(d.url);
    cb({ cancel: !ok });
  });
  setupIpc();
  if (!MOCK) createEngine();
  createMain();
  createOverlay();
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.on('click', () => (mainWin.isVisible() && mainWin.isFocused() ? mainWin.hide() : showMain()));
  updateTray();
  registerKeys();
  // reprend la dernière file d'attente, en pause
  const saved = loadJSON('file-attente.json', null);
  if (saved?.items?.length) {
    Q.items = withUid(saved.items); Q.index = Math.min(saved.index || 0, Q.items.length - 1);
    Q.shuffle = !!saved.shuffle; Q.repeat = saved.repeat || 'off'; Q.source = saved.source || null; Q.radio = saved.radio || null;
    P.d = parseDur(current()?.duration); P.playing = false;
    sendQueue(); sendPlayer();
    if (!MOCK) engineReady.then(async () => { await playerCmd(`load(${JSON.stringify(current().videoId)})`); loadedId = current().videoId; await sleep(700); await playerCmd('pause()'); if (saved.t > 5) playerCmd(`seek(${saved.t})`); P.playing = false; sendPlayer(); }).catch(() => {});
  }
  poll();
  if (process.env.YTM_SHOT) for (const w of [mainWin, overlay]) w.webContents.on('console-message', (e, level, msg, line, src) => { if (level >= 2) console.log('[console]', msg, src + ':' + line); });
  if (process.env.YTM_SHOT) require('./dev-shots')({ mainWin, overlay, showOverlay, queue });
});
app.on('before-quit', () => { quitting = true; persistQueue(); });
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => {});
