// Team builder, damage calculator and run tracker for the guide. Teams and runs are kept in
// this browser (localStorage), validated every time they are read back.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const G = window.ERGuide;
  const H = G.helpers;
  const { esc, cat, speciesOf, named, typeTags, icon, page, empty, STAT_SHORT, SPLITS } = H;
  const app = () => window.ERApp;
  const view = $('guide');
  const notify = (text, error) => app().notify?.(text, error);

  // ---- Storage ------------------------------------------------------------------------------
  function load(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw && raw.length < 2_000_000 ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function store(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      notify('This browser did not keep the change (storage is full or blocked).', true);
      return false;
    }
  }
  const int = (v, min, max, d) => (Number.isInteger(v) && v >= min && v <= max ? v : d);

  // ---- Sets ---------------------------------------------------------------------------------
  // A set: species, ability slot (or ability ID from a save), item, nature, EVs, Speed IV, moves.
  function cleanSet(s) {
    if (!s || typeof s !== 'object') return null;
    const species = speciesOf(s.species);
    if (!species) return null;
    const moves = (Array.isArray(s.moves) ? s.moves : [])
      .map(Number)
      .filter(m => cat().moves[m])
      .slice(0, 4);
    const evs = Array.from({ length: 6 }, (_, i) => int(+s.evs?.[i], 0, 252, 0));
    let total = 0;
    for (let i = 0; i < 6; i++) {
      evs[i] = Math.min(evs[i], 510 - total);
      total += evs[i];
    }
    return {
      species: species.id,
      level: int(+s.level, 1, 100, 100),
      abilitySlot: int(+s.abilitySlot, 0, 2, 0),
      ability: cat().abilities[s.ability] ? +s.ability : undefined,
      innates:
        Array.isArray(s.innates) && s.innates.every(a => cat().abilities[a])
          ? s.innates.map(Number)
          : undefined,
      item: cat().items[s.item] ? +s.item : 0,
      nature: int(+s.nature, 0, 24, 0),
      evs,
      speedDown: !!s.speedDown,
      moves,
      nickname: typeof s.nickname === 'string' ? s.nickname.slice(0, 12) : undefined,
    };
  }
  const abilityOf = s => s.ability ?? speciesOf(s.species).abilities[s.abilitySlot];
  function defaultSet(speciesId) {
    const sp = speciesOf(speciesId);
    const dmg = sp.learnset
      .map(m => cat().moves[m])
      .filter(m => m && m.power && m.split !== 2)
      .sort(
        (a, b) =>
          (sp.types.includes(b.types[0]) ? 1 : 0) - (sp.types.includes(a.types[0]) ? 1 : 0) ||
          b.power - a.power,
      );
    const physical = sp.base[1] >= sp.base[3];
    return cleanSet({
      species: speciesId,
      level: 100,
      abilitySlot: 0,
      nature: physical ? 13 : 10,
      evs: physical ? [0, 252, 0, 0, 4, 252] : [0, 0, 0, 252, 4, 252],
      moves: dmg
        .filter(m => (physical ? m.split !== 1 : m.split !== 0))
        .slice(0, 4)
        .map(m => m.id),
    });
  }
  function showdownOf(set) {
    const m = {
      species: set.species,
      nickname: set.nickname || '',
      heldItem: set.item,
      level: set.level,
      shiny: false,
      friendship: 255,
      evs: set.evs,
      nature: set.nature,
      speedDown: set.speedDown,
      moves: set.moves,
    };
    return ERCore.toShowdown(m, cat(), named('abilities', abilityOf(set)));
  }
  function parseTeamText(text) {
    const blocks = String(text)
      .split(/\r?\n\s*\r?\n/)
      .map(b => b.trim())
      .filter(Boolean)
      .slice(0, 6);
    const sets = [],
      warnings = [];
    for (const b of blocks) {
      try {
        const p = ERCore.parseShowdown(b, cat());
        const sp = speciesOf(p.species);
        let abilitySlot = 0;
        if (p.ability) {
          const i = sp.abilities.indexOf(p.ability);
          if (i >= 0) abilitySlot = i;
          else
            warnings.push(
              `${sp.name}: ${named('abilities', p.ability)} is not one of its abilities.`,
            );
        }
        sets.push(cleanSet({ ...p, item: p.heldItem, abilitySlot, level: p.level ?? 100 }));
        warnings.push(...p.warnings.map(w => `${sp.name}: ${w}`));
      } catch (e) {
        warnings.push(e.message);
      }
    }
    return { sets: sets.filter(Boolean), warnings };
  }
  // Share links carry the team in the URL: compact JSON, base64url, size-limited and validated.
  function encodeTeam(team) {
    const compact = {
      n: team.name.slice(0, 40),
      f: team.format,
      s: team.sets.map(s => [
        s.species,
        s.level,
        s.abilitySlot,
        s.item,
        s.nature,
        s.evs,
        s.speedDown ? 1 : 0,
        s.moves,
      ]),
    };
    const bytes = new TextEncoder().encode(JSON.stringify(compact));
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodeTeam(text) {
    if (typeof text !== 'string' || text.length > 4000 || !/^[A-Za-z0-9_-]+$/.test(text))
      throw new Error('That team link is not valid.');
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const json = new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
    const c = JSON.parse(json);
    if (!c || !Array.isArray(c.s)) throw new Error('That team link is not valid.');
    return cleanTeam({
      name: typeof c.n === 'string' ? c.n : 'Shared team',
      format: c.f === 'doubles' ? 'doubles' : 'singles',
      sets: c.s.slice(0, 6).map(a =>
        Array.isArray(a)
          ? {
              species: a[0],
              level: a[1],
              abilitySlot: a[2],
              item: a[3],
              nature: a[4],
              evs: a[5],
              speedDown: !!a[6],
              moves: a[7],
            }
          : null,
      ),
    });
  }
  function cleanTeam(t) {
    return {
      name: typeof t?.name === 'string' && t.name.trim() ? t.name.trim().slice(0, 40) : 'My team',
      format: t?.format === 'doubles' ? 'doubles' : 'singles',
      sets: (Array.isArray(t?.sets) ? t.sets : []).map(cleanSet).filter(Boolean).slice(0, 6),
    };
  }

  // ---- Team builder -------------------------------------------------------------------------
  let teams = load('er-teams', null);
  teams = Array.isArray(teams) ? teams.map(cleanTeam).slice(0, 30) : [];
  if (!teams.length) teams.push(cleanTeam({ name: 'My team' }));
  let teamIndex = Math.min(int(load('er-team-index', 0), 0, 29, 0), teams.length - 1);
  let editing = null; // slot being edited
  const team = () => teams[teamIndex];
  const saveTeams = () => {
    store('er-teams', teams);
    store('er-team-index', teamIndex);
  };
  G.teamAdd = speciesId => {
    if (team().sets.length >= 6) {
      teams.push(cleanTeam({ name: `Team ${teams.length + 1}` }));
      teamIndex = teams.length - 1;
    }
    team().sets.push(defaultSet(speciesId));
    editing = team().sets.length - 1;
    saveTeams();
    G.go('#/team');
    notify(`${speciesOf(speciesId).name} added to ${team().name}.`);
  };

  // Community: a shared team, cleaned like any other, becomes a new team here.
  G.cleanTeam = cleanTeam;
  G.importTeam = t => {
    if (teams.length >= 30) throw new Error('You have 30 teams. Delete one first.');
    const clean = cleanTeam(t);
    if (!clean.sets.length) throw new Error('That team has no Pokémon this game version knows.');
    teams.push(clean);
    teamIndex = teams.length - 1;
    editing = null;
    saveTeams();
    return clean;
  };
  G.currentTeam = () => cleanTeam(team());

  function analysis(sets) {
    const types = H.TYPES;
    const rows = types.map(t => {
      const m = sets.map(s => H.effOf(t, H.typeNames(speciesOf(s.species))));
      return { t, m, weak: m.filter(x => x > 1).length, resist: m.filter(x => x < 1).length };
    });
    const moveTypes = new Set();
    for (const s of sets)
      for (const id of s.moves) {
        const mv = cat().moves[id];
        if (mv && mv.power && mv.split !== 2) moveTypes.add(cat().types[mv.types[0]]);
      }
    const cover = types.map(def => ({
      def,
      best: Math.max(0, ...[...moveTypes].map(a => H.effOf(a, [def]))),
    }));
    const covered = cover.filter(c => c.best > 1).length;
    const shared = rows.filter(r => r.weak >= 3 && r.weak > r.resist);
    const defScore = sets.length
      ? Math.max(
          0,
          Math.round(
            100 -
              (rows.reduce((n, r) => n + Math.max(0, r.weak - r.resist), 0) /
                (sets.length * types.length)) *
                400,
          ),
        )
      : 0;
    const atkScore = sets.length ? Math.round((covered / types.length) * 100) : 0;
    return { rows, cover, covered, shared, defScore, atkScore, moveTypes };
  }
  function slotCard(s, i) {
    if (!s)
      return `<li><button type="button" class="slot empty-slot" data-slot="${i}" aria-label="Add Pokémon ${i + 1}"><span aria-hidden="true">+</span>Add Pokémon ${i + 1}</button></li>`;
    const sp = speciesOf(s.species);
    return `<li><button type="button" class="slot${editing === i ? ' editing' : ''}" data-slot="${i}" aria-pressed="${editing === i}">${icon(sp)}<span class="slot-text"><b>${esc(s.nickname || sp.name)}</b>${typeTags(sp.types)}<small>${esc(named('abilities', abilityOf(s)))}${s.item ? ` · ${esc(named('items', s.item))}` : ''}</small><small>${s.moves.map(m => esc(named('moves', m))).join(' · ') || 'No moves'}</small></span></button></li>`;
  }
  function speciesInput(name, value, label = 'Pokémon') {
    return `<label class="grow">${label}<input name="${name}" list="dl-species" value="${value ? esc(speciesOf(value)?.name || '') : ''}" placeholder="Type a name" autocomplete="off" required></label>`;
  }
  let listsBuilt = null;
  function datalists() {
    if (listsBuilt === cat()) return;
    listsBuilt = cat();
    let host = $('guide-lists');
    if (!host) {
      host = document.createElement('div');
      host.id = 'guide-lists';
      host.hidden = true;
      document.body.appendChild(host);
    }
    const opt = list => list.map(n => `<option value="${esc(n)}"></option>`).join('');
    host.innerHTML = `<datalist id="dl-species">${opt(H.realSpecies().map(s => s.name))}</datalist><datalist id="dl-items">${opt(
      Object.values(cat().items)
        .filter(i => i.id && i.name && i.name !== '????????')
        .map(i => i.name)
        .sort(),
    )}</datalist>`;
  }
  const byName = (kind, name) => {
    const n = H.matches
      ? String(name || '')
          .trim()
          .toLowerCase()
      : '';
    if (!n) return 0;
    const hit = Object.values(cat()[kind]).find(x => x.id && x.name && x.name.toLowerCase() === n);
    return hit ? hit.id : 0;
  };
  function setEditor(s, i) {
    const sp = speciesOf(s.species);
    const learn = sp.learnset
      .map(m => cat().moves[m])
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name));
    const uniq = sp.abilities
      .map((a, k) => [a, k])
      .filter(([a], k, arr) => arr.findIndex(x => x[0] === a) === k);
    const evTotal = s.evs.reduce((a, b) => a + b, 0);
    const stats = ERCalc.stats(sp, s);
    return `<form class="panel set-editor" id="set-form" data-slot="${i}" aria-label="Edit ${esc(sp.name)}">
      <div class="panel-heading"><h2>${esc(sp.name)}</h2><span><a href="${H.slug(sp.id)}">Pokédex entry</a></span></div>
      <div class="field-grid">
        ${speciesInput('species', s.species)}
        <label>Nickname<input name="nickname" value="${esc(s.nickname || '')}" maxlength="12" autocomplete="off"></label>
        <label>Level<input type="number" name="level" min="1" max="100" value="${s.level}" inputmode="numeric"></label>
        <label>Ability<select name="abilitySlot">${uniq.map(([a, k]) => `<option value="${k}"${k === s.abilitySlot && s.ability === undefined ? ' selected' : ''}>${esc(named('abilities', a))}</option>`).join('')}${s.ability !== undefined && !sp.abilities.includes(s.ability) ? `<option value="save" selected>${esc(named('abilities', s.ability))} (randomized)</option>` : ''}</select></label>
        <label>Item<input name="item" list="dl-items" value="${s.item ? esc(named('items', s.item)) : ''}" placeholder="None" autocomplete="off"></label>
        <label>Nature<select name="nature">${cat()
          .natures.map(
            (n, k) =>
              `<option value="${k}"${k === s.nature ? ' selected' : ''}>${esc(app().natureLabel(k))}</option>`,
          )
          .join('')}</select></label>
      </div>
      <p class="field-help">Innates: ${(s.innates || sp.innates).map(a => esc(named('abilities', a))).join(', ')}</p>
      <fieldset class="ev-grid"><legend>EVs <small>${evTotal} of 510</small></legend>${STAT_SHORT.map(
        (n, k) =>
          `<label>${n}<input type="number" name="ev${k}" min="0" max="252" step="4" value="${s.evs[k]}" inputmode="numeric"><small>${stats[k]}</small></label>`,
      ).join(
        '',
      )}<label class="check"><input type="checkbox" name="speedDown"${s.speedDown ? ' checked' : ''}> Speed IV 0</label></fieldset>
      <fieldset class="move-grid"><legend>Moves</legend>${[0, 1, 2, 3]
        .map(
          k =>
            `<label>Move ${k + 1}<select name="move${k}"><option value="">None</option>${learn
              .map(
                m =>
                  `<option value="${m.id}"${s.moves[k] === m.id ? ' selected' : ''}>${esc(m.name)} · ${esc(cat().types[m.types[0]])}${m.power ? ` ${m.power}` : ''}</option>`,
              )
              .join('')}</select></label>`,
        )
        .join('')}</fieldset>
      <div class="actions-inline"><button type="button" data-set-copy>Copy set</button><button type="button" data-set-calc>Damage calc</button><button type="button" class="danger" data-set-remove>Remove</button><button type="button" class="primary" data-set-done>Done</button></div>
    </form>`;
  }
  function teamRender(r) {
    datalists();
    const shared = r.params.get('t');
    if (shared) {
      try {
        const t = decodeTeam(shared);
        teams.push(t);
        teamIndex = teams.length - 1;
        saveTeams();
        history.replaceState(null, '', '#/team');
        setTimeout(() => notify(`Imported “${t.name}” from the link.`));
      } catch (e) {
        setTimeout(() => notify(e.message, true));
      }
    }
    const t = team();
    const a = analysis(t.sets);
    if (typeof editing === 'number' && !t.sets[editing]) editing = null;
    const picking = editing === 'new';
    const slots = Array.from({ length: 6 }, (_, i) => slotCard(t.sets[i], i)).join('');
    const cell = m =>
      `<td class="eff eff-${String(m).replace('.', '')}">${m === 1 ? '' : m === 0.5 ? '½' : m === 0.25 ? '¼' : m}</td>`;
    return page(
      'Team builder',
      'Six Pokémon with full sets, how they match up, and links to share them or put them in your save.',
      `<div class="team-top"><label class="grow">Team name<input id="team-name" value="${esc(t.name)}" maxlength="40" autocomplete="off"></label>
        <div class="segmented" role="group" aria-label="Format"><button type="button" data-format="singles" class="${t.format === 'singles' ? 'active' : ''}" aria-pressed="${t.format === 'singles'}">Singles</button><button type="button" data-format="doubles" class="${t.format === 'doubles' ? 'active' : ''}" aria-pressed="${t.format === 'doubles'}">Doubles</button></div>
        <label>My teams<select id="team-pick">${teams.map((x, i) => `<option value="${i}"${i === teamIndex ? ' selected' : ''}>${esc(x.name)} (${x.sets.length})</option>`).join('')}</select></label>
        <button type="button" id="team-new">New team</button></div>
      <ol class="team-slots">${slots}</ol>
      ${picking ? `<form class="panel" id="pick-form"><div class="field-grid">${speciesInput('species', 0, 'Add which Pokémon?')}</div><div class="actions-inline"><button type="button" data-pick-cancel>Cancel</button><button type="submit" class="primary">Add</button></div></form>` : ''}
      ${typeof editing === 'number' ? setEditor(t.sets[editing], editing) : ''}
      <div class="team-actions">
        <button type="button" id="team-random">Random team</button>
        <button type="button" id="team-copy-link"${t.sets.length ? '' : ' disabled'}>Copy share link</button>
        <button type="button" id="team-copy-text"${t.sets.length ? '' : ' disabled'}>Copy as text</button>
        <button type="button" id="team-card"${t.sets.length ? '' : ' disabled'}>Share as image</button>
        <button type="button" id="team-community" data-icon="forum"${t.sets.length ? '' : ' disabled'}>Share to Community</button>
        <button type="button" id="team-paste">Paste a team</button>
        <button type="button" id="team-from-save">Bring in my party</button>
        <button type="button" id="team-to-save" class="primary"${t.sets.length ? '' : ' disabled'}>Put in my save</button>
        <button type="button" id="team-delete" class="danger">Delete team</button>
      </div>
      <div id="paste-box" hidden><label class="grow">Paste Showdown text (up to six sets, separated by blank lines)<textarea id="paste-text" rows="8" spellcheck="false"></textarea></label><div class="actions-inline"><button type="button" id="paste-cancel">Cancel</button><button type="button" class="primary" id="paste-go">Import</button></div></div>
      ${
        t.sets.length
          ? `<section class="panel wide"><div class="panel-heading"><h2>How it matches up</h2><span>Defence ${a.defScore} · Coverage ${a.atkScore}</span></div>
        <p class="field-help">Defence counts how often your Pokémon share weaknesses that nobody resists. Coverage is the share of types at least one damaging move hits super effectively. Both use types only.</p>
        ${a.shared.length ? `<p class="notice">Three or more of your Pokémon are weak to ${a.shared.map(x => `<b>${x.t}</b>`).join(', ')}.</p>` : ''}
        <div class="table-wrap"><table class="type-chart team-chart"><thead><tr><th>Attack</th>${t.sets.map(s => `<th>${icon(speciesOf(s.species))}<span class="sr-only">${esc(speciesOf(s.species).name)}</span></th>`).join('')}<th class="num">Weak</th><th class="num">Resist</th></tr></thead><tbody>${a.rows
          .map(
            row =>
              `<tr><th scope="row">${typeTags([H.typeIndex(row.t)])}</th>${row.m.map(cell).join('')}<td class="num${row.weak >= 3 ? ' bad' : ''}">${row.weak}</td><td class="num">${row.resist}</td></tr>`,
          )
          .join('')}</tbody></table></div>
        <h3>Super effective coverage (${a.covered} of ${H.TYPES.length})</h3><div class="eff-row"><b>Hit hard</b><span>${typeTags(a.cover.filter(c => c.best > 1).map(c => H.typeIndex(c.def))) || '–'}</span></div><div class="eff-row"><b>Not covered</b><span>${typeTags(a.cover.filter(c => c.best <= 1).map(c => H.typeIndex(c.def))) || '–'}</span></div></section>`
          : empty('Add up to six Pokémon to see how they match up.')
      }`,
    );
  }
  function teamBind() {
    const t = team();
    const redraw = () => G.render();
    $('team-name').addEventListener('change', e => {
      t.name = e.target.value.trim().slice(0, 40) || 'My team';
      saveTeams();
      redraw();
    });
    view.querySelectorAll('[data-format]').forEach(b =>
      b.addEventListener('click', () => {
        t.format = b.dataset.format;
        saveTeams();
        redraw();
      }),
    );
    $('team-pick').addEventListener('change', e => {
      teamIndex = +e.target.value;
      editing = null;
      saveTeams();
      redraw();
    });
    $('team-new').addEventListener('click', () => {
      if (teams.length >= 30) return notify('Up to 30 teams are kept. Delete one first.', true);
      teams.push(cleanTeam({ name: `Team ${teams.length + 1}` }));
      teamIndex = teams.length - 1;
      editing = null;
      saveTeams();
      redraw();
    });
    view.querySelectorAll('[data-slot]').forEach(b =>
      b.addEventListener('click', () => {
        const i = +b.dataset.slot;
        editing = t.sets[i] ? (editing === i ? null : i) : 'new';
        redraw();
        (editing === 'new' ? $('pick-form') : $('set-form'))
          ?.querySelector('input,select')
          ?.focus();
      }),
    );
    const pick = $('pick-form');
    if (pick) {
      pick.addEventListener('submit', e => {
        e.preventDefault();
        const id = byName('species', pick.elements.species.value);
        if (!id) return notify('Choose a Pokémon from the list.', true);
        t.sets.push(defaultSet(id));
        editing = t.sets.length - 1;
        saveTeams();
        redraw();
      });
      pick.querySelector('[data-pick-cancel]').addEventListener('click', () => {
        editing = null;
        redraw();
      });
    }
    const form = $('set-form');
    if (form) {
      const i = +form.dataset.slot;
      form.addEventListener('submit', e => e.preventDefault());
      form.addEventListener('change', e => {
        const s = t.sets[i];
        const el = e.target,
          f = form.elements;
        if (el.name === 'species') {
          const id = byName('species', el.value);
          if (!id) return notify('Choose a Pokémon from the list.', true);
          t.sets[i] = { ...defaultSet(id), level: s.level, nickname: undefined };
        } else {
          const next = {
            ...s,
            nickname: f.nickname.value.trim() || undefined,
            level: +f.level.value,
            item: f.item.value.trim() ? byName('items', f.item.value) : 0,
            nature: +f.nature.value,
            evs: STAT_SHORT.map((_, k) => +f[`ev${k}`].value || 0),
            speedDown: f.speedDown.checked,
            moves: [0, 1, 2, 3].map(k => +f[`move${k}`].value).filter(Boolean),
          };
          if (f.abilitySlot.value !== 'save') {
            next.abilitySlot = +f.abilitySlot.value;
            delete next.ability;
            delete next.innates;
          }
          if (f.item.value.trim() && !next.item)
            notify(`“${f.item.value}” is not an item in this game.`, true);
          t.sets[i] = cleanSet(next);
        }
        saveTeams();
        redraw();
      });
      form.querySelector('[data-set-done]').addEventListener('click', () => {
        editing = null;
        redraw();
      });
      form.querySelector('[data-set-remove]').addEventListener('click', () => {
        t.sets.splice(i, 1);
        editing = null;
        saveTeams();
        redraw();
      });
      form
        .querySelector('[data-set-copy]')
        .addEventListener('click', () =>
          copy(showdownOf(t.sets[i]), 'Set copied as Showdown text.'),
        );
      form.querySelector('[data-set-calc]').addEventListener('click', () => {
        G.calcLoad(t.sets[i], 'attacker');
      });
    }
    $('team-random').addEventListener('click', () => {
      const finals = H.realSpecies().filter(
        s => !(s.evolves || []).length && !H.isFormId(s.id) && H.bst(s) >= 450 && H.bst(s) < 680,
      );
      const pickIds = new Set();
      while (pickIds.size < 6 && pickIds.size < finals.length) {
        const r = crypto.getRandomValues(new Uint32Array(1))[0] % finals.length;
        pickIds.add(finals[r].id);
      }
      teams.push(cleanTeam({ name: 'Random team', sets: [...pickIds].map(defaultSet) }));
      teamIndex = teams.length - 1;
      editing = null;
      saveTeams();
      redraw();
    });
    $('team-community').addEventListener('click', () =>
      window.ERCommunity?.startShare(cleanTeam(t)),
    );
    $('team-card').addEventListener('click', () => {
      const sets = t.sets.map(s => ({
        ...s,
        ability: s.ability ?? speciesOf(s.species)?.abilities[s.abilitySlot || 0],
      }));
      window.ERTeamCard.open(sets, { title: t.name });
    });
    $('team-copy-link').addEventListener('click', () => {
      const url = `${location.origin}${location.pathname}#/team?t=${encodeTeam(t)}`;
      copy(url, 'Share link copied. Anyone who opens it gets a copy of this team.');
    });
    $('team-copy-text').addEventListener('click', () =>
      copy(t.sets.map(showdownOf).join('\n\n'), 'Team copied as Showdown text.'),
    );
    $('team-paste').addEventListener('click', () => {
      $('paste-box').hidden = false;
      $('paste-text').focus();
    });
    $('paste-cancel').addEventListener('click', () => ($('paste-box').hidden = true));
    $('paste-go').addEventListener('click', () => {
      const { sets, warnings } = parseTeamText($('paste-text').value);
      if (!sets.length) return notify(warnings[0] || 'Nothing to import.', true);
      teams.push(cleanTeam({ name: 'Pasted team', sets }));
      teamIndex = teams.length - 1;
      editing = null;
      saveTeams();
      redraw();
      notify(
        `${sets.length} Pokémon imported.${warnings.length ? ' ' + warnings.slice(0, 3).join(' ') : ''}`,
        !!warnings.length,
      );
    });
    $('team-from-save').addEventListener('click', () => {
      if (!app().hasSave()) return notify('Open your save in the Save editor first.', true);
      const sets = app().partySets().map(cleanSet).filter(Boolean);
      if (!sets.length) return notify('Your party is empty.', true);
      teams.push(cleanTeam({ name: `${app().trainer().name}'s party`, sets }));
      teamIndex = teams.length - 1;
      editing = null;
      saveTeams();
      redraw();
      notify('Your party is now a team. Its randomized abilities came with it.');
    });
    $('team-to-save').addEventListener('click', () => {
      if (!app().hasSave())
        return notify('Open your save in the Save editor first, then come back.', true);
      try {
        const n = app().sendTeam(t.sets);
        notify(
          `${n} Pokémon added to your save: empty party slots first, then the PC. Review and export in the Save editor.`,
        );
      } catch (e) {
        notify(e.message, true);
      }
    });
    $('team-delete').addEventListener('click', () => {
      if (!confirmInline($('team-delete'), 'Delete this team?')) return;
      teams.splice(teamIndex, 1);
      if (!teams.length) teams.push(cleanTeam({ name: 'My team' }));
      teamIndex = Math.max(0, teamIndex - 1);
      editing = null;
      saveTeams();
      redraw();
    });
  }
  // Two clicks to confirm, without a browser dialog.
  function confirmInline(button, text) {
    if (button.dataset.armed) return true;
    button.dataset.armed = '1';
    const old = button.textContent;
    button.textContent = text;
    setTimeout(() => {
      if (button.isConnected) {
        delete button.dataset.armed;
        button.textContent = old;
      }
    }, 4000);
    return false;
  }
  async function copy(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      notify(message);
    } catch {
      const box = document.createElement('textarea');
      box.value = text;
      document.body.appendChild(box);
      box.select();
      const ok = document.execCommand?.('copy');
      box.remove();
      notify(ok ? message : 'Copying was blocked by the browser.', !ok);
    }
  }
  G.register('team', { title: () => 'Team builder', render: teamRender, bind: teamBind });
  G.teamSets = () => team().sets;

  // ---- Damage calculator --------------------------------------------------------------------
  const calc = {
    attacker: null,
    defender: null,
    a: { hpPct: 100, status: 'healthy', boosts: {} },
    d: { hpPct: 100, status: 'healthy', boosts: {} },
    field: { weather: 'none', crit: false, doubles: false, reflect: false, lightScreen: false },
  };
  const saved = load('er-calc', null);
  if (saved) {
    calc.attacker = cleanSet(saved.attacker);
    calc.defender = cleanSet(saved.defender);
  }
  const saveCalc = () => store('er-calc', { attacker: calc.attacker, defender: calc.defender });
  function ensureCalc() {
    const byKey = key => H.realSpecies().find(s => s.key === key)?.id;
    if (!calc.attacker)
      calc.attacker = defaultSet(byKey('SPECIES_GARCHOMP') || H.realSpecies()[0].id);
    if (!calc.defender)
      calc.defender = defaultSet(byKey('SPECIES_DEWGONG') || H.realSpecies()[1].id);
  }
  G.calcLoad = (set, sideName) => {
    const clean = cleanSet(set);
    if (!clean) return;
    calc[sideName] = clean;
    saveCalc();
    G.go('#/calc');
    notify(`${speciesOf(clean.species).name} loaded as the ${sideName}.`);
  };
  const STATUS = [
    ['healthy', 'Healthy'],
    ['burned', 'Burned'],
    ['paralysed', 'Paralysed'],
    ['poisoned', 'Poisoned'],
    ['badly', 'Badly poisoned'],
    ['asleep', 'Asleep'],
    ['frozen', 'Frozen'],
    ['frostbite', 'Frostbite'],
    ['bleeding', 'Bleeding'],
  ];
  const BOOSTS = [
    ['atk', 'Atk'],
    ['def', 'Def'],
    ['spa', 'SpA'],
    ['spd', 'SpD'],
    ['spe', 'Spe'],
  ];
  function calcInput(set, extra) {
    return {
      species: set.species,
      level: set.level,
      nature: set.nature,
      evs: set.evs,
      speedDown: set.speedDown,
      ability: abilityOf(set),
      innates: set.innates,
      item: set.item,
      status: extra.status,
      hpPct: extra.hpPct,
      boosts: extra.boosts,
      canEvolve: !!(speciesOf(set.species).evolves || []).length,
    };
  }
  function sidePanel(key, set, extra, title) {
    const sp = speciesOf(set.species);
    const uniq = sp.abilities
      .map((a, k) => [a, k])
      .filter(([a], k, arr) => arr.findIndex(x => x[0] === a) === k);
    const stats = ERCalc.stats(sp, set);
    const sources = [];
    if (team().sets.length)
      sources.push(
        `<optgroup label="${esc(team().name)}">${team()
          .sets.map(
            (s, i) =>
              `<option value="team:${i}">${esc(s.nickname || speciesOf(s.species).name)}</option>`,
          )
          .join('')}</optgroup>`,
      );
    if (app().hasSave())
      sources.push(
        `<optgroup label="My save's party">${app()
          .partySets()
          .map(
            (s, i) =>
              `<option value="save:${i}">${esc(s.nickname || speciesOf(s.species)?.name || '')}</option>`,
          )
          .join('')}</optgroup>`,
      );
    return `<form class="panel calc-side" id="calc-${key}" aria-label="${title}">
      <div class="panel-heading"><h2>${title}</h2>${sources.length ? `<label class="inline">Load<select data-load><option value="">Choose…</option>${sources.join('')}</select></label>` : ''}</div>
      <div class="calc-mon">${icon(sp)}<div>${typeTags(sp.types)}<p class="field-help">Innates: ${(set.innates || sp.innates).map(a => esc(named('abilities', a))).join(', ')}</p></div></div>
      <div class="field-grid">
        ${speciesInput('species', set.species)}
        <label>Level<input type="number" name="level" min="1" max="100" value="${set.level}" inputmode="numeric"></label>
        <label>Ability<select name="abilitySlot">${uniq.map(([a, k]) => `<option value="${k}"${k === set.abilitySlot && set.ability === undefined ? ' selected' : ''}>${esc(named('abilities', a))}</option>`).join('')}${set.ability !== undefined && !sp.abilities.includes(set.ability) ? `<option value="save" selected>${esc(named('abilities', set.ability))} (randomized)</option>` : ''}</select></label>
        <label>Item<input name="item" list="dl-items" value="${set.item ? esc(named('items', set.item)) : ''}" placeholder="None" autocomplete="off"></label>
        <label>Nature<select name="nature">${cat()
          .natures.map(
            (n, k) =>
              `<option value="${k}"${k === set.nature ? ' selected' : ''}>${esc(app().natureLabel(k))}</option>`,
          )
          .join('')}</select></label>
        <label>Status<select name="status">${STATUS.map(([v, l]) => `<option value="${v}"${extra.status === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>HP %<input type="number" name="hpPct" min="1" max="100" value="${extra.hpPct}" inputmode="numeric"></label>
      </div>
      <fieldset class="ev-grid"><legend>EVs <small>stats shown under each</small></legend>${STAT_SHORT.map(
        (n, k) =>
          `<label>${n}<input type="number" name="ev${k}" min="0" max="252" step="4" value="${set.evs[k]}" inputmode="numeric"><small>${stats[k]}</small></label>`,
      ).join(
        '',
      )}<label class="check"><input type="checkbox" name="speedDown"${set.speedDown ? ' checked' : ''}> Speed IV 0</label></fieldset>
      <fieldset class="ev-grid boosts"><legend>Stat stages</legend>${BOOSTS.map(
        ([k, n]) =>
          `<label>${n}<select name="b-${k}">${[6, 5, 4, 3, 2, 1, 0, -1, -2, -3, -4, -5, -6].map(v => `<option value="${v}"${(extra.boosts[k] || 0) === v ? ' selected' : ''}>${v > 0 ? '+' : ''}${v}</option>`).join('')}</select></label>`,
      ).join('')}</fieldset>
      <fieldset class="move-grid"><legend>Moves</legend>${[0, 1, 2, 3]
        .map(
          k =>
            `<label>Move ${k + 1}<select name="move${k}"><option value="">None</option>${sp.learnset
              .map(m => cat().moves[m])
              .filter(Boolean)
              .sort((x, y) => x.name.localeCompare(y.name))
              .map(
                m =>
                  `<option value="${m.id}"${set.moves[k] === m.id ? ' selected' : ''}>${esc(m.name)}</option>`,
              )
              .join('')}</select></label>`,
        )
        .join('')}</fieldset>
    </form>`;
  }
  function results(fromSet, fromExtra, toSet, toExtra) {
    const from = calcInput(fromSet, fromExtra),
      to = calcInput(toSet, toExtra);
    const weights = Object.fromEntries(
      Object.entries(G.data()?.species || {}).map(([k, v]) => [k, v.w]),
    );
    const hp = ERCalc.stats(speciesOf(toSet.species), toSet)[0];
    const left = Math.max(1, Math.floor((hp * toExtra.hpPct) / 100));
    const fromName = esc(fromSet.nickname || speciesOf(fromSet.species).name),
      toName = esc(toSet.nickname || speciesOf(toSet.species).name);
    const rows = fromSet.moves.map(id => {
      const m = cat().moves[id];
      const r = ERCalc.damage(cat(), from, to, id, calc.field, weights);
      const head = `<div class="move-head"><b>${esc(m.name)}</b>${typeTags([H.typeIndex(r.moveType || cat().types[m.types[0]])].filter(x => x >= 0))}<small>${r.category || SPLITS[m.split]}${r.power ? ` · ${r.power} power` : ''}</small></div>`;
      if (!r.rolls.length)
        return `<li class="calc-result">${head}<p class="field-help">${esc(r.steps[r.steps.length - 1] || '')}</p></li>`;
      const lo = r.rolls[0],
        hi = r.rolls[15];
      const pct = v => ((v / hp) * 100).toFixed(1);
      return `<li class="calc-result">${head}<p class="dmg"><b>${pct(lo)}–${pct(hi)}%</b> <span>${lo}–${hi} HP of ${hp}</span></p><p class="ko">${esc(ERCalc.koText(r.rolls, left))}${r.effectiveness > 1 ? ' · Super effective' : r.effectiveness < 1 ? ' · Not very effective' : ''}</p><div class="dmg-bar" aria-hidden="true"><i style="width:${Math.min(100, (hi / left) * 100)}%"></i><i class="lo" style="width:${Math.min(100, (lo / left) * 100)}%"></i></div>
        <details><summary>How it was worked out</summary><ol class="steps">${r.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol><p class="rolls">Rolls: ${r.rolls.join(', ')}</p>${r.unmodelled.length ? `<p class="field-help">Not modelled here: ${r.unmodelled.map(esc).join(', ')}. Check their effects in the Pokédex.</p>` : ''}</details></li>`;
    });
    return `<section class="panel"><h2>${fromName} against ${toName}</h2>${rows.length ? `<ul class="calc-results">${rows.join('')}</ul>` : '<p class="field-help">Give it some moves.</p>'}</section>`;
  }
  function calcRender(r) {
    datalists();
    ensureCalc();
    const pre = +r.params.get('a');
    if (pre && speciesOf(pre) && calc._pre !== pre) {
      calc._pre = pre;
      calc.attacker = defaultSet(pre);
      saveCalc();
    }
    const f = calc.field;
    const weights = Object.fromEntries(
      Object.entries(G.data()?.species || {}).map(([k, v]) => [k, v.w]),
    );
    const sa = ERCalc.speed(cat(), calcInput(calc.attacker, calc.a), f, weights),
      sd = ERCalc.speed(cat(), calcInput(calc.defender, calc.d), f, weights);
    const an = esc(speciesOf(calc.attacker.species).name),
      dn = esc(speciesOf(calc.defender.species).name);
    return page(
      'Damage calculator',
      'Damage ranges and KO chances with the main-series formula and the Elite Redux abilities and items it models. Each result lists anything it leaves out.',
      `<div class="calc-grid">${sidePanel('attacker', calc.attacker, calc.a, 'Your side')}${sidePanel('defender', calc.defender, calc.d, 'Opponent')}</div>
      <form class="panel field-panel" id="calc-field"><div class="panel-heading"><h2>Battle</h2><button type="button" id="calc-swap">Swap sides</button></div><div class="field-grid">
        <label>Weather<select name="weather">${[
          ['none', 'None'],
          ['sun', 'Sun'],
          ['rain', 'Rain'],
          ['sand', 'Sandstorm'],
          ['hail', 'Hail'],
        ]
          .map(
            ([v, l]) => `<option value="${v}"${f.weather === v ? ' selected' : ''}>${l}</option>`,
          )
          .join('')}</select></label>
        <label class="check"><input type="checkbox" name="crit"${f.crit ? ' checked' : ''}> Critical hit</label>
        <label class="check"><input type="checkbox" name="doubles"${f.doubles ? ' checked' : ''}> Double battle</label>
        <label class="check"><input type="checkbox" name="reflect"${f.reflect ? ' checked' : ''}> Reflect</label>
        <label class="check"><input type="checkbox" name="lightScreen"${f.lightScreen ? ' checked' : ''}> Light Screen</label>
      </div><p class="speed-line"><b>${an}</b> ${sa} Speed · <b>${dn}</b> ${sd} Speed · ${sa === sd ? 'Speed tie' : `${sa > sd ? an : dn} moves first`}</p></form>
      <div class="calc-grid">${results(calc.attacker, calc.a, calc.defender, calc.d)}${results(calc.defender, calc.d, calc.attacker, calc.a)}</div>`,
    );
  }
  function calcBind() {
    for (const key of ['attacker', 'defender']) {
      const form = $(`calc-${key}`);
      const extra = key === 'attacker' ? calc.a : calc.d;
      form.addEventListener('submit', e => e.preventDefault());
      form.addEventListener('change', e => {
        const el = e.target,
          f = form.elements,
          s = calc[key];
        if (el.matches('[data-load]')) {
          const [src, i] = el.value.split(':');
          const set = src === 'team' ? team().sets[+i] : app().partySets()[+i];
          if (set) calc[key] = cleanSet(set);
        } else if (el.name === 'species') {
          const id = byName('species', el.value);
          if (!id) return notify('Choose a Pokémon from the list.', true);
          calc[key] = defaultSet(id);
        } else if (el.name === 'status' || el.name === 'hpPct' || el.name.startsWith('b-')) {
          extra.status = f.status.value;
          extra.hpPct = Math.max(1, Math.min(100, +f.hpPct.value || 100));
          for (const [k] of BOOSTS) extra.boosts[k] = +f[`b-${k}`].value;
        } else {
          const next = {
            ...s,
            level: +f.level.value,
            item: f.item.value.trim() ? byName('items', f.item.value) : 0,
            nature: +f.nature.value,
            evs: STAT_SHORT.map((_, k) => +f[`ev${k}`].value || 0),
            speedDown: f.speedDown.checked,
            moves: [0, 1, 2, 3].map(k => +f[`move${k}`].value).filter(Boolean),
          };
          if (f.abilitySlot.value !== 'save') {
            next.abilitySlot = +f.abilitySlot.value;
            delete next.ability;
            delete next.innates;
          }
          calc[key] = cleanSet(next);
        }
        saveCalc();
        G.render();
      });
    }
    const ff = $('calc-field');
    ff.addEventListener('change', () => {
      const f = ff.elements;
      calc.field = {
        weather: f.weather.value,
        crit: f.crit.checked,
        doubles: f.doubles.checked,
        reflect: f.reflect.checked,
        lightScreen: f.lightScreen.checked,
      };
      G.render();
    });
    $('calc-swap').addEventListener('click', () => {
      [calc.attacker, calc.defender] = [calc.defender, calc.attacker];
      [calc.a, calc.d] = [calc.d, calc.a];
      saveCalc();
      G.render();
    });
  }
  G.register('calc', { title: () => 'Damage calculator', render: calcRender, bind: calcBind });

  // ---- Run tracker --------------------------------------------------------------------------
  // Areas in story order (map section names as the game spells them).
  const ROUTE_ORDER = [
    'Littleroot Town',
    'Route 101',
    'Oldale Town',
    'Route 103',
    'Route 102',
    'Petalburg City',
    'Route 104',
    'Petalburg Woods',
    'Rustboro City',
    'Route 116',
    'Rusturf Tunnel',
    'Dewford Town',
    'Dewford Meadow',
    'Dewford Manor',
    'Route 106',
    'Granite Cave',
    'Route 107',
    'Route 108',
    'Route 109',
    'Slateport City',
    'Route 110',
    'Mauville City',
    'Route 117',
    'Verdanturf Town',
    'Verdant Glade',
    'Route 111',
    'Route 112',
    'Fiery Path',
    'Route 113',
    'Ashen Woods',
    'Fallarbor Town',
    'Route 114',
    'Meteor Falls',
    'Route 115',
    'Jagged Pass',
    'Mt. Chimney',
    'Lavaridge Town',
    'Desert Underpass',
    'Sandstrewn Ruins',
    'Route 118',
    'Route 119',
    'Fortree City',
    'Route 120',
    'Route 121',
    'Safari Zone',
    'Lilycove City',
    'Route 122',
    'Mt Pyre',
    'Team Hideout',
    'Route 123',
    'Route 124',
    'Mossdeep City',
    'Route 125',
    'Shoal Cave',
    'Route 127',
    'Route 128',
    'Route 126',
    'Sootopolis City',
    'Seafloor Cavern',
    'Cave of Origin',
    'Route 129',
    'Route 130',
    'Route 131',
    'Pacifidlog Town',
    'Route 132',
    'Route 133',
    'Route 134',
    'Seaspray Cave',
    'Ember Path',
    'New Mauville',
    'Abandoned Ship',
    'Scorched Slab',
    'Island Cave',
    'Desert Ruins',
    'Ancient Tomb',
    'Sealed Chamber',
    'Sky Pillar',
    'Ever Grande City',
    'Victory Road',
    'Mirage Tower',
    'Magma Hideout',
    'Artisan Cave',
    'Marine Cave',
    'Terra Cave',
    'Altering Cave',
    'Southern Island',
    'Faraway Island',
    'Birth Island',
    'Navel Rock',
    'Battle Frontier',
    'Trainer Hill',
  ];
  const GYMS = ['Roxanne', 'Brawly', 'Wattson', 'Flannery', 'Norman', 'Winona', 'Tate', 'Juan'];
  const CAPS = [
    [20, 28, 44, 55, 65, 80, 90, 100, 100, 100],
    [18, 25, 40, 50, 55, 70, 85, 92, 95, 100],
    [16, 23, 36, 45, 50, 55, 60, 70, 80, 100],
  ];
  const STATES = { alive: 'Alive', fainted: 'Fainted', boxed: 'In the PC', missed: 'Missed' };
  // Nuzlocke rules the check can test against the open save. On by default: the core rules.
  const RULES = [
    ['firstOnly', 'One Pokémon per area', 'Only the first encounter in each area is kept.', true],
    ['dupes', 'Dupes clause', 'No two encounters from the same evolution family.', true],
    ['fainted', 'Fainted means gone', 'A Pokémon marked fainted is not in the party.', true],
    ['cap', 'Level caps', 'No party Pokémon above the current level cap.', true],
    ['setMode', 'Set battle style', 'The game’s battle style option is on Set.', false],
    ['noHeld', 'No held items', 'Party Pokémon hold nothing.', false],
    ['nicknames', 'Nickname everything', 'Every Pokémon you keep has a nickname.', false],
  ];
  let runs = load('er-runs', null);
  const cleanRun = r => ({
    name: typeof r?.name === 'string' ? r.name.slice(0, 40) : 'My run',
    trainer: typeof r?.trainer === 'string' ? r.trainer.slice(0, 40) : '',
    difficulty: ['ace', 'elite', 'hell'].includes(r?.difficulty) ? r.difficulty : 'ace',
    caps: int(r?.caps, 0, 3, 2),
    badges: int(r?.badges, 0, 9, 0),
    party: (Array.isArray(r?.party) ? r.party : []).filter(a => typeof a === 'string').slice(0, 6),
    rules: Object.fromEntries(
      RULES.map(([k, , , on]) => [k, typeof r?.rules?.[k] === 'boolean' ? r.rules[k] : on]),
    ),
    encounters: Object.fromEntries(
      Object.entries(r?.encounters && typeof r.encounters === 'object' ? r.encounters : {})
        .filter(
          ([k, v]) => ROUTE_ORDER.includes(k) || (typeof k === 'string' && k.length < 40 && v),
        )
        .slice(0, 200)
        .map(([k, v]) => [
          k,
          {
            species: speciesOf(v?.species) ? +v.species : 0,
            nickname: typeof v?.nickname === 'string' ? v.nickname.slice(0, 12) : '',
            state: STATES[v?.state] ? v.state : 'alive',
          },
        ]),
    ),
  });
  runs = Array.isArray(runs) ? runs.map(cleanRun).slice(0, 10) : [];
  if (!runs.length) runs.push(cleanRun({ name: 'My run' }));
  let runIndex = Math.min(int(load('er-run-index', 0), 0, 9, 0), runs.length - 1);
  let runArea = null;
  const run = () => runs[runIndex];
  const saveRuns = () => {
    store('er-runs', runs);
    store('er-run-index', runIndex);
  };
  function areaSpecies(area) {
    const d = G.data();
    if (!d) return [];
    const ids = new Set();
    for (const e of d.encounters) {
      const name = d.maps[e.map] || '';
      if (!name.startsWith(area)) continue;
      for (const k of ['land', 'water', 'rock', 'fish', 'honey', 'hidden'])
        for (const s of e[k] || []) ids.add(s[2]);
    }
    return [...ids].map(speciesOf).filter(Boolean);
  }
  // Evolution family root of a species, for the dupes clause.
  let parents = null;
  function familyOf(id) {
    if (!parents) {
      parents = new Map();
      for (const sp of Object.values(cat().species))
        for (const e of sp.evolves || []) if (!parents.has(e)) parents.set(e, sp.id);
    }
    let x = id,
      n = 0;
    while (parents.has(x) && n++ < 6) x = parents.get(x);
    return x;
  }
  // Each enabled rule: { rule, ok, notes: [text] }. Rules that need the save say so.
  function ruleCheck(r) {
    const t = app().trainer();
    const party = app().partySets(),
      boxed = app().boxSets();
    const cap = r.caps === 3 ? 100 : CAPS[r.caps][Math.min(9, r.badges)];
    const name = m => m.nickname || speciesOf(m.species)?.name || '?';
    const sections = G.data()?.sections || [];
    const out = [];
    for (const [key, label, help] of RULES) {
      if (!r.rules[key]) continue;
      const notes = [];
      let needsSave = false;
      if (key === 'dupes') {
        const seen = new Map();
        for (const [area, e] of Object.entries(r.encounters)) {
          if (!e.species) continue;
          const f = familyOf(e.species);
          if (seen.has(f))
            notes.push(
              `${speciesOf(e.species).name} (${area}) is the same family as ${speciesOf(seen.get(f)[1]).name} (${seen.get(f)[0]}).`,
            );
          else seen.set(f, [area, e.species]);
        }
      } else if (!t) needsSave = true;
      else if (key === 'firstOnly') {
        for (const m of [...party, ...boxed]) {
          const area = ROUTE_ORDER.find(a => (sections[m.metLocation] || '').startsWith(a));
          const e = area && r.encounters[area];
          if (e && e.species && familyOf(e.species) !== familyOf(m.species))
            notes.push(
              `${name(m)} was caught in ${area}, where the run’s encounter is ${speciesOf(e.species).name}.`,
            );
        }
      } else if (key === 'fainted') {
        for (const [area, e] of Object.entries(r.encounters)) {
          if (e.state !== 'fainted' || !e.species) continue;
          const hit = party.find(
            m =>
              familyOf(m.species) === familyOf(e.species) &&
              (!e.nickname || (m.nickname || '').toLowerCase() === e.nickname.toLowerCase()),
          );
          if (hit) notes.push(`${name(hit)} (${area}) is marked fainted but is in the party.`);
        }
      } else if (key === 'cap') {
        for (const m of party)
          if (m.level > cap) notes.push(`${name(m)} is level ${m.level}; the cap is ${cap}.`);
      } else if (key === 'setMode') {
        if (!t.options.battleStyle)
          notes.push('Battle style is on Shift. Change it in Game settings.');
      } else if (key === 'noHeld') {
        for (const m of party)
          if (m.item) notes.push(`${name(m)} holds ${cat().items[m.item]?.name || 'an item'}.`);
      } else if (key === 'nicknames') {
        for (const m of [...party, ...boxed]) {
          const sp = speciesOf(m.species)?.name || '';
          if (!m.nickname || m.nickname.toLowerCase() === sp.toLowerCase().slice(0, 12))
            notes.push(`${sp} has no nickname.`);
        }
      }
      out.push({ key, label, help, needsSave, ok: !needsSave && !notes.length, notes });
    }
    return out;
  }
  let rulePickOpen = false;
  function rulesPanel(r) {
    const results = ruleCheck(r);
    const broken = results.filter(x => !x.ok && !x.needsSave).length;
    const status = x =>
      x.needsSave
        ? `<span class="rule-state">${ERIcons.svg('info')}Open your save to check</span>`
        : x.ok
          ? `<span class="rule-state ok">${ERIcons.svg('check_circle')}Kept</span>`
          : `<span class="rule-state bad">${ERIcons.svg('warning')}${x.notes.length} to look at</span>`;
    return `<section class="panel wide" id="rule-check"><div class="panel-heading"><h2>Rule check</h2><span>${app().hasSave() ? (broken ? `${broken} rule${broken === 1 ? '' : 's'} broken` : 'All rules kept') : 'Uses your open save'}</span></div>
      <ul class="rule-list">${
        results
          .map(
            x =>
              `<li class="${x.ok ? 'ok' : x.needsSave ? '' : 'bad'}"><div><b>${esc(x.label)}</b>${status(x)}</div>${
                x.notes.length
                  ? `<ul class="rule-notes">${x.notes
                      .slice(0, 8)
                      .map(n => `<li>${esc(n)}</li>`)
                      .join(
                        '',
                      )}${x.notes.length > 8 ? `<li>…and ${x.notes.length - 8} more.</li>` : ''}</ul>`
                  : `<small>${esc(x.help)}</small>`
              }</li>`,
          )
          .join('') || '<li><small>No rules switched on.</small></li>'
      }</ul>
      <details class="rule-pick"${rulePickOpen ? ' open' : ''}><summary>Choose the rules</summary><form id="run-rules" class="rule-toggles">${RULES.map(([k, label, help]) => `<label class="check"><input type="checkbox" name="${k}"${r.rules[k] ? ' checked' : ''}> <span><b>${esc(label)}</b><small>${esc(help)}</small></span></label>`).join('')}</form></details>
      <p class="field-help">Checked against your run’s encounters and the open save. The game doesn’t record which Pokémon fainted, so “Fainted means gone” uses what you marked here. Gift Pokémon and eggs count towards the area they were received in.</p></section>`;
  }
  function runRender() {
    datalists();
    const r = run();
    const d = G.data();
    const cap = r.caps === 3 ? 100 : CAPS[r.caps][Math.min(9, r.badges)];
    const counts = { alive: 0, fainted: 0, missed: 0, boxed: 0 };
    for (const e of Object.values(r.encounters)) counts[e.state]++;
    const nextGym = r.badges < 8 ? GYMS[r.badges] : null;
    const boss = nextGym && d ? d.trainers.find(t => t.name === `${nextGym} 1`) : null;
    const bossTeam = boss ? boss.teams[r.difficulty] || boss.teams.ace : null;
    const areas = ROUTE_ORDER.filter(a => !d || d.sections.includes(a));
    const partyMons = r.party.map(k => r.encounters[k]).filter(e => e?.species);
    return page(
      'Run tracker',
      'Your Nuzlocke run: one encounter per area, your party, the fallen and the level cap. Kept in this browser.',
      `${H.notReady()}<div class="team-top"><label class="grow">Run name<input id="run-name" value="${esc(r.name)}" maxlength="40" autocomplete="off"></label><label>My runs<select id="run-pick">${runs.map((x, i) => `<option value="${i}"${i === runIndex ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label><button type="button" id="run-new">New run</button><button type="button" id="run-fill">Fill in from my save</button></div>
      <div class="run-stats"><dl><div><dt>Alive</dt><dd>${counts.alive + counts.boxed}</dd></div><div><dt>Fainted</dt><dd>${counts.fainted}</dd></div><div><dt>Missed</dt><dd>${counts.missed}</dd></div><div><dt>Areas</dt><dd>${Object.keys(r.encounters).length}</dd></div><div><dt>Level cap</dt><dd>${cap}</dd></div></dl></div>
      <section class="panel wide"><div class="panel-heading"><h2>Progress</h2><span>${r.badges === 9 ? 'Champion' : `${r.badges} badge${r.badges === 1 ? '' : 's'}`}</span></div><form class="field-grid" id="run-settings">
        <label>Badges<select name="badges">${Array.from({ length: 10 }, (_, i) => `<option value="${i}"${r.badges === i ? ' selected' : ''}>${i === 9 ? 'Champion' : i}</option>`).join('')}</select></label>
        <label>Level caps<select name="caps">${['Easy caps', 'More caps', 'Elite caps', 'Caps off'].map((l, i) => `<option value="${i}"${r.caps === i ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Difficulty<select name="difficulty">${[
          ['ace', 'Ace'],
          ['elite', 'Elite'],
          ['hell', 'Hell'],
        ]
          .map(
            ([v, l]) =>
              `<option value="${v}"${r.difficulty === v ? ' selected' : ''}>${l}</option>`,
          )
          .join('')}</select></label>
      </form>${
        boss && bossTeam
          ? `<h3>Next: ${esc(nextGym)} <small>${esc(d.maps[boss.map] || '')}</small></h3><div class="mon-chips">${bossTeam.map(p => `<a href="#/trainers/${boss.id}?d=${r.difficulty}">${icon(speciesOf(p[0]))}<span>${esc(speciesOf(p[0]).name)}</span></a>`).join('')}</div><p class="field-help"><a href="#/trainers/${boss.id}?d=${r.difficulty}">See their sets</a> · level cap ${cap} until then.</p>`
          : ''
      }<p class="field-help"><a href="#/catch" class="icon-link" data-icon="explore">What can I catch now?</a></p></section>
      ${rulesPanel(r)}
      <section class="panel wide"><div class="panel-heading"><h2>Party</h2><span>${partyMons.length} of 6</span></div>${
        partyMons.length
          ? `<div class="mon-chips">${r.party
              .map(k => {
                const e = r.encounters[k];
                const sp = speciesOf(e?.species);
                return sp
                  ? `<button type="button" class="chip-button" data-unparty="${esc(k)}" aria-label="Take ${esc(e.nickname || sp.name)} out of the party">${icon(sp)}<span>${esc(e.nickname || sp.name)}<small>${esc(k)}</small></span></button>`
                  : '';
              })
              .join('')}</div>`
          : '<p class="field-help">Mark an encounter as in your party below.</p>'
      }</section>
      <section class="panel wide"><div class="panel-heading"><h2>Encounters</h2><span>Tap an area to record its first encounter</span></div><ul class="area-list">${areas
        .map(a => {
          const e = r.encounters[a];
          const sp = speciesOf(e?.species);
          const open = runArea === a;
          return `<li class="${e ? `state-${e.state}` : ''}"><button type="button" class="area-row" data-area="${esc(a)}" aria-expanded="${open}"><span class="area-name">${esc(a)}</span>${sp ? `<span class="area-mon">${icon(sp)}${esc(e.nickname || sp.name)}</span><span class="state">${STATES[e.state]}${r.party.includes(a) ? ' · Party' : ''}</span>` : `<span class="muted">${e?.state === 'missed' ? 'Missed' : 'No encounter yet'}</span>`}</button>${open ? areaForm(a, e) : ''}</li>`;
        })
        .join('')}</ul></section>`,
    );
  }
  function areaForm(area, e) {
    const options = areaSpecies(area);
    return `<form class="area-form" data-area-form="${esc(area)}"><div class="field-grid">${options.length ? `<label class="grow">Pokémon<select name="species"><option value="">Choose</option>${options.map(s => `<option value="${s.id}"${e?.species === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}<option value="other"${e?.species && !options.some(s => s.id === e.species) ? ' selected' : ''}>Another Pokémon…</option></select></label>` : ''}
      <label class="grow">${options.length ? 'Or type a name' : 'Pokémon'}<input name="other" list="dl-species" value="${e?.species && !options.some(s => s.id === e.species) ? esc(speciesOf(e.species).name) : ''}" autocomplete="off"></label>
      <label>Nickname<input name="nickname" value="${esc(e?.nickname || '')}" maxlength="12" autocomplete="off"></label>
      <label>State<select name="state">${Object.entries(STATES)
        .map(
          ([v, l]) =>
            `<option value="${v}"${(e?.state || 'alive') === v ? ' selected' : ''}>${l}</option>`,
        )
        .join('')}</select></label>
      <label class="check"><input type="checkbox" name="party"${run().party.includes(area) ? ' checked' : ''}> In my party</label></div>
      <div class="actions-inline"><button type="button" data-area-clear>Clear</button><button type="submit" class="primary">Save</button></div></form>`;
  }
  function runBind() {
    const r = run();
    const redraw = () => G.render();
    $('run-name').addEventListener('change', e => {
      r.name = e.target.value.trim().slice(0, 40) || 'My run';
      saveRuns();
      redraw();
    });
    $('run-pick').addEventListener('change', e => {
      runIndex = +e.target.value;
      runArea = null;
      saveRuns();
      redraw();
    });
    $('run-new').addEventListener('click', () => {
      if (runs.length >= 10)
        return notify('Up to 10 runs are kept. Fill one in again instead.', true);
      runs.push(cleanRun({ name: `Run ${runs.length + 1}` }));
      runIndex = runs.length - 1;
      runArea = null;
      saveRuns();
      redraw();
    });
    view
      .querySelector('.rule-pick')
      ?.addEventListener('toggle', e => (rulePickOpen = e.currentTarget.open));
    $('run-rules')?.addEventListener('change', e => {
      r.rules[e.target.name] = e.target.checked;
      saveRuns();
      redraw();
    });
    $('run-settings').addEventListener('change', e => {
      const f = e.currentTarget.elements;
      r.badges = +f.badges.value;
      r.caps = +f.caps.value;
      r.difficulty = f.difficulty.value;
      saveRuns();
      redraw();
    });
    $('run-fill').addEventListener('click', () => {
      const t = app().trainer();
      if (!t) return notify('Open your save in the Save editor first.', true);
      const d = G.data();
      const sections = d?.sections || [];
      r.trainer = `${t.name} ${t.id}`;
      if (r.name === 'My run' || /^Run \d+$/.test(r.name)) r.name = `${t.name}'s run`;
      r.badges = t.badges;
      r.caps = t.options.levelCaps;
      r.difficulty = ['ace', 'ace', 'elite', 'hell'][t.options.difficulty] || 'ace';
      const party = app().partySets(),
        boxed = app().boxSets();
      let filled = 0;
      const seen = new Set(Object.keys(r.encounters).filter(k => r.encounters[k].species));
      r.party = [];
      for (const [list, state] of [
        [party, 'alive'],
        [boxed, 'boxed'],
      ])
        for (const m of list) {
          const area = sections[m.metLocation];
          if (!area || !ROUTE_ORDER.includes(area)) continue;
          if (!seen.has(area)) {
            r.encounters[area] = { species: m.species, nickname: m.nickname || '', state };
            seen.add(area);
            filled++;
          }
          if (
            state === 'alive' &&
            r.encounters[area]?.species === m.species &&
            r.party.length < 6 &&
            !r.party.includes(area)
          )
            r.party.push(area);
        }
      saveRuns();
      redraw();
      notify(
        `Filled in from ${t.name}'s save: ${t.badges} badges and ${filled} encounter${filled === 1 ? '' : 's'} by where each Pokémon was caught.`,
      );
    });
    view.querySelectorAll('[data-area]').forEach(b =>
      b.addEventListener('click', () => {
        runArea = runArea === b.dataset.area ? null : b.dataset.area;
        redraw();
        view.querySelector('[data-area-form] select, [data-area-form] input')?.focus();
      }),
    );
    view.querySelectorAll('[data-unparty]').forEach(b =>
      b.addEventListener('click', () => {
        r.party = r.party.filter(k => k !== b.dataset.unparty);
        saveRuns();
        redraw();
      }),
    );
    const form = view.querySelector('[data-area-form]');
    if (form) {
      const area = form.dataset.areaForm;
      form.addEventListener('submit', e => {
        e.preventDefault();
        const f = form.elements;
        let species =
          f.species && f.species.value && f.species.value !== 'other' ? +f.species.value : 0;
        if (!species && f.other.value.trim()) species = byName('species', f.other.value);
        if (!species && f.state.value !== 'missed')
          return notify('Choose the Pokémon you met, or mark the area as missed.', true);
        r.encounters[area] = {
          species,
          nickname: f.nickname.value.trim().slice(0, 12),
          state: f.state.value,
        };
        r.party = r.party.filter(k => k !== area);
        if (f.party.checked && species && f.state.value === 'alive') {
          if (r.party.length >= 6) notify('Your party already has six Pokémon.', true);
          else r.party.push(area);
        }
        runArea = null;
        saveRuns();
        redraw();
      });
      form.querySelector('[data-area-clear]').addEventListener('click', () => {
        delete r.encounters[area];
        r.party = r.party.filter(k => k !== area);
        runArea = null;
        saveRuns();
        redraw();
      });
    }
  }
  G.register('run', { title: () => 'Run tracker', render: runRender, bind: runBind });
  // For Catch now: the active run and the story order of areas.
  G.runInfo = () => ({ name: run().name, badges: run().badges, encounters: run().encounters });
  G.routeOrder = ROUTE_ORDER;
})();
