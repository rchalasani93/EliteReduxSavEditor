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
  const state = {
    trainer: null,
    diff: null,
    level: null,
    source: 'save',
    mode: 'one',
    preset: 'gyms',
    picked: [],
    atCap: true,
  };
  const ELITE = ['Sidney', 'Phoebe', 'Glacia', 'Drake'];
  const CHAMPION = 'Wallace';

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
    const league = ELITE.includes(tr.name) || tr.name === CHAMPION;
    const badges = gym >= 0 ? gym : league ? 8 : t ? t.badges : 0;
    return CAPS[caps][Math.min(9, badges)];
  }
  const weights = () =>
    Object.fromEntries(Object.entries(G.data()?.species || {}).map(([k, v]) => [k, v.w]));
  function mine() {
    if (state.source === 'save' && app().hasSave()) return app().partySets();
    return (G.teamSets?.() || []).map(s => ({ ...s }));
  }
  function theirs(tr, fixed) {
    const team = tr.teams[state.diff] || Object.values(tr.teams)[0];
    const level = fixed || state.level || assumedLevel(tr);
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
  const gridCache = new Map();
  // The matchup grid for one fight. opts.level fixes their level; opts.us replaces your side.
  function matchups(tr, opts = {}) {
    const w = weights();
    const us = opts.us || mine(),
      them = theirs(tr, opts.level);
    const cat = G.helpers.cat();
    const speed = s => ERCalc.speed(cat, input(s), {}, w);
    const grid = us.map(u =>
      them.map(t => {
        const yours = { dmg: best(u, t, u.moves, w), speed: speed(u) };
        const their = { dmg: best(t, u, t.moves, w), speed: speed(t) };
        return { yours, their, ...score(yours, their) };
      }),
    );
    return { us, them, grid };
  }
  function analyse(tr) {
    const key = JSON.stringify([
      state,
      tr.id,
      mine().map(s => [s.species, s.level, s.moves, s.ability, s.item, s.evs, s.nature]),
    ]);
    if (cache?.key === key) return cache.value;
    const w = weights();
    const { us, them, grid } = matchups(tr);
    const cat = G.helpers.cat();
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
  const modeSwitch = () =>
    `<div class="segmented mode-switch" role="group" aria-label="Plan"><button type="button" data-mode="one" class="${state.mode === 'one' ? 'active' : ''}" aria-pressed="${state.mode === 'one'}">One trainer</button><button type="button" data-mode="gauntlet" class="${state.mode === 'gauntlet' ? 'active' : ''}" aria-pressed="${state.mode === 'gauntlet'}">Gauntlet</button></div>`;
  const byName = name => G.data().trainers.find(t => t.name === name);
  // Fights in the gauntlet, in order.
  function fights() {
    const d = G.data();
    const t = app().trainer();
    const badges = t ? t.badges : 0;
    const gym = g => byName(`${g === 'Tate' ? 'Tate And Liza' : g} 1`);
    const league = [...ELITE.map(byName), byName(CHAMPION)];
    let list;
    if (state.preset === 'gyms') list = [...GYMS.slice(Math.min(8, badges)).map(gym), ...league];
    else if (state.preset === 'league') list = league;
    else list = state.picked.map(id => d.trainers.find(x => x.id === id));
    return list.filter(Boolean);
  }
  function pickable() {
    const d = G.data();
    const gyms = GYMS.map(g => byName(`${g === 'Tate' ? 'Tate And Liza' : g} 1`));
    const league = [...ELITE.map(byName), byName(CHAMPION)];
    const rivals = d.trainers.filter(t => /^(May|Brendan|Wally)\b/.test(t.name)).slice(0, 24);
    const villains = d.trainers.filter(t => /Aqua Leader|Magma Leader/.test(d.classes[t.cls]));
    return [
      ['Gym Leaders', gyms],
      ['Elite Four and Champion', league],
      ['Team leaders', villains],
      ['Rivals', rivals],
    ].map(([label, list]) => [label, list.filter(Boolean)]);
  }
  function renderGauntlet() {
    const d = G.data();
    const list = fights();
    const source = `<label>Your side<select name="source">${app().hasSave() ? `<option value="save"${state.source === 'save' ? ' selected' : ''}>My save's party</option>` : ''}<option value="team"${state.source === 'team' ? ' selected' : ''}>My team (Team builder)</option></select></label>`;
    const diffs = `<label>Difficulty<select name="diff">${['ace', 'elite', 'hell'].map(k => `<option value="${k}"${k === state.diff ? ' selected' : ''}>${{ ace: 'Ace', elite: 'Elite', hell: 'Hell' }[k]}</option>`).join('')}</select></label>`;
    const controls = `<form class="filter-bar" id="prep-form">
      <label class="grow">Fights<select name="preset"><option value="gyms"${state.preset === 'gyms' ? ' selected' : ''}>The rest of the gyms, then the League</option><option value="league"${state.preset === 'league' ? ' selected' : ''}>Elite Four and Champion</option><option value="custom"${state.preset === 'custom' ? ' selected' : ''}>Choose the fights</option></select></label>
      ${diffs}${source}
      <label class="check"><input type="checkbox" name="atCap"${state.atCap ? ' checked' : ''}> Your Pokémon at each fight's level cap</label>
    </form>${
      state.preset === 'custom'
        ? `<fieldset class="panel wide pick-fights"><legend>Fights, in the order you'll face them</legend>${pickable()
            .map(
              ([label, ts]) =>
                `<div class="pick-group"><h3>${esc(label)}</h3>${ts.map(t => `<label class="check"><input type="checkbox" data-pick="${t.id}"${state.picked.includes(t.id) ? ' checked' : ''}> ${esc(H.displayTrainer(t))}</label>`).join('')}</div>`,
            )
            .join('')}</fieldset>`
        : ''
    }`;
    const intro =
      'Plan one team for a run of fights: who carries, who struggles, and which Pokémon keep beating you.';
    const us0 = mine();
    if (!us0.length)
      return page(
        'Boss prep',
        intro,
        `${modeSwitch()}${controls}${empty(state.source === 'save' ? 'Your party is empty.' : 'Build a team in the Team builder, or open your save in the Save editor.')}`,
      );
    if (!list.length)
      return page(
        'Boss prep',
        intro,
        `${modeSwitch()}${controls}${empty('Pick at least one fight.')}`,
      );
    const name = s => esc(s.nickname || speciesOf(s.species).name);
    const results = list.map(tr => {
      const level = assumedLevel(tr);
      const diffKey = tr.teams[state.diff] ? state.diff : Object.keys(tr.teams)[0];
      const us = state.atCap ? us0.map(u => ({ ...u, level: Math.max(u.level, level) })) : us0;
      const key = JSON.stringify([
        tr.id,
        diffKey,
        level,
        us.map(u => [u.species, u.level, u.moves, u.ability, u.item, u.evs, u.nature]),
      ]);
      let m = gridCache.get(key);
      if (!m) {
        const saved = state.diff;
        state.diff = diffKey;
        m = matchups(tr, { level, us });
        state.diff = saved;
        gridCache.set(key, m);
        if (gridCache.size > 60) gridCache.delete(gridCache.keys().next().value);
      }
      const wins = m.us.map((_, i) => m.grid[i].filter(c => c.winsRace).length);
      const threats = m.them.filter((_, j) => m.grid.every(row => !row[j].winsRace));
      const lead = m.us.map((u, i) => [u, m.grid[i][0].score]).sort((a, b) => b[1] - a[1])[0][0];
      return { tr, level, m, wins, threats, lead };
    });
    const totals = us0.map((_, i) => results.reduce((sum, r) => sum + r.wins[i], 0));
    const faced = results.reduce((sum, r) => sum + r.m.them.length, 0);
    const order = us0.map((u, i) => [u, totals[i]]).sort((a, b) => b[1] - a[1]);
    const threatCount = new Map();
    results.forEach(r =>
      r.threats.forEach(t => threatCount.set(t.species, (threatCount.get(t.species) || 0) + 1)),
    );
    const typeCount = new Map();
    results.forEach(r =>
      r.threats.forEach(t =>
        speciesOf(t.species).types.forEach(ty => typeCount.set(ty, (typeCount.get(ty) || 0) + 1)),
      ),
    );
    const topTypes = [...typeCount].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const totalThreats = results.reduce((sum, r) => sum + r.threats.length, 0);
    const cellClass = (n, of) => (n === 0 ? 'lose' : n >= Math.ceil(of / 2) ? 'win' : '');
    return page(
      'Boss prep',
      intro,
      `${H.versionNote()}${modeSwitch()}${controls}
      <section class="panel wide"><div class="panel-heading"><h2>${list.length} fight${list.length === 1 ? '' : 's'}, ${faced} Pokémon</h2><span>${state.atCap ? 'Your Pokémon at each level cap' : 'Your Pokémon at their current levels'}</span></div>
        <div class="prep-summary">
          <div><h3>Carries the run</h3><p><b>${name(order[0][0])}</b> wins ${order[0][1]} of ${faced} matchups.${order[1] ? ` Then ${name(order[1][0])} (${order[1][1]}).` : ''}</p></div>
          ${order.length > 1 ? `<div><h3>Weakest link</h3><p><b>${name(order[order.length - 1][0])}</b> wins ${order[order.length - 1][1]} of ${faced}. ${order[order.length - 1][1] < faced / 6 ? 'Worth replacing for this stretch.' : 'Still pulls its weight.'}</p></div>` : ''}
          <div><h3>Nobody on your side beats</h3><p>${totalThreats ? `${totalThreats} of their Pokémon${topTypes.length ? `, mostly ${topTypes.map(([ty]) => esc(H.cat().types[ty])).join(', ')} types` : ''}.` : 'Every Pokémon you face has an answer on your side.'}</p></div>
        </div></section>
      <div class="table-wrap prep-wrap"><table class="prep-table gauntlet-table"><thead><tr><th>You \\ Fight</th>${results.map(r => `<th><a href="#/prep?t=${r.tr.id}&amp;d=${state.diff}" data-open-fight="${r.tr.id}">${esc(H.displayTrainer(r.tr))}</a><small>Lv ${r.level} cap · ${r.m.them.length} Pokémon</small></th>`).join('')}<th>Total</th></tr></thead><tbody>${us0
        .map(
          (u, i) =>
            `<tr><th scope="row">${icon(speciesOf(u.species))}<span>${name(u)}<small>Lv ${u.level}</small></span></th>${results.map(r => `<td class="prep-cell ${cellClass(r.wins[i], r.m.them.length)}"><b>${r.wins[i]}</b> of ${r.m.them.length}</td>`).join('')}<td><b>${totals[i]}</b></td></tr>`,
        )
        .join('')}</tbody></table></div>
      <p class="field-help">Each cell counts their Pokémon this one beats one-on-one: knocks it out first, using the damage calculator with no weather or boosts. Open a fight for the full matchups and moves worth teaching.</p>
      <section class="panel wide"><div class="panel-heading"><h2>Fight by fight</h2></div><ul class="answer-list gauntlet-list">${results
        .map(
          r =>
            `<li><span class="t-team">${r.m.them.map(t => icon(speciesOf(t.species))).join('')}</span><span><b>${esc(H.displayTrainer(r.tr))}</b> <small>Lead with ${name(r.lead)}${r.threats.length ? `. No answer to ${r.threats.map(t => esc(speciesOf(t.species).name)).join(', ')}` : '. Every Pokémon has an answer'}</small></span><a class="button-like" href="#/prep?t=${r.tr.id}&amp;d=${state.diff}" data-open-fight="${r.tr.id}" data-icon="strategy">Open</a></li>`,
        )
        .join('')}</ul></section>
      ${
        threatCount.size
          ? `<section class="panel wide"><div class="panel-heading"><h2>Problem Pokémon</h2><span>Beat everyone on your side</span></div><div class="mon-chips">${[
              ...threatCount,
            ]
              .sort((a, b) => b[1] - a[1])
              .map(
                ([sid, n]) =>
                  `<a href="#/pokedex/${sid}">${icon(speciesOf(sid))}<span>${esc(speciesOf(sid).name)}<small>${n} fight${n === 1 ? '' : 's'}</small></span></a>`,
              )
              .join('')}</div></section>`
          : ''
      }`,
    );
  }
  function render(r) {
    const d = G.data();
    if (!d) return page('Boss prep', '', H.notReady() || empty('No trainer data.'));
    if (r.params.get('t') && +r.params.get('t') !== state._fromUrl) {
      state.mode = 'one';
      state._fromUrl = +r.params.get('t');
      state.trainer = +r.params.get('t');
      state.level = null;
      if (r.params.get('d')) state.diff = r.params.get('d');
    }
    defaults();
    if (state.mode === 'gauntlet') return renderGauntlet();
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
        `${modeSwitch()}${controls}${empty(state.source === 'save' ? 'Your party is empty.' : 'Build a team in the Team builder, or open your save in the Save editor.')}`,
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
      `${H.versionNote()}${modeSwitch()}${controls}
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
      if (el.name === 'preset') state.preset = el.value;
      if (el.name === 'atCap') state.atCap = el.checked;
      G.render();
    });
    document.querySelectorAll('[data-mode]').forEach(b =>
      b.addEventListener('click', () => {
        state.mode = b.dataset.mode;
        G.render();
      }),
    );
    document.querySelectorAll('[data-pick]').forEach(b =>
      b.addEventListener('change', () => {
        const id = +b.dataset.pick;
        state.picked = b.checked ? [...state.picked, id] : state.picked.filter(x => x !== id);
        G.render();
      }),
    );
    document.querySelectorAll('[data-open-fight]').forEach(a =>
      a.addEventListener('click', () => {
        state.mode = 'one';
        state.trainer = +a.dataset.openFight;
        state.level = null;
      }),
    );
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
