'use strict';
// Données factices pour tester l'interface sans connexion (YTM_MOCK=1). Non utilisé en temps normal.
const COLORS = ['#e8115b', '#1e3264', '#8d67ab', '#27856a', '#e13300', '#148a08', '#bc5900', '#477d95', '#503750', '#af2896', '#509bf5', '#ba5d07'];
const pic = (seed, round) => {
  const c1 = COLORS[seed % COLORS.length], c2 = COLORS[(seed * 7 + 3) % COLORS.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><circle cx="${30 + (seed * 13) % 40}" cy="${35 + (seed * 17) % 30}" r="${18 + seed % 14}" fill="rgba(255,255,255,.22)"/><rect x="${10 + seed % 50}" y="62" width="40" height="8" rx="4" fill="rgba(0,0,0,.25)"/></svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
};
const ARTISTS = ['Stromae', 'Angèle', 'Orelsan', 'Aya Nakamura', 'Daft Punk', 'Indila', 'Gims', 'Christine and the Queens', 'Juliette Armanet', 'PNL', 'Zaho de Sagazan', 'Vianney'];
const SONGS = ['Papaoutai', 'Balance ton quoi', 'La pluie', 'Djadja', 'Get Lucky', 'Dernière danse', 'Sapés comme jamais', 'Tilted', 'Le dernier jour du disco', 'Au DD', 'La symphonie des éclairs', 'Je m\'en vais', 'Formidable', 'Tout oublier', 'Basique', 'Pookie', 'One More Time', 'Tourner dans le vide', 'Bella', 'Saint Claude', 'Brûler le feu', 'Le monde ou rien', 'Les étoiles', 'Fils de joie'];
const ALBUMS = ['Multitude', 'Nonante-Cinq', 'Civilisation', 'Nakamura', 'Random Access Memories', 'Mini World', 'Subliminal', 'Chaleur humaine', 'Brûler le feu', 'Deux frères', 'La symphonie des éclairs', 'N\'attendons pas'];
let seq = 0;
const song = (i) => ({ type: 'song', videoId: 'vid' + i, title: SONGS[i % SONGS.length], artistText: ARTISTS[i % ARTISTS.length], artists: [{ name: ARTISTS[i % ARTISTS.length], id: 'UCart' + (i % ARTISTS.length) }], album: { name: ALBUMS[i % ALBUMS.length], id: 'MPREalb' + (i % ALBUMS.length) }, duration: `${2 + (i % 3)}:${String((i * 17) % 60).padStart(2, '0')}`, thumb: pic(i), explicit: i % 5 === 2, plays: `${(i * 37) % 900 + 12} M lectures` });
const album = (i) => ({ type: 'album', browseId: 'MPREalb' + i, title: ALBUMS[i % ALBUMS.length], subtitle: `Album • ${ARTISTS[i % ARTISTS.length]}`, thumb: pic(i + 40), play: { kind: 'watch', playlistId: 'OLAK' + i } });
const playlist = (i, t) => ({ type: 'playlist', browseId: 'VLPL' + i, title: t || ['Hits du moment', 'Chill français', 'Rap FR', 'Années 2000', 'Focus profond', 'Soirée', 'Pop rétro', 'Indé du dimanche', 'Workout', 'Mélancolie'][i % 10], subtitle: 'YouTube Music • ' + ARTISTS.slice(i % 8, (i % 8) + 3).join(', '), thumb: pic(i + 80), play: { kind: 'watch', playlistId: 'PL' + i } });
const artist = (i) => ({ type: 'artist', browseId: 'UCart' + i, title: ARTISTS[i % ARTISTS.length], subtitle: `${(i * 3) % 40 + 2},${i % 9} M auditeurs/mois`, thumb: pic(i + 120), round: true });
const range = (n, f, o = 0) => Array.from({ length: n }, (_, i) => f(i + o));

module.exports = async function mock(method, ...a) {
  await new Promise((r) => setTimeout(r, 120));
  switch (method) {
    case 'status': return { loggedIn: true };
    case 'account': return { name: 'Sanawo', handle: '@sanawo', photo: pic(7) };
    case 'home': return a[0] ? { sections: [{ kind: 'cards', title: 'Nouveautés', items: range(10, album, 20) }], cont: null } : {
      chips: ['Détente', 'Énergie', 'Concentration', 'Fête', 'Bonne humeur', 'Romance', 'Triste', 'Sport'].map((t, i) => ({ text: t, nav: { kind: 'page', browseId: 'FEmusic_home', params: 'p' + i } })),
      sections: [
        { kind: 'grid', title: 'Mix de titres', items: range(16, song) },
        { kind: 'cards', title: 'Albums pour vous', strap: 'D\'après ton écoute', items: range(10, album) },
        { kind: 'cards', title: 'Artistes similaires', items: range(10, artist) },
        { kind: 'cards', title: 'Playlists du moment', items: range(10, playlist), more: { browseId: 'FEmusic_moods' } },
      ], cont: 'c1' };
    case 'moods': return { sections: [{ kind: 'cards', title: 'Humeurs et moments', items: ['Bonne humeur', 'Calme', 'Concentration', 'Détente', 'Énergie', 'Fête', 'Romance', 'Sommeil', 'Sport', 'Triste', 'Trajets', 'Déprime'].map((t, i) => ({ type: 'mood', title: t, color: COLORS[i % COLORS.length], browseId: 'FEmood', params: 'm' + i })) }, { kind: 'cards', title: 'Genres', items: ['Afro', 'Rap français', 'Pop', 'Rock', 'Électro', 'Jazz', 'R&B', 'Classique'].map((t, i) => ({ type: 'mood', title: t, color: COLORS[(i + 5) % COLORS.length], browseId: 'FEgenre', params: 'g' + i })) }] };
    case 'search': return { chips: ['Titres', 'Vidéos', 'Albums', 'Artistes', 'Playlists'].map((t, i) => ({ text: t, params: 'f' + i })), sections: [
      { kind: 'top', title: 'Meilleur résultat', top: { ...artist(0), type: 'artist' }, items: range(3, song) },
      { kind: 'list', title: 'Titres', items: range(6, song, 3) },
      { kind: 'cards', title: 'Artistes', items: range(8, artist, 1) },
      { kind: 'cards', title: 'Albums', items: range(8, album, 2) },
      { kind: 'cards', title: 'Playlists', items: range(8, playlist, 3) }] };
    case 'suggest': return { queries: ['stromae', 'stromae papaoutai', 'stromae formidable'], items: [artist(0), song(0), song(12)] };
    case 'browse': {
      const id = a[0] || '';
      if (a[2]) return { items: [], cont: null };
      if (id.startsWith('UC')) {
        const i = +id.replace(/\D/g, '') || 0;
        return { header: { title: ARTISTS[i % ARTISTS.length], monthly: '18,4 M auditeurs/mois', thumb: pic(i + 120), banner: true, shuffle: { playlistId: 'RDA' + i, videoId: 'vid' + i }, radio: { playlistId: 'RDR' + i }, subscribe: { subscribed: false, channelId: 'UCx' } },
          sections: [{ kind: 'list', title: 'Populaires', items: range(5, song, i) }, { kind: 'cards', title: 'Albums', items: range(6, album, i) }, { kind: 'cards', title: 'Singles et EP', items: range(8, album, i + 3) }, { kind: 'cards', title: 'Les fans aiment aussi', items: range(8, artist, i + 1) }] };
      }
      if (id.startsWith('MPRE')) {
        const i = +id.replace(/\D/g, '') || 0;
        return { header: { title: ALBUMS[i % ALBUMS.length], subtitle: 'Album • 2022', second: '12 titres • 41 minutes', strap: ARTISTS[i % ARTISTS.length], strapArtists: [{ name: ARTISTS[i % ARTISTS.length], id: 'UCart' + i }], strapThumb: pic(i + 120), thumb: pic(i + 40), play: { playlistId: 'OLAK' + i } },
          sections: [{ kind: 'list', shelf: 'musicShelfRenderer', items: range(12, (j) => ({ ...song(j), artistText: '', artists: [], album: null, thumb: '' }), i) }, { kind: 'cards', title: 'Autres albums', items: range(6, album, i + 1) }] };
      }
      if (id.startsWith('FE')) return { header: { title: 'Bonne humeur' }, sections: [{ kind: 'cards', title: 'Pour sourire', items: range(10, playlist, 2) }, { kind: 'cards', title: 'Classiques joyeux', items: range(10, playlist, 5) }] };
      const i = +id.replace(/\D/g, '') || 0;
      return { header: { title: id === 'VLLM' ? 'Titres likés' : playlist(i).title, subtitle: 'Playlist • 2026', second: '48 titres • 2 heures et 41 minutes', description: 'Les morceaux qui font du bien, mis à jour chaque semaine.', thumb: id === 'VLLM' ? pic(3) : pic(i + 80), play: { playlistId: 'PL' + i } },
        sections: [{ kind: 'list', shelf: 'musicPlaylistShelfRenderer', items: range(24, song, i) }] };
    }
    case 'next': return { items: range(25, (i) => ({ ...song(i), selected: i === 0 })), playlistId: a[1], lyricsId: 'MPLY1', like: 'INDIFFERENT', cont: null };
    case 'nextCont': return { items: [], cont: null };
    case 'lyrics': return { text: 'Dites-moi d\'où il vient\nEnfin je saurai où je vais\nMaman dit que lorsqu\'on cherche bien\nOn finit toujours par trouver\n\n(paroles d\'exemple)', source: 'Source : exemple' };
    case 'like': case 'addToPlaylist': case 'subscribe': return true;
    case 'libraryPlaylists': return range(14, (i) => playlist(i));
    case 'library': return { sections: [{ kind: 'cards', items: a[0] === 'artists' ? range(10, artist) : range(10, album) }] };
    default: return null;
  }
};
