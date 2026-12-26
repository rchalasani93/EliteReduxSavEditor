// Play-test page: runs Elite Redux in mGBA (WebAssembly) with the save from the editor.
// mGBA needs SharedArrayBuffer, which browsers only allow on a cross-origin-isolated page. GitHub
// Pages can't send the COOP/COEP headers that turn that on, so the site's service worker adds
// them to this page (and only this page), and the page reloads once to pick them up.
const $ = id => document.getElementById(id);
const status = (text, error = false) => {
  const el = $('play-status');
  el.textContent = text;
  el.classList.toggle('error', error);
};
const DB = 'redux-save-studio-play';
const SAVE_MAX = 128 * 1024 + 4096;
const ROM_MAX = 64 * 1024 * 1024;

// ---- Storage: the save handed over by the editor, and an optional remembered ROM -----------
function db() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function kv(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('kv', mode);
    const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}
const get = key => kv('readonly', s => s.get(key));
const put = (key, value) => kv('readwrite', s => s.put(value, key));
const del = key => kv('readwrite', s => s.delete(key));

// ---- Isolation ---------------------------------------------------------------------------
async function ensureIsolated() {
  if (window.crossOriginIsolated) return true;
  if (location.protocol === 'file:')
    return fail('Play-test runs on the website, not in the downloaded offline file.');
  if (!('serviceWorker' in navigator) || !window.isSecureContext)
    return fail('This browser can’t run the emulator here.');
  try {
    await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
  } catch {
    return fail('The emulator needs the site’s offline helper, and this browser blocked it.');
  }
  const tried = sessionStorage.getItem('play-reloaded');
  if (!tried) {
    sessionStorage.setItem('play-reloaded', '1');
    location.reload();
    return false;
  }
  return fail(
    'This browser doesn’t allow the shared memory the emulator needs on this page. Recent Chrome, Edge and Firefox work; on iPhone and iPad it needs iOS 16.4 or later.',
  );
}
function fail(text) {
  const el = $('unsupported');
  el.textContent = text;
  el.hidden = false;
  $('start-button').disabled = true;
  status('Can’t start here', true);
  return false;
}

// ---- Setup -------------------------------------------------------------------------------
let saveBytes = null,
  saveName = 'Elite Redux.sav',
  romBytes = null,
  romName = '';
const looksLikeEmerald = b =>
  b.length >= 0x200 && String.fromCharCode(...b.subarray(0xac, 0xb0)) === 'BPEE';

function refresh() {
  $('start-button').disabled = !romBytes || !$('unsupported').hidden;
}
function showSave(origin) {
  $('save-info').textContent = saveBytes
    ? `${saveName}${origin ? ` · ${origin}` : ''}`
    : 'No save yet. Choose one, or start a new game with no save.';
  $('step-save').classList.toggle('done', !!saveBytes);
}
function showRom(origin) {
  $('rom-info').textContent = romBytes
    ? `${romName}${origin ? ` · ${origin}` : ''}`
    : 'Choose the .gba file you play.';
  $('step-rom').classList.toggle('done', !!romBytes);
}
async function readFile(file, max, what) {
  if (!file) return null;
  if (file.size > max) throw new Error(`That ${what} is too large.`);
  return new Uint8Array(await file.arrayBuffer());
}

