// What can I catch right now: wild encounters grouped by how far into the story you are.
// Each area gets the badge count it opens at, from Emerald's route order and the badges its
// field moves need (Surf with 5, Rock Smash with 3, Dive with 7). Elite Redux areas whose place
// in the story isn't known are listed on their own rather than guessed.
(() => {
  'use strict';
  const G = window.ERGuide;
  const H = G.helpers;
  const { esc, page, empty, icon, speciesOf } = H;
  const app = () => window.ERApp;

  // Badges needed to reach an area, by the start of its name. Longest match wins.
  const GATES = {
    'Littleroot Town': 0,
    'Route 101': 0,
    'Oldale Town': 0,
    'Route 103': 0,
    'Route 102': 0,
    'Petalburg City': 0,
    'Route 104': 0,
    'Petalburg Woods': 0,
    'Rustboro City': 0,
    'Route 116': 0,
    'Rusturf Tunnel': 0,
    'Dewford Town': 1,
    'Dewford Meadow': 1,
    'Dewford Manor': 1,
    'Route 106': 1,
    'Granite Cave': 1,
    'Route 107': 1,
    'Route 108': 1,
    'Route 109': 1,
    'Slateport City': 1,
    'Route 110': 1,
    'Mauville City': 2,
    'Route 117': 2,
    'Verdanturf Town': 2,
    'Verdanturf Meadow': 2,
    'Route 111': 2,
    'Route 112': 2,
    'Fiery Path': 2,
    'Route 113': 2,
    'Fallarbor Town': 2,
    'Route 114': 2,
    'Meteor Falls': 2,
    'Route 115': 2,
    'Route 118': 2,
    'Jagged Pass': 3,
    'Lavaridge Town': 3,
    'Route 111 Desert': 4,
    'Mirage Tower': 4,
    'Route 119': 5,
    'Fortree City': 5,
    'Route 120': 5,
    'Route 121': 5,
    'Safari Zone': 5,
    'Lilycove City': 5,
    'Route 122': 5,
    'Mt Pyre': 5,
    'Route 123': 5,
    'New Mauville': 5,
    'Scorched Slab': 5,
    'Abandoned Ship': 5,
    'Route 105': 5,
    'Route 124': 6,
    'Mossdeep City': 6,
    'Route 125': 6,
    'Shoal Cave': 6,
    'Magma Hideout': 6,
    'Route 127': 6,
    'Route 128': 6,
    'Route 126': 7,
    Underwater: 7,
    'Sootopolis City': 7,
    'Seafloor Cavern': 7,
    'Cave Of Origin': 7,
    'Route 129': 7,
    'Route 130': 7,
    'Route 131': 7,
    'Pacifidlog Town': 7,
    'Route 132': 7,
    'Route 133': 7,
    'Route 134': 7,
    'Sky Pillar': 7,
    'Abandoned Ship Hidden Floor': 7,
    'Ever Grande City': 8,
    'Victory Road': 8,
    'Artisan Cave': 9,
    'Altering Cave': 9,
    'Desert Underpass': 9,
    'Meteor Falls Stevens Cave': 9,
  };
  // Elite Redux areas with no confirmed place in the story.
  const UNSURE = [
    'Ember Path',
    'Ashen Woods',
    'Seaspray Cave',
    'Sandstrewn Ruins',
    'Route 111 Sunhollow Ruins',
    'Route 111 Ruins Exterior',
    'Tree Stage',
    'Secret Dungeon',
    'Cave Of Origin Diancies Room',
    'Scorched Slab Heatrans Room',
    'Cave Of Origin Unused',
  ];
  const METHOD = {
    land: 'Grass',
    water: 'Surf',
    fish: 'Fishing',
    rock: 'Rock Smash',
    honey: 'Honey',
    hidden: 'Hidden',
  };
  const STAGES = [
    'No badges',
    '1 badge',
    '2 badges',
    '3 badges',
    '4 badges',
    '5 badges',
    '6 badges',
    '7 badges',
    '8 badges',
    'Champion',
  ];
  const state = { badges: null, newOnly: false, hideUsed: true, q: '' };

  const longest = (name, keys) =>
    keys.filter(k => name.startsWith(k)).sort((a, b) => b.length - a.length)[0];
  function areaGate(name) {
    if (longest(name, UNSURE)) return null;
    const k = longest(name, Object.keys(GATES));
    return k == null ? null : GATES[k];
  }
  // Field moves and rods: Surf needs 5 badges, Rock Smash 3; the Old Rod comes in Dewford (1),
  // the Good Rod on Route 118 (2) and the Super Rod in Mossdeep (6).
  function methodGate(method, slot, gate) {
    if (method === 'water') return Math.max(gate, 5);
    if (method === 'rock') return Math.max(gate, 3);
    if (method === 'fish') return Math.max(gate, slot < 2 ? 1 : slot < 5 ? 2 : 6);
    return gate;
  }
  // The run tracker's area for a map, so an area already used in the run can be marked.
  const runArea = name => longest(name, G.routeOrder || []) || null;

  let cache = null;
  function areas() {
    const d = G.data();
    if (cache?.d === d) return cache.list;
    const byName = new Map();
    for (const e of d.encounters) {
      const name = d.maps[e.map];
      if (!name) continue;
      const gate = areaGate(name);
      let a = byName.get(name);
      if (!a) byName.set(name, (a = { name, gate, run: runArea(name), mons: new Map() }));
      for (const method of Object.keys(METHOD))
        (e[method] || []).forEach(([lo, hi, sid], slot) => {
          if (!speciesOf(sid)) return;
          const g = gate == null ? null : methodGate(method, slot, gate);
          const key = `${sid}`;
          const prev = a.mons.get(key);
          if (!prev) a.mons.set(key, { sid, lo, hi, gate: g, methods: new Set([method]) });
          else {
            prev.lo = Math.min(prev.lo, lo);
            prev.hi = Math.max(prev.hi, hi);
            prev.methods.add(method);
            if (g != null && (prev.gate == null || g < prev.gate)) prev.gate = g;
          }
        });
    }
    const order = G.routeOrder || [];
    const list = [...byName.values()].sort((x, y) => {
      const gx = x.gate ?? 99,
        gy = y.gate ?? 99;
      if (gx !== gy) return gx - gy;
      const ox = order.indexOf(x.run),
        oy = order.indexOf(y.run);
      return (ox < 0 ? 999 : ox) - (oy < 0 ? 999 : oy) || x.name.localeCompare(y.name);
    });
    cache = { d, list };
    return list;
  }

  function render() {
    const d = G.data();
    const intro =
      'Wild Pokémon you can reach at your point in the story, with the ones you haven’t caught marked.';
    if (!d) return page('Catch now', intro, H.notReady() || empty('No encounter data.'));
    const t = app().trainer();
    const run = G.runInfo?.();
    if (state.badges == null) state.badges = t ? Math.min(9, t.badges) : run?.badges || 0;
    const dex = app().dex();
    const used = run ? run.encounters : {};
    const q = state.q.trim().toLowerCase();
    const showMon = m => {
      const sp = speciesOf(m.sid);
      if (q && !sp.name.toLowerCase().includes(q)) return false;
      if (state.newOnly && dex && dex.caught(sp.dex)) return false;
      return true;
    };
    const groups = [
      ['Open now', a => a.gate != null && a.gate <= state.badges, true],
      ['After your next badge', a => a.gate === state.badges + 1, true],
      ['Later in the story', a => a.gate != null && a.gate > state.badges + 1, false],
      ['Not sure when it opens', a => a.gate == null, false],
    ];
    let newCount = 0;
    const seenNew = new Set();
    const row = a => {
      const mons = [...a.mons.values()].filter(showMon);
      if (!mons.length) return '';
      const usedHere = a.run && used[a.run];
      if (state.hideUsed && usedHere && a.gate != null && a.gate <= state.badges && !q) return '';
      const chips = mons
        .sort((x, y) => (x.gate ?? 99) - (y.gate ?? 99) || x.lo - y.lo)
        .map(m => {
          const sp = speciesOf(m.sid);
          const caught = dex?.caught(sp.dex);
          const locked = m.gate != null && m.gate > state.badges;
          if (dex && !caught && !locked && !seenNew.has(sp.id)) {
            seenNew.add(sp.id);
            newCount++;
          }
          const how = [...m.methods].map(k => METHOD[k]).join(', ');
          return `<a href="#/pokedex/${sp.id}" class="${caught ? 'caught' : dex ? 'new' : ''}${locked ? ' locked' : ''}" title="${esc(`${sp.name}: ${how}, Lv ${m.lo}${m.hi !== m.lo ? `–${m.hi}` : ''}${locked ? `, needs ${STAGES[m.gate]}` : ''}`)}">${icon(sp)}<span>${esc(sp.name)}<small>${esc(how)} · Lv ${m.lo}${m.hi !== m.lo ? `–${m.hi}` : ''}${locked ? ' · later' : caught ? ' · caught' : dex ? ' · new' : ''}</small></span></a>`;
        })
        .join('');
      const runNote = usedHere
        ? `<span class="catch-used">Run: ${usedHere.species ? esc(speciesOf(usedHere.species)?.name || '') : 'missed'}</span>`
        : '';
      return `<li><div class="catch-area"><h3>${esc(a.name)}</h3>${runNote}</div><div class="mon-chips">${chips}</div></li>`;
    };
    const list = areas();
    const body = groups
      .map(([label, f, open]) => {
        const rows = list.filter(f).map(row).filter(Boolean);
        if (!rows.length) return '';
        const inner = `<ul class="catch-list">${rows.join('')}</ul>`;
        return open
          ? `<section class="panel wide"><div class="panel-heading"><h2>${label}</h2><span>${rows.length} area${rows.length === 1 ? '' : 's'}</span></div>${inner}</section>`
          : `<details class="panel wide"><summary><h2>${label}</h2><span>${rows.length} area${rows.length === 1 ? '' : 's'}</span></summary>${inner}</details>`;
      })
      .join('');
    const controls = `<form class="filter-bar" id="catch-form" aria-label="Filter encounters">
      <label class="grow">Find a Pokémon<input type="search" name="q" value="${esc(state.q)}" placeholder="Name" autocomplete="off"></label>
      <label>How far you are<select name="badges">${STAGES.map((l, i) => `<option value="${i}"${i === state.badges ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      ${dex ? `<label class="check"><input type="checkbox" name="newOnly"${state.newOnly ? ' checked' : ''}> Only ones I haven’t caught</label>` : ''}
      ${run && Object.keys(used).length ? `<label class="check"><input type="checkbox" name="hideUsed"${state.hideUsed ? ' checked' : ''}> Hide areas used in “${esc(run.name)}”</label>` : ''}
    </form>`;
    const summary = dex
      ? `<p class="catch-summary"><b>${newCount}</b> species you haven’t caught are within reach now.${t ? ` Badges from ${esc(t.name)}’s save.` : ''}</p>`
      : `<p class="field-help">Open your save in the Save editor to mark the Pokémon you’ve already caught.</p>`;
    return page(
      'Catch now',
      intro,
      `${controls}${body ? summary + body : empty('Nothing matches. Clear the search or show more of the story.')}<p class="field-help">When an area opens is worked out from Emerald’s route order and the badges field moves need: Surf (5), Rock Smash (3), Dive (7), and the rods (Old in Dewford, Good on Route 118, Super in Mossdeep). Elite Redux areas with no confirmed place are listed separately. Hover or long-press a Pokémon for how and where.</p>`,
    );
  }
  function bind() {
    const f = document.getElementById('catch-form');
    if (!f) return;
    let timer;
    f.addEventListener('input', e => {
      if (e.target.name !== 'q') return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        state.q = e.target.value;
        const pos = e.target.selectionStart;
        G.render();
        const box = document.querySelector('#catch-form input[name="q"]');
        box?.focus();
        box?.setSelectionRange(pos, pos);
      }, 200);
    });
    f.addEventListener('change', e => {
      const el = e.target;
      if (el.name === 'badges') state.badges = +el.value;
      if (el.name === 'newOnly') state.newOnly = el.checked;
      if (el.name === 'hideUsed') state.hideUsed = el.checked;
      if (el.name !== 'q') G.render();
    });
    f.addEventListener('submit', e => e.preventDefault());
  }
  G.register('catch', { title: () => 'Catch now', render, bind });
})();
