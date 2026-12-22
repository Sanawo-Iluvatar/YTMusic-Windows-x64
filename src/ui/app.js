'use strict';
/* Interface principale — rendu en HTML simple, aucune bibliothèque. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = window.icon;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
  const okUrl = (u) => typeof u === 'string' && (/^https:\/\//.test(u) || /^data:image\//.test(u));
  const okColor = (c) => /^#[0-9a-f]{3,8}$/i.test(c || '') ? c : null;

  /* ---------- État ---------- */
  const S = { player: { playing: false, t: 0, d: 0, at: Date.now() }, queue: { items: [], index: -1 }, settings: {}, auth: { loggedIn: false }, account: null,
    lib: { playlists: null, albums: null, artists: null }, libFilter: 'playlists', recent: [], right: null, lyricsCache: new Map() };

  // registre : relie les éléments HTML aux objets de données (évite de mettre du JSON dans le HTML)
  const REG = new Map(); let regN = 0;
  const reg = (o) => { const k = 'k' + (++regN); REG.set(k, o); if (REG.size > 40000) { const it = REG.keys(); for (let i = 0; i < 10000; i++) REG.delete(it.next().value); } return k; };
  const got = (el) => REG.get(el?.closest('[data-k]')?.dataset.k);

  const img = (u, cls = '') => okUrl(u) ? `<img class="f ${cls}" src="${esc(u)}" alt="" loading="lazy" decoding="async" draggable="false">` : '';
  document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('ok'); }, true);
  document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);

  const curTrack = () => S.queue.items[S.queue.index] || null;
  const isCur = (videoId) => curTrack()?.videoId === videoId;
  const eq = () => '<span class="eq"><i></i><i></i><i></i></span>';

  /* ---------- Icônes statiques ---------- */
  const setIc = (sel, name) => { const el = $(sel); if (el) el.innerHTML = I(name); };
  setIc('#back', 'chevronLeft'); setIc('#fwd', 'chevronRight'); setIc('#homeBtn', 'homeFill');
  $('.s-ic').innerHTML = I('search'); setIc('#qClear', 'close'); setIc('#overlayBtn', 'overlay');
  $('.lib-ic').innerHTML = I('library'); setIc('#bShuffle', 'shuffle'); setIc('#bPrev', 'prev'); setIc('#bPlay', 'play');
  setIc('#bNext', 'next'); setIc('#bRepeat', 'repeat'); setIc('#bNow', 'nowPlaying'); setIc('#bLyrics', 'lyrics'); setIc('#bQueue', 'queue');
  setIc('#bVol', 'volume'); setIc('#bOverlay', 'overlay'); setIc('#npLike', 'heart'); $('#avatar').innerHTML = `<span>${I('user')}</span>`;

  /* ---------- Navigation ---------- */
  const view = $('#view'), main = $('#main');
  const H = { list: [], i: -1 };
  const sameRoute = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function go(route, { replace = false } = {}) {
    const cur = H.list[H.i];
    if (cur) cur.scroll = view.scrollTop;
    if (cur && sameRoute(cur.route, route) && !route.fresh) { view.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    delete route.fresh;
    const entry = { route, el: null, scroll: 0, color: null };
    if (replace && cur) H.list[H.i] = entry; else { H.list = H.list.slice(0, H.i + 1); H.list.push(entry); H.i++; }
    if (H.list.length > 40) { H.list.shift(); H.i--; }
    // ne garde en mémoire que les pages proches
    H.list.forEach((e, i) => { if (Math.abs(i - H.i) > 6) e.el = null; });
    show(entry, true);
  }
  function show(entry, fresh) {
    hideSuggest(); closeMenu();
    $('#back').disabled = H.i <= 0; $('#fwd').disabled = H.i >= H.list.length - 1;
    $('#homeBtn').classList.toggle('on', entry.route.v === 'home');
    stickyHide();
    if (!entry.el || fresh) {
      entry.el = document.createElement('div');
      entry.el.className = 'page';
      entry.el.innerHTML = '<div class="page-bg"></div>';
      view.replaceChildren(entry.el);
      view.scrollTop = 0;
      setPageColor(entry.route.v === 'home' || entry.route.v === 'search' ? null : '#2a2a2a', entry);
      render(entry).catch((e) => fail(entry, e));
    } else {
      view.replaceChildren(entry.el);
      setPageColor(entry.color, entry);
      requestAnimationFrame(() => { view.scrollTop = entry.scroll || 0; });
    }
    if (entry.route.v === 'search') { if ($('#q').value !== (entry.route.q || '')) $('#q').value = entry.route.q || ''; }
    syncSearchBox();
    markSide();
  }
  function back() { if (H.i > 0) { H.list[H.i].scroll = view.scrollTop; H.i--; show(H.list[H.i]); } }
  function fwd() { if (H.i < H.list.length - 1) { H.list[H.i].scroll = view.scrollTop; H.i++; show(H.list[H.i]); } }
  const isLive = (entry) => H.list[H.i] === entry;
  function setPageColor(c, entry) {
    entry.color = c;
    if (!isLive(entry)) return;
    main.style.setProperty('--page', c || 'color-mix(in srgb, var(--accent) 34%, #181818)');
  }
  async function colorFrom(url, entry) { if (!okUrl(url) || url.startsWith('data:')) return; const c = await window.ytm.color(url).catch(() => null); if (c) setPageColor(okColor(c), entry); }
  function fail(entry, e) {
    if (!isLive(entry)) return;
    const msg = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    entry.el.insertAdjacentHTML('beforeend', `<div class="empty"><b>Oups, ça n'a pas marché</b>${esc(msg)}<br><button class="pill-white" data-act="reload">Réessayer</button></div>`);
    $$('.skel-wrap', entry.el).forEach((x) => x.remove());
  }

  const VIEWS = {};
  function render(entry) { const fn = VIEWS[entry.route.v] || VIEWS.home; return fn(entry.el, entry.route, entry); }
  const add = (el, html) => el.insertAdjacentHTML('beforeend', html);
  const skeleton = (el) => add(el, `<div class="skel-wrap pad" style="padding-top:24px">${'<div class="skel" style="height:28px;width:220px;margin:28px 0 16px"></div><div style="display:flex;gap:24px">' + '<div class="skel" style="width:180px;height:220px"></div>'.repeat(5) + '</div>'}</div>`);
  const unskel = (el) => $$('.skel-wrap', el).forEach((x) => x.remove());

  /* ---------- Composants ---------- */
  function card(it, ctx) {
    if (it.type === 'mood') return mood(it);
    const k = reg({ item: it, ctx });
    const round = it.type === 'artist' || it.round;
    const wide = it.type === 'song' && /ytimg/.test(it.thumb || '');
    const sub = it.type === 'artist' ? (it.subtitle && !/^artiste$/i.test(it.subtitle) ? it.subtitle : 'Artiste') : (it.subtitle || it.artistText || '');
    const live = it.type === 'song' && isCur(it.videoId);
    return `<div class="card" data-k="${k}" data-act="open-item" data-menu="item">
      <div class="cv ${round ? 'round' : ''} ${wide ? 'wide' : ''}">${img(it.thumb)}<button class="fab ${live ? 'live' : ''}" data-act="play-item" title="Lire">${I(live && S.player.playing ? 'pause' : 'play')}</button></div>
      <div class="t">${it.explicit ? '<span class="exp">E</span>' : ''}${esc(it.title)}</div><div class="s">${esc(sub)}</div></div>`;
  }
  function mood(it) {
    const k = reg({ item: it });
    const c = okColor(it.color) || '#535353';
    return `<div class="mood" data-k="${k}" data-act="open-item" style="background:color-mix(in srgb, ${c} 62%, #000)">${esc(it.title)}</div>`;
  }
  const artistLinks = (t) => {
    if (t.artists?.length) {
      const names = t.artists.map((a) => `<a data-act="go" data-view="browse" data-id="${esc(a.id)}">${esc(a.name)}</a>`).join(', ');
      // conserve les artistes non liés (« X et Y »)
      return t.artistText && t.artists.length === 1 && t.artistText !== t.artists[0].name ? esc(t.artistText) : names;
    }
    return esc(t.artistText || '');
  };
  function trk(t, ctx, opts = {}) {
    const k = reg({ item: t, ctx });
    const playing = isCur(t.videoId);
    return `<div class="trk ${playing ? 'playing' : ''}" data-k="${k}" data-act="sel" data-dbl="play-item" data-menu="item" data-vid="${esc(t.videoId)}">
      <div class="cv">${img(t.thumb)}<span class="ov" data-act="play-item">${I(playing && S.player.playing ? 'pause' : 'play')}</span></div>
      <div><div class="tt">${esc(t.title)}</div><div class="ss">${t.explicit ? '<span class="exp">E</span>' : ''}${opts.kind ? esc(opts.kind) + ' • ' : ''}${artistLinks(t)}</div></div>
      <div class="rt">${playing ? eq() : ''}<span>${esc(opts.right ?? t.duration ?? '')}</span><button class="ib" data-act="item-menu" title="Plus d'options">${I('more')}</button></div></div>`;
  }
  function shelf(sec, ctx = {}) {
    const items = sec.items || [];
    if (!items.length) return '';
    const more = sec.more?.browseId === '__history' ? `<a class="all" data-act="go" data-view="history">Tout afficher</a>` : sec.more?.browseId ? `<a class="all" data-act="go" data-view="browse" data-id="${esc(sec.more.browseId)}" ${sec.more.params ? `data-params="${esc(sec.more.params)}"` : ''}>Tout afficher</a>` : '';
    const head = (arrows) => `<div class="shelf-head"><div>${sec.strap ? `<div class="strap">${esc(sec.strap)}</div>` : ''}<h2 class="sh">${esc(sec.title || '')}</h2></div><div style="display:flex;gap:16px;align-items:center">${more}${arrows ? `<div class="arrows"><button class="ib" data-act="scroll-row" data-dir="-1" title="Précédent">${I('chevronLeft')}</button><button class="ib" data-act="scroll-row" data-dir="1" title="Suivant">${I('chevronRight')}</button></div>` : ''}</div></div>`;
    if (sec.kind === 'grid') return `<section class="shelf">${head(true)}<div class="qgrid scroller">${items.map((t) => trk(t, { list: items, mode: 'radio' })).join('')}</div></section>`;
    if (sec.kind === 'list') return `<section class="shelf">${head(false)}<div class="pad">${items.map((t) => trk(t, { list: items, mode: ctx.mode || 'radio' })).join('')}</div></section>`;
    if (sec.shelf === 'gridRenderer' || ctx.wrap) {
      if (items.every((i) => i.type === 'mood')) return `<section class="shelf">${head(false)}<div class="moods">${items.map((i) => mood(i)).join('')}</div></section>`;
      return `<section class="shelf">${head(false)}<div class="gridwrap">${items.map((i) => card(i, ctx)).join('')}</div></section>`;
    }
    return `<section class="shelf">${head(items.length > 4)}<div class="row scroller">${items.map((i) => card(i, ctx)).join('')}</div></section>`;
  }
  // scroll infini : charge la suite quand on approche du bas
  function infinite(el, entry, loader) {
    const s = document.createElement('div'); s.style.height = '1px'; el.appendChild(s);
    let busy = false;
    const io = new IntersectionObserver(async (ents) => {
      if (!ents[0].isIntersecting || busy || !isLive(entry)) return;
      busy = true;
      try { const more = await loader(); if (!more) io.disconnect(); } catch { io.disconnect(); }
      busy = false;
    }, { root: view, rootMargin: '800px' });
    io.observe(s);
  }

  /* ---------- Accueil ---------- */
  const greet = () => { const h = new Date().getHours(); return h < 5 ? 'Bonne nuit' : h < 18 ? 'Bonjour' : 'Bonsoir'; };
  VIEWS.home = async (el, route, entry) => {
    skeleton(el);
    const d = await window.ytm.api('home', null, route.params || null);
    unskel(el);
    if (!isLive(entry) && !entry.el) return;
    const chips = d.chips || [];
    const tiles = (S.lib.playlists || []).slice(0, 8);
    add(el, `<div class="home-top">
      <div class="chips">${['<button class="chip ' + (!route.params ? 'on' : '') + '" data-act="go" data-view="home">Tout</button>', ...chips.map((c) => {
        const p = c.nav?.params, id = c.nav?.browseId;
        return `<button class="chip ${route.params && p === route.params ? 'on' : ''}" data-act="go" data-view="${id === 'FEmusic_home' ? 'home' : 'browse'}" data-id="${esc(id)}" data-params="${esc(p || '')}">${esc(c.text)}</button>`;
      })].join('')}</div>
      ${!route.params && tiles.length ? `<div class="greet">${greet()}${S.account?.name ? ', ' + esc(S.account.name.split(' ')[0]) : ''}</div><div class="tiles">${tiles.map((t) => { const k = reg({ item: t }); return `<div class="tile" data-k="${k}" data-act="open-item" data-menu="item"><div class="cv">${img(t.thumb)}</div><b>${esc(t.title)}</b><button class="fab" data-act="play-item" title="Lire">${I('play')}</button></div>`; }).join('')}</div>` : ''}
    </div>`);
    if (!route.params && S.recent.length) add(el, shelf({ kind: 'cards', title: 'Écoutés récemment', items: S.recent.slice(0, 20), more: S.auth.loggedIn ? { browseId: '__history' } : null }));
    add(el, d.sections.map((s) => shelf(s)).join(''));
    let cont = d.cont;
    infinite(el, entry, async () => {
      if (!cont) return false;
      const m = await window.ytm.api('home', cont);
      cont = m.cont;
      el.lastElementChild.insertAdjacentHTML('beforebegin', m.sections.map((s) => shelf(s)).join(''));
      return !!cont;
    });
  };

  /* ---------- Recherche ---------- */
  VIEWS.search = async (el, route, entry) => {
    const q = (route.q || '').trim();
    if (!q) {
      add(el, `<div class="pad" style="padding-top:24px"><h2 class="sh">Parcourir tout</h2></div>`);
      skeleton(el);
      const m = await window.ytm.api('moods');
      unskel(el);
      add(el, m.sections.map((s) => `<section class="shelf"><div class="shelf-head"><h2 class="sh" style="font-size:20px">${esc(s.title)}</h2></div><div class="moods">${s.items.map(mood).join('')}</div></section>`).join(''));
      return;
    }
    skeleton(el);
    const r = await window.ytm.api('search', q, route.params || null);
    unskel(el);
    const chips = r.chips || [];
    add(el, `<div class="filter-row"><button class="chip ${!route.params ? 'on' : ''}" data-act="go" data-view="search" data-q="${esc(q)}">Tout</button>${chips.map((c) => `<button class="chip ${route.params === c.params ? 'on' : ''}" data-act="go" data-view="search" data-q="${esc(q)}" data-params="${esc(c.params)}">${esc(c.text)}</button>`).join('')}</div>`);
    const secs = r.sections;
    if (!secs.length) { add(el, `<div class="empty"><b>Aucun résultat pour « ${esc(q)} »</b>Vérifie l'orthographe ou essaie d'autres mots-clés.</div>`); return; }
    if (route.params) {
      add(el, secs.map((s) => s.kind === 'list' || s.items.every((i) => i.type === 'song') ? `<section class="shelf"><div class="pad">${s.items.map((t) => trk(t, { list: s.items, mode: 'radio' })).join('')}</div></section>` : shelf({ ...s, title: '' }, { wrap: true })).join(''));
      return;
    }
    const top = secs.find((s) => s.kind === 'top');
    const songs = secs.find((s) => s.title === 'Titres') || secs.find((s) => s.kind === 'list');
    const topSongs = [...(top?.items || []), ...(songs?.items || [])].filter((x, i, a) => a.findIndex((y) => y.videoId === x.videoId) === i).slice(0, 4);
    let html = '';
    if (top || topSongs.length) {
      let topHtml = '';
      if (top) {
        const t = top.top; const k = reg({ item: t });
        const tag = t.type === 'artist' ? 'Artiste' : t.type === 'album' ? 'Album' : t.type === 'playlist' ? 'Playlist' : 'Titre';
        topHtml = `<div><h2 class="sh" style="margin-bottom:12px">Meilleur résultat</h2><div class="top-card" data-k="${k}" data-act="open-item" data-menu="item"><div class="cv ${t.type === 'artist' ? 'round' : ''}">${img(t.thumb)}</div><b>${esc(t.title)}</b><small><span class="tag">${tag}</span>${esc(t.type === 'artist' ? '' : (t.artistText || t.subtitle || ''))}</small><button class="fab" data-act="play-item" title="Lire">${I('play')}</button></div></div>`;
      }
      const songsHtml = topSongs.length ? `<div><h2 class="sh" style="margin-bottom:12px">Titres</h2>${topSongs.map((t) => trk(t, { list: topSongs, mode: 'radio' })).join('')}</div>` : '';
      html += `<div class="two" style="margin-top:20px">${topHtml}${songsHtml}</div>`;
    }
    for (const s of secs) {
      if (s === top || s === songs) continue;
      html += shelf(s);
    }
    add(el, html);
  };

  /* ---------- Album, playlist, artiste, pages ---------- */
  const kindOf = (route, h, secs) => {
    const id = route.id || '';
    if (id.startsWith('UC') || id.startsWith('MPLA') || h?.banner) return 'artist';
    if (id.startsWith('MPRE') || /^(album|single|ep)\b/i.test(h?.subtitle || '')) return 'album';
    if (id.startsWith('VL') || id.startsWith('PL') || secs.some((s) => s.shelf === 'musicPlaylistShelfRenderer')) return 'playlist';
    return 'page';
  };
  VIEWS.browse = async (el, route, entry) => {
    const d = await window.ytm.api('browse', route.id, route.params || null);
    if (!entry.el) return;
    const h = d.header || {};
    const kind = kindOf(route, d.header, d.sections);
    entry.title = h.title;
    if (kind === 'artist') return artistPage(el, route, entry, d);
    if (kind === 'page' || !d.sections.some((s) => s.kind === 'list')) {
      add(el, `<div class="pad" style="padding-top:64px"><h1 style="font-size:clamp(32px,6cqi,72px);font-weight:900;letter-spacing:-.04em;margin:0 0 8px">${esc(h.title || '')}</h1></div>`);
      add(el, d.sections.map((s) => shelf(s, { wrap: d.sections.length === 1 })).join(''));
      setPageColor(null, entry);
      return;
    }
    const listSec = d.sections.find((s) => s.kind === 'list');
    const others = d.sections.filter((s) => s !== listSec);
    const isAlbum = kind === 'album';
    const tracks = listSec.items.map((t) => ({ ...t,
      artistText: t.artistText || h.strap || '', artists: t.artists?.length ? t.artists : (isAlbum ? h.strapArtists : []),
      album: t.album || (isAlbum ? { name: h.title, id: route.id } : null), thumb: t.thumb || h.thumb }));
    const subParts = (h.subtitle || '').split(' • ');
    const kindLabel = subParts[0] || (isAlbum ? 'Album' : 'Playlist');
    const year = subParts.slice(1).join(' • ');
    const source = { title: h.title, route: { v: 'browse', id: route.id }, thumb: h.thumb, type: isAlbum ? 'album' : 'playlist', subtitle: isAlbum ? (h.strap || 'Album') : 'Playlist' };
    const ctx = { list: tracks, mode: 'list', source };
    entry.play = { tracks, source, h };
    const ctxK = reg({ item: { type: isAlbum ? 'album' : 'playlist', title: h.title, browseId: route.id, play: h.play, thumb: h.thumb }, ctx });
    add(el, `<div class="hero">
      <div class="cv">${img(h.thumb)}</div>
      <div style="flex:1;overflow:hidden"><div class="kind">${esc(kindLabel)}</div><h1 class="${(h.title || '').length > 28 ? 'long' : ''}">${esc(h.title || '')}</h1>
      ${h.description && !isAlbum ? `<p class="desc">${esc(h.description)}</p>` : ''}
      <div class="meta">${okUrl(h.strapThumb) ? `<img class="av" src="${esc(h.strapThumb)}" alt="">` : ''}${[h.strapArtists?.length ? h.strapArtists.map((a) => `<b><a data-act="go" data-view="browse" data-id="${esc(a.id)}">${esc(a.name)}</a></b>`).join(', ') : h.strap ? `<b>${esc(h.strap)}</b>` : '', year && esc(year), h.second && esc(h.second)].filter(Boolean).join(' • ')}</div></div></div>
      <div class="actions" data-k="${ctxK}"><button class="fab" data-act="play-page" title="Lire">${I('play')}</button><button class="ib" data-act="shuffle-page" title="Lecture aléatoire">${I('shuffle')}</button><button class="ib" data-act="item-menu" title="Plus d'options">${I('more')}</button></div>
      <div class="tbl ${isAlbum ? 'noalb' : ''}" id="tbl"><div class="r head"><div class="n">#</div><div>Titre</div><div class="al">Album</div><div class="du">${I('clock')}</div></div>
      ${tracks.map((t, i) => tableRow(t, i, ctx, isAlbum)).join('')}</div>`);
    stickyInit(entry, h.title);
    colorFrom(h.thumb, entry);
    // playlist longue : charge la suite
    let cont = listSec.cont;
    if (cont) infinite(el, entry, async () => {
      const m = await window.ytm.api('browse', null, null, cont);
      cont = m.cont;
      const add2 = (m.items || []).map((t) => ({ ...t, thumb: t.thumb || h.thumb }));
      const start = tracks.length; tracks.push(...add2);
      $('#tbl', el)?.insertAdjacentHTML('beforeend', add2.map((t, i) => tableRow(t, start + i, ctx, isAlbum)).join(''));
      return !!cont;
    });
    if (others.length) add(el, others.map((s) => shelf(s)).join(''));
  };
  function tableRow(t, i, ctx, isAlbum) {
    const k = reg({ item: t, ctx, index: i });
    const playing = isCur(t.videoId);
    return `<div class="r ${playing ? 'playing' : ''}" data-k="${k}" data-act="sel" data-dbl="play-item" data-menu="item" data-vid="${esc(t.videoId)}">
      <div class="n"><span class="num">${playing && S.player.playing ? eq() : i + 1}</span><button class="pl" data-act="play-item" title="Lire">${I(playing && S.player.playing ? 'pause' : 'play', '')}</button></div>
      <div class="ti">${isAlbum ? '' : `<div class="cv">${img(t.thumb)}</div>`}<div style="overflow:hidden"><div class="tt">${esc(t.title)}</div><div class="ss">${t.explicit ? '<span class="exp">E</span>' : ''}${artistLinks(t)}</div></div></div>
      <div class="al">${t.album ? `<a data-act="go" data-view="browse" data-id="${esc(t.album.id)}">${esc(t.album.name)}</a>` : ''}</div>
      <div class="du"><button class="ib" data-act="like-item" title="Ajouter aux titres likés">${I('heart')}</button><span>${esc(t.duration || '')}</span><button class="ib" data-act="item-menu" title="Plus d'options">${I('more')}</button></div></div>`;
  }
  function artistPage(el, route, entry, d) {
    const h = d.header || {};
    const k = reg({ item: { type: 'artist', title: h.title, browseId: route.id, header: h } });
    const sub = h.subscribe;
    add(el, `<div class="banner">${img(h.thumb)}<div class="in"><h1>${esc(h.title || '')}</h1><div class="ml">${esc(h.monthly || h.subtitle || '')}</div></div></div>
      <div class="actions" data-k="${k}"><button class="fab" data-act="play-artist" title="Lire">${I('play')}</button><button class="ib" data-act="radio-artist" title="Lancer la radio">${I('radio')}</button>
      ${sub ? `<button class="outline ${sub.subscribed ? 'on' : ''}" data-act="subscribe" data-ch="${esc(sub.channelId)}" data-on="${sub.subscribed ? 1 : 0}">${sub.subscribed ? 'Abonné' : "S'abonner"}</button>` : ''}
      <button class="ib" data-act="item-menu" title="Plus d'options">${I('more')}</button></div>`);
    for (const s of d.sections) {
      if (s.kind === 'list') {
        const tracks = s.items;
        const ctx = { list: tracks, mode: 'list', source: { title: h.title, route: { v: 'browse', id: route.id }, thumb: h.thumb, type: 'artist' } };
        const more = s.more?.browseId ? `<a class="all" data-act="go" data-view="browse" data-id="${esc(s.more.browseId)}">Tout afficher</a>` : '';
        add(el, `<section class="shelf"><div class="shelf-head"><h2 class="sh">${esc(s.title || 'Populaires')}</h2>${more}</div><div class="tbl noalb">${tracks.map((t, i) => tableRow({ ...t, duration: t.plays || t.duration }, i, ctx, false)).join('')}</div></section>`);
      } else add(el, shelf(s));
    }
    stickyInit(entry, h.title);
    colorFrom(h.thumb, entry);
  }

  /* Barre collante (titre + lecture) quand on descend */
  let stickyEntry = null;
  function stickyInit(entry, title) {
    stickyEntry = entry; entry.stickyTitle = title;
    $('#stickyBar').innerHTML = `<button class="fab" data-act="sticky-play" title="Lire">${I('play')}</button><b>${esc(title || '')}</b>`;
  }
  function stickyHide() { $('#stickyBar').classList.remove('show'); stickyEntry = null; }
  let rafScroll = 0;
  view.addEventListener('scroll', () => {
    if (rafScroll) return;
    rafScroll = requestAnimationFrame(() => {
      rafScroll = 0;
      const e = H.list[H.i];
      if (!e?.stickyTitle) return $('#stickyBar').classList.remove('show');
      if (stickyEntry !== e) stickyInit(e, e.stickyTitle);
      $('#stickyBar').classList.toggle('show', view.scrollTop > 300);
    });
  }, { passive: true });

  /* ---------- Historique (compte YouTube Music) ---------- */
  VIEWS.history = async (el, route, entry) => {
    add(el, `<div class="pad" style="padding-top:48px"><h1 style="font-size:clamp(32px,6cqi,64px);font-weight:900;letter-spacing:-.04em;margin:0">Écoutés récemment</h1></div>`);
    if (S.recent.length) add(el, shelf({ kind: 'cards', title: 'Sur cet ordinateur', items: S.recent }));
    if (!S.auth.loggedIn) return;
    skeleton(el);
    const r = await window.ytm.api('history').catch(() => ({ sections: [] }));
    unskel(el);
    add(el, r.sections.map((s) => s.items.every((i) => i.type === 'song') ? `<section class="shelf"><div class="shelf-head"><h2 class="sh">${esc(s.title || '')}</h2></div><div class="pad">${s.items.map((t) => trk(t, { list: s.items, mode: 'radio' })).join('')}</div></section>` : shelf(s)).join(''));
  };

  /* ---------- Paroles ---------- */
  VIEWS.lyrics = async (el, route, entry) => {
    const t = curTrack();
    if (!t) { add(el, `<div class="empty"><b>Rien en lecture</b>Lance un titre pour afficher ses paroles.</div>`); return; }
    colorFrom(t.thumb, entry);
    add(el, `<div class="pad" style="padding-top:48px"><div style="font-size:14px;font-weight:600;color:rgba(255,255,255,.7)">${esc(t.artistText || '')}</div><h1 style="margin:4px 0 0;font-size:40px;font-weight:900;letter-spacing:-.03em">${esc(t.title)}</h1></div>`);
    const lid = S.player.lyricsId;
    let ly = null;
    if (lid) { ly = S.lyricsCache.get(lid) || await window.ytm.api('lyrics', lid).catch(() => null); if (ly) S.lyricsCache.set(lid, ly); }
    if (!isLive(entry) && entry.el !== el) return;
    if (!ly) add(el, `<div class="lyrics" style="color:rgba(255,255,255,.6)">Pas de paroles disponibles pour ce titre.</div>`);
    else add(el, `<div class="lyrics">${esc(ly.text)}</div><div class="lyrics-src">${esc(ly.source || '')}</div>`);
    entry.lyricsFor = t.uid;
  };

  /* ---------- Réglages ---------- */
  const ACCENTS = [['Rouge', '#ff2d46'], ['Vert', '#1ed760'], ['Bleu', '#2e77ff'], ['Violet', '#9b5cff'], ['Rose', '#ff4fa3'], ['Orange', '#ff7a1a'], ['Jaune', '#f5c518'], ['Cyan', '#19c3d6']];
  VIEWS.settings = async (el) => {
    const st = S.settings;
    const sw = (key, on) => `<button class="switch ${on ? 'on' : ''}" data-act="set-toggle" data-key="${key}" role="switch" aria-checked="${!!on}"></button>`;
    add(el, `<div class="settings">
      <h1>Réglages</h1>
      <h3>Compte</h3>
      <div class="acct">${S.account?.photo ? img(S.account.photo) : `<div class="ph">${I('user')}</div>`}<div style="flex:1"><b style="font-size:16px">${esc(S.account?.name || (S.auth.loggedIn ? 'Connecté' : 'Non connecté'))}</b><div style="color:var(--sub)">${esc(S.account?.handle || (S.auth.loggedIn ? '' : 'Connecte-toi pour retrouver ta bibliothèque et tes playlists.'))}</div></div>
      ${S.auth.loggedIn ? `<button class="outline" data-act="logout">Se déconnecter</button>` : `<button class="pill-white" data-act="login">Se connecter</button>`}</div>
      <h3>Apparence</h3>
      <div class="set"><div class="l"><b>Couleur d'accent</b><small>Boutons lecture, titre en cours, progression</small></div><div class="swatches">${ACCENTS.map(([n, c]) => `<button class="sw ${st.accent === c ? 'on' : ''}" style="background:${c}" title="${n}" data-act="accent" data-c="${c}"></button>`).join('')}</div></div>
      <h3>Overlay</h3>
      <div class="set"><div class="l"><b>Afficher l'overlay</b><small>Il reste à l'écran en permanence, même quand l'appli est fermée. Redimensionne-le en tirant sur ses bords.</small></div><button class="outline" data-act="overlay">Afficher / masquer</button></div>
      <div class="set"><div class="l"><b>Overlay toujours au premier plan</b><small>Il reste par-dessus les autres fenêtres (aussi réglable avec l'épingle de l'overlay)</small></div>${sw('overlayOnTop', st.overlayOnTop)}</div>
      <h3>Application</h3>
      <div class="set"><div class="l"><b>La croix réduit dans la zone de notification</b><small>La musique continue quand tu fermes la fenêtre</small></div>${sw('closeToTray', st.closeToTray)}</div>
      <div class="set"><div class="l"><b>Lancer au démarrage de Windows</b><small>Démarre en arrière-plan, prêt pour l'overlay</small></div>${sw('startWithWindows', st.startWithWindows)}</div>
      <div class="set"><div class="l"><b>Notification à chaque nouveau titre</b><small>Seulement quand l'appli n'est pas au premier plan</small></div>${sw('notifications', st.notifications)}</div>
      <h3>Raccourcis clavier</h3>
      <div class="kbd"><kbd>Espace</kbd><span>Lecture / pause</span><kbd>Ctrl + →  /  Ctrl + ←</kbd><span>Titre suivant / précédent</span><kbd>Ctrl + ↑  /  Ctrl + ↓</kbd><span>Volume</span><kbd>Ctrl + L</kbd><span>Rechercher</span><kbd>Alt + ←  /  Alt + →</kbd><span>Page précédente / suivante</span><kbd>Ctrl + S</kbd><span>Aléatoire</span><kbd>Ctrl + R</kbd><span>Répéter</span><kbd>Touches multimédia</kbd><span>Lecture, suivant, précédent</span></div>
      <h3>À propos</h3><div style="color:var(--sub)">YouTube Music pour Windows · version ${esc(S.version || '')}<br>Interface non officielle. Tes données restent sur ton PC et sur ton compte YouTube.</div>
    </div>`);
  };

  /* ---------- Bibliothèque (colonne de gauche) ---------- */
  async function loadLib(kind = S.libFilter) {
    if (!S.auth.loggedIn) { S.lib = { playlists: [], albums: [], artists: [] }; renderSide(); return; }
    try {
      if (kind === 'playlists') S.lib.playlists = await window.ytm.api('libraryPlaylists');
      else { const r = await window.ytm.api('library', kind); S.lib[kind] = r.sections.flatMap((s) => s.items).filter((i) => i.type !== 'song'); }
    } catch { S.lib[kind] = S.lib[kind] || []; }
    renderSide();
  }
  function renderSide() {
    $('#sideChips').innerHTML = [['playlists', 'Playlists'], ['albums', 'Albums'], ['artists', 'Artistes']].map(([k, l]) => `<button class="chip ${S.libFilter === k ? 'on' : ''}" data-act="lib-filter" data-k2="${k}">${l}</button>`).join('');
    const list = $('#sideList');
    if (!S.auth.loggedIn) {
      list.innerHTML = `<div class="side-empty"><b>Ta bibliothèque</b><p>Connecte-toi à ton compte YouTube Music pour retrouver tes playlists, albums et artistes.</p><button class="pill-white" data-act="login">Se connecter</button></div>`;
      return;
    }
    const items = S.lib[S.libFilter];
    if (!items) { list.innerHTML = '<div class="li"><div class="cv skel"></div><div class="tx" style="flex:1"><div class="skel" style="height:14px;width:70%"></div></div></div>'.repeat(6); return; }
    const liked = S.libFilter === 'playlists' ? `<div class="li" data-k="${reg({ item: { type: 'playlist', title: 'Titres likés', browseId: 'VLLM' } })}" data-act="open-item" data-menu="item" data-id="VLLM"><div class="cv liked">${I('heartFill')}</div><div class="tx"><b>Titres likés</b><small>Playlist</small></div></div>` : '';
    list.innerHTML = liked + items.map((it) => {
      const k = reg({ item: it });
      return `<div class="li" data-k="${k}" data-act="open-item" data-menu="item" data-id="${esc(it.browseId)}" title=""><div class="cv ${it.type === 'artist' ? 'round' : ''}">${img(it.thumb)}</div><div class="tx"><b>${esc(it.title)}</b><small>${esc(it.subtitle || (it.type === 'artist' ? 'Artiste' : ''))}</small></div></div>`;
    }).join('') || `<div class="side-empty"><p>Rien ici pour l'instant.</p></div>`;
    markSide();
  }
  function markSide() {
    const r = H.list[H.i]?.route; const playId = S.queue.source?.route?.id;
    $$('#sideList .li').forEach((li) => {
      li.classList.toggle('on', !!r && r.v === 'browse' && li.dataset.id === r.id);
      li.classList.toggle('playing', !!playId && li.dataset.id === playId);
      const has = li.querySelector('.eq');
      if (li.dataset.id === playId && !has) li.insertAdjacentHTML('beforeend', eq());
      if (li.dataset.id !== playId && has) has.remove();
    });
  }

  /* ---------- Panneau de droite ---------- */
  function setRight(mode) {
    S.right = S.right === mode ? null : mode;
    document.body.classList.toggle('has-right', !!S.right);
    $('#right').hidden = !S.right;
    $('#bQueue').classList.toggle('on', S.right === 'queue');
    $('#bNow').classList.toggle('on', S.right === 'now');
    window.ytm.setSettings({ rightPanel: S.right });
    S.nowKey = null; renderRight();
  }
  function renderRight() {
    const r = $('#right');
    if (!S.right) return;
    const q = S.queue, cur = curTrack();
    if (S.right === 'queue') {
      const next = q.items.slice(q.index + 1, q.index + 101);
      r.innerHTML = `<div class="rp-head"><b>File d'attente</b><button class="ib" data-act="toggle-queue" title="Fermer">${I('close')}</button></div><div class="rp-body">
        ${cur ? `<h4>En cours de lecture</h4>${qrow(cur, q.index, true)}` : '<div class="empty" style="padding:40px 8px">La file d\'attente est vide.</div>'}
        ${next.length ? `<h4>À suivre<small>${q.source?.title ? 'Depuis : ' + esc(q.source.title) : ''}</small></h4>${next.map((t, i) => qrow(t, q.index + 1 + i)).join('')}` : ''}
        ${next.length ? `<button class="outline more-btn" data-act="clear-queue" style="margin:16px 8px">Vider la file d'attente</button>` : ''}</div>`;
    } else {
      const nx = q.items[q.index + 1];
      const lid = S.player.lyricsId, ly = lid && S.lyricsCache.get(lid);
      r.innerHTML = `<div class="rp-head"><b>${esc(q.source?.title || 'En lecture')}</b><button class="ib" data-act="toggle-now" title="Fermer">${I('close')}</button></div><div class="rp-body">
        ${cur ? `<div class="now-cover">${img(cur.thumb && cur.thumb.replace(/=w\d+-h\d+/, '=w800-h800'))}</div>
        <div class="now-t"><div><b>${esc(cur.title)}</b><small>${artistLinks(cur)}</small></div><button class="ib np-like ${S.player.like === 'LIKE' ? 'on' : ''}" data-act="like" title="Titres likés">${I(S.player.like === 'LIKE' ? 'heartFill' : 'heart')}</button></div>
        ${lid ? `<div class="box"><b>Paroles</b><div style="white-space:pre-wrap;font-weight:700;font-size:16px;line-height:1.5;max-height:180px;overflow:hidden;-webkit-mask:linear-gradient(#000 60%,transparent)">${ly ? esc(ly.text.split('\n').slice(0, 9).join('\n')) : '…'}</div><button class="outline" data-act="lyrics" style="margin-top:12px">Afficher les paroles</button></div>` : ''}
        ${nx ? `<div class="box"><b>À suivre</b>${qrow(nx, q.index + 1)}</div>` : ''}` : '<div class="empty" style="padding:40px 8px">Rien en lecture.</div>'}</div>`;
      if (lid && !ly && !S.lyricsPending?.has(lid)) {
        (S.lyricsPending = S.lyricsPending || new Set()).add(lid);
        window.ytm.api('lyrics', lid).then((x) => { S.lyricsCache.set(lid, x || { text: 'Pas de paroles disponibles.', source: '' }); if (S.right === 'now') renderRight(); }).catch(() => {}).finally(() => S.lyricsPending.delete(lid));
      }
    }
  }
  function qrow(t, i, isCurrent) {
    const k = reg({ item: t, qIndex: i });
    return `<div class="trk qrow ${isCurrent ? 'playing' : ''}" data-k="${k}" data-act="jump" data-menu="queue" ${isCurrent ? '' : 'draggable="true"'} data-uid="${t.uid}">
      <div class="cv">${img(t.thumb)}<span class="ov">${I(isCurrent && S.player.playing ? 'pause' : 'play')}</span></div>
      <div><div class="tt">${esc(t.title)}</div><div class="ss">${t.explicit ? '<span class="exp">E</span>' : ''}${artistLinks(t)}</div></div>
      <div class="rt">${isCurrent ? eq() : ''}<button class="ib" data-act="item-menu" title="Plus d'options">${I('more')}</button></div></div>`;
  }
  // glisser-déposer dans la file
  let dragUid = null;
  document.addEventListener('dragstart', (e) => { const r = e.target.closest?.('.qrow[draggable="true"]'); if (!r) return; dragUid = +r.dataset.uid; e.dataTransfer.effectAllowed = 'move'; });
  document.addEventListener('dragover', (e) => { const r = e.target.closest?.('.qrow'); if (!r || dragUid == null) return; e.preventDefault(); $$('.qrow.drag-over').forEach((x) => x.classList.remove('drag-over')); r.classList.add('drag-over'); });
  document.addEventListener('drop', (e) => {
    const r = e.target.closest?.('.qrow'); $$('.qrow.drag-over').forEach((x) => x.classList.remove('drag-over'));
    if (!r || dragUid == null) return; e.preventDefault();
    const to = got(r)?.qIndex; if (to != null) window.ytm.cmd('move', dragUid, Math.max(S.queue.index + 1, to));
    dragUid = null;
  });
  document.addEventListener('dragend', () => { dragUid = null; $$('.qrow.drag-over').forEach((x) => x.classList.remove('drag-over')); });

  /* ---------- Lecture ---------- */
  const toast = (() => { let t; return (text) => { const el = $('#toast'); el.textContent = text; el.classList.add('show'); clearTimeout(t); t = setTimeout(() => el.classList.remove('show'), 2600); }; })();
  async function run(p, okMsg) { try { await p; if (okMsg) toast(okMsg); } catch (e) { toast(String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); } }

  async function playItem(data) {
    const { item: it, ctx = {}, index } = data;
    if (!it) return;
    if (it.type === 'song') {
      if (isCur(it.videoId)) return window.ytm.cmd('toggle');
      if (ctx.mode === 'list' && ctx.list) {
        const songs = ctx.list.filter((x) => x.type === 'song' || x.videoId);
        const i = Math.max(0, index ?? songs.findIndex((x) => x.videoId === it.videoId));
        return run(window.ytm.cmd('playList', songs, i, ctx.source || null));
      }
      return run(window.ytm.cmd('playSong', it, { title: 'Radio · ' + it.title }));
    }
    const source = { title: it.title, route: it.browseId ? { v: 'browse', id: it.browseId } : null, thumb: it.thumb, type: it.type, subtitle: it.subtitle };
    if (S.queue.source?.route?.id && S.queue.source.route.id === it.browseId) return window.ytm.cmd('toggle');
    if (it.play?.playlistId || it.play?.videoId) return run(window.ytm.cmd('playEndpoint', it.play, source));
    if (it.type === 'artist') return playArtist(it.browseId, it.title, false);
    if (it.browseId) {
      const d = await window.ytm.api('browse', it.browseId, it.params || null);
      if (d.header?.play) return run(window.ytm.cmd('playEndpoint', d.header.play, source));
      const list = d.sections.find((s) => s.kind === 'list');
      if (list) return run(window.ytm.cmd('playList', list.items.map((t) => ({ ...t, thumb: t.thumb || d.header?.thumb, artistText: t.artistText || d.header?.strap })), 0, source));
      toast('Rien à lire ici');
    }
  }
  async function playArtist(id, title, radio) {
    const d = await window.ytm.api('browse', id);
    const ep = radio ? (d.header?.radio || d.header?.shuffle) : (d.header?.shuffle || d.header?.radio);
    if (ep) return run(window.ytm.cmd('playEndpoint', ep, { title: (radio ? 'Radio · ' : '') + (title || d.header?.title), route: { v: 'browse', id }, thumb: d.header?.thumb, type: 'artist' }));
    const list = d.sections.find((s) => s.kind === 'list');
    if (list) return run(window.ytm.cmd('playList', list.items, 0, { title, route: { v: 'browse', id } }));
  }
  async function tracksOf(it) {
    if (it.type === 'song') return [it];
    if (it.play?.playlistId) { const r = await window.ytm.api('next', it.play.videoId || null, it.play.playlistId, it.play.params || null); return r.items; }
    const d = await window.ytm.api('browse', it.browseId);
    if (d.header?.play?.playlistId) { const r = await window.ytm.api('next', null, d.header.play.playlistId); return r.items; }
    return d.sections.find((s) => s.kind === 'list')?.items || [];
  }

  /* ---------- Barre de lecture ---------- */
  let lastUid = null;
  function onPlayer(p) {
    S.player = { ...S.player, ...p, at: p.at || Date.now() };
    document.body.classList.toggle('paused', !p.playing);
    $('#bPlay').innerHTML = I(p.playing ? 'pause' : 'play');
    $('#bPlay').title = p.playing ? 'Pause' : 'Lecture';
    $('#bPlay').classList.toggle('busy', !!p.buffering);
    const liked = p.like === 'LIKE';
    $('#npLike').innerHTML = I(liked ? 'heartFill' : 'heart'); $('#npLike').classList.toggle('on', liked);
    $('#npLike').title = liked ? 'Retirer des titres likés' : 'Ajouter aux titres likés';
    $('#prog').classList.toggle('disabled', !!p.ad || !p.track);
    const vol = p.muted ? 0 : (p.vol ?? 100);
    if (!volDrag) setRange('vol', vol / 100);
    $('#bVol').innerHTML = I(p.muted || vol === 0 ? 'volumeMute' : vol < 50 ? 'volumeLow' : 'volume');
    const t = p.track;
    const uid = t?.uid ?? null;
    if (uid !== lastUid) {
      lastUid = uid;
      $('#npCover').innerHTML = t ? img(t.thumb) : '';
      $('#npTitle').innerHTML = t ? (t.album?.id ? `<a data-act="go" data-view="browse" data-id="${esc(t.album.id)}">${esc(t.title)}</a>` : esc(t.title)) : '';
      $('#npArtist').innerHTML = t ? artistLinks(t) : '';
      document.title = t ? `${t.title} • ${t.artistText || ''}` : 'YouTube Music';
      refreshPlayingMarks();
      const e = H.list[H.i];
      if (e?.route.v === 'lyrics' && e.lyricsFor !== t?.uid) go({ v: 'lyrics', fresh: true }, { replace: true });
    } else refreshPlayIcons();
    $('#npArtist').querySelector('.ad-tag')?.remove();
    if (p.ad) $('#npArtist').insertAdjacentHTML('afterbegin', '<span class="ad-tag">Pub</span>');
    $('#tDur').textContent = fmt(p.d);
    const nowKey = [uid, p.like, p.lyricsId, S.queue.items[S.queue.index + 1]?.uid].join('|');
    if (S.right === 'now' && nowKey !== S.nowKey) { S.nowKey = nowKey; renderRight(); }
    const e = H.list[H.i];
    if (e?.route.v === 'lyrics' && p.lyricsId && !e.lyricsFor) go({ v: 'lyrics', fresh: true }, { replace: true });
  }
  function onQueue(q) {
    const prevSrc = S.queue.source?.route?.id;
    S.queue = q;
    $('#bShuffle').classList.toggle('on', q.shuffle);
    $('#bShuffle').title = q.shuffle ? 'Désactiver la lecture aléatoire' : 'Lecture aléatoire';
    $('#bRepeat').innerHTML = I(q.repeat === 'one' ? 'repeatOne' : 'repeat');
    $('#bRepeat').classList.toggle('on', q.repeat !== 'off');
    $('#bRepeat').title = q.repeat === 'off' ? 'Répéter tout' : q.repeat === 'all' ? 'Répéter le titre' : 'Ne pas répéter';
    if (S.right) renderRight();
    if (prevSrc !== q.source?.route?.id) markSide();
    refreshPlayingMarks();
  }
  function refreshPlayingMarks() {
    const vid = curTrack()?.videoId;
    $$('[data-vid]').forEach((el) => {
      const on = el.dataset.vid === vid;
      if (on === el.classList.contains('playing')) return;
      el.classList.toggle('playing', on);
      const n = el.querySelector('.n .num');
      if (n) n.innerHTML = on && S.player.playing ? eq() : String((got(el)?.index ?? 0) + 1);
      const rt = el.querySelector('.rt');
      if (rt) { rt.querySelector('.eq')?.remove(); if (on) rt.insertAdjacentHTML('afterbegin', eq()); }
    });
    refreshPlayIcons();
  }
  function refreshPlayIcons() {
    const vid = curTrack()?.videoId, pl = S.player.playing;
    $$('[data-vid]').forEach((el) => {
      const on = el.dataset.vid === vid;
      const b = el.querySelector('.pl, .ov'); if (b) b.innerHTML = I(on && pl ? 'pause' : 'play');
      const n = el.querySelector('.n .num'); if (n && on) n.innerHTML = pl ? eq() : String((got(el)?.index ?? 0) + 1);
    });
    const src = S.queue.source?.route?.id;
    const e = H.list[H.i];
    const pagePlaying = src && e?.route.v === 'browse' && e.route.id === src && pl;
    $$('.actions [data-act="play-page"], .actions [data-act="play-artist"], #stickyBar .fab').forEach((b) => { b.innerHTML = I(pagePlaying ? 'pause' : 'play'); });
  }

  // progression fluide : interpolée entre deux mises à jour
  let progDrag = false, volDrag = false, lastSec = -1;
  function setRange(id, ratio) {
    ratio = Math.max(0, Math.min(1, ratio || 0));
    $(`#${id}Fill`).style.transform = `scaleX(${ratio})`;
    $(`#${id}Knob`).style.left = (ratio * 100) + '%';
  }
  function tick() {
    const p = S.player;
    if (!progDrag) {
      const t = p.playing && !p.ad ? Math.min(p.d || 0, p.t + (Date.now() - p.at) / 1000) : p.t;
      setRange('prog', p.d ? t / p.d : 0);
      const sec = Math.floor(t);
      if (sec !== lastSec) { lastSec = sec; $('#tCur').textContent = fmt(t); }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  function bindRange(id, onMove, onDone) {
    const el = $('#' + id);
    const ratio = (e) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId); el.classList.add('drag');
      onMove(ratio(e), true);
      const mv = (ev) => onMove(ratio(ev), true);
      const up = (ev) => { el.classList.remove('drag'); el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); onDone(ratio(ev)); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    });
  }
  bindRange('prog', (r) => { progDrag = true; setRange('prog', r); $('#tCur').textContent = fmt(r * (S.player.d || 0)); }, (r) => {
    progDrag = false; const t = r * (S.player.d || 0); S.player.t = t; S.player.at = Date.now(); window.ytm.cmd('seek', t);
  });
  let volSend = 0;
  bindRange('vol', (r) => { volDrag = true; setRange('vol', r); const now = Date.now(); if (now - volSend > 60) { volSend = now; window.ytm.cmd('volume', Math.round(r * 100)); } }, (r) => { volDrag = false; window.ytm.cmd('volume', Math.round(r * 100)); });
  $('#vol').addEventListener('wheel', (e) => { e.preventDefault(); const v = (S.player.muted ? 0 : S.player.vol ?? 100) + (e.deltaY < 0 ? 5 : -5); window.ytm.cmd('volume', Math.max(0, Math.min(100, v))); }, { passive: false });
  // survol de la barre de progression : affiche le temps visé
  $('#prog').addEventListener('mousemove', (e) => { const r = $('#prog').getBoundingClientRect(); const x = (e.clientX - r.left) / r.width; tipShow(fmt(x * (S.player.d || 0)), e.clientX, r.top - 8, true); });
  $('#prog').addEventListener('mouseleave', tipHide);

  /* ---------- Suggestions de recherche ---------- */
  const qIn = $('#q');
  let sgTimer, sgSel = -1, sgSeq = 0;
  function syncSearchBox() { $('#searchbox').classList.toggle('has', !!qIn.value); }
  function hideSuggest() { $('#suggest').hidden = true; sgSel = -1; }
  qIn.addEventListener('focus', () => { if (H.list[H.i]?.route.v !== 'search') go({ v: 'search', q: qIn.value }); });
  qIn.addEventListener('input', () => {
    syncSearchBox(); clearTimeout(sgTimer);
    const v = qIn.value.trim();
    if (!v) { hideSuggest(); go({ v: 'search', q: '' }, { replace: H.list[H.i]?.route.v === 'search' }); return; }
    sgTimer = setTimeout(async () => {
      const my = ++sgSeq;
      const r = await window.ytm.api('suggest', v).catch(() => null);
      if (!r || my !== sgSeq || qIn.value.trim() !== v || document.activeElement !== qIn) return;
      const box = $('#suggest');
      box.innerHTML = [
        ...r.queries.slice(0, 5).map((s) => `<div class="sg" data-act="sg-query" data-q="${esc(s)}">${I('search')}<b>${esc(s)}</b></div>`),
        ...r.items.slice(0, 5).map((it) => `<div class="sg" data-k="${reg({ item: it })}" data-act="sg-item">${okUrl(it.thumb) ? `<img src="${esc(it.thumb)}" class="${it.type === 'artist' ? 'round' : ''}" alt="">` : ''}<div style="overflow:hidden"><b>${esc(it.title)}</b><small>${esc(it.type === 'artist' ? 'Artiste' : it.type === 'album' ? 'Album • ' + (it.subtitle || '') : it.type === 'song' ? 'Titre • ' + (it.artistText || '') : it.subtitle || '')}</small></div></div>`),
      ].join('');
      box.hidden = !box.children.length; sgSel = -1;
    }, 160);
  });
  qIn.addEventListener('keydown', (e) => {
    const box = $('#suggest'); const rows = $$('.sg', box);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (box.hidden || !rows.length) return;
      e.preventDefault(); sgSel = (sgSel + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
      rows.forEach((r, i) => r.classList.toggle('sel', i === sgSel));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (sgSel >= 0 && rows[sgSel]) rows[sgSel].click();
      else { hideSuggest(); go({ v: 'search', q: qIn.value.trim() }, { replace: H.list[H.i]?.route.v === 'search' }); }
    } else if (e.key === 'Escape') { hideSuggest(); qIn.blur(); }
  });
  qIn.addEventListener('blur', () => setTimeout(hideSuggest, 150));

  /* ---------- Menu contextuel ---------- */
  const menuEl = $('#menu');
  function closeMenu() { menuEl.hidden = true; }
  function openMenu(x, y, entries) {
    menuEl.innerHTML = entries.map((e, i) => e === '-' ? '<hr>' : `<button data-mi="${i}">${I(e.icon || 'note')}<span>${esc(e.label)}</span>${e.sub ? I('chevronRight') : ''}</button>`).join('');
    menuEl.hidden = false;
    menuEl._entries = entries;
    const r = menuEl.getBoundingClientRect();
    menuEl.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
    menuEl.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  }
  menuEl.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-mi]'); if (!b) return;
    const en = menuEl._entries[+b.dataset.mi];
    if (en.sub) { const subs = await en.sub(); const r = menuEl.getBoundingClientRect(); openMenu(r.left, r.top, subs); return; }
    closeMenu(); en.run?.();
  });
  const link = (it) => it.videoId ? `https://music.youtube.com/watch?v=${it.videoId}` : it.browseId?.startsWith('VL') ? `https://music.youtube.com/playlist?list=${it.browseId.slice(2)}` : it.browseId?.startsWith('UC') ? `https://music.youtube.com/channel/${it.browseId}` : it.browseId ? `https://music.youtube.com/browse/${it.browseId}` : '';
  async function playlistTargets(videoId) {
    if (!S.auth.loggedIn) return [{ label: 'Connecte-toi d\'abord', icon: 'user', run: () => openLogin() }];
    if (!S.lib.playlists) S.lib.playlists = await window.ytm.api('libraryPlaylists').catch(() => []);
    const mine = S.lib.playlists.filter((p) => p.browseId !== 'VLLM' && !/^VLRD/.test(p.browseId));
    return mine.length ? mine.slice(0, 40).map((p) => ({ label: p.title, icon: 'note', run: () => run(window.ytm.api('addToPlaylist', p.browseId, videoId), `Ajouté à « ${p.title} »`) })) : [{ label: 'Aucune playlist', icon: 'note' }];
  }
  function itemMenu(data, x, y, isQueue) {
    const it = data.item; if (!it) return;
    const E = [];
    if (it.type === 'song') {
      if (isQueue && !isCur(it.videoId)) E.push({ label: 'Retirer de la file d\'attente', icon: 'close', run: () => window.ytm.cmd('remove', it.uid) });
      if (!isQueue) {
        E.push({ label: 'Lire ensuite', icon: 'queue', run: () => run(window.ytm.cmd('addNext', it), 'Sera lu ensuite') });
        E.push({ label: 'Ajouter à la file d\'attente', icon: 'addQueue', run: () => run(window.ytm.cmd('add', it), 'Ajouté à la file d\'attente') });
      }
      E.push({ label: 'Lancer la radio du titre', icon: 'radio', run: () => run(window.ytm.cmd('playSong', it)) });
      E.push('-');
      E.push({ label: 'Ajouter aux titres likés', icon: 'heart', run: () => run(window.ytm.api('like', it.videoId, 'LIKE'), 'Ajouté aux titres likés') });
      E.push({ label: 'Ajouter à une playlist', icon: 'plus', sub: () => playlistTargets(it.videoId) });
      E.push('-');
      const a = it.artists?.[0];
      if (a?.id) E.push({ label: 'Aller à l\'artiste', icon: 'user', run: () => go({ v: 'browse', id: a.id }) });
      if (it.album?.id) E.push({ label: 'Aller à l\'album', icon: 'album', run: () => go({ v: 'browse', id: it.album.id }) });
    } else if (it.type === 'artist') {
      E.push({ label: 'Lancer la radio de l\'artiste', icon: 'radio', run: () => playArtist(it.browseId, it.title, true) });
    } else if (it.browseId) {
      E.push({ label: 'Lire', icon: 'play', run: () => playItem({ item: it }) });
      E.push({ label: 'Lire ensuite', icon: 'queue', run: () => run(tracksOf(it).then((l) => window.ytm.cmd('addNext', l)), 'Sera lu ensuite') });
      E.push({ label: 'Ajouter à la file d\'attente', icon: 'addQueue', run: () => run(tracksOf(it).then((l) => window.ytm.cmd('add', l)), 'Ajouté à la file d\'attente') });
    }
    const l = link(it);
    if (l) { E.push('-'); E.push({ label: 'Copier le lien', icon: 'link', run: () => { window.ytm.copy(l); toast('Lien copié'); } }); }
    if (E[E.length - 1] === '-') E.pop();
    openMenu(x, y, E);
  }

  /* ---------- Info-bulles ---------- */
  let tipT;
  function tipShow(text, x, y, now) {
    const el = $('#tip'); el.textContent = text;
    const place = () => { const r = el.getBoundingClientRect(); el.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, x - r.width / 2)) + 'px'; el.style.top = Math.max(8, y - r.height) + 'px'; el.classList.add('show'); };
    clearTimeout(tipT); if (now) place(); else tipT = setTimeout(place, 450);
  }
  function tipHide() { clearTimeout(tipT); $('#tip').classList.remove('show'); }
  document.addEventListener('mouseover', (e) => {
    const t = e.target.closest('[title]');
    if (t && t.title) { t.dataset.tip = t.title; t.removeAttribute('title'); }
    const tt = e.target.closest('[data-tip]');
    if (tt) { const r = tt.getBoundingClientRect(); tipShow(tt.dataset.tip, r.left + r.width / 2, r.top - 8); } else if (!e.target.closest('#prog')) tipHide();
  });
  document.addEventListener('mousedown', tipHide);

  /* ---------- Actions (délégation) ---------- */
  const ACT = {
    back, fwd, reload: () => go({ ...H.list[H.i].route, fresh: true }, { replace: true }),
    go: (el) => { const d = el.dataset; const r = { v: d.view }; if (d.id) r.id = d.id; if (d.params) r.params = d.params; if (d.q != null) r.q = d.q; go(r); },
    'open-item': (el) => {
      const data = got(el); const it = data?.item; if (!it) return;
      if (it.type === 'song') return playItem(data);
      if (it.type === 'mood') return go({ v: 'browse', id: it.browseId, params: it.params });
      if (it.browseId) go({ v: 'browse', id: it.browseId, ...(it.type === 'page' && it.params ? { params: it.params } : {}) });
    },
    'play-item': (el) => playItem(got(el) || {}),
    sel: (el) => { $$('.sel', view).forEach((x) => x.classList.remove('sel')); el.classList.add('sel'); },
    'item-menu': (el, e) => { const r = el.getBoundingClientRect(); itemMenu(got(el) || {}, r.left, r.bottom + 4, !!el.closest('[data-menu="queue"]')); e.stopPropagation(); },
    'like-item': (el) => { const it = got(el)?.item; if (!it) return; run(window.ytm.api('like', it.videoId, 'LIKE'), 'Ajouté aux titres likés'); el.classList.add('liked'); el.innerHTML = I('heartFill'); },
    'play-page': () => { const e = H.list[H.i]; if (S.queue.source?.route?.id === e.route.id) return window.ytm.cmd('toggle'); const p = e.play; if (!p) return; if (p.h?.play) run(window.ytm.cmd('playEndpoint', p.h.play, p.source)); else run(window.ytm.cmd('playList', p.tracks, 0, p.source)); },
    'shuffle-page': async () => { const p = H.list[H.i].play; if (!p) return; if (p.h?.play?.playlistId) return run(window.ytm.cmd('playEndpoint', { playlistId: p.h.play.playlistId }, p.source, { shuffle: true })); await window.ytm.cmd('playList', p.tracks, Math.floor(Math.random() * p.tracks.length), p.source); window.ytm.cmd('setShuffle', true); },
    'sticky-play': () => { const e = H.list[H.i]; if (e.play) ACT['play-page'](); else { const a = $('.actions [data-act="play-artist"]', e.el); a && a.click(); } },
    'play-artist': (el) => { const it = got(el)?.item; if (S.queue.source?.route?.id === it.browseId) return window.ytm.cmd('toggle'); const h = it.header; const ep = h?.shuffle || h?.radio; if (ep) run(window.ytm.cmd('playEndpoint', ep, { title: it.title, route: { v: 'browse', id: it.browseId }, thumb: h?.thumb, type: 'artist' })); else playArtist(it.browseId, it.title); },
    'radio-artist': (el) => { const it = got(el)?.item; const ep = it.header?.radio; if (ep) run(window.ytm.cmd('playEndpoint', ep, { title: 'Radio · ' + it.title, route: { v: 'browse', id: it.browseId }, thumb: it.header?.thumb, type: 'artist' })); },
    subscribe: async (el) => { const on = el.dataset.on !== '1'; try { await window.ytm.api('subscribe', el.dataset.ch, on); el.dataset.on = on ? '1' : '0'; el.textContent = on ? 'Abonné' : "S'abonner"; el.classList.toggle('on', on); } catch { toast('Connecte-toi pour t\'abonner'); } },
    'scroll-row': (el) => { const row = el.closest('.shelf').querySelector('.scroller'); row.scrollBy({ left: (+el.dataset.dir) * row.clientWidth * 0.85, behavior: 'smooth' }); },
    toggle: () => window.ytm.cmd('toggle'), next: () => window.ytm.cmd('next'), prev: () => window.ytm.cmd('prev'),
    shuffle: () => window.ytm.cmd('setShuffle', !S.queue.shuffle), repeat: () => window.ytm.cmd('setRepeat'),
    like: () => window.ytm.cmd('like'), mute: () => window.ytm.cmd('mute'),
    'toggle-queue': () => setRight('queue'), 'toggle-now': () => setRight('now'),
    lyrics: () => { if (H.list[H.i]?.route.v === 'lyrics') back(); else go({ v: 'lyrics', fresh: true }); },
    jump: (el) => { const d = got(el); if (d?.qIndex === S.queue.index) window.ytm.cmd('toggle'); else if (d?.qIndex != null) window.ytm.cmd('jump', d.qIndex); },
    'clear-queue': () => window.ytm.cmd('clear'),
    overlay: () => window.ytm.win('overlay-toggle'),
    login: () => openLogin(), 'login-window': () => { closeLogin(); window.ytm.login(); }, 'open-browser': () => window.ytm.openInBrowser(), 'close-login': () => closeLogin(), 'do-import': () => doImport(), logout: () => run(window.ytm.logout(), 'Déconnecté'),
    account: () => go({ v: 'settings' }),
    'toggle-side': () => { document.body.classList.toggle('side-mini'); window.ytm.setSettings({ sidebarCollapsed: document.body.classList.contains('side-mini') }); },
    'lib-filter': (el) => { S.libFilter = el.dataset.k2; renderSide(); if (!S.lib[S.libFilter]?.length) loadLib(S.libFilter); },
    'clear-search': () => { qIn.value = ''; syncSearchBox(); qIn.focus(); go({ v: 'search', q: '' }, { replace: H.list[H.i]?.route.v === 'search' }); },
    'sg-query': (el) => { qIn.value = el.dataset.q; syncSearchBox(); hideSuggest(); go({ v: 'search', q: el.dataset.q }, { replace: H.list[H.i]?.route.v === 'search' }); },
    'sg-item': (el) => { hideSuggest(); const d = got(el); if (!d) return; qIn.blur(); if (d.item.type === 'song') playItem(d); else ACT['open-item'](el); },
    accent: (el) => applySettings({ accent: el.dataset.c }, true),
    'set-toggle': (el) => { const k = el.dataset.key; const v = !S.settings[k]; el.classList.toggle('on', v); applySettings({ [k]: v }, true); },
    'record-key': (el) => recordKey(el),
  };
  document.addEventListener('click', (e) => {
    if (!menuEl.contains(e.target)) closeMenu();
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = ACT[el.dataset.act];
    if (fn) { if (el.tagName === 'A' || el.closest('a[data-act]')) e.preventDefault(); e.stopPropagation(); fn(el, e); }
  });
  document.addEventListener('dblclick', (e) => {
    const el = e.target.closest('[data-dbl]');
    if (el && !e.target.closest('button, a')) ACT[el.dataset.dbl]?.(el, e);
  });
  document.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('[data-menu]');
    if (!el) return;
    e.preventDefault();
    itemMenu(got(el) || {}, e.clientX, e.clientY, el.dataset.menu === 'queue');
  });
  document.addEventListener('mouseup', (e) => { if (e.button === 3) back(); if (e.button === 4) fwd(); });

  /* ---------- Clavier ---------- */
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
    if (recording) return;
    if (e.key === 'Escape') { closeMenu(); hideSuggest(); if ($('#login') && !$('#login').hidden) closeLogin(); }
    if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); return back(); }
    if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); return fwd(); }
    if (e.ctrlKey && (e.key === 'l' || e.key === 'k' || e.key === 'f')) { e.preventDefault(); qIn.focus(); qIn.select(); return; }
    if (typing) return;
    if (e.code === 'Space') { e.preventDefault(); window.ytm.cmd('toggle'); }
    else if (e.ctrlKey && e.key === 'ArrowRight') window.ytm.cmd('next');
    else if (e.ctrlKey && e.key === 'ArrowLeft') window.ytm.cmd('prev');
    else if (e.ctrlKey && e.key === 'ArrowUp') { e.preventDefault(); window.ytm.cmd('volume', Math.min(100, (S.player.vol ?? 100) + 10)); }
    else if (e.ctrlKey && e.key === 'ArrowDown') { e.preventDefault(); window.ytm.cmd('volume', Math.max(0, (S.player.vol ?? 100) - 10)); }
    else if (e.ctrlKey && e.key === 's') { e.preventDefault(); window.ytm.cmd('setShuffle', !S.queue.shuffle); }
    else if (e.ctrlKey && e.key === 'r') { e.preventDefault(); window.ytm.cmd('setRepeat'); }
  });

  /* ---------- Enregistrement du raccourci de l'overlay ---------- */
  let recording = false;
  function recordKey(el) {
    if (recording) return;
    recording = true; el.classList.add('rec'); el.textContent = 'Appuie sur ta combinaison…';
    const KEYMAP = { Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Enter', Tab: 'Tab', Backquote: '`', Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Delete: 'Delete' };
    const onKey = async (e) => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') return stop();
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
      let k = KEYMAP[e.code] || (e.code.startsWith('Key') ? e.code.slice(3) : e.code.startsWith('Digit') ? e.code.slice(5) : /^F\d+$/.test(e.code) ? e.code : e.code.startsWith('Numpad') ? 'num' + e.code.slice(6).toLowerCase() : null);
      if (!k) return;
      const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean);
      if (!mods.length && !/^F\d+$/.test(k)) { el.textContent = 'Ajoute Ctrl, Alt ou Maj'; return; }
      const acc = [...mods, k].join('+');
      stop();
      const r = await window.ytm.setSettings({ overlayKey: acc });
      if (!r.keyOk) toast('Ce raccourci est déjà utilisé par une autre appli');
      else toast('Raccourci de l\'overlay : ' + acc.replace('Control', 'Ctrl').replace(/\+/g, ' + '));
    };
    const stop = () => { recording = false; el.classList.remove('rec'); el.textContent = S.keyLabel || S.settings.overlayKey; removeEventListener('keydown', onKey, true); };
    addEventListener('keydown', onKey, true);
  }

  /* ---------- Réglages ---------- */
  function applySettings(patch, save) {
    S.settings = { ...S.settings, ...patch };
    if (patch.keyLabel) S.keyLabel = patch.keyLabel;
    const a = okColor(S.settings.accent); if (a) document.documentElement.style.setProperty('--accent', a);
    document.body.classList.toggle('side-mini', !!S.settings.sidebarCollapsed);
    $('#overlayBtn').dataset.tip = $('#bOverlay').dataset.tip = "Afficher / masquer l'overlay";
    $$('.sw').forEach((s) => s.classList.toggle('on', s.dataset.c === S.settings.accent));
    $$('.switch[data-key]').forEach((sw) => { const on = !!S.settings[sw.dataset.key]; sw.classList.toggle('on', on); sw.setAttribute('aria-checked', on); });
    if ($('#keybox') && !recording) $('#keybox').textContent = S.keyLabel || S.settings.overlayKey;
    if (save) window.ytm.setSettings(patch);
  }

  /* ---------- Compte ---------- */
  async function onAuth(st) {
    S.auth = st || { loggedIn: false };
    $('#loginBtn').hidden = S.auth.loggedIn;
    $('#avatar').hidden = !S.auth.loggedIn;
    S.lib = { playlists: null, albums: null, artists: null };
    renderSide();
    if (S.auth.loggedIn) {
      window.ytm.api('account').then((a) => { S.account = a; if (a?.photo && okUrl(a.photo)) $('#avatar').innerHTML = `<img src="${esc(a.photo)}" alt="">`; else if (a?.name) $('#avatar').innerHTML = `<span>${esc(a.name[0].toUpperCase())}</span>`; }).catch(() => {});
      loadLib('playlists');
    }
  }


  /* ---------- Connexion (import depuis le navigateur) ---------- */
  function openLogin(blocked) {
    let d = $('#login');
    if (!d) { d = document.createElement('div'); d.id = 'login'; d.className = 'modal-wrap'; document.body.appendChild(d); }
    d.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="lgT">
      <button class="ib modal-x" data-act="close-login" title="Fermer">${I('close')}</button>
      <h2 id="lgT">Connecte ton compte YouTube Music</h2>
      ${blocked ? '<p class="warn">Google a refusé la connexion dans la fenêtre de l\'appli. Utilise plutôt la méthode ci-dessous.</p>' : ''}
      <p class="lead">Google bloque les connexions directes dans les applis comme celle-ci. On récupère donc la session de ton navigateur, où tu es déjà connecté. Ça prend une minute, une seule fois.</p>
      <ol class="steps">
        <li><b>Ouvre YouTube Music dans ton navigateur</b> (Chrome, Edge ou Firefox) et vérifie que tu es connecté.<button class="outline" data-act="open-browser">Ouvrir dans mon navigateur</button></li>
        <li><b>Appuie sur F12</b>, va dans l'onglet <kbd>Réseau</kbd> (ou <kbd>Network</kbd>), tape <kbd>browse</kbd> dans le champ de filtre, puis recharge la page avec <kbd>F5</kbd>.</li>
        <li><b>Clique sur une ligne « browse »</b>, puis dans <kbd>En-têtes</kbd> → <kbd>En-têtes de requête</kbd>, fais un clic droit sur la ligne <kbd>cookie</kbd> → <kbd>Copier la valeur</kbd>.</li>
        <li><b>Colle-la ci-dessous</b> et valide.</li>
      </ol>
      <textarea id="ckIn" placeholder="Colle ici la valeur de « cookie » (elle commence souvent par VISITOR_INFO1_LIVE=… ou __Secure-…)" spellcheck="false" autocomplete="off"></textarea>
      <p class="fine">Ce texte donne accès à ton compte : ne le partage avec personne, ni dans un chat. L'appli le garde uniquement sur ton PC, dans sa propre session.</p>
      <div class="modal-foot"><button class="linkbtn" data-act="login-window">Essayer quand même la fenêtre Google</button><button class="pill-white" id="ckGo" data-act="do-import">Se connecter</button></div>
      <div class="modal-err" id="ckErr" hidden></div>
    </div>`;
    d.hidden = false;
    requestAnimationFrame(() => d.classList.add('in'));
    setTimeout(() => $('#ckIn')?.focus(), 50);
  }
  function closeLogin() { const d = $('#login'); if (d) { d.classList.remove('in'); setTimeout(() => { d.hidden = true; d.innerHTML = ''; }, 160); } }
  async function doImport() {
    const ta = $('#ckIn'), btn = $('#ckGo'), err = $('#ckErr');
    if (!ta.value.trim()) { ta.focus(); return; }
    btn.disabled = true; btn.textContent = 'Connexion…'; err.hidden = true;
    const r = await window.ytm.importCookies(ta.value).catch((e) => ({ ok: false, error: String(e?.message || e) }));
    ta.value = '';
    if (r.ok) { closeLogin(); toast('Connecté à YouTube Music'); return; }
    btn.disabled = false; btn.textContent = 'Se connecter';
    err.textContent = r.error || 'La connexion a échoué.'; err.hidden = false;
  }
  window.ytm.on('login-blocked', () => openLogin(true));

  /* ---------- Démarrage ---------- */
  window.ytm.on('recent', (r) => { S.recent = Array.isArray(r) ? r : []; });
  window.ytm.on('player', onPlayer);
  window.ytm.on('queue', onQueue);
  window.ytm.on('toast', (t) => toast(t.text));
  window.ytm.on('settings', (s) => applySettings(s));
  window.ytm.on('navigate', (r) => { if (r && typeof r === 'object' && typeof r.v === 'string') go(r); });
  window.ytm.on('auth', async (st) => { await onAuth(st); go({ v: 'home', fresh: true }); });

  (async () => {
    const st = await window.ytm.getState();
    S.recent = await window.ytm.getRecent().catch(() => []) || [];
    S.version = st.version; S.keyLabel = st.keyLabel;
    applySettings(st.settings);
    onQueue(st.queue); onPlayer(st.player);
    if (st.settings.rightPanel) setRight(st.settings.rightPanel);
    renderSide();
    go({ v: 'home' });
    const auth = await window.ytm.api('status').catch(() => ({ loggedIn: false }));
    await onAuth(auth);
    // rafraîchit l'accueil une fois la bibliothèque connue (pour les raccourcis du haut)
    if (auth.loggedIn && H.list[H.i]?.route.v === 'home') setTimeout(() => { if (H.list[H.i]?.route.v === 'home' && S.lib.playlists?.length) go({ v: 'home', fresh: true }, { replace: true }); }, 1500);
  })();
})();