$('save-input').addEventListener('change', async e => {
  try {
    const b = await readFile(e.target.files[0], SAVE_MAX, 'save');
    if (!b) return;
    if (b.length < 128 * 1024) throw new Error('That isn’t a 128 KB Elite Redux save.');
    saveBytes = b;
    saveName = e.target.files[0].name;
    showSave('from your device');
    refresh();
  } catch (err) {
    status(err.message, true);
  }
});
$('rom-input').addEventListener('change', async e => {
  try {
    const f = e.target.files[0];
    const b = await readFile(f, ROM_MAX, 'ROM');
    if (!b) return;
    if (!looksLikeEmerald(b))
      throw new Error('That ROM isn’t Pokémon Emerald based, so it isn’t Elite Redux.');
    romBytes = b;
    romName = f.name;
    showRom();
    if ($('remember-rom').checked) await rememberRom();
    refresh();
  } catch (err) {
    status(err.message, true);
  }
});
async function rememberRom() {
  if (!romBytes) return;
  try {
    await put('rom', { name: romName, bytes: romBytes });
    $('forget-rom').hidden = false;
    status('ROM remembered on this device.');
  } catch {
    status('This browser has no room to remember the ROM.', true);
  }
}
$('remember-rom').addEventListener('change', async e => {
  if (e.target.checked) await rememberRom();
  else await forgetRom();
});
async function forgetRom() {
  await del('rom').catch(() => {});
  $('forget-rom').hidden = true;
  $('remember-rom').checked = false;
  status('The remembered ROM was removed from this device.');
}
$('forget-rom').addEventListener('click', forgetRom);

// ---- Emulator ----------------------------------------------------------------------------
let M = null,
  paused = false,
  fast = false,
  muted = false,
  started = false;
const GAME = '/data/games/elite-redux.gba';
const SAVE = '/data/saves/elite-redux.sav';

async function start() {
  $('start-button').disabled = true;
  status('Loading the emulator…');
  try {
    const { default: mGBA } = await import('./emu/mgba.wrapper.js');
    M = await mGBA({ canvas: $('screen') });
    await M.FSInit();
    M.setCoreSettings?.({ autoSaveStateEnable: false, restoreAutoSaveStateOnLoad: false });
    M.FS.writeFile(GAME, romBytes);
    if (saveBytes) M.FS.writeFile(SAVE, saveBytes);
    else if (M.FS.analyzePath(SAVE).exists) M.FS.unlink(SAVE);
    if (!M.loadGame(GAME, SAVE)) throw new Error('mGBA couldn’t start this ROM.');
    // The ROM copy in the emulator's file system is no longer needed once loaded into memory.
    started = true;
    $('setup').hidden = true;
    $('stage').hidden = false;
    $('screen').focus();
    status('Playing. Save in the game before bringing the save back.');
  } catch (e) {
    status(e.message || 'The emulator couldn’t start.', true);
    $('start-button').disabled = false;
  }
}
$('start-button').addEventListener('click', start);

const label = (id, text, icon, pressed) => {
  const b = $(id);
  b.textContent = text;
  if (icon) b.dataset.icon = icon;
  if (pressed != null) b.setAttribute('aria-pressed', pressed);
};
$('pause-button').addEventListener('click', () => {
  if (!M) return;
  paused = !paused;
  if (paused) M.pauseGame();
  else M.resumeGame();
  label('pause-button', paused ? 'Resume' : 'Pause', paused ? 'play_arrow' : 'pause');
  status(paused ? 'Paused.' : 'Playing.');
});
$('ff-button').addEventListener('click', () => {
  if (!M) return;
  fast = !fast;
  M.setFastForwardMultiplier(fast ? 3 : 1);
  label('ff-button', fast ? 'Normal speed' : 'Fast forward', 'fast_forward', fast);
});
$('mute-button').addEventListener('click', () => {
  if (!M) return;
  muted = !muted;
  M.setVolume(muted ? 0 : 100);
  label('mute-button', muted ? 'Sound off' : 'Sound on', muted ? 'volume_off' : 'volume_up', muted);
});
// Real full screen where the browser allows it for any element (Android, desktop). iPhone
// Safari only allows it for video, so there the game and pad fill the page instead.
const stage = $('stage');
const fullLabel = on =>
  label(
    'full-button',
    on ? 'Exit full screen' : 'Full screen',
    on ? 'fullscreen_exit' : 'fullscreen',
  );
