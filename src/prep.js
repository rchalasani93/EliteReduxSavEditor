// Boss prep: your party (from the open save or a team) against a trainer's team. For every
// pairing it runs the damage calculator both ways and compares Speed, then suggests leads,
// answers to each of their Pokémon, and moves worth teaching.
(() => {
  'use strict';
  const G = window.ERGuide;
  const H = G.helpers;
  const { esc, page, empty, icon, speciesOf, named, typeTags } = H;
  const app = () => window.ERApp;
  const notify = (t, e) => app().notify(t, e);
  const CAPS = [
    [20, 28, 44, 55, 65, 80, 90, 100, 100, 100],
    [18, 25, 40, 50, 55, 70, 85, 92, 95, 100],
    [16, 23, 36, 45, 50, 55, 60, 70, 80, 100],
  ];
  const GYMS = ['Roxanne', 'Brawly', 'Wattson', 'Flannery', 'Norman', 'Winona', 'Tate', 'Juan'];
  const state = { trainer: null, diff: null, level: null, source: 'save' };

  function defaults() {
    const d = G.data();
    const t = app().trainer();
    if (!state.trainer && d) {
      const gym = GYMS[Math.min(7, t ? t.badges : 0)];
      state.trainer = d.trainers.find(x => x.name === `${gym} 1`)?.id ?? d.trainers[0].id;
    }
    if (!state.diff)
      state.diff = t ? ['ace', 'ace', 'elite', 'hell'][t.options.difficulty] || 'ace' : 'ace';
    if (!app().hasSave() && state.source === 'save') state.source = 'team';
  }
  // The level cap in force when this trainer is fought (gym leaders: before their badge).
  function assumedLevel(tr) {
    const t = app().trainer();
    const caps = t ? t.options.levelCaps : 2;
    if (caps === 3) return 100;
    const gym = GYMS.findIndex(g => tr.name.startsWith(`${g} `));
    const badges = gym >= 0 ? gym : t ? t.badges : 0;
    return CAPS[caps][Math.min(9, badges)];
  }
  const weights = () =>
    Object.fromEntries(Object.entries(G.data()?.species || {}).map(([k, v]) => [k, v.w]));
  function mine() {
    if (state.source === 'save' && app().hasSave()) return app().partySets();
    return (G.teamSets?.() || []).map(s => ({ ...s }));
  }
  function theirs(tr) {
    const team = tr.teams[state.diff] || Object.values(tr.teams)[0];
    const level = state.level || assumedLevel(tr);
    return team.map(p => ({ ...H.trainerSet(p), level }));
  }
  const input = s => ({
    species: s.species,
    level: s.level,
    nature: s.nature,
    evs: s.evs,
    ivs: s.ivs,
    speedDown: s.speedDown,
    ability: s.ability ?? speciesOf(s.species).abilities[s.abilitySlot || 0],
    innates: s.innates,
    item: s.item,
    canEvolve: !!(speciesOf(s.species).evolves || []).length,
  });
  // The best of a set's moves against a target: { move, lo, hi, pct, ko, rolls }.
  function best(from, to, moves, w) {
    const hp = ERCalc.stats(speciesOf(to.species), to)[0];
    let top = null;
    for (const id of moves) {
      const r = ERCalc.damage(G.helpers.cat(), input(from), input(to), id, {}, w);
      if (!r.rolls.length) continue;
      const hi = r.rolls[15],
        lo = r.rolls[0];
      if (!top || hi > top.hi)
        top = {
          move: id,
          lo,
          hi,
          hp,
          pct: [(lo / hp) * 100, (hi / hp) * 100],
          ko: ERCalc.koChances(r.rolls, hp, 3),
          unmodelled: r.unmodelled,
        };
    }
    return top;
  }
  const short = b => {
    if (!b) return 'No damage';
    if (b.ko[0] >= 0.9999) return 'OHKO';
    if (b.ko[0] > 0) return `${Math.round(b.ko[0] * 100)}% OHKO`;
    if (b.ko[1] >= 0.9999) return '2HKO';
    if (b.ko[1] > 0) return `${Math.round(b.ko[1] * 100)}% 2HKO`;
    return b.ko[2] >= 0.9999 ? '3HKO' : '4+ hits';
  };
  // A pairing score from your side: knock out fast, survive their best hit.
  function score(you, them) {
    let s = 0;
    const koTurns = you.dmg
      ? you.dmg.ko[0] >= 0.5
        ? 1
        : you.dmg.ko[1] >= 0.5
          ? 2
          : you.dmg.ko[2] >= 0.5
            ? 3
            : 4
      : 5;
    const theirTurns = them.dmg
      ? them.dmg.ko[0] >= 0.5
        ? 1
        : them.dmg.ko[1] >= 0.5
          ? 2
          : them.dmg.ko[2] >= 0.5
            ? 3
            : 4
      : 5;
    const faster = you.speed > them.speed;
    const winsRace = koTurns < theirTurns || (koTurns === theirTurns && faster);
    s += winsRace ? 3 : 0;
    s += (5 - koTurns) * 0.8;
    s += (theirTurns - 1) * 0.6;
    s += faster ? 0.5 : 0;
    return { score: s, winsRace, koTurns, theirTurns };
  }
  let cache = null;
  function analyse(tr) {
    const key = JSON.stringify([
      state,
      tr.id,
      mine().map(s => [s.species, s.level, s.moves, s.ability, s.item, s.evs, s.nature]),
    ]);
    if (cache?.key === key) return cache.value;
    const w = weights();
    const us = mine(),
      them = theirs(tr);
    const cat = G.helpers.cat();
    const speed = s => ERCalc.speed(cat, input(s), {}, w);
    const grid = us.map(u =>
      them.map(t => {
        const yours = { dmg: best(u, t, u.moves, w), speed: speed(u) };
        const their = { dmg: best(t, u, t.moves, w), speed: speed(t) };
        return { yours, their, ...score(yours, their) };
      }),
    );
    // Moves worth teaching: damaging moves from the learnset that do most across their team.
    const teach = us.map(u => {
      const sp = speciesOf(u.species);
      const candidates = sp.learnset.filter(id => {
        const m = cat.moves[id];
        return m && m.power && m.split !== 2;
      });
      const value = id =>
        them.reduce((sum, t) => {
          const b = best(u, t, [id], w);
          return sum + (b ? Math.min(100, b.pct[1]) : 0);
        }, 0);
      const ranked = candidates
        .map(id => [id, value(id)])
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4);
      return { set: u, moves: ranked };
    });
    const value = { us, them, grid, teach };
    cache = { key, value };
    return value;
  }
  function cell(c) {
    const y = c.yours.dmg,
      t = c.their.dmg;
    const pct = b => (b ? `${Math.round(b.pct[0])}–${Math.round(b.pct[1])}%` : '–');
    return `<td class="prep-cell ${c.winsRace ? 'win' : c.theirTurns <= 1 ? 'lose' : ''}"><span class="you">${pct(y)} <small>${short(y)}${y ? ` · ${esc(named('moves', y.move))}` : ''}</small></span><span class="them">${pct(t)} <small>${short(t)}${t ? ` · ${esc(named('moves', t.move))}` : ''}</small></span><span class="spd">${c.yours.speed > c.their.speed ? 'Faster' : c.yours.speed === c.their.speed ? 'Speed tie' : 'Slower'}</span></td>`;
  }
  function render(r) {
    const d = G.data();
    if (!d) return page('Boss prep', '', H.notReady() || empty('No trainer data.'));
    if (r.params.get('t') && +r.params.get('t') !== state._fromUrl) {
      state._fromUrl = +r.params.get('t');
      state.trainer = +r.params.get('t');
      state.level = null;
      if (r.params.get('d')) state.diff = r.params.get('d');
    }
    defaults();
    const tr = d.trainers.find(t => t.id === state.trainer) || d.trainers[0];
    if (!tr.teams[state.diff]) state.diff = Object.keys(tr.teams)[0];
    const us = mine();
    const groups = [
      ['Gym Leaders', t => d.classes[t.cls] === 'Leader'],
      [
        'Elite Four and Champions',
        t =>
          /Elite Four|Champion/.test(d.classes[t.cls]) && d.classes[t.cls] !== 'Monotype Champion',
      ],
      ['Rivals', t => /^(May|Brendan|Wally)\b/.test(t.name)],
      ['Teams Aqua and Magma', t => /Aqua|Magma/.test(d.classes[t.cls])],
      ['Type Champions', t => d.classes[t.cls] === 'Monotype Champion'],
    ];
    const used = new Set();
    const opts = groups
      .map(([label, f]) => {
        const list = d.trainers.filter(t => f(t) && !used.has(t.id));
        list.forEach(t => used.add(t.id));
        return `<optgroup label="${esc(label)}">${list.map(t => `<option value="${t.id}"${t.id === tr.id ? ' selected' : ''}>${esc(H.displayTrainer(t))}</option>`).join('')}</optgroup>`;
      })
      .join('');
    const others = d.trainers.filter(t => !used.has(t.id));
    const controls = `<form class="filter-bar" id="prep-form">
      <label class="grow">Trainer<select name="trainer">${opts}<optgroup label="Everyone else">${others.map(t => `<option value="${t.id}"${t.id === tr.id ? ' selected' : ''}>${esc(H.displayTrainer(t))} · ${esc(H.className(t.cls))}</option>`).join('')}</optgroup></select></label>
      <label>Difficulty<select name="diff">${Object.keys(tr.teams)
        .map(
          k =>
            `<option value="${k}"${k === state.diff ? ' selected' : ''}>${{ ace: 'Ace', elite: 'Elite', hell: 'Hell' }[k]}</option>`,
        )
        .join('')}</select></label>
      <label>Their level<input type="number" name="level" min="1" max="100" value="${state.level || assumedLevel(tr)}" inputmode="numeric"></label>
      <label>Your side<select name="source">${app().hasSave() ? `<option value="save"${state.source === 'save' ? ' selected' : ''}>My save's party</option>` : ''}<option value="team"${state.source === 'team' ? ' selected' : ''}>My team (Team builder)</option></select></label>
    </form><p class="field-help">The data does not record trainer levels; Elite Redux scales them to the level cap, so they start at the cap for this fight. Change it if yours differ.</p>`;
    if (!us.length)
      return page(
        'Boss prep',
        'Your party against any trainer: who is faster, who knocks out whom, and the best lead.',
        `${controls}${empty(state.source === 'save' ? 'Your party is empty.' : 'Build a team in the Team builder, or open your save in the Save editor.')}`,
      );
    const a = analyse(tr);
    // Best lead against their first Pokémon, and the best answer to each of theirs.
    const leads = a.us.map((u, i) => [u, a.grid[i][0]]).sort((x, y) => y[1].score - x[1].score);
    const answers = a.them.map((t, j) => {
      const ranked = a.us.map((u, i) => [u, a.grid[i][j]]).sort((x, y) => y[1].score - x[1].score);
      return { t, best: ranked[0], beaten: ranked.filter(([, c]) => c.winsRace).length };
    });
    const threats = answers.filter(x => x.beaten === 0);
    const name = s => esc(s.nickname || speciesOf(s.species).name);
    const unmodelled = new Set();
    a.grid
      .flat()
      .forEach(c =>
        [c.yours.dmg, c.their.dmg].forEach(b => b?.unmodelled?.forEach(n => unmodelled.add(n))),
      );
    return page(
      'Boss prep',
      'Your party against any trainer: who is faster, who knocks out whom, and the best lead.',
      `${H.versionNote()}${controls}
      <section class="panel wide"><div class="panel-heading"><h2>${esc(H.displayTrainer(tr))}</h2><span>${esc(H.className(tr.cls))}${d.maps[tr.map] ? ` · ${esc(d.maps[tr.map])}` : ''}${tr.db ? ' · Double battle' : ''} · <a href="#/trainers/${tr.id}?d=${state.diff}">Their sets</a></span></div>
        <div class="prep-summary"><div><h3>Lead with</h3><p><b>${name(leads[0][0])}</b> against ${esc(speciesOf(a.them[0].species).name)}: ${leads[0][1].winsRace ? 'wins the exchange' : 'the best of your options'}.${leads[1] ? ` Next best: ${name(leads[1][0])}.` : ''}</p></div>
        <div><h3>Threats</h3><p>${threats.length ? threats.map(x => `<b>${esc(speciesOf(x.t.species).name)}</b>`).join(', ') + ' beat everyone on your side one-on-one.' : 'Each of their Pokémon has at least one answer on your side.'}</p></div></div>
        <h3>Answers</h3><ul class="answer-list">${answers.map(x => `<li>${icon(speciesOf(x.t.species))}<span><b>${esc(speciesOf(x.t.species).name)}</b> → ${name(x.best[0])} <small>${x.beaten} of ${a.us.length} win this matchup</small></span></li>`).join('')}</ul></section>
      <div class="table-wrap prep-wrap"><table class="prep-table"><thead><tr><th>You \\ Them</th>${a.them.map(t => `<th>${icon(speciesOf(t.species))}<span>${esc(speciesOf(t.species).name)}</span><small>${esc(named('abilities', speciesOf(t.species).abilities[t.abilitySlot]))}${t.item ? ` · ${esc(named('items', t.item))}` : ''}</small></th>`).join('')}</tr></thead><tbody>${a.us
        .map(
          (u, i) =>
            `<tr><th scope="row">${icon(speciesOf(u.species))}<span>${name(u)}<small>Lv ${u.level}</small></span></th>${a.grid[i].map(cell).join('')}</tr>`,
        )
        .join('')}</tbody></table></div>
      <p class="field-help">Each cell: your best hit on them (top), their best hit on you (bottom) and who moves first. Green: you win the exchange. Red: they knock you out in one hit. Damage uses the calculator, with no weather or boosts.${unmodelled.size ? ` Not modelled: ${[...unmodelled].slice(0, 12).map(esc).join(', ')}${unmodelled.size > 12 ? '…' : ''}.` : ''}</p>
      <section class="panel wide"><div class="panel-heading"><h2>Moves worth teaching</h2><span>From each learnset, by damage across their team</span></div><ul class="teach-list">${a.teach
        .map(
          (t, i) =>
            `<li>${icon(speciesOf(t.set.species))}<span><b>${name(t.set)}</b><small>Now: ${t.set.moves.map(id => esc(named('moves', id))).join(', ') || 'no moves'}</small><small>Suggested: ${t.moves.map(([id]) => esc(named('moves', id))).join(', ') || 'none'}</small></span>${state.source === 'save' && t.moves.length ? `<button type="button" data-teach="${i}">Teach in save</button>` : ''}</li>`,
        )
        .join(
          '',
        )}</ul>${state.source === 'save' ? '<button type="button" class="primary" id="teach-all">Teach all suggestions</button><p class="field-help">Teaching replaces the four moves in your save, as one undoable edit. Status moves are not suggested, so keep the ones you rely on.</p>' : ''}</section>`,
    );
  }
  function bind() {
    const f = document.getElementById('prep-form');
    f?.addEventListener('change', e => {
      const el = e.target;
      if (el.name === 'trainer') {
        state.trainer = +el.value;
        state.level = null;
      }
      if (el.name === 'diff') state.diff = el.value;
      if (el.name === 'level') state.level = Math.max(1, Math.min(100, +el.value || 1));
      if (el.name === 'source') state.source = el.value;
      G.render();
    });
    const teach = indexes => {
      const tr = G.data().trainers.find(t => t.id === state.trainer);
      const a = analyse(tr);
      const changes = indexes
        .map(i => ({ ref: a.teach[i].set.ref, moves: a.teach[i].moves.map(([id]) => id) }))
        .filter(c => c.ref && c.moves.length);
      try {
        app().teachMoves(changes, `Moves for ${H.displayTrainer(tr)}`);
        cache = null;
        G.render();
        notify(
          `New moves taught to ${changes.length} Pokémon. Undo in the Save editor reverses it.`,
        );
      } catch (e) {
        notify(e.message, true);
      }
    };
    document
      .querySelectorAll('[data-teach]')
      .forEach(b => b.addEventListener('click', () => teach([+b.dataset.teach])));
    document
      .getElementById('teach-all')
      ?.addEventListener('click', () => teach(mine().map((_, i) => i)));
  }
  G.register('prep', { title: () => 'Boss prep', render, bind });
})();
