// The guide: Pokédex, abilities, moves, items, natures, type chart, compare and trainers, plus the
// router that switches between them and the save editor. Tools (team builder, calculator, run
// tracker, community) register themselves through ERGuide.register.
(() => {
  'use strict';
  const $ = id => document.getElementById(id),
    esc = ERHtml.escape;
  const app = () => window.ERApp;
  const view = $('guide');
  const views = {};
  let data = null,
    dataError = '';

  // ---- Guide data (levels, evolutions, encounters, trainers) --------------------------------
  // Embedded in the offline editor; on the hosted site a separate file named by its hash.
  const dataTag = $('guide-data');
  const dataReady = (() => {
    const src = dataTag?.dataset.src || '';
    const accept = text => {
      if (text.length > 30_000_000) throw new Error('Guide data is too large.');
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed.species !== 'object' || !Array.isArray(parsed.trainers))
        throw new Error('Guide data is not valid.');
      data = parsed;
    };
    if (!src) {
      try {
        accept(dataTag?.textContent || '{}');
      } catch (e) {
        dataError = e.message;
      }
      return Promise.resolve();
    }
    if (!/^guide-[a-f0-9]{8,64}\.json$/.test(src)) {
      dataError = 'Guide data file name is not valid.';
      return Promise.resolve();
    }
    const signal =
      typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(60_000) : undefined;
    return fetch(src, { credentials: 'same-origin', signal })
      .then(r => {
        if (!r.ok) throw new Error(`Guide data: HTTP ${r.status}`);
        return r.text();
      })
      .then(accept)
      .catch(e => {
        dataError = e.message;
      });
  })();
  const guideText = () => (data ? JSON.stringify(data) : null);

  // ---- Shared helpers -----------------------------------------------------------------------
  const cat = () => app().catalog();
  const speciesOf = id => cat().species[id];
  const named = (kind, id) => cat()[kind][id]?.name || `#${id}`;
  const typeTags = types => app().typeTags(types);
  const icon = species => app().icon(species);
  const STAT_SHORT = ['HP', 'Atk', 'Def', 'SpA', 'SpD', 'Spe'];
  const STAT_LONG = ['HP', 'Attack', 'Defense', 'Sp. Atk', 'Sp. Def', 'Speed'];
  const SPLITS = [
    'Physical',
    'Special',
    'Status',
    'Best of both',
    'Special (hits Def)',
    'Highest damage',
    'Physical (hits SpD)',
  ];
  const bst = s => s.base.reduce((a, b) => a + b, 0);
  const norm = t =>
    String(t)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  const matches = (text, q) => {
    const t = norm(text);
    return norm(q)
      .split(/\s+/)
      .every(w => t.includes(w));
  };
  const slug = id => `#/pokedex/${id}`;
  const link = (href, text, cls = '') =>
    `<a href="${esc(href)}"${cls ? ` class="${cls}"` : ''}>${text}</a>`;
  const speciesLink = s => link(slug(s.id), esc(s.name));
  let speciesCache = null;
  const realSpecies = () => {
    if (speciesCache?.catalog !== cat()) {
      speciesCache = Object.values(cat().species)
        .filter(s => s.id && s.name && !/^\?+$/.test(s.name))
        .sort((a, b) => (a.dex || 9999) - (b.dex || 9999) || a.id - b.id);
      speciesCache.catalog = cat();
    }
    return speciesCache;
  };
  let formIndex = null,
    preEvo = null;
  function indexes() {
    if (formIndex && formIndex.catalog === cat()) return;
    formIndex = new Map();
    preEvo = new Map();
    for (const s of Object.values(cat().species)) {
      for (const f of s.forms || []) formIndex.set(f, s.id);
      for (const e of s.evolves || []) preEvo.set(e, s.id);
    }
    formIndex.catalog = cat();
  }
  const isFormId = id => (indexes(), formIndex.has(id));
  const statBar = (v, max = 200) =>
    `<span class="bar" aria-hidden="true"><i style="width:${Math.min(100, (v / max) * 100).toFixed(1)}%"></i></span>`;
  const typeNames = s => s.types.map(t => cat().types[t]);
  const page = (title, sub, body, extra = '') =>
    `<div class="guide-head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${extra}</div>${body}`;
  const empty = text => `<p class="empty-note">${text}</p>`;
  const notReady = () =>
    dataError
      ? `<p class="notice">Some guide data could not be loaded (${esc(dataError)}). Lists still work from the game data.</p>`
      : data
        ? ''
        : '<p class="notice loading-note">Loading level-up moves, encounters and trainers…</p>';
  const versionNote = () =>
    data && app().version() !== data.version
      ? `<p class="notice">Level-up levels, encounters and trainer teams are from ${esc(data.version)}. Stats, abilities and moves follow your chosen version (${esc(app().version())}).</p>`
      : '';

  // A list that grows 60 rows at a time.
  const PAGE = 60;
  const listState = {};
  function moreList(key, rows, render, wrap = r => r) {
    const shown = Math.min(rows.length, listState[key] || PAGE);
    return `${wrap(rows.slice(0, shown).map(render).join(''))}${shown < rows.length ? `<div class="more-row"><span>${shown} of ${rows.length}</span><button type="button" data-more="${esc(key)}">Show ${Math.min(PAGE, rows.length - shown)} more</button></div>` : rows.length ? `<div class="more-row"><span>${rows.length} shown</span></div>` : ''}`;
  }

  // ---- Type chart -----------------------------------------------------------------------------
  const TYPES = ERCalc.TYPES;
  const typeIndex = name => cat().types.indexOf(name);
  const effOf = (atk, defs) => ERCalc.effectiveness(atk, defs);
  function defenceTable(defs) {
    const groups = { 4: [], 2: [], 0.5: [], 0.25: [], 0: [] };
    for (const t of TYPES) {
      const m = effOf(t, defs);
      if (m in groups) groups[m].push(t);
    }
    const row = (label, list) =>
      list.length
        ? `<div class="eff-row"><b>${label}</b><span>${typeTags(list.map(typeIndex))}</span></div>`
        : '';
    const out =
      row('4× weak', groups[4]) +
      row('2× weak', groups[2]) +
      row('½× resists', groups[0.5]) +
      row('¼× resists', groups[0.25]) +
      row('Immune', groups[0]);
    return out || '<p class="field-help">Neutral to every type.</p>';
  }
  function attackTable(types) {
    const best = TYPES.map(def => Math.max(...types.map(a => effOf(a, [def]))));
    const se = TYPES.filter((_, i) => best[i] > 1),
      nve = TYPES.filter((_, i) => best[i] < 1 && best[i] > 0),
      none = TYPES.filter((_, i) => best[i] === 0);
    const row = (label, list) =>
      list.length
        ? `<div class="eff-row"><b>${label}</b><span>${typeTags(list.map(typeIndex))}</span></div>`
        : '';
    return (
      row('Super effective on', se) +
        row('Not very effective on', nve) +
        row('No effect on', none) || '<p class="field-help">Neutral against every type.</p>'
    );
  }

  // ---- Router -------------------------------------------------------------------------------
  const NAV = [
    ['save', 'Save editor'],
    ['pokedex', 'Pokédex'],
    ['abilities', 'Abilities'],
    ['moves', 'Moves'],
    ['items', 'Items'],
    ['trainers', 'Trainers'],
    ['team', 'Team builder'],
    ['calc', 'Damage calc'],
    ['run', 'Run tracker'],
    ['more', 'More'],
  ];
  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, '');
    const [path, query = ''] = raw.split('?');
    const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
    return { route: parts[0] || 'save', id: parts[1], params: new URLSearchParams(query) };
  }
  let current = null;
  function route() {
    const r = parseHash();
    const name = views[r.route] ? r.route : 'save';
    const editor = name === 'save';
    $('welcome').closest('main').classList.toggle('guide-mode', !editor);
    view.hidden = editor;
    if (editor) app()?.showEditor();
    else {
      $('welcome').hidden = true;
      $('workspace').hidden = true;
    }
    document.querySelectorAll('[data-nav]').forEach(a => {
      const on =
        a.dataset.nav === name ||
        (a.dataset.nav === 'more' &&
          (MORE.includes(name) ||
            // The phone tab bar has only five tabs, so More stands for every other section.
            (a.hasAttribute('data-tab-more') && !TAB_ROUTES.includes(name))));
      a.classList.toggle('active', on);
      if (on) {
        a.setAttribute('aria-current', 'page');
        if (a.parentElement.scrollWidth > a.parentElement.clientWidth)
          a.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } else a.removeAttribute('aria-current');
    });
    const same = current && current.route === name && current.id === r.id;
    current = { ...r, route: name };
    if (!editor) {
      render();
      if (!same) {
        window.scrollTo(0, 0);
        view.querySelector('h1')?.focus({ preventScroll: true });
      }
    }
    document.title = editor
      ? app()?.editorTitle?.() || document.title
      : `${views[name].title(r) || 'Guide'} · Elite Redux · Redux Save Studio`;
  }
  const TAB_ROUTES = ['save', 'pokedex', 'team', 'calc'];
  const MORE = ['more', 'types', 'natures', 'compare', 'community', 'history', 'rom', 'catch'];
  function render() {
    if (!current || current.route === 'save') return;
    const v = views[current.route];
    try {
      view.innerHTML = v.render(current);
      // Wide tables scroll sideways; make them reachable and scrollable from the keyboard.
      view.querySelectorAll('.table-wrap').forEach(t => {
        if (t.scrollWidth <= t.clientWidth) return;
        t.tabIndex = 0;
        t.setAttribute('role', 'region');
        t.setAttribute('aria-label', t.querySelector('caption, th')?.textContent.trim() || 'Table');
      });
      view.querySelector('h1')?.setAttribute('tabindex', '-1');
      v.bind?.(current);
    } catch (e) {
      view.innerHTML = `<p class="notice">This page could not be shown: ${esc(e.message)}</p>`;
    }
  }
  function go(hash) {
    if (location.hash === hash) route();
    else location.hash = hash;
  }

  // Delegated events for every guide page: "show more", filters and sorting.
  view.addEventListener('click', e => {
    const more = e.target.closest('[data-more]');
    if (more) {
      const key = more.dataset.more;
      listState[key] = (listState[key] || PAGE) + PAGE;
      const y = window.scrollY;
      render();
      window.scrollTo(0, y);
    }
  });

  // ---- Global search (Ctrl+K or /) ----------------------------------------------------------
  const searchBox = $('global-search');
  const searchList = $('global-results');
  function searchResults(q) {
    if (!q.trim()) return [];
    const out = [];
    const add = (kind, href, label, sub) => out.push({ kind, href, label, sub });
    let n = 0;
    for (const s of realSpecies())
      if (matches(s.name, q) && n++ < 8)
        add('Pokémon', slug(s.id), s.name, typeNames(s).join(' / '));
    n = 0;
    for (const m of Object.values(cat().moves))
      if (m.id && matches(m.name, q) && n++ < 6)
        add(
          'Move',
          `#/moves/${m.id}`,
          m.name,
          `${cat().types[m.types[0]]} · ${SPLITS[m.split] || ''}`,
        );
    n = 0;
    for (const a of Object.values(cat().abilities))
      if (a.id && matches(a.name, q) && n++ < 6)
        add('Ability', `#/abilities/${a.id}`, a.name, a.desc);
    n = 0;
    for (const i of Object.values(cat().items))
      if (i.id && matches(i.name, q) && n++ < 5)
        add('Item', `#/items?q=${encodeURIComponent(i.name)}`, i.name, i.desc || '');
    if (data) {
      n = 0;
      for (const t of data.trainers)
        if (matches(t.name, q) && n++ < 5)
          add('Trainer', `#/trainers/${t.id}`, displayTrainer(t), className(t.cls));
    }
    return out;
  }
  let activeResult = -1;
  function drawResults() {
    const list = searchResults(searchBox.value);
    activeResult = list.length ? 0 : -1;
    searchList.hidden = !searchBox.value.trim();
    searchList.innerHTML = list.length
      ? list
          .map(
            (r, i) =>
              `<li role="option" id="gs-${i}" aria-selected="${i === 0}"><a href="${esc(r.href)}"><span class="gs-kind">${esc(r.kind)}</span><b>${esc(r.label)}</b><small>${esc(r.sub || '')}</small></a></li>`,
          )
          .join('')
      : '<li class="gs-empty">Nothing found.</li>';
    searchBox.setAttribute('aria-activedescendant', list.length ? 'gs-0' : '');
  }
  searchBox.addEventListener('input', drawResults);
  searchBox.addEventListener('keydown', e => {
    const items = [...searchList.querySelectorAll('li[role=option]')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      activeResult =
        (activeResult + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach((li, i) => li.setAttribute('aria-selected', i === activeResult));
      searchBox.setAttribute('aria-activedescendant', `gs-${activeResult}`);
      items[activeResult].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      const a = items[activeResult]?.querySelector('a');
      if (a) {
        e.preventDefault();
        closeSearch();
        go(a.getAttribute('href'));
      }
    } else if (e.key === 'Escape') closeSearch(true);
  });
  searchList.addEventListener('click', e => {
    if (e.target.closest('a')) closeSearch();
  });
  function closeSearch(keepFocus = false) {
    searchList.hidden = true;
    if (!keepFocus) {
      searchBox.value = '';
      searchBox.blur();
    }
  }
  document.addEventListener('click', e => {
    if (!e.target.closest('.global-search')) searchList.hidden = true;
  });
  document.addEventListener('keydown', e => {
    const typing =
      /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) ||
      document.activeElement?.isContentEditable;
    if (
      (e.key === 'k' && (e.ctrlKey || e.metaKey)) ||
      (e.key === '/' && !typing && !document.querySelector('dialog[open]'))
    ) {
      e.preventDefault();
      searchBox.focus();
      searchBox.select();
    }
  });

  // ---- Pokédex list -------------------------------------------------------------------------
  const dexFilter = {
    q: '',
    type1: '',
    type2: '',
    ability: '',
    move: '',
    sort: 'dex',
    forms: true,
    min: 0,
  };
  function abilityOptions(selected) {
    return Object.values(cat().abilities)
      .filter(a => a.id && a.name && a.name !== '-------')
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(
        a =>
          `<option value="${a.id}"${String(a.id) === String(selected) ? ' selected' : ''}>${esc(a.name)}</option>`,
      )
      .join('');
  }
  function moveOptions(selected) {
    return Object.values(cat().moves)
      .filter(m => m.id && m.name && m.name !== '-')
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(
        m =>
          `<option value="${m.id}"${String(m.id) === String(selected) ? ' selected' : ''}>${esc(m.name)}</option>`,
      )
      .join('');
  }
  const typeOptions = selected =>
    cat()
      .types.map((t, i) => [t, i])
      .filter(([t]) => TYPES.includes(t))
      .map(
        ([t, i]) =>
          `<option value="${i}"${String(i) === String(selected) ? ' selected' : ''}>${esc(t)}</option>`,
      )
      .join('');
  function dexRows() {
    const f = dexFilter;
    let rows = realSpecies().filter(s => {
      if (!f.forms && isFormId(s.id)) return false;
      if (f.q && !matches(`${s.name} ${s.dex}`, f.q)) return false;
      if (f.type1 !== '' && !s.types.includes(+f.type1)) return false;
      if (f.type2 !== '' && !s.types.includes(+f.type2)) return false;
      if (f.ability && ![...s.abilities, ...s.innates].includes(+f.ability)) return false;
      if (f.move && !s.learnset.includes(+f.move)) return false;
      if (f.min && bst(s) < f.min) return false;
      return true;
    });
    const key = f.sort;
    const by = {
      dex: (a, b) => (a.dex || 9999) - (b.dex || 9999) || a.id - b.id,
      name: (a, b) => a.name.localeCompare(b.name),
      bst: (a, b) => bst(b) - bst(a),
    };
    const statIdx = STAT_SHORT.indexOf(key);
    rows.sort(statIdx >= 0 ? (a, b) => b.base[statIdx] - a.base[statIdx] : by[key] || by.dex);
    return rows;
  }
  const dexRow = s =>
    `<tr><td class="dex-mon">${icon(s)}<span><a href="${slug(s.id)}">${esc(s.name)}</a><small>#${String(s.dex || 0).padStart(4, '0')}</small></span></td><td>${typeTags(s.types)}</td><td class="abil-cell">${s.abilities
      .filter((v, i, arr) => arr.indexOf(v) === i)
      .map(a => esc(named('abilities', a)))
      .join(
        ', ',
      )}<small>${s.innates.map(a => esc(named('abilities', a))).join(', ')}</small></td>${s.base.map(v => `<td class="num">${v}</td>`).join('')}<td class="num strong">${bst(s)}</td></tr>`;
  views.pokedex = {
    title: r => (r.id ? speciesOf(+r.id)?.name || 'Pokédex' : 'Pokédex'),
    render(r) {
      if (r.id) return dexDetail(+r.id);
      const rows = dexRows();
      const f = dexFilter;
      return page(
        'Pokédex',
        `${realSpecies().length.toLocaleString()} Pokémon and forms in Elite Redux ${esc(app().version())}, with their abilities, innates and stats.`,
        `<form class="filter-bar" id="dex-filters" role="search" aria-label="Filter Pokémon">
          <label class="grow">Search<input type="search" name="q" value="${esc(f.q)}" placeholder="Name or number" autocomplete="off"></label>
          <label>Type<select name="type1"><option value="">Any</option>${typeOptions(f.type1)}</select></label>
          <label>and type<select name="type2"><option value="">Any</option>${typeOptions(f.type2)}</select></label>
          <label>Ability or innate<select name="ability"><option value="">Any</option>${abilityOptions(f.ability)}</select></label>
          <label>Learns<select name="move"><option value="">Any move</option>${moveOptions(f.move)}</select></label>
          <label>Min. total<input type="number" name="min" min="0" max="999" step="10" value="${f.min || ''}" inputmode="numeric"></label>
          <label>Sort<select name="sort">${[
            ['dex', 'Pokédex number'],
            ['name', 'Name'],
            ['bst', 'Base total'],
            ...STAT_SHORT.map(s => [s, s]),
          ]
            .map(([v, l]) => `<option value="${v}"${f.sort === v ? ' selected' : ''}>${l}</option>`)
            .join('')}</select></label>
          <label class="check"><input type="checkbox" name="forms"${f.forms ? ' checked' : ''}> Megas and forms</label>
        </form>
        <p class="result-count" aria-live="polite">${rows.length.toLocaleString()} match${rows.length === 1 ? '' : 'es'}</p>
        <div class="table-wrap">${rows.length ? moreList('dex', rows, dexRow, inner => `<table class="data dex-table"><thead><tr><th>Pokémon</th><th>Types</th><th>Abilities <small>/ innates</small></th>${STAT_SHORT.map(s => `<th class="num">${s}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody>${inner}</tbody></table>`) : empty('No Pokémon match these filters.')}</div>`,
      );
    },
    bind(r) {
      if (r.id) return bindDetail(+r.id);
      bindFilters('dex-filters', dexFilter, 'dex');
    },
  };
  // Filters redraw on input; the search box keeps focus and caret position.
  function bindFilters(formId, state, listKey) {
    const form = $(formId);
    if (!form) return;
    form.addEventListener('submit', e => e.preventDefault());
    const update = e => {
      const el = e.target;
      if (!el.name) return;
      state[el.name] =
        el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value || 0 : el.value;
      listState[listKey] = PAGE;
      const focus = el.name,
        caret = el.selectionStart;
      render();
      const again = $(formId)?.elements[focus];
      if (
        again &&
        document.activeElement !== again &&
        (el.type === 'search' || el.type === 'number')
      ) {
        again.focus();
        try {
          again.setSelectionRange(caret, caret);
        } catch {
          /* number inputs have no caret */
        }
      }
    };
    let timer;
    form.addEventListener('input', e => {
      if (e.target.type === 'search' || e.target.type === 'number') {
        clearTimeout(timer);
        timer = setTimeout(() => update(e), 120);
      } else update(e);
    });
  }

  // ---- Pokédex entry ------------------------------------------------------------------------
  function evolutionLine(s) {
    indexes();
    let rootId = s.id;
    const seen = new Set();
    while (preEvo.has(rootId) && !seen.has(rootId)) {
      seen.add(rootId);
      rootId = preEvo.get(rootId);
    }
    if (formIndex.has(rootId)) rootId = formIndex.get(rootId);
    const how = id => {
      const parent = preEvo.get(id);
      const evo = data?.species[parent]?.evo?.find(e => e[2] === id);
      if (!evo) return '';
      const [kind, arg] = evo;
      if (kind === 'LEVEL' || kind === 'LEVEL_MALE' || kind === 'LEVEL_FEMALE')
        return `Lv. ${esc(arg)}${kind === 'LEVEL_MALE' ? ' (male)' : kind === 'LEVEL_FEMALE' ? ' (female)' : ''}`;
      return esc(
        arg
          .replace(/^ITEM_/, '')
          .replace(/_/g, ' ')
          .toLowerCase()
          .replace(/\b\w/g, c => c.toUpperCase()),
      );
    };
    const node = (id, depth = 0) => {
      const sp = speciesOf(id);
      if (!sp || depth > 6) return '';
      const kids = (sp.evolves || []).filter(k => speciesOf(k));
      return `<li><a class="evo-mon${id === s.id ? ' here' : ''}" href="${slug(id)}">${icon(sp)}<span>${esc(sp.name)}<small>${depth ? how(id) || 'Evolves' : 'Base'}</small></span></a>${kids.length ? `<ul>${kids.map(k => node(k, depth + 1)).join('')}</ul>` : ''}</li>`;
    };
    const root = speciesOf(rootId);
    if (!root || (!(root.evolves || []).length && rootId === s.id))
      return '<p class="field-help">Does not evolve.</p>';
    return `<ul class="evo-tree">${node(rootId)}</ul>`;
  }
  function encountersOf(id) {
    if (!data) return [];
    const out = [];
    const rate = (kind, i) => {
      const r = data.rates[`${kind}Rate`];
      return r ? r[i] || 0 : 0;
    };
    for (const e of data.encounters) {
      for (const kind of ['land', 'water', 'rock', 'fish', 'honey', 'hidden']) {
        const list = e[kind] || [];
        let total = 0,
          lo = 100,
          hi = 1;
        const rods = new Set();
        list.forEach(([min, max, spc], i) => {
          if (spc !== id) return;
          total += rate(kind, i);
          lo = Math.min(lo, min);
          hi = Math.max(hi, max);
          if (kind === 'fish') {
            const g = data.rates.rodGrade || [1, 4, 9];
            rods.add(i <= g[0] ? 'Old Rod' : i <= g[1] ? 'Good Rod' : 'Super Rod');
          }
        });
        if (total || lo !== 100)
          out.push({
            map: data.maps[e.map] || `Map ${e.map}`,
            kind,
            rate: total,
            lo,
            hi,
            rods: [...rods],
          });
      }
    }
    return out;
  }
  const METHOD = {
    land: 'Grass or cave',
    water: 'Surfing',
    rock: 'Rock Smash',
    fish: 'Fishing',
    honey: 'Honey tree',
    hidden: 'Hidden',
  };
  function learnTable(rows, withLevel) {
    if (!rows.length) return '<p class="field-help">None.</p>';
    return `<div class="table-wrap"><table class="data move-table"><thead><tr>${withLevel ? '<th class="num">Lv</th>' : ''}<th>Move</th><th>Type</th><th>Category</th><th class="num">Power</th><th class="num">Acc.</th></tr></thead><tbody>${rows
      .map(([id, lv]) => {
        const m = cat().moves[id];
        if (!m) return '';
        return `<tr>${withLevel ? `<td class="num">${lv}</td>` : ''}<td><a href="#/moves/${m.id}">${esc(m.name)}</a></td><td>${typeTags(m.types.slice(0, 1))}</td><td>${SPLITS[m.split] || ''}</td><td class="num">${m.power || '–'}</td><td class="num">${m.accuracy || '–'}</td></tr>`;
      })
      .join('')}</tbody></table></div>`;
  }
  function abilityCard(id, label) {
    const a = cat().abilities[id];
    if (!a) return '';
    return `<div class="abil-card"><small>${label}</small><a href="#/abilities/${a.id}"><b>${esc(a.name)}</b></a><p>${esc(a.desc || '')}</p></div>`;
  }
  function dexDetail(id) {
    const s = speciesOf(id);
    if (!s) return page('Not found', '', empty('That Pokémon is not in this version.'));
    const g = data?.species[id] || {};
    const levelUp = (g.lv || []).slice().sort((a, b) => a[1] - b[1]);
    const lvSet = new Set(levelUp.map(x => x[0]));
    const egg = (g.egg || []).map(m => [m]);
    const eggSet = new Set(g.egg || []);
    const teach = s.learnset
      .filter(m => !lvSet.has(m) && !eggSet.has(m))
      .map(m => [m])
      .sort((a, b) => named('moves', a[0]).localeCompare(named('moves', b[0])));
    const ranges = s.base.map((b, i) => [
      ERCalc.stat(b, i, { level: 100, iv: 0, ev: 0, nature: i ? (i === 1 ? 5 : 1) : 0 }),
      ERCalc.stat(b, i, {
        level: 100,
        iv: 31,
        ev: 252,
        nature: i ? (i === 1 ? 3 : i === 2 ? 5 : i === 3 ? 15 : i === 4 ? 20 : 10) : 0,
      }),
    ]);
    const gender =
      s.gender === 255
        ? 'Genderless'
        : s.gender === 0
          ? 'Always male'
          : s.gender === 254
            ? 'Always female'
            : `${Math.round((s.gender / 254) * 100)}% female`;
    const enc = encountersOf(id);
    const forms = (s.forms || []).map(speciesOf).filter(Boolean);
    indexes();
    const baseForm = formIndex.has(id) ? speciesOf(formIndex.get(id)) : null;
    const abilityLabels = ['Ability 1', 'Ability 2', 'Hidden ability'];
    const uniq = s.abilities
      .map((a, i) => [a, i])
      .filter(([a], i, arr) => arr.findIndex(x => x[0] === a) === i);
    return `<nav class="crumbs" aria-label="Breadcrumb"><a href="#/pokedex">Pokédex</a><span aria-hidden="true">/</span><span>${esc(s.name)}</span></nav>
    ${notReady()}${versionNote()}
    <article class="dex-entry">
      <header class="entry-head">${icon(s)}<div><p class="entry-num">#${String(s.dex || 0).padStart(4, '0')}${baseForm ? ` · form of ${speciesLink(baseForm)}` : ''}</p><h1>${esc(s.name)}</h1><div class="entry-types">${typeTags(s.types)}</div>${g.dex ? `<p class="dex-text">${esc(g.dex)}</p>` : ''}</div>
        <div class="entry-actions"><a class="button" href="#/compare?ids=${s.id}">Compare</a><button type="button" data-team-add="${s.id}">Add to team</button><a class="button" href="#/calc?a=${s.id}">Damage calc</a></div></header>
      <div class="entry-grid">
        <section class="panel"><h2>Base stats</h2><table class="stats-table"><thead><tr><th>Stat</th><th class="num">Base</th><th><span class="sr-only">Bar</span></th><th class="num">Lv 100</th></tr></thead><tbody>${s.base
          .map(
            (v, i) =>
              `<tr><th scope="row">${STAT_LONG[i]}</th><td class="num strong">${v}</td><td>${statBar(v)}</td><td class="num muted">${ranges[i][0]}–${ranges[i][1]}</td></tr>`,
          )
          .join(
            '',
          )}<tr class="total"><th scope="row">Total</th><td class="num strong">${bst(s)}</td><td></td><td></td></tr></tbody></table><p class="field-help">The Lv 100 range runs from 0 IVs, 0 EVs and a hindering nature to 31 IVs, 252 EVs and a helpful one.</p></section>
        <section class="panel"><h2>Abilities</h2><p class="field-help">The Pokémon has one of these.</p><div class="abil-grid">${uniq.map(([a, i]) => abilityCard(a, abilityLabels[i])).join('')}</div><h3>Innates</h3><p class="field-help">Always active, alongside the ability.</p><div class="abil-grid">${s.innates.map(a => abilityCard(a, 'Innate')).join('')}</div></section>
        <section class="panel"><h2>Evolution</h2>${data ? evolutionLine(s) : '<p class="field-help">Loading…</p>'}${forms.length ? `<h3>Forms</h3><div class="form-list">${forms.map(f => `<a class="evo-mon" href="${slug(f.id)}">${icon(f)}<span>${esc(f.name)}</span></a>`).join('')}</div>` : ''}</section>
        <section class="panel"><h2>Type matchups</h2><h3>Taking hits</h3>${defenceTable(typeNames(s))}<h3>Its ${typeNames(s).join(' and ')} moves</h3>${attackTable(typeNames(s))}<p class="field-help">From types alone. Abilities, innates and items can change these.</p></section>
        <section class="panel"><h2>Details</h2><dl class="facts"><dt>Height</dt><dd>${g.h != null ? `${(g.h / 10).toFixed(1)} m` : '–'}</dd><dt>Weight</dt><dd>${g.w != null ? `${(g.w / 10).toFixed(1)} kg` : '–'}</dd><dt>Gender</dt><dd>${gender}</dd><dt>Egg groups</dt><dd>${(g.eggG || []).map(esc).join(', ') || '–'}</dd></dl></section>
        <section class="panel"><h2>Where to find it</h2>${
          enc.length
            ? `<div class="table-wrap"><table class="data"><thead><tr><th>Place</th><th>How</th><th class="num">Levels</th><th class="num">Chance</th></tr></thead><tbody>${enc
                .map(
                  e =>
                    `<tr><td>${esc(e.map)}</td><td>${METHOD[e.kind]}${e.rods.length ? ` (${e.rods.join(', ')})` : ''}</td><td class="num">${e.lo === e.hi ? e.lo : `${e.lo}–${e.hi}`}</td><td class="num">${e.rate ? `${e.rate}%` : '–'}</td></tr>`,
                )
                .join('')}</tbody></table></div>`
            : `<p class="field-help">${data ? (preEvo?.has(id) ? `Not found in the wild. Evolve ${speciesLink(speciesOf(preEvo.get(id)))}.` : 'Not found in the wild.') : 'Loading…'}</p>`
        }</section>
      </div>
      <section class="panel wide"><h2>Moves</h2><div class="learn-tabs" role="tablist" aria-label="Move lists">${[
        ['lv', `Level-up (${levelUp.length})`],
        ['tm', `TM and tutor (${teach.length})`],
        ['egg', `Egg (${egg.length})`],
      ]
        .map(
          ([k, l], i) =>
            `<button type="button" role="tab" id="lt-${k}" aria-controls="lp-${k}" aria-selected="${i === 0}" data-learn="${k}">${l}</button>`,
        )
        .join('')}</div>
        <div id="lp-lv" role="tabpanel" aria-labelledby="lt-lv">${data ? learnTable(levelUp, true) : '<p class="field-help">Loading…</p>'}</div>
        <div id="lp-tm" role="tabpanel" aria-labelledby="lt-tm" hidden>${learnTable(teach, false)}</div>
        <div id="lp-egg" role="tabpanel" aria-labelledby="lt-egg" hidden>${data ? learnTable(egg, false) : '<p class="field-help">Loading…</p>'}</div></section>
    </article>`;
  }
  function bindDetail(id) {
    view.querySelectorAll('[data-learn]').forEach(b =>
      b.addEventListener('click', () => {
        view.querySelectorAll('[data-learn]').forEach(x => {
          const on = x === b;
          x.setAttribute('aria-selected', on);
          $(`lp-${x.dataset.learn}`).hidden = !on;
        });
      }),
    );
    view.querySelector('[data-team-add]')?.addEventListener('click', () => ERGuide.teamAdd?.(id));
  }

  // ---- Abilities ----------------------------------------------------------------------------
  const abilFilter = { q: '' };
  let holders = null;
  function abilityHolders() {
    if (holders && holders.catalog === cat()) return holders;
    holders = new Map();
    holders.catalog = cat();
    for (const s of realSpecies()) {
      s.abilities.forEach(a => {
        if (!holders.has(a)) holders.set(a, { ability: new Set(), innate: new Set() });
        holders.get(a).ability.add(s.id);
      });
      s.innates.forEach(a => {
        if (!holders.has(a)) holders.set(a, { ability: new Set(), innate: new Set() });
        holders.get(a).innate.add(s.id);
      });
    }
    return holders;
  }
  const monChips = ids =>
    ids.length
      ? `<div class="mon-chips">${ids
          .map(speciesOf)
          .filter(Boolean)
          .map(s => `<a href="${slug(s.id)}">${icon(s)}<span>${esc(s.name)}</span></a>`)
          .join('')}</div>`
      : '<p class="field-help">None.</p>';
  views.abilities = {
    title: r => (r.id ? named('abilities', +r.id) : 'Abilities'),
    render(r) {
      const h = abilityHolders();
      if (r.id) {
        const a = cat().abilities[+r.id];
        if (!a) return page('Not found', '', empty('That ability is not in this version.'));
        const x = h.get(a.id) || { ability: new Set(), innate: new Set() };
        const sorted = set =>
          [...set].sort((p, q) => (speciesOf(p).dex || 0) - (speciesOf(q).dex || 0));
        return `<nav class="crumbs" aria-label="Breadcrumb"><a href="#/abilities">Abilities</a><span aria-hidden="true">/</span><span>${esc(a.name)}</span></nav>${page(esc(a.name), esc(a.desc || ''), `<section class="panel wide"><h2>As an ability (${x.ability.size})</h2>${monChips(sorted(x.ability))}</section><section class="panel wide"><h2>As an innate (${x.innate.size})</h2>${monChips(sorted(x.innate))}</section>${ERCalc.ABILITIES[a.name] ? '<p class="field-help">The damage calculator includes this ability.</p>' : ''}`)}`;
      }
      const rows = Object.values(cat().abilities)
        .filter(
          a =>
            a.id &&
            a.name &&
            a.name !== '-------' &&
            (!abilFilter.q || matches(`${a.name} ${a.desc}`, abilFilter.q)),
        )
        .sort((a, b) => a.name.localeCompare(b.name));
      return page(
        'Abilities',
        'Every ability and innate, what it does and who has it.',
        `<form class="filter-bar" id="abil-filters" role="search" aria-label="Filter abilities"><label class="grow">Search names and effects<input type="search" name="q" value="${esc(abilFilter.q)}" placeholder="e.g. rain, contact, Levitate" autocomplete="off"></label></form><p class="result-count" aria-live="polite">${rows.length} abilities</p><div class="table-wrap">${moreList(
          'abil',
          rows,
          a => {
            const x = h.get(a.id);
            return `<tr><td><a href="#/abilities/${a.id}"><b>${esc(a.name)}</b></a></td><td>${esc(a.desc || '')}</td><td class="num">${x ? x.ability.size : 0}</td><td class="num">${x ? x.innate.size : 0}</td></tr>`;
          },
          inner =>
            `<table class="data"><thead><tr><th>Ability</th><th>Effect</th><th class="num">As ability</th><th class="num">As innate</th></tr></thead><tbody>${inner}</tbody></table>`,
        )}</div>`,
      );
    },
    bind(r) {
      if (!r.id) bindFilters('abil-filters', abilFilter, 'abil');
    },
  };

  // ---- Moves --------------------------------------------------------------------------------
  const moveFilter = {
    q: '',
    type: '',
    split: '',
    minPower: 0,
    minAcc: 0,
    priority: '',
    contact: false,
    sort: 'name',
  };
  views.moves = {
    title: r => (r.id ? named('moves', +r.id) : 'Moves'),
    render(r) {
      if (r.id) return moveDetail(+r.id);
      const f = moveFilter;
      let rows = Object.values(cat().moves).filter(m => {
        if (!m.id || !m.name || m.name === '-') return false;
        if (f.q && !matches(`${m.name} ${m.description || ''} ${m.longDescription || ''}`, f.q))
          return false;
        if (f.type !== '' && m.types[0] !== +f.type) return false;
        if (f.split !== '' && String(m.split) !== f.split) return false;
        if (f.minPower && (m.power || 0) < f.minPower) return false;
        if (f.minAcc && (m.accuracy || 101) < f.minAcc) return false;
        if (f.priority === 'plus' && !(m.priority > 0)) return false;
        if (f.priority === 'minus' && !(m.priority < 0)) return false;
        if (f.contact && !m.flags.includes('Makes Contact')) return false;
        return true;
      });
      const sorts = {
        name: (a, b) => a.name.localeCompare(b.name),
        power: (a, b) => (b.power || 0) - (a.power || 0),
        accuracy: (a, b) => (b.accuracy || 0) - (a.accuracy || 0),
        priority: (a, b) => b.priority - a.priority,
      };
      rows.sort(sorts[f.sort] || sorts.name);
      return page(
        'Moves',
        `${rows.length === Object.keys(cat().moves).length - 1 ? 'All' : rows.length} moves, with type, category, power, accuracy, priority and contact.`,
        `<form class="filter-bar" id="move-filters" role="search" aria-label="Filter moves">
          <label class="grow">Search<input type="search" name="q" value="${esc(f.q)}" placeholder="Name or effect" autocomplete="off"></label>
          <label>Type<select name="type"><option value="">Any</option>${typeOptions(f.type)}</select></label>
          <label>Category<select name="split"><option value="">Any</option>${SPLITS.map((s, i) => `<option value="${i}"${f.split === String(i) ? ' selected' : ''}>${s}</option>`).join('')}</select></label>
          <label>Min. power<input type="number" name="minPower" min="0" max="250" step="10" value="${f.minPower || ''}" inputmode="numeric"></label>
          <label>Min. accuracy<input type="number" name="minAcc" min="0" max="100" step="5" value="${f.minAcc || ''}" inputmode="numeric"></label>
          <label>Priority<select name="priority"><option value="">Any</option><option value="plus"${f.priority === 'plus' ? ' selected' : ''}>Goes first (+)</option><option value="minus"${f.priority === 'minus' ? ' selected' : ''}>Goes last (−)</option></select></label>
          <label>Sort<select name="sort">${['name', 'power', 'accuracy', 'priority'].map(v => `<option value="${v}"${f.sort === v ? ' selected' : ''}>${v[0].toUpperCase() + v.slice(1)}</option>`).join('')}</select></label>
          <label class="check"><input type="checkbox" name="contact"${f.contact ? ' checked' : ''}> Makes contact</label>
        </form>
        <p class="result-count" aria-live="polite">${rows.length} moves</p>
        <div class="table-wrap">${
          rows.length
            ? moreList(
                'moves',
                rows,
                m =>
                  `<tr><td><a href="#/moves/${m.id}"><b>${esc(m.name)}</b></a><small class="move-desc">${esc(m.description || '')}</small></td><td>${typeTags(m.types.slice(0, 1))}</td><td>${SPLITS[m.split] || ''}</td><td class="num">${m.power || '–'}</td><td class="num">${m.accuracy || '–'}</td><td class="num">${m.pp}</td><td class="num">${m.priority > 0 ? '+' : ''}${m.priority}</td></tr>`,
                inner =>
                  `<table class="data"><thead><tr><th>Move</th><th>Type</th><th>Category</th><th class="num">Power</th><th class="num">Acc.</th><th class="num">PP</th><th class="num">Prio.</th></tr></thead><tbody>${inner}</tbody></table>`,
              )
            : empty('No moves match these filters.')
        }</div>`,
      );
    },
    bind(r) {
      if (!r.id) bindFilters('move-filters', moveFilter, 'moves');
    },
  };
  function moveDetail(id) {
    const m = cat().moves[id];
    if (!m) return page('Not found', '', empty('That move is not in this version.'));
    const lv = [],
      eggers = [],
      teach = [];
    for (const s of realSpecies()) {
      if (!s.learnset.includes(id)) continue;
      const g = data?.species[s.id];
      const l = g?.lv?.find(x => x[0] === id);
      if (l) lv.push([s.id, l[1]]);
      else if (g?.egg?.includes(id)) eggers.push(s.id);
      else teach.push(s.id);
    }
    lv.sort((a, b) => a[1] - b[1]);
    return `<nav class="crumbs" aria-label="Breadcrumb"><a href="#/moves">Moves</a><span aria-hidden="true">/</span><span>${esc(m.name)}</span></nav>${notReady()}
    ${page(
      esc(m.name),
      esc(m.longDescription || m.description || ''),
      `<section class="panel wide"><dl class="facts row">
      <dt>Type</dt><dd>${typeTags(m.types.slice(0, 1))}</dd><dt>Category</dt><dd>${SPLITS[m.split] || ''}</dd><dt>Power</dt><dd>${m.power || '–'}</dd><dt>Accuracy</dt><dd>${m.accuracy || '–'}</dd><dt>PP</dt><dd>${m.pp}</dd><dt>Priority</dt><dd>${m.priority > 0 ? '+' : ''}${m.priority}</dd><dt>Target</dt><dd>${esc(m.target)}</dd><dt>Effect chance</dt><dd>${m.chance ? `${m.chance}%` : '–'}</dd></dl>
      ${m.flags.length ? `<p class="flag-list">${m.flags.map(f => `<span class="flag">${esc(f)}</span>`).join('')}</p>` : ''}</section>
      <section class="panel wide"><h2>By level-up (${lv.length})</h2>${lv.length ? `<div class="mon-chips">${lv.map(([sid, l]) => `<a href="${slug(sid)}">${icon(speciesOf(sid))}<span>${esc(speciesOf(sid).name)}<small>Lv ${l}</small></span></a>`).join('')}</div>` : '<p class="field-help">None.</p>'}</section>
      <section class="panel wide"><h2>By TM or tutor (${teach.length})</h2>${monChips(teach)}</section>
      <section class="panel wide"><h2>As an egg move (${eggers.length})</h2>${monChips(eggers)}</section>`,
    )}`;
  }

  // ---- Items --------------------------------------------------------------------------------
  const POCKETS = {
    items: 'Items',
    ball: 'Poké Balls',
    medicine: 'Medicine',
    berry: 'Berries',
    mega: 'Mega Stones',
    key: 'Key items',
    tm: 'TMs and HMs',
  };
  const itemFilter = { q: '', pocket: '' };
  views.items = {
    title: () => 'Items',
    render(r) {
      if (r.params.get('q') && itemFilter._q !== r.params.get('q')) {
        itemFilter.q = itemFilter._q = r.params.get('q');
      }
      const all = Object.values(cat().items).filter(i => i.id && i.name && i.name !== '????????');
      const pockets = [...new Set(all.map(i => i.pocket).filter(Boolean))];
      const rows = all
        .filter(
          i =>
            (!itemFilter.pocket || i.pocket === itemFilter.pocket) &&
            (!itemFilter.q || matches(`${i.name} ${i.desc || ''}`, itemFilter.q)),
        )
        .sort((a, b) => a.name.localeCompare(b.name));
      return page(
        'Items',
        'Held items, berries, Mega Stones and everything else in the bag.',
        `<form class="filter-bar" id="item-filters" role="search" aria-label="Filter items"><label class="grow">Search<input type="search" name="q" value="${esc(itemFilter.q)}" placeholder="Name or effect" autocomplete="off"></label><label>Pocket<select name="pocket"><option value="">Any</option>${pockets.map(p => `<option value="${esc(p)}"${itemFilter.pocket === p ? ' selected' : ''}>${esc(POCKETS[p] || p)}</option>`).join('')}</select></label></form>
        <p class="result-count" aria-live="polite">${rows.length} items</p>
        <div class="table-wrap">${
          rows.length
            ? moreList(
                'items',
                rows,
                i =>
                  `<tr><td><b>${esc(i.name)}</b></td><td>${esc(POCKETS[i.pocket] || i.pocket || '')}</td><td>${esc(i.desc || '')}</td></tr>`,
                inner =>
                  `<table class="data"><thead><tr><th>Item</th><th>Pocket</th><th>Effect</th></tr></thead><tbody>${inner}</tbody></table>`,
              )
            : empty('No items match.')
        }</div>`,
      );
    },
    bind() {
      bindFilters('item-filters', itemFilter, 'items');
    },
  };

  // ---- Natures, type chart, compare, more -----------------------------------------------------
  views.natures = {
    title: () => 'Natures',
    render() {
      const n = cat().natures;
      return page(
        'Natures',
        'Each nature raises one stat by 10% and lowers another by 10%. Five are neutral.',
        `<div class="table-wrap"><table class="data nature-table"><thead><tr><th>Nature</th><th>Raises</th><th>Lowers</th></tr></thead><tbody>${n
          .map((name, i) => {
            const e = ERCore.natureEffect(i);
            return `<tr><td><b>${esc(name)}</b></td><td>${e ? `<span class="up">+${e.up}</span>` : '<span class="muted">Neutral</span>'}</td><td>${e ? `<span class="down">−${e.down}</span>` : ''}</td></tr>`;
          })
          .join('')}</tbody></table></div>
          <h2 class="section-title">By stat</h2><div class="table-wrap"><table class="data nature-grid"><thead><tr><th>Raises \\ Lowers</th>${['Atk', 'Def', 'Spe', 'SpA', 'SpD'].map(s => `<th>−${s}</th>`).join('')}</tr></thead><tbody>${[
            'Atk',
            'Def',
            'Spe',
            'SpA',
            'SpD',
          ]
            .map(
              (s, r) =>
                `<tr><th>+${s}</th>${[0, 1, 2, 3, 4].map(c => `<td${r === c ? ' class="muted"' : ''}>${esc(n[r * 5 + c])}</td>`).join('')}</tr>`,
            )
            .join('')}</tbody></table></div>`,
      );
    },
  };
  const typeState = { a: '', b: '' };
  views.types = {
    title: () => 'Type chart',
    render() {
      const cell = (atk, def) => {
        const m = effOf(atk, [def]);
        const label = m === 2 ? '2' : m === 0.5 ? '½' : m === 0 ? '0' : '';
        return `<td class="eff eff-${String(m).replace('.', '')}" title="${atk} on ${def}: ${m}×">${label}</td>`;
      };
      const pair = [typeState.a, typeState.b].filter(Boolean).map(i => cat().types[+i]);
      return page(
        'Type chart',
        'Every attacking type (rows) against every defending type (columns). Blank cells are neutral.',
        `<section class="panel wide"><h2>Weaknesses of a type pair</h2><form class="filter-bar" id="type-pair"><label>Type<select name="a"><option value="">Choose</option>${typeOptions(typeState.a)}</select></label><label>Second type<select name="b"><option value="">None</option>${typeOptions(typeState.b)}</select></label></form>${pair.length ? defenceTable(pair) : '<p class="field-help">Choose one or two types.</p>'}</section>
        <div class="table-wrap"><table class="type-chart"><thead><tr><th scope="col"><span class="sr-only">Attacking type</span></th>${TYPES.map(t => `<th scope="col" class="vert"><span>${t.slice(0, 3)}</span></th>`).join('')}</tr></thead><tbody>${TYPES.map(atk => `<tr><th scope="row">${typeTags([typeIndex(atk)])}</th>${TYPES.map(def => cell(atk, def)).join('')}</tr>`).join('')}</tbody></table></div>
        <p class="field-help">Elite Redux uses the standard chart. Abilities such as Overwhelm, Scrappy or Ground Shock change single matchups.</p>`,
      );
    },
    bind() {
      bindFilters('type-pair', typeState, 'types');
    },
  };
  views.compare = {
    title: () => 'Compare Pokémon',
    render(r) {
      const ids = (r.params.get('ids') || '')
        .split(',')
        .map(Number)
        .filter(id => speciesOf(id))
        .slice(0, 3);
      const picks = [0, 1, 2]
        .map(
          i =>
            `<label>Pokémon ${i + 1}<select name="p${i}"><option value="">None</option>${realSpecies()
              .map(
                s =>
                  `<option value="${s.id}"${ids[i] === s.id ? ' selected' : ''}>${esc(s.name)}</option>`,
              )
              .join('')}</select></label>`,
        )
        .join('');
      const mons = ids.map(speciesOf);
      let body = '';
      if (mons.length) {
        const best = i => Math.max(...mons.map(s => s.base[i]));
        body = `<div class="table-wrap"><table class="data compare-table"><thead><tr><th><span class="sr-only">Stat</span></th>${mons.map(s => `<th><a class="evo-mon" href="${slug(s.id)}">${icon(s)}<span>${esc(s.name)}</span></a></th>`).join('')}</tr></thead><tbody>
          <tr><th scope="row">Types</th>${mons.map(s => `<td>${typeTags(s.types)}</td>`).join('')}</tr>
          ${STAT_LONG.map((n, i) => `<tr><th scope="row">${n}</th>${mons.map(s => `<td class="${s.base[i] === best(i) && mons.length > 1 ? 'best' : ''}"><span class="num">${s.base[i]}</span>${statBar(s.base[i])}</td>`).join('')}</tr>`).join('')}
          <tr class="total"><th scope="row">Total</th>${mons.map(s => `<td class="num strong">${bst(s)}</td>`).join('')}</tr>
          <tr><th scope="row">Abilities</th>${mons.map(s => `<td>${[...new Set(s.abilities)].map(a => link(`#/abilities/${a}`, esc(named('abilities', a)))).join('<br>')}</td>`).join('')}</tr>
          <tr><th scope="row">Innates</th>${mons.map(s => `<td>${s.innates.map(a => link(`#/abilities/${a}`, esc(named('abilities', a)))).join('<br>')}</td>`).join('')}</tr>
          <tr><th scope="row">Weak to</th>${mons.map(s => `<td>${typeTags(TYPES.filter(t => effOf(t, typeNames(s)) > 1).map(typeIndex))}</td>`).join('')}</tr>
          <tr><th scope="row">Resists</th>${mons.map(s => `<td>${typeTags(TYPES.filter(t => effOf(t, typeNames(s)) < 1 && effOf(t, typeNames(s)) > 0).map(typeIndex))}</td>`).join('')}</tr>
          <tr><th scope="row">Immune to</th>${mons.map(s => `<td>${typeTags(TYPES.filter(t => effOf(t, typeNames(s)) === 0).map(typeIndex)) || '–'}</td>`).join('')}</tr>
        </tbody></table></div>`;
      }
      return page(
        'Compare Pokémon',
        'Two or three Pokémon side by side: stats, abilities and type matchups.',
        `<form class="filter-bar" id="compare-form">${picks}</form>${body || empty('Choose Pokémon to compare.')}`,
      );
    },
    bind() {
      $('compare-form').addEventListener('change', () => {
        const f = $('compare-form');
        const ids = [0, 1, 2].map(i => f.elements[`p${i}`].value).filter(Boolean);
        go(`#/compare?ids=${ids.join(',')}`);
      });
    },
  };
  views.more = {
    title: () => 'More tools',
    render() {
      const tools = [
        ['#/types', 'Type chart', 'Every type against every type, and the weaknesses of any pair.'],
        ['#/natures', 'Natures', 'Which stat each nature raises and lowers.'],
        [
          '#/compare',
          'Compare Pokémon',
          'Two or three side by side: stats, abilities and matchups.',
        ],
        [
          '#/catch',
          'Catch now',
          'Wild Pokémon you can reach at your point in the story, with the ones you haven’t caught marked.',
        ],
        [
          'play.html',
          'Play-test',
          'Play your edited save in the browser with your own ROM, then bring the in-game save back.',
        ],
        [
          '#/history',
          'Save history',
          'Every save you opened or exported here: compare two and go back to an earlier one.',
        ],
        [
          '#/rom',
          'Load your ROM',
          'Read the game data from your own ROM, so any Elite Redux build works.',
        ],
        ['#/community', 'Community', 'Ratings, comments and shared teams from other players.'],
      ];
      const sections = [
        ['#/abilities', 'Abilities'],
        ['#/moves', 'Moves'],
        ['#/items', 'Items'],
        ['#/trainers', 'Trainers'],
        ['#/run', 'Run tracker'],
        ['#/prep', 'Boss prep'],
        ['play.html', 'Play'],
      ];
      return page(
        'More tools',
        '',
        `<nav class="phone-sections" aria-label="Other sections">${sections.map(([h, t]) => `<a href="${h}" data-nav="${h === 'play.html' ? 'play' : h.slice(2)}">${t}</a>`).join('')}</nav><dl class="tool-list">${tools.map(([h, t, d]) => `<dt><a href="${h}">${t}</a></dt><dd>${d}</dd>`).join('')}</dl>`,
      );
    },
  };

  // ---- Trainers -----------------------------------------------------------------------------
  const CLASS_NAMES = {
    Cooltrainer: 'Ace Trainer',
    'Cooltrainer 2': 'Ace Trainer',
    Leader: 'Gym Leader',
    'Pkmn Trainer 1': 'Pokémon Trainer',
    'Pkmn Trainer 2': 'Pokémon Trainer',
    'Pkmn Trainer 3': 'Pokémon Trainer',
    'Pkmn Trainer 4': 'Pokémon Trainer',
    'Pkmn Ranger': 'Pokémon Ranger',
    'Pkmn Breeder': 'Pokémon Breeder',
    Pokefan: 'Poké Fan',
    Pokemaniac: 'PokéManiac',
    'Sr And Jr': 'Sr. and Jr.',
    'Sis And Bro': 'Sis and Bro',
    'Swimmer F': 'Swimmer',
    'Swimmer M': 'Swimmer',
    'Tuber F': 'Tuber',
    'Tuber M': 'Tuber',
    'Johto Champ': 'Johto Champion',
  };
  const className = cls => {
    const raw = data?.classes[cls] || '';
    return CLASS_NAMES[raw] || raw;
  };
  const displayTrainer = t => t.name.replace(/\s+(Treecko|Mudkip|Torchic)$/, ' ($1 start)');
  const GROUPS = [
    ['leaders', 'Gym Leaders', t => data.classes[t.cls] === 'Leader'],
    ['e4', 'Elite Four', t => data.classes[t.cls] === 'Elite Four'],
    [
      'champs',
      'Champions',
      t =>
        /Champion|Johto Champ/.test(data.classes[t.cls]) &&
        data.classes[t.cls] !== 'Monotype Champion',
    ],
    ['rivals', 'Rivals', t => /^(May|Brendan|Wally)\b/.test(t.name)],
    ['aqua', 'Team Aqua', t => /Aqua/.test(data.classes[t.cls])],
    ['magma', 'Team Magma', t => /Magma/.test(data.classes[t.cls])],
    ['mono', 'Type Champions', t => data.classes[t.cls] === 'Monotype Champion'],
    ['ace', 'Ace Trainers', t => /^Cooltrainer/.test(data.classes[t.cls])],
  ];
  const trainerFilter = { q: '', group: '', hell: false, doubles: false };
  const DIFF = { ace: 'Ace', elite: 'Elite', hell: 'Hell' };
  views.trainers = {
    title: r =>
      r.id && data
        ? displayTrainer(data.trainers.find(t => t.id === +r.id) || { name: 'Trainer' })
        : 'Trainers',
    render(r) {
      if (!data) return page('Trainers', '', notReady() || empty('No trainer data.'));
      if (r.id) return trainerDetail(+r.id, r.params.get('d'));
      const f = trainerFilter;
      const group = GROUPS.find(g => g[0] === f.group);
      const rows = data.trainers.filter(
        t =>
          (!group || group[2](t)) &&
          (!f.hell || t.teams.hell) &&
          (!f.doubles || t.db) &&
          (!f.q ||
            matches(
              `${t.name} ${className(t.cls)} ${data.maps[t.map] || ''} ${Object.values(t.teams)
                .flat()
                .map(p => speciesOf(p[0])?.name || '')
                .join(' ')}`,
              f.q,
            )),
      );
      return page(
        'Trainers',
        `${data.trainers.length} trainers and their teams on Ace, Elite and Hell difficulty.`,
        `${versionNote()}<form class="filter-bar" id="trainer-filters" role="search" aria-label="Filter trainers"><label class="grow">Search<input type="search" name="q" value="${esc(f.q)}" placeholder="Name, class, place or Pokémon" autocomplete="off"></label><label>Group<select name="group"><option value="">All trainers</option>${GROUPS.map(([k, l]) => `<option value="${k}"${f.group === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label><label class="check"><input type="checkbox" name="hell"${f.hell ? ' checked' : ''}> Has a Hell team</label><label class="check"><input type="checkbox" name="doubles"${f.doubles ? ' checked' : ''}> Double battles</label></form>
        <p class="result-count" aria-live="polite">${rows.length} trainers</p>
        ${
          rows.length
            ? moreList(
                'trainers',
                rows,
                t => {
                  const lead = Object.values(t.teams)[0];
                  return `<li><a href="#/trainers/${t.id}" class="trainer-card"><span class="t-name"><b>${esc(displayTrainer(t))}</b><small>${esc(className(t.cls))}${data.maps[t.map] ? ` · ${esc(data.maps[t.map])}` : ''}${t.db ? ' · Double' : ''}</small></span><span class="t-team">${lead.map(p => icon(speciesOf(p[0]))).join('')}</span><span class="t-diff">${Object.keys(
                    t.teams,
                  )
                    .map(d => `<span class="diff diff-${d}">${DIFF[d]}</span>`)
                    .join('')}</span></a></li>`;
                },
                inner => `<ul class="trainer-list">${inner}</ul>`,
              )
            : empty('No trainers match.')
        }`,
      );
    },
    bind(r) {
      if (!r.id) bindFilters('trainer-filters', trainerFilter, 'trainers');
      else
        view
          .querySelectorAll('[data-calc-mon]')
          .forEach(b =>
            b.addEventListener('click', () =>
              ERGuide.calcLoad?.(JSON.parse(b.dataset.calcMon), 'defender'),
            ),
          );
    },
  };
  // A trainer's Pokémon as a set (for the calculator and the team builder).
  const trainerSet = p => ({
    species: p[0],
    abilitySlot: p[1],
    item: p[2],
    nature: p[3],
    moves: p[4],
    evs: p[5],
    ivs: p[6],
    level: 100,
  });
  function trainerDetail(id, diff) {
    const t = data.trainers.find(x => x.id === id);
    if (!t) return page('Not found', '', empty('No such trainer.'));
    const diffs = Object.keys(t.teams);
    const d = diffs.includes(diff) ? diff : diffs[0];
    const team = t.teams[d];
    return `<nav class="crumbs" aria-label="Breadcrumb"><a href="#/trainers">Trainers</a><span aria-hidden="true">/</span><span>${esc(displayTrainer(t))}</span></nav>${page(
      esc(displayTrainer(t)),
      `${esc(className(t.cls))}${data.maps[t.map] ? ` · ${esc(data.maps[t.map])}` : ''}${t.db ? ' · Double battle' : ''}`,
      `<div class="segmented" role="tablist" aria-label="Difficulty">${diffs.map(x => `<a role="tab" aria-selected="${x === d}" class="${x === d ? 'active' : ''}" href="#/trainers/${t.id}?d=${x}">${DIFF[x]}</a>`).join('')}</div>
      <div class="trainer-team">${team
        .map(p => {
          const s = speciesOf(p[0]);
          const ability = s.abilities[p[1]];
          const evs = p[5]
            .map((v, i) => (v ? `${v} ${STAT_SHORT[i]}` : ''))
            .filter(Boolean)
            .join(' / ');
          return `<article class="panel mon-set"><header>${icon(s)}<div><h2>${speciesLink(s)}</h2>${typeTags(s.types)}</div></header><dl class="facts"><dt>Ability</dt><dd>${link(`#/abilities/${ability}`, esc(named('abilities', ability)))}</dd><dt>Innates</dt><dd>${s.innates.map(a => esc(named('abilities', a))).join(', ')}</dd><dt>Item</dt><dd>${p[2] ? esc(named('items', p[2])) : '–'}</dd><dt>Nature</dt><dd>${esc(app().natureLabel(p[3]))}</dd>${evs ? `<dt>EVs</dt><dd>${evs}</dd>` : ''}</dl><ul class="set-moves">${p[4].map(m => `<li><a href="#/moves/${m}">${esc(named('moves', m))}</a>${typeTags(cat().moves[m]?.types.slice(0, 1) || [])}</li>`).join('')}</ul><button type="button" data-calc-mon="${esc(JSON.stringify(trainerSet(p)))}">Calculate against this</button></article>`;
        })
        .join('')}</div>`,
    )}`;
  }

  // ---- Public API ---------------------------------------------------------------------------
  window.ERGuide = {
    register(name, v) {
      views[name] = v;
    },
    route,
    render,
    go,
    current: () => current,
    data: () => data,
    dataReady,
    guideText,
    helpers: {
      esc,
      cat,
      speciesOf,
      named,
      typeTags,
      icon,
      realSpecies,
      matches,
      slug,
      page,
      empty,
      statBar,
      STAT_SHORT,
      STAT_LONG,
      SPLITS,
      bst,
      moveOptions,
      abilityOptions,
      typeOptions,
      defenceTable,
      attackTable,
      effOf,
      typeIndex,
      TYPES,
      typeNames,
      trainerSet,
      displayTrainer,
      className,
      moreList,
      notReady,
      versionNote,
      link,
      isFormId,
    },
    NAV,
  };
  dataReady.then(() => {
    if (current && current.route !== 'save') render();
  });
  window.addEventListener('hashchange', route);
  document.addEventListener('DOMContentLoaded', route);

  // ---- Theme ----------------------------------------------------------------------------------
  const themeButton = $('theme-button');
  function applyTheme(t) {
    const dark = t === 'dark';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    themeButton.textContent = dark ? 'Light mode' : 'Dark mode';
    themeButton.setAttribute('aria-pressed', dark);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', dark ? '#0e1517' : '#f3eee3');
  }
  applyTheme(document.documentElement.dataset.theme);
  themeButton.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try {
      localStorage.setItem('er-theme', next);
    } catch {
      /* private mode: the choice lasts for this visit */
    }
  });
})();
