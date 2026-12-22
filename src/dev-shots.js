'use strict';
// Captures d'écran automatiques pour vérifier l'interface (YTM_SHOT=dossier). Outil de dev uniquement.
const fs = require('fs'), path = require('path');
module.exports = async function shots({ mainWin, overlay, showOverlay, queue }) {
  const dir = process.env.YTM_SHOT; fs.mkdirSync(dir, { recursive: true });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const snap = async (w, name) => { const img = await w.webContents.capturePage(); fs.writeFileSync(path.join(dir, name + '.png'), img.toPNG()); };
  const nav = (r) => mainWin.webContents.send('navigate', r);
  const js = (code) => mainWin.webContents.executeJavaScript(code).catch((e) => console.error('js', e.message));
  await wait(2500);
  await snap(mainWin, '1-accueil');
  await queue.playEndpoint({ videoId: 'vid4' }, { title: 'Radio · Get Lucky' });
  nav({ v: 'browse', id: 'MPREalb4' }); await wait(1500); await snap(mainWin, '2-album');
  await js(`document.querySelector('#view').scrollTop = 420`); await wait(500); await snap(mainWin, '3-album-scroll');
  nav({ v: 'browse', id: 'VLPL3' }); await wait(1500); await snap(mainWin, '4-playlist');
  nav({ v: 'browse', id: 'UCart0' }); await wait(1500); await snap(mainWin, '5-artiste');
  nav({ v: 'search', q: 'stromae' }); await wait(1500); await snap(mainWin, '6-recherche');
  nav({ v: 'search', q: '' }); await wait(1200); await snap(mainWin, '7-parcourir');
  await js(`document.querySelector('[data-act="toggle-queue"]').click()`); await wait(800); await snap(mainWin, '8-file');
  await js(`document.querySelector('#bNow').click()`); nav({ v: 'lyrics' }); await wait(1200); await snap(mainWin, '9-paroles-now');
  nav({ v: 'settings' }); await wait(1000); await snap(mainWin, '10-reglages');
  await js(`(()=>{const el=document.querySelector('.card'); const r=el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:r.left+60,clientY:r.top+60}));})()`);
  nav({ v: 'home' }); await wait(1500);
  await js(`(()=>{const el=document.querySelector('.qgrid .trk'); const r=el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:r.left+120,clientY:r.top+20}));})()`); await wait(400); await snap(mainWin, '11-menu');
  await js(`document.querySelector('[data-act="login"]')?.click() || document.querySelector('#avatar') && window.dispatchEvent(new Event('x'))`);
  mainWin.webContents.send('login-blocked', {}); await wait(800); await snap(mainWin, '14-connexion');
  showOverlay(); await wait(1200); await snap(overlay, '12-overlay');
  await overlay.webContents.executeJavaScript(`(()=>{const q=document.querySelector('#q'); q.value='stro'; q.dispatchEvent(new Event('input'));})()`); await wait(900); await snap(overlay, '13-overlay-recherche');
  for (const [w, h] of [[380, 230], [460, 140], [330, 110], [280, 96]]) { overlay.setSize(w, h); await wait(500); await snap(overlay, `15-overlay-${w}x${h}`); }
  await overlay.webContents.executeJavaScript(`document.querySelector('#pin').click()`); await wait(600);
  const vis1 = overlay.isVisible(), top1 = overlay.isAlwaysOnTop();
  await overlay.webContents.executeJavaScript(`document.querySelector('#pin').click()`); await wait(600);
  fs.writeFileSync(path.join(dir, 'pin-test.json'), JSON.stringify({ afterUnpin: { visible: vis1, onTop: top1 }, afterRepin: { visible: overlay.isVisible(), onTop: overlay.isAlwaysOnTop() } }));
  nav({ v: 'history' }); await wait(1000); await snap(mainWin, '16-historique');
  const errs = await js(`window.__errs || []`);
  fs.writeFileSync(path.join(dir, 'errors.json'), JSON.stringify(errs || [], null, 1));
  require('electron').app.exit(0);
};