function pageFull(on) {
  document.body.classList.toggle('play-full', on);
  fullLabel(on);
  if (on) window.scrollTo(0, 0);
}
$('full-button').addEventListener('click', async () => {
  if (document.fullscreenElement) return document.exitFullscreen();
  if (document.body.classList.contains('play-full')) return pageFull(false);
  if (stage.requestFullscreen && document.fullscreenEnabled) {
    try {
      await stage.requestFullscreen({ navigationUI: 'hide' });
      return;
    } catch {}
  }
  pageFull(true);
});
document.addEventListener('fullscreenchange', () => fullLabel(!!document.fullscreenElement));
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.body.classList.contains('play-full')) pageFull(false);
});
$('restart-button').addEventListener('click', () => {
  if (!M || !confirm('Restart the game? Anything since your last in-game save is lost.')) return;
  M.quickReload();
});

// On-screen pad for touch screens: press while held, release on lift or slide-off.
document.querySelectorAll('#pad [data-key]').forEach(b => {
  const key = b.dataset.key;
  const down = e => {
    e.preventDefault();
    b.setPointerCapture?.(e.pointerId);
    b.classList.add('pressed');
    M?.buttonPress(key);
  };
  const up = () => {
    b.classList.remove('pressed');
    M?.buttonUnpress(key);
  };
  b.addEventListener('pointerdown', down);
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
  b.addEventListener('lostpointercapture', up);
  b.addEventListener('contextmenu', e => e.preventDefault());
  // iOS zooms on a quick double tap and ignores touch-action for it; cancelling touchend stops it.
  b.addEventListener('touchend', e => e.preventDefault(), { passive: false });
});
// A second tap on the same spot within 350 ms is a double tap: stop it zooming the page.
let lastTouch = 0,
  lastTarget = null;
document.addEventListener(
  'touchend',
  e => {
    const now = Date.now();
    const target = e.target.closest?.('button, canvas, #stage');
    if (target && target === lastTarget && now - lastTouch < 350 && e.target.closest('#stage'))
      e.preventDefault();
    lastTouch = now;
    lastTarget = target;
  },
  { passive: false },
);
document.addEventListener('gesturestart', e => {
  if (e.target.closest?.('#stage')) e.preventDefault();
});

// ---- Bringing the save back --------------------------------------------------------------
$('bring-back').addEventListener('click', async () => {
  if (!M) return;
  const bytes = M.getSave();
  if (!bytes || bytes.length < 128 * 1024)
    return status('The game hasn’t saved yet. Save in the game first.', true);
  try {
    await put('returned', {
      bytes: new Uint8Array(bytes),
      name: saveName.replace(/(\.[a-z]+)?$/i, '-played$1') || 'Elite Redux-played.sav',
      at: Date.now(),
    });
    await del('session');
    leave('./?played=1#/');
  } catch {
    status('Couldn’t hand the save to the editor. Try again.', true);
  }
});
let isLeaving = false;
function leave(url) {
  isLeaving = true;
  try {
    M?.quitGame();
  } catch {}
  sessionStorage.removeItem('play-reloaded');
  location.href = url;
}
// Going back without the game's save restores what the editor had.
$('back-link').addEventListener('click', e => {
  if (!started) return;
  if (
    !confirm('Go back to the editor without the game’s save? Your edited save from before is kept.')
  ) {
    e.preventDefault();
    return;
  }
  e.preventDefault();
  leave('./?restore=1#/');
});
window.addEventListener('beforeunload', e => {
  if (started && !isLeaving) e.preventDefault();
});

// ---- Start-up ----------------------------------------------------------------------------
(async () => {
  if (!(await ensureIsolated())) return;
  sessionStorage.removeItem('play-reloaded');
  try {
    const session = await get('session');
    if (session?.bytes) {
      saveBytes = new Uint8Array(session.bytes);
      saveName = session.name || saveName;
      showSave('with your edits from the editor');
      $('back-link').href = './?restore=1#/';
    } else showSave();
    const rom = await get('rom');
    if (rom?.bytes) {
      romBytes = new Uint8Array(rom.bytes);
      romName = rom.name;
      $('remember-rom').checked = true;
      $('forget-rom').hidden = false;
      showRom('remembered on this device');
    } else showRom();
  } catch {
    showSave();
    showRom();
  }
  status(romBytes ? 'Ready.' : 'Choose your ROM to start.');
  refresh();
})();
