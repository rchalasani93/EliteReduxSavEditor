const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/core.js');
const calc = require('../src/calc.js');
const catalog = core.applyCatalogPatch(
  require('../src/catalog.json'),
  require('../src/catalog-patches.json')['2.65.1'],
);
const guide = require('../src/guide.json');
const id = (kind, name) => +Object.keys(catalog[kind]).find(k => catalog[kind][k].name === name);

test('type chart: standard matchups, dual types multiply', () => {
  assert.equal(calc.effectiveness('Fire', ['Grass']), 2);
  assert.equal(calc.effectiveness('Ground', ['Flying']), 0);
  assert.equal(calc.effectiveness('Ice', ['Dragon', 'Ground']), 4);
  assert.equal(calc.effectiveness('Fighting', ['Ghost', 'Normal']), 0);
  assert.equal(calc.effectiveness('Fire', ['Water', 'Rock']), 0.25);
  assert.equal(calc.effectiveness('Dragon', ['Fairy']), 0);
  // Every type name the chart uses is one of the game's types.
  for (const t of calc.TYPES) assert.ok(catalog.types.includes(t), t);
});

test('stats follow the main-series formula', () => {
  // Garchomp (108/130/95/80/85/102), Jolly, 252 Atk / 252 Spe: the familiar 359 Atk and 333 Spe.
  const g = catalog.species[id('species', 'Garchomp')];
  const s = calc.stats(g, { level: 100, nature: 13, evs: [0, 252, 0, 0, 4, 252] });
  assert.equal(s[0], 357);
  assert.equal(s[1], 359);
  assert.equal(s[5], 333);
  assert.equal(
    calc.stats(g, { level: 100, nature: 13, evs: [0, 252, 0, 0, 4, 252], speedDown: true })[5],
    299,
  );
});

test('damage: rolls, immunity, Elite Redux abilities and the unmodelled list', () => {
  const garchomp = id('species', 'Garchomp');
  const atk = {
    species: garchomp,
    level: 100,
    nature: 13,
    evs: [0, 252, 0, 0, 4, 252],
    ability: id('abilities', 'Overwhelm'),
    innates: [],
  };
  const target = id('species', 'Skarmory');
  const def = {
    species: target,
    level: 100,
    nature: 0,
    evs: [0, 0, 0, 0, 0, 0],
    ability: catalog.species[target].abilities[0],
    innates: [],
  };
  const eq = calc.damage(catalog, atk, def, id('moves', 'Earthquake'));
  assert.equal(eq.immune, true, 'Ground cannot hit a Flying type');
  const r = calc.damage(catalog, atk, def, id('moves', 'Dragon Claw'));
  assert.equal(r.rolls.length, 16);
  assert.ok(
    r.rolls.every((v, i) => i === 0 || v >= r.rolls[i - 1]),
    'rolls are sorted',
  );
  assert.ok(
    r.rolls[0] >= Math.floor(r.rolls[15] * 0.84),
    'lowest roll is about 85% of the highest',
  );
  // Huge Power doubles Attack: about twice the damage of the same set without it.
  const huge = calc.damage(
    catalog,
    { ...atk, ability: id('abilities', 'Huge Power') },
    def,
    id('moves', 'Dragon Claw'),
  );
  assert.ok(huge.rolls[15] > r.rolls[15] * 1.8);
  // Speed Force (an innate) adds 20% of Speed to physical attacks.
  const sf = calc.damage(
    catalog,
    { ...atk, innates: [id('abilities', 'Speed Force')] },
    def,
    id('moves', 'Dragon Claw'),
  );
  assert.ok(sf.rolls[15] > r.rolls[15]);
  // Status moves deal nothing; abilities it does not model are listed, not guessed.
  assert.equal(calc.damage(catalog, atk, def, id('moves', 'Swords Dance')).status, true);
  const withUnknown = calc.damage(
    catalog,
    { ...atk, innates: [id('abilities', 'North Wind')] },
    def,
    id('moves', 'Dragon Claw'),
  );
  assert.ok(Array.isArray(withUnknown.unmodelled));
});

test('KO chances', () => {
  assert.equal(calc.koText([50, 50], 100), 'Guaranteed 2HKO');
  assert.equal(calc.koText([100, 100], 100), 'Guaranteed OHKO');
  assert.equal(calc.koText([40, 60], 100), '75.0% chance to 2HKO');
  assert.equal(calc.koText([10], 100), 'Takes 9 or more hits');
  assert.equal(calc.koText([30], 100), 'Guaranteed 4HKO');
  assert.deepEqual(calc.koChances([60], 100, 2), [0, 1]);
});

test('guide data: matches the 2.65.1 game data', () => {
  assert.equal(guide.version, '2.65.1');
  assert.equal(guide.checks.moves.differ, 0);
  assert.equal(guide.checks.items.differ, 0);
  assert.ok(guide.checks.species.differ / guide.checks.species.compared < 0.02);
  // Level-up moves are a subset of what the ROM says the species learns.
  for (const [sid, g] of Object.entries(guide.species)) {
    const s = catalog.species[sid];
    assert.ok(s, `species ${sid}`);
    for (const [m] of g.lv || []) assert.ok(s.learnset.includes(m), `${s.name} learns ${m}`);
  }
  const eevee = guide.species[id('species', 'Eevee')];
  assert.equal(eevee.evo.length, 8);
  // Trainers: every Pokémon, item and move is in the game data; Roxanne has all three teams.
  for (const t of guide.trainers)
    for (const team of Object.values(t.teams))
      for (const p of team) {
        assert.ok(catalog.species[p[0]], `${t.name}: species ${p[0]}`);
        assert.ok(!p[2] || catalog.items[p[2]], `${t.name}: item ${p[2]}`);
        for (const m of p[4]) assert.ok(catalog.moves[m], `${t.name}: move ${m}`);
      }
  const roxanne = guide.trainers.find(t => t.name === 'Roxanne 1');
  assert.deepEqual(Object.keys(roxanne.teams).sort(), ['ace', 'elite', 'hell']);
  // Map sections from the ROM: 0 is Littleroot Town, 16 Route 101.
  assert.equal(guide.sections[0], 'Littleroot Town');
  assert.equal(guide.sections[16], 'Route 101');
  assert.equal(guide.sections[66], 'Team Hideout');
});
