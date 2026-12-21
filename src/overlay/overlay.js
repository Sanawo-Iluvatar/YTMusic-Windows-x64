'use strict';
/* Overlay : mini-lecteur toujours au premier plan, ouvert par raccourci global. */
(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = window.icon;
  const okUrl = (u) => typeof u === 'string' && (/^https:\/\//.test(u) || /^data:image\//.test(u));
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); const m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, '0')}`; };
  const img = (u) => okUrl(u) ? `<img src="${esc(u)}" alt="" decoding="async" draggable="false">` : '';
  document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('ok'); }, true);

  const S = { player: { playing: false, t: 0, d: 0, at: Date.now() }, queue: { items: [], index: -1 }, settings: {}, results: null, keyLabel: '' };
  const REG = new Map(); let n = 0;
  const reg = (o) => { const k = 'o' + (++n); REG.set(k, o); if (REG.size > 2000) REG.delete(REG.keys().next().value); return k; };

  [['#pin', 'pin'], ['#open', 'expand'], ['#close', 'close'], ['#shuffle', 'shuffle'], ['#prev', 'prev'], ['#play', 'play'], ['#next', 'next'], ['#repeat', 'repeat'], ['#volBtn', 'volume'], ['#like', 'heart'], ['#sIc', 'search']]
    .forEach(([s, i]) => { $(s).innerHTML = I(i); });

  /* ---------- Rendu ---------- */
  let lastUid = null, lastThumb = null;
  function onPlayer(p) {
    S.player = { ...S.player, ...p, at: p.at || Date.now() };
    document.body.classList.toggle('paused', !p.playing);
    $('#play').innerHTML = I(p.playing ? 'pause' : 'play');
    $('#like').innerHTML = I(p.like === 'LIKE' ? 'heartFill' : 'heart');
    $('#like').classList.toggle('on', p.like === 'LIKE');
    $('#prog').classList.toggle('disabled', !!p.ad || !p.track);
    const vol = p.muted ? 0 : (p.vol ?? 100);
    if (!volDrag) { setRange('vol', vol / 100); $('#vpct').textContent = Math.round(vol); }
    $('#volBtn').innerHTML = I(p.muted || vol === 0 ? 'volumeMute' : vol < 50 ? 'volumeLow' : 'volume');
    $('#tDur').textContent = fmt(p.d);
    const t = p.track;
    if ((t?.uid ?? null) !== lastUid) {
      lastUid = t?.uid ?? null;
      $('#title').textContent = t ? t.title : 'Rien en lecture';
      if (t?.thumb !== lastThumb) {
        lastThumb = t?.thumb;
        $('#cover').innerHTML = t ? img(t.thumb) : '';
        if (t?.thumb && okUrl(t.thumb) && !t.thumb.startsWith('data:')) window.ytm.color(t.thumb).then((c) => { if (c && /^#[0-9a-f]{6}$/i.test(c)) document.documentElement.style.setProperty('--c', c); }).catch(() => {});
      }
      renderList();
    }
    const art = t ? (t.artists?.length && !(t.artists.length === 1 && t.artistText && t.artistText !== t.artists[0].name)
      ? t.artists.map((a) => `<a data-act="artist" data-id="${esc(a.id)}">${esc(a.name)}</a>`).join(', ') : esc(t.artistText || '')) : 'Cherche un titre ci-dessous';
    $('#artist').innerHTML = (p.ad ? '<span class="ad">Pub</span>' : '') + art;
  }
  function onQueue(q) {
    S.queue = q;
    $('#shuffle').classList.toggle('on', q.shuffle);
    $('#repeat').innerHTML = I(q.repeat === 'one' ? 'repeatOne' : 'repeat');
    $('#repeat').classList.toggle('on', q.repeat !== 'off');
    $('#src').textContent = q.source?.title ? 'Depuis ' + q.source.title : 'En lecture';
    renderList();
  }
  const row = (it, act, extra = '') => {
    const k = reg(it);
    const sub = it.type === 'artist' ? 'Artiste' : it.type === 'album' ? 'Album' + (it.subtitle ? ' • ' + it.subtitle : '') : it.type === 'playlist' ? 'Playlist' : (it.artistText || it.subtitle || '');
    return `<div class="it" data-k="${k}" data-act="${act}"><div class="cv ${it.type === 'artist' ? 'round' : ''}">${img(it.thumb)}</div><div class="tx"><b>${esc(it.title)}</b><small>${esc(sub)}</small></div>${extra}</div>`;
  };
  function renderList() {
    const list = $('#list');
    if (S.results) {
      const { queries, items, songs } = S.results;
      let h = '';
      if (songs?.length) h += `<div class="lh">Titres</div>` + songs.map((t) => row(t, 'play', `<button class="ib add" data-act="add" title="Ajouter à la file">${I('addQueue')}</button>`)).join('');
      if (items?.length) h += `<div class="lh">Suggestions</div>` + items.map((t) => row(t, t.type === 'song' ? 'play' : 'open', t.type === 'song' ? `<button class="ib add" data-act="add" title="Ajouter à la file">${I('addQueue')}</button>` : '')).join('');
      if (queries?.length) h += queries.map((qq) => `<div class="it" data-act="query" data-q="${esc(qq)}"><div class="q">${I('search')}</div><div class="tx"><b>${esc(qq)}</b></div></div>`).join('');
      list.innerHTML = h || '<div class="empty">Aucun résultat</div>';
      sel = -1;
      return;
    }
    const q = S.queue; const next = q.items.slice(q.index + 1, q.index + 21);
    list.innerHTML = next.length ? `<div class="lh">À suivre</div>` + next.map((t, i) => row({ ...t, type: 'song', qIndex: q.index + 1 + i }, 'jump')).join('')
      : `<div class="empty">${q.items.length ? 'Fin de la file d\'attente' : 'Tape le nom d\'un titre ou d\'un artiste pour lancer la musique.'}</div>`;
  }
  function setFoot() { $('#foot').innerHTML = `<kbd>${esc(S.keyLabel)}</kbd> afficher / masquer · <kbd>Espace</kbd> pause · <kbd>Échap</kbd> fermer`; }

  /* ---------- Progression ---------- */
  let progDrag = false, volDrag = false;
  function setRange(id, r) { r = Math.max(0, Math.min(1, r || 0)); $(`#${id}Fill`).style.transform = `scaleX(${r})`; $(`#${id}Knob`).style.left = r * 100 + '%'; }
  let visible = false;
  function tick() {
    if (visible && !progDrag) {
      const p = S.player;
      const t = p.playing && !p.ad ? Math.min(p.d || 0, p.t + (Date.now() - p.at) / 1000) : p.t;
      setRange('prog', p.d ? t / p.d : 0);
      $('#tCur').textContent = fmt(t);
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  function bindRange(id, move, done) {
    const el = $('#' + id);
    const ratio = (e) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId); el.classList.add('drag'); move(ratio(e));
      const mv = (ev) => move(ratio(ev));
      const up = (ev) => { el.classList.remove('drag'); el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); done(ratio(ev)); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
    });
  }
  bindRange('prog', (r) => { progDrag = true; setRange('prog', r); $('#tCur').textContent = fmt(r * S.player.d); }, (r) => { progDrag = false; const t = r * S.player.d; S.player.t = t; S.player.at = Date.now(); window.ytm.cmd('seek', t); });
  let vs = 0;
  bindRange('vol', (r) => { volDrag = true; setRange('vol', r); $('#vpct').textContent = Math.round(r * 100); if (Date.now() - vs > 60) { vs = Date.now(); window.ytm.cmd('volume', Math.round(r * 100)); } }, (r) => { volDrag = false; window.ytm.cmd('volume', Math.round(r * 100)); });
  $('#vol').addEventListener('wheel', (e) => { e.preventDefault(); window.ytm.cmd('volume', Math.max(0, Math.min(100, (S.player.muted ? 0 : S.player.vol ?? 100) + (e.deltaY < 0 ? 5 : -5)))); }, { passive: false });

  /* ---------- Recherche ---------- */
  const qIn = $('#q');
  let timer, seq = 0, sel = -1;
  qIn.addEventListener('input', () => {
    clearTimeout(timer);
    const v = qIn.value.trim();
    if (!v) { S.results = null; renderList(); return; }
    timer = setTimeout(async () => {
      const my = ++seq;
      const r = await window.ytm.api('suggest', v).catch(() => null);
      if (!r || my !== seq) return;
      S.results = { queries: r.queries.slice(0, 3), items: r.items.slice(0, 6), songs: null };
      renderList();
    }, 150);
  });
  async function fullSearch(q) {
    const my = ++seq;
    const r = await window.ytm.api('search', q).catch(() => null);
    if (!r || my !== seq) return;
    const songs = []; const seen = new Set();
    for (const s of r.sections) for (const it of [...(s.top ? [s.top] : []), ...s.items]) if (it.type === 'song' && !it.video && !seen.has(it.videoId)) { seen.add(it.videoId); songs.push(it); }
    const top = r.sections.find((s) => s.kind === 'top')?.top;
    S.results = { songs: songs.slice(0, 8), items: top && top.type !== 'song' ? [top] : [], queries: [] };
    renderList();
  }
  qIn.addEventListener('keydown', (e) => {
    const rows = [...document.querySelectorAll('#list .it')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!rows.length) return; e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
      rows.forEach((r, i) => r.classList.toggle('sel', i === sel)); rows[sel].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (sel >= 0 && rows[sel]) rows[sel].click(); else if (qIn.value.trim()) fullSearch(qIn.value.trim());
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      if (qIn.value) { qIn.value = ''; S.results = null; renderList(); } else window.ytm.win('overlay-hide');
    }
  });
  const toast = (() => { let t; const el = document.createElement('div'); el.className = 'toast'; $('#card').appendChild(el); return (x) => { el.textContent = x; el.classList.add('show'); clearTimeout(t); t = setTimeout(() => el.classList.remove('show'), 1800); }; })();
  const errText = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

  /* ---------- Actions ---------- */
  const ACT = {
    pin: () => { const v = !S.settings.overlayPinned; S.settings.overlayPinned = v; $('#pin').innerHTML = I(v ? 'pinFill' : 'pin'); $('#pin').classList.toggle('on', v); window.ytm.setSettings({ overlayPinned: v }); toast(v ? 'Overlay épinglé' : 'Overlay détaché'); },
    close: () => window.ytm.win('overlay-hide'),
    toggle: () => window.ytm.cmd('toggle'), next: () => window.ytm.cmd('next'), prev: () => window.ytm.cmd('prev'),
    shuffle: () => window.ytm.cmd('setShuffle', !S.queue.shuffle), repeat: () => window.ytm.cmd('setRepeat'),
    like: () => window.ytm.cmd('like'), mute: () => window.ytm.cmd('mute'),
    artist: (el) => window.ytm.navigateMain({ v: 'browse', id: el.dataset.id }),
    jump: (el) => { const it = REG.get(el.dataset.k); if (it) window.ytm.cmd('jump', it.qIndex); },
    play: async (el) => { const it = REG.get(el.dataset.k); if (!it) return; try { await window.ytm.cmd('playSong', it, { title: 'Radio · ' + it.title }); toast('Lecture de « ' + it.title + ' »'); } catch (e) { toast(errText(e)); } },
    add: async (el) => { const it = REG.get(el.closest('[data-k]').dataset.k); if (!it) return; await window.ytm.cmd('add', it); toast('Ajouté à la file d\'attente'); },
    open: (el) => {
      const it = el && REG.get(el.dataset?.k);
      if (!it) return window.ytm.win('open-main');
      if (it.type === 'artist' || it.type === 'album' || it.type === 'playlist') window.ytm.navigateMain({ v: 'browse', id: it.browseId });
    },
    query: (el) => { qIn.value = el.dataset.q; fullSearch(el.dataset.q); },
  };
  // le bouton « ouvrir l'appli » de l'en-tête n'a pas de data-k : ouvre simplement l'appli
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    e.stopPropagation();
    if (el.dataset.act === 'open' && !el.dataset.k) return window.ytm.win('open-main');
    ACT[el.dataset.act]?.(el, e);
  });
  $('#cover').addEventListener('click', () => window.ytm.win('open-main'));
  $('#title').addEventListener('click', () => { const t = S.player.track; if (t?.album?.id) window.ytm.navigateMain({ v: 'browse', id: t.album.id }); });

  document.addEventListener('keydown', (e) => {
    const typing = document.activeElement === qIn;
    if (e.key === 'Escape') return window.ytm.win('overlay-hide');
    if (typing) return;
    if (e.code === 'Space') { e.preventDefault(); window.ytm.cmd('toggle'); }
    else if (e.key === 'ArrowRight') window.ytm.cmd(e.ctrlKey ? 'next' : 'seek', e.ctrlKey ? undefined : Math.min(S.player.d, curT() + 10));
    else if (e.key === 'ArrowLeft') window.ytm.cmd(e.ctrlKey ? 'prev' : 'seek', e.ctrlKey ? undefined : Math.max(0, curT() - 10));
    else if (e.key === 'ArrowUp') { e.preventDefault(); window.ytm.cmd('volume', Math.min(100, (S.player.vol ?? 100) + 5)); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); window.ytm.cmd('volume', Math.max(0, (S.player.vol ?? 100) - 5)); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) { qIn.focus(); }
  });
  const curT = () => { const p = S.player; return p.playing ? p.t + (Date.now() - p.at) / 1000 : p.t; };

  /* ---------- Événements ---------- */
  window.ytm.on('player', onPlayer);
  window.ytm.on('queue', onQueue);
  window.ytm.on('settings', (s) => { S.settings = s; S.keyLabel = s.keyLabel || S.keyLabel; applyAccent(); setFoot(); });
  window.ytm.on('overlay', ({ visible: v }) => {
    visible = v;
    document.body.classList.toggle('in', v);
    if (v) { qIn.focus(); qIn.select(); }
  });
  function applyAccent() { if (/^#[0-9a-f]{3,8}$/i.test(S.settings.accent || '')) document.documentElement.style.setProperty('--accent', S.settings.accent); $('#pin').innerHTML = I(S.settings.overlayPinned ? 'pinFill' : 'pin'); $('#pin').classList.toggle('on', !!S.settings.overlayPinned); }
  window.ytm.getState().then((st) => { S.settings = st.settings; S.keyLabel = st.keyLabel; applyAccent(); setFoot(); onQueue(st.queue); onPlayer(st.player); });
})();
