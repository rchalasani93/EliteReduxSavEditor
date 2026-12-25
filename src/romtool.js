// Load your own ROM: the editor reads the game data straight from the user's Elite Redux ROM, in
// a Worker, on their device. A ROM that matches a bundled build switches to that build; any other
// build (a new release, a patch) gets its own data. The ROM itself is never stored or sent:
// only the extracted game data is kept, in this browser, to use again next time.
(() => {
  'use strict';
  const G = window.ERGuide;
  const { esc, page, empty } = G.helpers;
  const app = () => window.ERApp;
  const notify = (t, e) => app().notify(t, e);
  const DB = 'redux-save-studio-roms',
    STORE = 'roms',
    ACTIVE = 'er-rom-active';

  function db() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('This browser cannot keep ROM data.'));
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const r = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(r?.result);
      t.onerror = () => reject(t.error);
    });
  }
  const list = () =>
    tx('readonly', s => s.getAll()).then(l => (l || []).sort((a, b) => b.time - a.time));

  // A fingerprint of everything that decides abilities, stats and moves, to spot a bundled build.
  function fingerprint(cat) {
    const parts = [
      cat.config.modulus,
      cat.config.banned.join(','),
      Object.values(cat.species)
        .map(s => [s.id, s.base, s.types, s.abilities, s.innates, s.learnset.length].join(':'))
        .join(';'),
      Object.values(cat.moves)
        .map(m => [m.id, m.power, m.types[0], m.accuracy, m.pp, m.split].join(':'))
        .join(';'),
      Object.values(cat.abilities)
        .map(a => `${a.id}:${a.name}`)
        .join(';'),
    ].join('|');
    let h1 = 0x811c9dc5,
      h2 = 0;
    for (let i = 0; i < parts.length; i++) {
      h1 = Math.imul(h1 ^ parts.charCodeAt(i), 16777619) >>> 0;
      h2 = (h2 * 31 + parts.charCodeAt(i)) >>> 0;
    }
    return `${h1.toString(16)}-${h2.toString(16)}-${parts.length}`;
  }
  let fpCache = null;
  function matchBundled(cat) {
    const bundled = app().bundled();
    if (!fpCache)
      fpCache = Object.fromEntries(Object.entries(bundled).map(([v, c]) => [v, fingerprint(c)]));
    const fp = fingerprint(cat);
    return Object.keys(fpCache).find(v => fpCache[v] === fp) || null;
  }
  async function sha256(bytes) {
    const d = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // The extractor runs in a Worker built from the page's own copies of core.js and rom.cjs.
  function extractInWorker(bytes, prev) {
    const core = document.getElementById('core-code')?.textContent || '';
    const rom = document.getElementById('rom-worker-src')?.textContent || '';
    if (!core.includes('ERCore') || !rom.includes('ERRom'))
      return Promise.reject(new Error('The ROM reader is missing from this page.'));
    const handler = `self.onmessage = e => { try { const r = ERRom.extract(ERRom.fromBytes(new Uint8Array(e.data.rom)), e.data.prev, e.data.version); self.postMessage({ ok: true, catalog: r.catalog, tables: r.tables }); } catch (err) { self.postMessage({ ok: false, error: String(err && err.message || err) }); } };`;
    const url = URL.createObjectURL(
      new Blob([core, '\n;\n', rom, '\n;\n', handler], { type: 'text/javascript' }),
    );
    return new Promise((resolve, reject) => {
      let worker;
      try {
        worker = new Worker(url);
      } catch (e) {
        URL.revokeObjectURL(url);
        return reject(new Error(`This browser could not start the ROM reader (${e.message}).`));
      }
      const timer = setTimeout(() => {
        worker.terminate();
        reject(new Error('Reading the ROM took too long.'));
      }, 180_000);
      worker.onmessage = e => {
        clearTimeout(timer);
        worker.terminate();
        URL.revokeObjectURL(url);
        if (e.data?.ok) resolve(e.data);
        else reject(new Error(e.data?.error || 'The ROM could not be read.'));
      };
      worker.onerror = e => {
        clearTimeout(timer);
        worker.terminate();
        URL.revokeObjectURL(url);
        reject(new Error(e.message || 'The ROM reader stopped.'));
      };
      worker.postMessage({ rom: bytes.buffer, prev, version: 'rom' }, [bytes.buffer]);
    });
  }

  let state = { busy: false, error: '', result: null, saved: null };
  async function refresh() {
    try {
      state.saved = await list();
    } catch (e) {
      state.saved = [];
      state.error = e.message;
    }
    G.render();
  }
  async function readRom(file) {
    if (!file) return;
    state = { ...state, busy: true, error: '', result: null };
    G.render();
    try {
      if (file.size < 1024 * 1024 || file.size > 32 * 1024 * 1024)
        throw new Error('Expected a GBA ROM between 1 MB and 32 MB.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const id = await sha256(bytes);
      const label =
        (file.name.match(/\d+\.\d+(?:[._-]\w+)*/)?.[0] || '').replace(/[_-]/g, '.') ||
        `ROM ${new Date().toLocaleDateString()}`;
      const bundled = app().bundled();
      const prev = bundled[app().latestVersion()];
      const t0 = performance.now();
      const { catalog } = await extractInWorker(bytes, prev);
      const seconds = ((performance.now() - t0) / 1000).toFixed(1);
      const match = matchBundled(catalog);
      const counts = {
        species: Object.keys(catalog.species).length,
        moves: Object.keys(catalog.moves).length,
        abilities: Object.keys(catalog.abilities).length,
        items: Object.keys(catalog.items).length,
      };
      catalog.version = match || label;
      catalog.fromRom = true;
      const record = {
        id,
        name: file.name.slice(0, 120),
        label: catalog.version,
        match,
        counts,
        time: Date.now(),
        catalog,
      };
      if (!match) await tx('readwrite', s => s.put(record)).catch(() => {});
      state.result = { ...record, seconds };
      state.busy = false;
      use(record);
    } catch (e) {
      state.busy = false;
      state.error = e.message;
    }
    refresh();
  }
  function use(record, { quiet = false } = {}) {
    if (record.match) {
      const ok = app().useCatalog(app().bundled()[record.match], { quiet });
      if (ok) {
        try {
          localStorage.removeItem(ACTIVE);
        } catch {}
        if (!quiet)
          notify(
            `Your ROM is Elite Redux ${record.match}, which is bundled: switched to that data.`,
          );
      }
      return ok;
    }
    const ok = app().useCatalog(record.catalog, { quiet });
    if (ok)
      try {
        localStorage.setItem(ACTIVE, record.id);
      } catch {}
    return ok;
  }
  // Use the ROM data from last time, before any save is opened.
  (async () => {
    let active = null;
    try {
      active = localStorage.getItem(ACTIVE);
    } catch {}
    if (!active) return;
    try {
      const rec = await tx('readonly', s => s.get(active));
      if (rec?.catalog) use(rec, { quiet: true });
    } catch {
      /* stays on bundled data */
    }
  })();

  G.register('rom', {
    title: () => 'Load your ROM',
    render() {
      if (state.saved === null) {
        refresh();
        state.saved = [];
      }
      const v = app().version();
      const r = state.result;
      return page(
        'Load your ROM',
        'Read the game data straight from your own Elite Redux ROM, so any build works the day it is released, and your saves are always read with the right data.',
        `<section class="panel wide"><h2>Open a ROM</h2><p class="field-help">Your ROM is read on this device and never uploaded or kept. Only the game data read from it (species, moves, abilities, items, randomizer settings) is kept in this browser to use next time.</p>
        <label class="button-like primary-like">Choose a .gba file<input type="file" id="rom-file" accept=".gba,application/octet-stream" hidden></label>
        ${state.busy ? '<p class="notice loading-note">Reading the ROM. This takes a few seconds…</p>' : ''}
        ${state.error ? `<p class="notice">${esc(state.error)}</p>` : ''}
        ${r ? `<div class="rom-result"><p><b>${esc(r.name)}</b> read in ${r.seconds} s: ${r.counts.species.toLocaleString()} species, ${r.counts.moves.toLocaleString()} moves, ${r.counts.abilities.toLocaleString()} abilities, ${r.counts.items.toLocaleString()} items.</p><p>${r.match ? `It matches the bundled <b>Elite Redux ${esc(r.match)}</b> data exactly, so the editor uses that.` : `It differs from every bundled build, so the editor now uses <b>your ROM's data</b> (${esc(r.label)}). New Pokémon forms may show generic names until the guide catches up.`}</p></div>` : ''}
        <p class="field-help">In use now: ${esc(v === 'custom' || !app().bundled()[v] ? `your ROM's data (${v})` : `bundled Elite Redux ${v}`)}.</p></section>
        <section class="panel wide"><h2>Kept ROM data</h2>${
          state.saved.length
            ? `<ul class="hist-list">${state.saved
                .map(
                  s =>
                    `<li class="hist-row"><span></span><div class="hist-main"><b>${esc(s.label)}</b> <span class="muted">${esc(new Date(s.time).toLocaleString())}</span><small>${esc(s.name)} · ${s.counts.species.toLocaleString()} species · ${s.counts.abilities.toLocaleString()} abilities</small></div><div class="hist-actions"><button type="button" data-use="${esc(s.id)}">Use</button><button type="button" class="danger" data-forget="${esc(s.id)}">Forget</button></div></li>`,
                )
                .join(
                  '',
                )}</ul><div class="actions-inline"><button type="button" id="rom-bundled">Use the bundled ${esc(app().latestVersion())} data</button></div>`
            : empty('ROMs that differ from the bundled builds are kept here.')
        }</section>`,
      );
    },
    bind() {
      document
        .getElementById('rom-file')
        ?.addEventListener('change', e => readRom(e.target.files[0]));
      document.querySelectorAll('[data-use]').forEach(b =>
        b.addEventListener('click', () => {
          const rec = state.saved.find(s => s.id === b.dataset.use);
          if (rec && use(rec)) G.render();
        }),
      );
      document.querySelectorAll('[data-forget]').forEach(b =>
        b.addEventListener('click', async () => {
          await tx('readwrite', s => s.delete(b.dataset.forget));
          try {
            if (localStorage.getItem(ACTIVE) === b.dataset.forget) localStorage.removeItem(ACTIVE);
          } catch {}
          refresh();
        }),
      );
      document.getElementById('rom-bundled')?.addEventListener('click', () => {
        if (app().useCatalog(app().bundled()[app().latestVersion()])) {
          try {
            localStorage.removeItem(ACTIVE);
          } catch {}
          G.render();
        }
      });
    },
  });
})();
