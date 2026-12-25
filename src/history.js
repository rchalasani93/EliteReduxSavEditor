// Save history: every save you open or export is kept in this browser (IndexedDB), so you can
// compare any two, see exactly what changed, and restore an earlier one. Nothing leaves the device.
(() => {
  'use strict';
  const G = window.ERGuide;
  const { esc, page, empty, icon, speciesOf } = G.helpers;
  const app = () => window.ERApp;
  const notify = (t, e) => app().notify(t, e);
  const DB = 'redux-save-studio',
    STORE = 'history',
    LIMIT = 40;

  function db() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window))
        return reject(new Error('This browser cannot keep save history.'));
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () =>
        req.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const out = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(out?.result ?? out);
      t.onerror = () => reject(t.error);
    });
  }
  const all = () =>
    tx('readonly', s => s.getAll()).then(list =>
      (Array.isArray(list) ? list : []).sort((a, b) => b.time - a.time),
    );
  async function hash(bytes) {
    const d = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  function summary(bytes) {
    try {
      const s = new ERCore.Save(bytes.slice(), app().catalog());
      const t = s.trainer();
      return {
        trainer: t.name,
        hours: t.hours,
        minutes: t.minutes,
        badges: s.badge(),
        party: s
          .party()
          .filter(m => m.species)
          .map(m => m.species),
      };
    } catch {
      return null;
    }
  }
  // Keeps a copy unless it is identical to the newest one. Oldest copies beyond LIMIT go.
  async function record(bytes, name, kind) {
    try {
      const copy = new Uint8Array(bytes);
      if (copy.length > 256 * 1024) return;
      const h = await hash(copy);
      const list = await all();
      if (list[0]?.hash === h) return;
      const info = summary(copy);
      if (!info) return;
      await tx('readwrite', s =>
        s.add({
          time: Date.now(),
          name: String(name).slice(0, 120),
          kind,
          hash: h,
          bytes: copy,
          ...info,
        }),
      );
      const extra = (await all()).slice(LIMIT);
      if (extra.length) await tx('readwrite', s => extra.forEach(e => s.delete(e.id)));
      if (G.current?.()?.route === 'history') G.render();
    } catch {
      /* history is a convenience: a full or blocked store never stops editing */
    }
  }
  window.ERHistory = { record };

  let entries = null,
    picked = new Set(),
    diff = null,
    loadError = '';
  function refresh() {
    all()
      .then(list => {
        entries = list;
        G.render();
      })
      .catch(e => {
        loadError = e.message;
        entries = [];
        G.render();
      });
  }
  const when = t =>
    new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  function compare(a, b, labels) {
    try {
      const cat = app().catalog();
      const sa = new ERCore.Save(a.slice(), cat),
        sb = new ERCore.Save(b.slice(), cat);
      diff = { labels, sections: ERCore.compareSaves(sa, sb) };
    } catch (e) {
      notify(`These saves could not be compared: ${e.message}`, true);
      diff = null;
    }
    G.render();
    setTimeout(() => document.getElementById('diff')?.scrollIntoView({ block: 'start' }));
  }
  function diffView() {
    if (!diff) return '';
    const [left, right] = diff.labels;
    return `<section class="panel wide" id="diff"><div class="panel-heading"><h2>What changed</h2><span>${esc(left)} → ${esc(right)}</span></div>${
      diff.sections.length
        ? diff.sections
            .map(
              s =>
                `<h3>${esc(s.section)} (${s.items.length})</h3><div class="table-wrap"><table class="data diff-table"><thead><tr><th></th><th>Before</th><th>After</th></tr></thead><tbody>${s.items
                  .map(
                    i =>
                      `<tr><th scope="row">${esc(i.label)}</th><td>${esc(i.before) || '–'}</td><td>${esc(i.after) || '–'}</td></tr>`,
                  )
                  .join('')}</tbody></table></div>`,
            )
            .join('')
        : '<p class="field-help">The two saves are the same in everything this compares.</p>'
    }<p class="field-help">Compared: trainer card, money, badges, Pokédex counts, settings, items, story flags and every party and PC slot.</p></section>`;
  }
  G.register('history', {
    title: () => 'Save history',
    render() {
      if (entries === null) {
        refresh();
        return page('Save history', '', '<p class="notice loading-note">Loading your saves…</p>');
      }
      const has = app().hasSave();
      const rows = entries
        .map(
          e => `<li class="hist-row${picked.has(e.id) ? ' picked' : ''}"><label class="hist-pick"><input type="checkbox" data-pick="${e.id}"${picked.has(e.id) ? ' checked' : ''} aria-label="Select for comparing"></label>
          <div class="hist-main"><b>${esc(e.trainer)}</b> <span class="muted">${esc(e.kind)} · ${esc(when(e.time))}</span><small>${esc(e.name)} · ${e.badges === 9 ? 'Champion' : `${e.badges} badges`} · ${e.hours}:${String(e.minutes).padStart(2, '0')} played</small><span class="hist-party">${e.party.map(id => (speciesOf(id) ? icon(speciesOf(id)) : '')).join('')}</span></div>
          <div class="hist-actions">${has ? `<button type="button" data-vs="${e.id}">Compare with open save</button>` : ''}<button type="button" data-restore="${e.id}">Open</button><button type="button" data-dl="${e.id}">Download</button><button type="button" class="danger" data-del="${e.id}">Delete</button></div></li>`,
        )
        .join('');
      return page(
        'Save history',
        'Every save you open or export here is kept in this browser, so you can compare any two and go back to an earlier one. Nothing is uploaded.',
        `${loadError ? `<p class="notice">${esc(loadError)}</p>` : ''}<div class="team-actions"><button type="button" id="hist-compare" class="primary"${picked.size === 2 ? '' : ' disabled'}>Compare the two selected</button>${has ? '<label class="button-like">Compare a file with the open save<input type="file" id="hist-file" accept=".sav,.srm" hidden></label>' : ''}<button type="button" id="hist-clear" class="danger"${entries.length ? '' : ' disabled'}>Clear history</button></div>
        <p class="field-help">${entries.length} of up to ${LIMIT} saves kept. Select two to compare them.</p>
        ${entries.length ? `<ol class="hist-list">${rows}</ol>` : empty('Open or export a save in the Save editor and it appears here.')}${diffView()}`,
      );
    },
    bind() {
      const view = document.getElementById('guide');
      const find = id => entries.find(e => e.id === +id);
      view.querySelectorAll('[data-pick]').forEach(c =>
        c.addEventListener('change', () => {
          const id = +c.dataset.pick;
          if (c.checked) {
            picked.add(id);
            if (picked.size > 2) picked.delete([...picked][0]);
          } else picked.delete(id);
          G.render();
        }),
      );
      document.getElementById('hist-compare')?.addEventListener('click', () => {
        const [a, b] = [...picked].map(find).sort((x, y) => x.time - y.time);
        compare(a.bytes, b.bytes, [`${a.kind} ${when(a.time)}`, `${b.kind} ${when(b.time)}`]);
      });
      view.querySelectorAll('[data-vs]').forEach(b =>
        b.addEventListener('click', () => {
          const e = find(b.dataset.vs);
          try {
            compare(e.bytes, app().currentBytes(), [`${e.kind} ${when(e.time)}`, 'the open save']);
          } catch (err) {
            notify(err.message, true);
          }
        }),
      );
      document.getElementById('hist-file')?.addEventListener('change', async ev => {
        const f = ev.target.files[0];
        if (!f) return;
        const sizeError = ERCore.checkSaveSize(f.size);
        if (sizeError) return notify(sizeError, true);
        compare(new Uint8Array(await f.arrayBuffer()), app().currentBytes(), [
          f.name,
          'the open save',
        ]);
      });
      view.querySelectorAll('[data-restore]').forEach(b =>
        b.addEventListener('click', () => {
          const e = find(b.dataset.restore);
          app().openBytes(e.bytes, e.name);
        }),
      );
      view.querySelectorAll('[data-dl]').forEach(b =>
        b.addEventListener('click', () => {
          const e = find(b.dataset.dl);
          const url = URL.createObjectURL(
            new Blob([e.bytes], { type: 'application/octet-stream' }),
          );
          const a = document.createElement('a');
          a.href = url;
          a.download = e.name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 2000);
        }),
      );
      view.querySelectorAll('[data-del]').forEach(b =>
        b.addEventListener('click', async () => {
          await tx('readwrite', s => s.delete(+b.dataset.del));
          picked.delete(+b.dataset.del);
          refresh();
        }),
      );
      document.getElementById('hist-clear')?.addEventListener('click', async e => {
        const btn = e.currentTarget;
        if (!btn.dataset.armed) {
          btn.dataset.armed = '1';
          btn.textContent = 'Click again to delete all';
          return;
        }
        await tx('readwrite', s => s.clear());
        picked.clear();
        diff = null;
        refresh();
      });
    },
  });
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#/history')) entries = null;
  });
})();
