/*
 * Moteur injecté dans la page music.youtube.com (fenêtre cachée).
 * - Appelle l'API interne (youtubei) avec la session de l'utilisateur
 * - Transforme les réponses en objets simples pour l'interface
 * - Pilote le lecteur de la page
 * Expose window.__ytm. Exécuté via webContents.executeJavaScript.
 */
(() => {
  if (window.__ytm) return;

  /* ---------- Outils ---------- */
  const txt = (t) => !t ? '' : t.simpleText != null ? t.simpleText : (t.runs || []).map((r) => r.text).join('');
  const first = (o, key, depth = 8) => {
    if (!o || typeof o !== 'object' || depth < 0) return undefined;
    if (key in o) return o[key];
    for (const k in o) { const v = first(o[k], key, depth - 1); if (v !== undefined) return v; }
    return undefined;
  };
  const big = (url, size = 544) => {
    if (!url) return '';
    if (url.startsWith('//')) url = 'https:' + url;
    if (/googleusercontent|ggpht/.test(url)) return url.replace(/=w\d+-h\d+[^&]*$/, `=w${size}-h${size}-l90-rj`).replace(/=s\d+[^&]*$/, `=s${size}`);
    return url;
  };
  const thumbOf = (o, size) => {
    const arr = first(o, 'thumbnails', 6);
    if (!Array.isArray(arr) || !arr.length) return '';
    const best = arr.reduce((a, b) => ((b.width || 0) > (a.width || 0) ? b : a));
    return big(best.url, size);
  };
  const PAGE = {
    MUSIC_PAGE_TYPE_ALBUM: 'album', MUSIC_PAGE_TYPE_AUDIOBOOK: 'album',
    MUSIC_PAGE_TYPE_ARTIST: 'artist', MUSIC_PAGE_TYPE_USER_CHANNEL: 'artist', MUSIC_PAGE_TYPE_LIBRARY_ARTIST: 'artist',
    MUSIC_PAGE_TYPE_PLAYLIST: 'playlist', MUSIC_PAGE_TYPE_PODCAST_SHOW_DETAIL_PAGE: 'playlist',
  };
  const navOf = (ep) => {
    if (!ep) return null;
    if (ep.browseEndpoint) {
      const b = ep.browseEndpoint;
      const pt = b.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType;
      return { kind: PAGE[pt] || (b.browseId?.startsWith('VL') ? 'playlist' : b.browseId?.startsWith('MPRE') ? 'album' : b.browseId?.startsWith('UC') ? 'artist' : 'page'), browseId: b.browseId, params: b.params };
    }
    if (ep.watchEndpoint) return { kind: 'watch', videoId: ep.watchEndpoint.videoId, playlistId: ep.watchEndpoint.playlistId, params: ep.watchEndpoint.params };
    if (ep.watchPlaylistEndpoint) return { kind: 'watch', playlistId: ep.watchPlaylistEndpoint.playlistId, params: ep.watchPlaylistEndpoint.params };
    return null;
  };
  const linksOf = (runs = []) => runs.map((r) => ({ text: r.text, nav: navOf(r.navigationEndpoint) }));
  const artistsOf = (runs = []) => runs.filter((r) => { const n = navOf(r.navigationEndpoint); return n && n.kind === 'artist'; })
    .map((r) => ({ name: r.text, id: navOf(r.navigationEndpoint).browseId }));
  const albumOf = (runs = []) => { const r = runs.find((x) => navOf(x.navigationEndpoint)?.kind === 'album'); return r ? { name: r.text, id: navOf(r.navigationEndpoint).browseId } : null; };
  const isDur = (s) => /^\d{1,2}(:\d{2}){1,2}$/.test((s || '').trim());
  const LABELS = /^(titre|titres|chanson|song|vidéo|video|album|single|ep|artiste|artist|playlist|épisode|episode|podcast|profil|profile)$/i;
  const cleanSub = (runs = []) => {
    let parts = txt({ runs }).split(' • ').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 1 && LABELS.test(parts[0])) parts = parts.slice(1);
    return parts;
  };
  const explicitOf = (r) => !!(r.badges || r.subtitleBadges || []).some((b) => b.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE');
  const playEpOf = (r) => r.thumbnailOverlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint
    || r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint;

  /* ---------- Éléments ---------- */
  function parseItem(w) {
    if (!w || typeof w !== 'object') return null;
    const key = Object.keys(w)[0], r = w[key];
    if (!r) return null;

    if (key === 'musicTwoRowItemRenderer') {
      const nav = navOf(r.navigationEndpoint);
      const subRuns = r.subtitle?.runs || [];
      const item = { title: txt(r.title), subtitle: cleanSub(subRuns).join(' • '), thumb: thumbOf(r.thumbnailRenderer), explicit: explicitOf(r), artists: artistsOf(subRuns) };
      const play = navOf(playEpOf(r));
      if (nav?.kind === 'watch') return { ...item, type: 'song', videoId: nav.videoId, playlistId: nav.playlistId, album: null };
      if (!nav) return null;
      return { ...item, type: nav.kind === 'page' ? 'playlist' : nav.kind, browseId: nav.browseId, params: nav.params, play,
        round: nav.kind === 'artist' };
    }

    if (key === 'musicResponsiveListItemRenderer') {
      const cols = (r.flexColumns || []).map((c) => c.musicResponsiveListItemFlexColumnRenderer?.text || {});
      const fixed = (r.fixedColumns || []).map((c) => txt(c.musicResponsiveListItemFixedColumnRenderer?.text));
      const allRuns = cols.slice(1).flatMap((c) => c.runs || []);
      const titleRun = cols[0]?.runs?.[0];
      const videoId = r.playlistItemData?.videoId || titleRun?.navigationEndpoint?.watchEndpoint?.videoId || navOf(playEpOf(r))?.videoId;
      const thumb = thumbOf(r.thumbnail, 226);
      const rawParts = txt(cols[1]).split(' • ').map((x) => x.trim()).filter(Boolean);
      const label = rawParts.length > 1 && LABELS.test(rawParts[0]) ? rawParts[0].toLowerCase() : '';
      if (videoId) {
        const subParts = cleanSub(cols[1]?.runs || []);
        const dur = fixed.find(isDur) || subParts.find(isDur) || cols.map(txt).find(isDur) || '';
        const artists = artistsOf(allRuns);
        const album = albumOf(allRuns);
        const plays = cols[2] && !albumOf(cols[2].runs || []) ? txt(cols[2]) : '';
        const meta = /vues|views|lectures|écoutes|plays|^\d{4}$/i;
        const artistText = subParts.filter((p) => !isDur(p) && p !== album?.name && !meta.test(p))[0] || artists.map((a) => a.name).join(', ');
        return { type: 'song', videoId, setVideoId: r.playlistItemData?.playlistSetVideoId, label,
          title: txt(cols[0]), artists, artistText, album, duration: dur, thumb, explicit: explicitOf(r), plays: meta.test(plays) ? plays : '',
          video: /^vid/.test(label) };
      }
      const nav = navOf(r.navigationEndpoint);
      if (!nav) return null;
      return { type: nav.kind === 'page' ? 'playlist' : nav.kind, browseId: nav.browseId, params: nav.params, title: txt(cols[0]), label,
        subtitle: cleanSub(cols[1]?.runs || []).join(' • '), thumb, round: nav.kind === 'artist', play: navOf(playEpOf(r)) };
    }

    if (key === 'playlistPanelVideoWrapperRenderer') return parseItem(r.primaryRenderer);
    if (key === 'playlistPanelVideoRenderer') {
      const by = r.longBylineText?.runs || r.shortBylineText?.runs || [];
      const artists = artistsOf(by);
      return { type: 'song', videoId: r.videoId, title: txt(r.title), artists,
        artistText: artists.length ? artists.map((a) => a.name).join(', ') : txt({ runs: by }).split(' • ')[0],
        album: albumOf(by), duration: txt(r.lengthText), thumb: thumbOf(r.thumbnail, 226), selected: !!r.selected };
    }
    if (key === 'musicNavigationButtonRenderer') {
      const nav = navOf(r.clickCommand);
      const c = r.solid?.leftStripeColor;
      const hex = c != null ? '#' + ((c >>> 0) & 0xffffff).toString(16).padStart(6, '0') : '#535353';
      return nav ? { type: 'mood', title: txt(r.buttonText), color: hex, browseId: nav.browseId, params: nav.params } : null;
    }
    if (key === 'musicMultiRowListItemRenderer') {
      const nav = navOf(r.onTap) || navOf(r.title?.runs?.[0]?.navigationEndpoint);
      return { type: nav?.kind === 'watch' ? 'song' : 'playlist', videoId: nav?.videoId, browseId: nav?.browseId, title: txt(r.title), subtitle: txt(r.subtitle), thumb: thumbOf(r.thumbnail) };
    }
    return null;
  }

  /* ---------- Sections ---------- */
  const SHELVES = ['musicCarouselShelfRenderer', 'musicShelfRenderer', 'musicPlaylistShelfRenderer', 'gridRenderer', 'musicCardShelfRenderer', 'musicImmersiveCarouselShelfRenderer'];
  function shelfTitle(r) {
    const h = r.header || {};
    const hh = h.musicCarouselShelfBasicHeaderRenderer || h.gridHeaderRenderer || h.musicImmersiveCarouselShelfBasicHeaderRenderer || h.musicShelfHeaderRenderer || {};
    return { title: txt(hh.title) || txt(r.title), strap: txt(hh.strapline), more: navOf(hh.moreContentButton?.buttonRenderer?.navigationEndpoint) || navOf(r.bottomEndpoint) };
  }
  function contTok(r) {
    const c = r.continuations?.[0];
    if (c) return c.nextContinuationData?.continuation || c.reloadContinuationData?.continuation;
    const last = (r.contents || r.items || []).slice(-1)[0];
    return last?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
  }
  function parseSections(root) {
    const out = [];
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(walk); return; }
      for (const k of Object.keys(o)) {
        if (SHELVES.includes(k)) {
          const r = o[k];
          if (k === 'musicCardShelfRenderer') {
            const nav = navOf(r.title?.runs?.[0]?.navigationEndpoint) || navOf(r.onTap);
            const subRuns = r.subtitle?.runs || [];
            const top = { title: txt(r.title), subtitle: cleanSub(subRuns).join(' • '), thumb: thumbOf(r.thumbnail),
              type: nav?.kind === 'watch' ? 'song' : nav?.kind, videoId: nav?.videoId, browseId: nav?.browseId, artists: artistsOf(subRuns),
              artistText: artistsOf(subRuns).map((a) => a.name).join(', '), round: nav?.kind === 'artist', kindLabel: txt({ runs: subRuns.slice(0, 1) }) };
            out.push({ kind: 'top', title: txt(r.header?.musicCardShelfHeaderBasicRenderer?.title) || 'Meilleur résultat', top, items: (r.contents || []).map(parseItem).filter((x) => x && x.type === 'song') });
            continue;
          }
          const t = shelfTitle(r);
          const items = (r.contents || r.items || []).map(parseItem).filter(Boolean);
          if (!items.length) continue;
          const list = (r.contents || r.items || []).some((c) => c.musicResponsiveListItemRenderer) && items.every((i) => i.type === 'song');
          out.push({ kind: list ? (k === 'musicCarouselShelfRenderer' ? 'grid' : 'list') : 'cards', ...t, items, cont: contTok(r), shelf: k });
        } else walk(o[k]);
      }
    };
    walk(root);
    return out;
  }

  /* ---------- En-tête de page ---------- */
  function parseHeader(root) {
    const keys = ['musicResponsiveHeaderRenderer', 'musicImmersiveHeaderRenderer', 'musicVisualHeaderRenderer', 'musicDetailHeaderRenderer', 'musicEditablePlaylistDetailHeaderRenderer', 'musicHeaderRenderer'];
    let h = null, kind = null;
    for (const k of keys) { const v = first(root, k, 12); if (v) { h = v; kind = k; break; } }
    if (!h) return null;
    if (kind === 'musicEditablePlaylistDetailHeaderRenderer') { const inner = h.header?.musicResponsiveHeaderRenderer || h.header?.musicDetailHeaderRenderer; if (inner) { h = inner; } }
    const strap = h.straplineTextOne?.runs || [];
    const desc = txt(h.description?.musicDescriptionShelfRenderer?.description) || txt(h.description);
    let playEp = null, shuffleEp = null, radioEp = null, subscribe = null;
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      if (o.musicPlayButtonRenderer && !playEp) playEp = navOf(o.musicPlayButtonRenderer.playNavigationEndpoint);
      if (o.buttonRenderer) {
        const ic = o.buttonRenderer.icon?.iconType, ep = o.buttonRenderer.navigationEndpoint || o.buttonRenderer.command;
        if (ic === 'MUSIC_SHUFFLE' && !shuffleEp) shuffleEp = navOf(ep);
        if (ic === 'MIX' && !radioEp) radioEp = navOf(ep);
      }
      if (o.subscribeButtonRenderer && !subscribe) subscribe = { subscribed: !!o.subscribeButtonRenderer.subscribed, channelId: o.subscribeButtonRenderer.channelId, count: txt(o.subscribeButtonRenderer.subscriberCountText) };
      for (const k in o) walk(o[k]);
    };
    walk(h);
    return {
      title: txt(h.title), subtitle: txt(h.subtitle), second: txt(h.secondSubtitle), strap: txt({ runs: strap }), strapArtists: artistsOf(strap),
      strapThumb: thumbOf(h.straplineThumbnail, 120), description: desc, thumb: thumbOf(h.thumbnail, 1200), banner: kind === 'musicImmersiveHeaderRenderer' || kind === 'musicVisualHeaderRenderer',
      play: playEp, shuffle: shuffleEp, radio: radioEp, subscribe, monthly: txt(h.monthlyListenerCount),
    };
  }

  /* ---------- API ---------- */
  async function sha1hex(s) {
    const b = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  async function authHeaders() {
    const c = document.cookie;
    const get = (n) => (c.match(new RegExp('(?:^|; )' + n.replace(/[-.]/g, '\\$&') + '=([^;]+)')) || [])[1];
    const sap = get('SAPISID') || get('__Secure-3PAPISID');
    if (!sap) return {};
    const ts = Math.floor(Date.now() / 1000), origin = 'https://music.youtube.com';
    const h = await sha1hex(`${ts} ${sap} ${origin}`);
    const p1 = get('__Secure-1PAPISID'), p3 = get('__Secure-3PAPISID');
    let auth = `SAPISIDHASH ${ts}_${h}`;
    if (p1) auth += ` SAPISID1PHASH ${ts}_${await sha1hex(`${ts} ${p1} ${origin}`)}`;
    if (p3) auth += ` SAPISID3PHASH ${ts}_${await sha1hex(`${ts} ${p3} ${origin}`)}`;
    return { Authorization: auth };
  }
  async function call(ep, body = {}, query = '') {
    const ctx = window.ytcfg?.get('INNERTUBE_CONTEXT');
    const headers = { 'Content-Type': 'application/json', 'X-Goog-AuthUser': String(window.ytcfg?.get('SESSION_INDEX') || 0), 'X-Origin': location.origin, 'X-Youtube-Client-Name': '67', 'X-Youtube-Client-Version': window.ytcfg?.get('INNERTUBE_CLIENT_VERSION') || '', ...(await authHeaders()) };
    const vd = window.ytcfg?.get('VISITOR_DATA'); if (vd) headers['X-Goog-Visitor-Id'] = vd;
    const r = await fetch(`/youtubei/v1/${ep}?prettyPrint=false${query}`, { method: 'POST', credentials: 'include', headers, body: JSON.stringify({ context: ctx, ...body }) });
    if (!r.ok) throw new Error(`YouTube a répondu ${r.status}`);
    return r.json();
  }
  const browseCont = (tok) => call('browse', {}, `&ctoken=${encodeURIComponent(tok)}&continuation=${encodeURIComponent(tok)}&type=next`);
  const pageCont = (root) => {
    const sl = first(root, 'sectionListRenderer', 10) || first(root, 'sectionListContinuation', 4);
    return sl ? contTok(sl) : undefined;
  };

  const api = {
    async status() {
      return { loggedIn: !!window.ytcfg?.get('LOGGED_IN'), hl: window.ytcfg?.get('HL') };
    },
    async account() {
      try {
        const r = await call('account/account_menu');
        const h = first(r, 'activeAccountHeaderRenderer', 12);
        return h ? { name: txt(h.accountName), handle: txt(h.channelHandle), photo: thumbOf(h.accountPhoto, 120) } : null;
      } catch { return null; }
    },
    async home(tok, params) {
      const r = tok ? await browseCont(tok) : await call('browse', { browseId: 'FEmusic_home', ...(params ? { params } : {}) });
      const chips = tok ? [] : (first(r, 'chipCloudRenderer', 12)?.chips || []).map((c) => ({ text: txt(c.chipCloudChipRenderer?.text), nav: navOf(c.chipCloudChipRenderer?.navigationEndpoint) })).filter((c) => c.nav);
      return { sections: parseSections(r.continuationContents || r.contents), cont: pageCont(r.continuationContents || r.contents), chips };
    },
    async browse(browseId, params, tok) {
      const r = tok ? await browseCont(tok) : await call('browse', { browseId, ...(params ? { params } : {}) });
      const root = r.continuationContents || r;
      // suite d'une liste de titres (playlist longue)
      if (tok) {
        const sh = r.continuationContents?.musicPlaylistShelfContinuation || r.continuationContents?.musicShelfContinuation;
        if (sh) return { items: (sh.contents || []).map(parseItem).filter(Boolean), cont: contTok(sh) };
        const app = first(r, 'appendContinuationItemsAction', 6);
        if (app) return { items: (app.continuationItems || []).map(parseItem).filter(Boolean), cont: (app.continuationItems || []).slice(-1)[0]?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token };
        return { sections: parseSections(root), cont: pageCont(root) };
      }
      return { header: parseHeader(r.header || r.contents), sections: parseSections(r.contents), cont: pageCont(r.contents) };
    },
    async search(query, params) {
      const r = await call('search', { query, ...(params ? { params } : {}) });
      const chips = (first(r, 'chipCloudRenderer', 12)?.chips || []).map((c) => ({ text: txt(c.chipCloudChipRenderer?.text), params: c.chipCloudChipRenderer?.navigationEndpoint?.searchEndpoint?.params })).filter((c) => c.params);
      const sections = parseSections(r.contents);
      const top = sections.find((x) => x.kind === 'top');
      if (top && top.top.type === 'artist') top.items.forEach((i) => { if (!i.artistText) i.artistText = top.top.title; });
      // nouveau format : un résultat par itemSectionRenderer, sans titre de rubrique
      const loose = [];
      const walk = (o) => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) return o.forEach(walk);
        for (const k in o) { if (k === 'itemSectionRenderer') (o[k].contents || []).forEach((c) => { const it = parseItem(c); if (it) loose.push(it); }); else if (!SHELVES.includes(k)) walk(o[k]); } };
      walk(r.contents);
      if (loose.length) {
        const groups = [
          ['Titres', 'list', (i) => i.type === 'song' && !i.video],
          ['Artistes', 'cards', (i) => i.type === 'artist'],
          ['Albums', 'cards', (i) => i.type === 'album'],
          ['Playlists', 'cards', (i) => i.type === 'playlist'],
          ['Vidéos', 'list', (i) => i.type === 'song' && i.video],
        ];
        for (const [title, kind, f] of groups) { const items = loose.filter(f); if (items.length) sections.push({ kind, title, items }); }
      }
      return { sections, chips };
    },
    async suggest(input) {
      const r = await call('music/get_search_suggestions', { input });
      const out = { queries: [], items: [] };
      for (const s of r.contents || []) for (const c of s.searchSuggestionsSectionRenderer?.contents || []) {
        if (c.searchSuggestionRenderer) out.queries.push(txt(c.searchSuggestionRenderer.suggestion));
        else { const it = parseItem(c); if (it) out.items.push(it); }
      }
      return out;
    },
    async next(videoId, playlistId, params) {
      const r = await call('next', { enablePersistentPlaylistPanel: true, isAudioOnly: true, tunerSettingValue: 'AUTOMIX_SETTING_NORMAL', ...(videoId ? { videoId } : {}), ...(playlistId ? { playlistId } : {}), ...(params ? { params } : {}) });
      const panel = first(r, 'playlistPanelRenderer', 14);
      const items = (panel?.contents || []).map(parseItem).filter((x) => x && x.videoId);
      const tabs = first(r, 'watchNextTabbedResultsRenderer', 12)?.tabs || [];
      const tabId = (i) => tabs[i]?.tabRenderer?.endpoint?.browseEndpoint?.browseId;
      const like = first(r.playerOverlays, 'likeStatus', 8);
      return { items, playlistId: panel?.playlistId, lyricsId: tabId(1), relatedId: tabId(2), like, cont: panel?.continuations?.[0]?.nextRadioContinuationData?.continuation };
    },
    async nextCont(playlistId, tok) {
      const r = await call('next', { enablePersistentPlaylistPanel: true, isAudioOnly: true, playlistId, continuation: tok });
      const panel = r.continuationContents?.playlistPanelContinuation;
      return { items: (panel?.contents || []).map(parseItem).filter((x) => x && x.videoId), cont: panel?.continuations?.[0]?.nextRadioContinuationData?.continuation };
    },
    async lyrics(browseId) {
      if (!browseId) return null;
      const r = await call('browse', { browseId });
      const d = first(r, 'musicDescriptionShelfRenderer', 12);
      return d ? { text: txt(d.description), source: txt(d.footer) } : null;
    },
    async like(videoId, status) {
      if (status === 'LIKE') await call('like/like', { target: { videoId } });
      else if (status === 'DISLIKE') await call('like/dislike', { target: { videoId } });
      else await call('like/removelike', { target: { videoId } });
      return true;
    },
    async history() {
      const r = await call('browse', { browseId: 'FEmusic_history' });
      return { sections: parseSections(r.contents) };
    },
    async moods() {
      const r = await call('browse', { browseId: 'FEmusic_moods_and_genres' });
      return { sections: parseSections(r.contents) };
    },
    async libraryPlaylists() {
      const r = await call('browse', { browseId: 'FEmusic_liked_playlists' });
      return parseSections(r.contents).flatMap((s) => s.items).filter((i) => i.type === 'playlist' && i.browseId !== 'VLRDPN');
    },
    async library(kind) {
      const id = { playlists: 'FEmusic_liked_playlists', albums: 'FEmusic_liked_albums', artists: 'FEmusic_library_corpus_track_artists', songs: 'FEmusic_liked_videos' }[kind] || kind;
      const r = await call('browse', { browseId: id });
      return { sections: parseSections(r.contents), cont: pageCont(r.contents) };
    },
    async addToPlaylist(playlistId, videoId) {
      await call('browse/edit_playlist', { playlistId: playlistId.replace(/^VL/, ''), actions: [{ action: 'ACTION_ADD_VIDEO', addedVideoId: videoId }] });
      return true;
    },
    async subscribe(channelId, on) {
      await call(on ? 'subscription/subscribe' : 'subscription/unsubscribe', { channelIds: [channelId] });
      return true;
    },
  };

  /* ---------- Lecteur ---------- */
  const P = () => document.getElementById('movie_player');
  const player = {
    load(videoId) { const p = P(); if (!p) return false; p.loadVideoById({ videoId }); return true; },
    play() { P()?.playVideo(); }, pause() { P()?.pauseVideo(); },
    toggle() { const p = P(); if (!p) return; p.getPlayerState() === 1 ? p.pauseVideo() : p.playVideo(); },
    seek(t) { P()?.seekTo(t, true); },
    volume(v) { const p = P(); if (!p) return; p.unMute(); p.setVolume(Math.round(v)); },
    mute(m) { const p = P(); if (!p) return; m ? p.mute() : p.unMute(); },
    state() {
      const p = P();
      if (!p || !p.getPlayerState) return null;
      return { s: p.getPlayerState(), t: p.getCurrentTime() || 0, d: p.getDuration() || 0, id: p.getVideoData?.()?.video_id || '',
        ad: p.classList.contains('ad-showing'), vol: p.getVolume?.() ?? 100, muted: !!p.isMuted?.(),
        err: (() => { try { const r = p.getPlayerResponse?.(); const id = p.getVideoData?.()?.video_id; return r && r.videoDetails?.videoId === id ? (r.playabilityStatus?.status || null) : null; } catch { return null; } })() };
    },
  };

  // la fenêtre est cachée : on fait croire à la page qu'elle est visible, et on répond « oui » à « Vous êtes toujours là ? »
  try {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.addEventListener('visibilitychange', (e) => e.stopImmediatePropagation(), true);
  } catch {}
  setInterval(() => {
    const d = document.querySelector('ytmusic-you-there-renderer, yt-confirm-dialog-renderer');
    if (d && d.offsetParent !== null) { const b = d.querySelector('button, yt-button-renderer, tp-yt-paper-button'); b && b.click(); }
  }, 5000);

  window.__ytm = { api, player, _parseSections: parseSections, _parseItem: parseItem, _parseHeader: parseHeader };
  true;
})();
