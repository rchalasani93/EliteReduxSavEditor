// Damage calculation for the Elite Redux guide: type chart, stats, the main-series damage
// formula, and the effects of the most common Elite Redux abilities and items as the game's own
// descriptions state them. Abilities it does not model are reported, never guessed.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ERCalc = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Gen 6+ type chart (Elite Redux uses the standard chart). Rows attack, columns defend.
  const TYPES = [
    'Normal',
    'Fighting',
    'Flying',
    'Poison',
    'Ground',
    'Rock',
    'Bug',
    'Ghost',
    'Steel',
    'Fire',
    'Water',
    'Grass',
    'Electric',
    'Psychic',
    'Ice',
    'Dragon',
    'Dark',
    'Fairy',
  ];
  const CHART = {
    Normal: { Rock: 0.5, Ghost: 0, Steel: 0.5 },
    Fighting: {
      Normal: 2,
      Flying: 0.5,
      Poison: 0.5,
      Rock: 2,
      Bug: 0.5,
      Ghost: 0,
      Steel: 2,
      Psychic: 0.5,
      Ice: 2,
      Dark: 2,
      Fairy: 0.5,
    },
    Flying: { Fighting: 2, Rock: 0.5, Bug: 2, Steel: 0.5, Grass: 2, Electric: 0.5 },
    Poison: { Poison: 0.5, Ground: 0.5, Rock: 0.5, Ghost: 0.5, Steel: 0, Grass: 2, Fairy: 2 },
    Ground: { Flying: 0, Poison: 2, Rock: 2, Bug: 0.5, Steel: 2, Fire: 2, Grass: 0.5, Electric: 2 },
    Rock: { Fighting: 0.5, Flying: 2, Ground: 0.5, Bug: 2, Steel: 0.5, Fire: 2, Ice: 2 },
    Bug: {
      Fighting: 0.5,
      Flying: 0.5,
      Poison: 0.5,
      Ghost: 0.5,
      Steel: 0.5,
      Fire: 0.5,
      Grass: 2,
      Psychic: 2,
      Dark: 2,
      Fairy: 0.5,
    },
    Ghost: { Normal: 0, Ghost: 2, Psychic: 2, Dark: 0.5 },
    Steel: { Rock: 2, Steel: 0.5, Fire: 0.5, Water: 0.5, Electric: 0.5, Ice: 2, Fairy: 2 },
    Fire: { Rock: 0.5, Bug: 2, Steel: 2, Fire: 0.5, Water: 0.5, Grass: 2, Ice: 2, Dragon: 0.5 },
    Water: { Ground: 2, Rock: 2, Fire: 2, Water: 0.5, Grass: 0.5, Dragon: 0.5 },
    Grass: {
      Flying: 0.5,
      Poison: 0.5,
      Ground: 2,
      Rock: 2,
      Bug: 0.5,
      Steel: 0.5,
      Fire: 0.5,
      Water: 2,
      Grass: 0.5,
      Dragon: 0.5,
    },
    Electric: { Flying: 2, Ground: 0, Water: 2, Grass: 0.5, Electric: 0.5, Dragon: 0.5 },
    Psychic: { Fighting: 2, Poison: 2, Steel: 0.5, Psychic: 0.5, Dark: 0 },
    Ice: { Flying: 2, Ground: 2, Steel: 0.5, Fire: 0.5, Water: 0.5, Grass: 2, Ice: 0.5, Dragon: 2 },
    Dragon: { Steel: 0.5, Dragon: 2, Fairy: 0 },
    Dark: { Fighting: 0.5, Ghost: 2, Psychic: 2, Dark: 0.5, Fairy: 0.5 },
    Fairy: { Fighting: 2, Poison: 0.5, Steel: 0.5, Fire: 0.5, Dragon: 2, Dark: 2 },
  };
  // Multiplier of an attack of type name `atk` against a Pokémon of type names `defs`.
  function effectiveness(atk, defs) {
    let m = 1;
    for (const d of new Set(defs)) if (CHART[atk] && d in CHART[atk]) m *= CHART[atk][d];
    return m;
  }

  const STAT_NAMES = ['HP', 'Attack', 'Defense', 'Sp. Atk', 'Sp. Def', 'Speed'];
  // Nature n raises stat up and lowers stat down (1 Atk, 2 Def, 3 Spe, 4 SpA, 5 SpD in the
  // game's nature order; here as indexes into HP/Atk/Def/SpA/SpD/Spe).
  const NATURE_ORDER = [1, 2, 5, 3, 4];
  function natureMultiplier(nature, stat) {
    const up = NATURE_ORDER[Math.floor(nature / 5)],
      down = NATURE_ORDER[nature % 5];
    if (up === down) return 1;
    return stat === up ? 1.1 : stat === down ? 0.9 : 1;
  }
  function stat(base, stat, { level = 100, iv = 31, ev = 0, nature = 0 } = {}) {
    const core = Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100);
    if (stat === 0) return base === 1 ? 1 : core + level + 10;
    return Math.floor((core + 5) * natureMultiplier(nature, stat));
  }
  // All six stats of a set. IVs default to 31 (Elite Redux has one IV option: Speed 0).
  function stats(species, set) {
    return species.base.map((b, i) =>
      stat(b, i, {
        level: set.level ?? 100,
        iv: set.ivs?.[i] ?? (i === 5 && set.speedDown ? 0 : 31),
        ev: set.evs?.[i] ?? 0,
        nature: set.nature ?? 0,
      }),
    );
  }
  const stageMultiplier = s => (s >= 0 ? (2 + s) / 2 : 2 / (2 - s));

  // ---- Abilities and items -------------------------------------------------------------------
  // Effects of common Elite Redux abilities, from the game's own descriptions. Each hook gets the
  // calculation context and returns a multiplier (1 = no change).
  const contact = c => c.move.flags.includes('Makes Contact');
  const flag = name => c => c.move.flags.includes(name);
  const typeIs = t => c => c.moveType === t;
  const physical = c => c.category === 'Physical';
  const special = c => c.category === 'Special';
  const lowHp = c => c.attacker.hpPct <= 100 / 3;
  const pinch = t => ({ power: c => (c.moveType === t ? (lowHp(c) ? 1.5 : 1.2) : 1) });
  const ATE = t => ({
    changeType: c => (c.move.typeName === 'Normal' ? t : null),
    power: c => (c.move.typeName === 'Normal' ? 1.2 : 1),
  });
  const ABILITIES = {
    // Attack side
    'Huge Power': { attack: c => (physical(c) ? 2 : 1) },
    'Pure Power': { attack: c => (physical(c) ? 2 : 1) },
    Hustle: { attack: c => (physical(c) ? 1.5 : 1) },
    Guts: {
      attack: c => (physical(c) && c.attacker.status !== 'healthy' ? 1.5 : 1),
      ignoreBurn: true,
    },
    'Solar Power': { attack: c => (special(c) && c.field.weather === 'sun' ? 1.5 : 1) },
    Technician: { power: c => (c.basePower <= 60 ? 1.5 : 1) },
    Adaptability: { stab: 2 },
    'Tough Claws': { power: c => (contact(c) ? 1.3 : 1) },
    'Strong Jaw': { power: c => (/\b(Bite|Fang|Crunch|Jaw)\b/i.test(c.move.name) ? 1.5 : 1) },
    'Iron Fist': {
      power: c =>
        /Punch|Hammer Arm|Meteor Mash|Sky Uppercut|Drain Punch/i.test(c.move.name) ? 1.2 : 1,
    },
    Sharpness: {
      power: c =>
        /Slash|Cut|Blade|Sword|Leaf Blade|Night Slash|Psycho Cut|X-Scissor|Aqua Cutter|Razor|Sacred Sword|Kowtow|Ceaseless Edge|Stone Axe|Bitter Blade/i.test(
          c.move.name,
        )
          ? 1.3
          : 1,
    },
    'Mega Launcher': {
      power: c =>
        /Pulse|Aura Sphere|Dark Pulse|Dragon Pulse|Water Pulse|Origin Pulse|Terrain Pulse/i.test(
          c.move.name,
        )
          ? 1.5
          : 1,
    },
    'Sheer Force': { power: c => (c.move.chance > 0 ? 1.3 : 1) },
    Reckless: { power: c => (c.move.flags.includes('Causes Recoil') ? 1.2 : 1) },
    'Punk Rock': {
      power: c => (c.move.flags.includes('Sound Based') ? 1.3 : 1),
      defense: c => (c.move.flags.includes('Sound Based') ? 0.5 : 1),
    },
    Steelworker: { power: typeIsBoost('Steel', 1.5) },
    Transistor: { power: typeIsBoost('Electric', 1.3) },
    "Dragon's Maw": { power: typeIsBoost('Dragon', 1.5) },
    'Water Bubble': {
      power: typeIsBoost('Water', 2),
      defense: c => (c.moveType === 'Fire' ? 0.5 : 1),
    },
    'Sand Force': {
      power: c =>
        c.field.weather === 'sand' && ['Rock', 'Ground', 'Steel'].includes(c.moveType) ? 1.3 : 1,
    },
    Blaze: pinch('Fire'),
    Torrent: pinch('Water'),
    Overgrow: pinch('Grass'),
    Swarm: pinch('Bug'),
    Pixilate: ATE('Fairy'),
    Aerilate: ATE('Flying'),
    Refrigerate: ATE('Ice'),
    Galvanize: ATE('Electric'),
    Levitate: { power: typeIsBoost('Flying', 1.25), immune: c => c.moveType === 'Ground' },
    Flock: pinch('Flying'),
    'Psychic Mind': pinch('Psychic'),
    'Short Circuit': pinch('Electric'),
    Earthbound: pinch('Ground'),
    Vengeance: pinch('Ghost'),
    Hydrate: ATE('Water'),
    'Fighting Spirit': ATE('Fighting'),
    Electrocytes: { power: typeIsBoost('Electric', 1.25) },
    Nocturnal: {
      power: typeIsBoost('Dark', 1.25),
      defense: c => (c.moveType === 'Dark' || c.moveType === 'Fairy' ? 0.75 : 1),
    },
    Fossilized: {
      power: typeIsBoost('Rock', 1.2),
      defense: c => (c.moveType === 'Rock' ? 0.5 : 1),
    },
    'Long Reach': { power: c => (physical(c) ? 1.2 : 1) },
    Striker: { power: c => (c.move.flags.includes('Kick Based') ? 1.3 : 1) },
    'Big Pecks': { power: c => (contact(c) ? 1.3 : 1) },
    'Mighty Horn': {
      power: c =>
        c.move.flags.includes('Horn Based') || c.move.flags.includes('Drill Based') ? 1.3 : 1,
    },
    'Field Explorer': { power: c => (c.move.flags.includes('Field Based') ? 1.5 : 1) },
    Amplifier: { power: c => (c.move.flags.includes('Sound Based') ? 1.3 : 1) },
    'Mystic Power': { stabAll: true },
    'Tinted Lens': { final: c => (c.effectiveness < 1 ? 2 : 1) },
    Sniper: { critMultiplier: 2.25 },
    'Speed Force': { attackAdd: c => (physical(c) ? 0.2 * c.attacker.stats[5] : 0) },
    'Power Core': { attackAdd: c => 0.2 * c.attacker.stats[physical(c) ? 2 : 4] },
    Juggernaut: { attackAdd: c => (contact(c) ? 0.2 * c.attacker.stats[2] : 0) },
    Whiteout: { attack: c => (c.field.weather === 'hail' ? 1.5 : 1) },
    Equinox: { higherAttack: true },
    'Keen Eye': { ignoreDefenseBoosts: true },
    Scrappy: { hitsGhost: true },
    'Hyper Aggressive': { multiHit: ['second hit at 25%', 1.25] },
    'Dual Wield': {
      multiHit: ['two hits at 70%', 1.4],
      multiHitIf: c =>
        /Pulse|Aura Sphere|Slash|Cut|Blade|Sword|Psycho Cut|X-Scissor|Razor/i.test(c.move.name),
    },
    // Defence side
    'Thick Fat': { defense: c => (c.moveType === 'Fire' || c.moveType === 'Ice' ? 0.5 : 1) },
    Heatproof: { defense: c => (c.moveType === 'Fire' ? 0.5 : 1) },
    Filter: { defense: c => (c.effectiveness > 1 ? 0.75 : 1) },
    'Solid Rock': { defense: c => (c.effectiveness > 1 ? 0.75 : 1) },
    'Prism Armor': { defense: c => (c.effectiveness > 1 ? 0.75 : 1) },
    Multiscale: { defense: c => (c.defender.hpPct >= 100 ? 0.5 : 1) },
    'Shadow Shield': { defense: c => (c.defender.hpPct >= 100 ? 0.5 : 1) },
    'Fur Coat': { defense: c => (physical(c) ? 0.5 : 1) },
    Overcoat: { defense: c => (special(c) ? 0.8 : 1) },
    'Shell Armor': { defense: () => 0.8, noCrit: true },
    'Battle Armor': { defense: () => 0.8, noCrit: true },
    'Primal Armor': { defense: c => (c.effectiveness > 1 ? 0.5 : 1) },
    Permafrost: { defense: c => (c.effectiveness > 1 ? 0.65 : 1) },
    'Lead Coat': { defense: c => (physical(c) ? 0.6 : 1) },
    Mountaineer: { immune: typeIs('Rock') },
    'Ice Scales': { defense: c => (special(c) ? 0.5 : 1) },
    Fluffy: { defense: c => (c.moveType === 'Fire' ? 2 : 1) * (contact(c) ? 0.5 : 1) },
    'Flash Fire': { immune: typeIs('Fire') },
    'Water Absorb': { immune: typeIs('Water') },
    'Storm Drain': { immune: typeIs('Water') },
    'Dry Skin': { immune: typeIs('Water'), defense: c => (c.moveType === 'Fire' ? 1.25 : 1) },
    'Volt Absorb': { immune: typeIs('Electric') },
    'Lightning Rod': { immune: typeIs('Electric') },
    'Motor Drive': { immune: typeIs('Electric') },
    'Sap Sipper': { immune: typeIs('Grass') },
    'Earth Eater': { immune: typeIs('Ground') },
    Bulletproof: { immune: flag('Bullet Move') },
    Soundproof: { immune: flag('Sound Based') },
    'Wonder Guard': { immune: c => c.effectiveness <= 1 },
  };
  function typeIsBoost(t, m) {
    return c => (c.moveType === t ? m : 1);
  }
  const TYPE_ITEMS = {
    Charcoal: 'Fire',
    'Mystic Water': 'Water',
    'Miracle Seed': 'Grass',
    Magnet: 'Electric',
    'Never-Melt Ice': 'Ice',
    'Black Belt': 'Fighting',
    'Poison Barb': 'Poison',
    'Soft Sand': 'Ground',
    'Sharp Beak': 'Flying',
    'Twisted Spoon': 'Psychic',
    'Silver Powder': 'Bug',
    'Hard Stone': 'Rock',
    'Spell Tag': 'Ghost',
    'Dragon Fang': 'Dragon',
    'Black Glasses': 'Dark',
    'Metal Coat': 'Steel',
    'Silk Scarf': 'Normal',
    'Fairy Feather': 'Fairy',
  };
  const ITEMS = {
    'Choice Band': { attack: c => (physical(c) ? 1.5 : 1) },
    'Choice Specs': { attack: c => (special(c) ? 1.5 : 1) },
    'Life Orb': { final: () => 1.3 },
    'Expert Belt': { final: c => (c.effectiveness > 1 ? 1.2 : 1) },
    'Muscle Band': { power: c => (physical(c) ? 1.1 : 1) },
    'Wise Glasses': { power: c => (special(c) ? 1.1 : 1) },
    'Assault Vest': { spDefense: 1.5 },
    Eviolite: { eviolite: true },
  };
  // Damage-relevant wording in an ability description, for the "not modelled" note.
  const DAMAGE_WORDS =
    /damage|dmg|power|\d(\.\d+)?x\b|stab|resist|halve|takes -?\d+%|attack stat|defense stat|crit/i;

  const SPECIAL_POWER = {
    'Seismic Toss': 'level',
    'Night Shade': 'level',
    'Super Fang': 'half',
    'Dragon Rage': 40,
    'Sonic Boom': 20,
  };
  function weightPower(w) {
    // Weight in tenths of kg, as the Pokédex stores it.
    const kg = w / 10;
    return kg >= 200 ? 120 : kg >= 100 ? 100 : kg >= 50 ? 80 : kg >= 25 ? 60 : kg >= 10 ? 40 : 20;
  }

  // One side of a calculation, with everything resolved to names and numbers.
  function side(catalog, input, weights) {
    const species = catalog.species[input.species];
    const names = [input.ability, ...(input.innates ?? species.innates)]
      .map(id => catalog.abilities[id]?.name)
      .filter(Boolean);
    const st = stats(species, input);
    return {
      species,
      level: input.level ?? 100,
      types: species.types.map(t => catalog.types[t]),
      stats: st,
      boosts: { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, ...(input.boosts || {}) },
      abilities: names,
      item: catalog.items[input.item]?.name || '',
      status: input.status || 'healthy',
      hpPct: Math.max(1, Math.min(100, input.hpPct ?? 100)),
      canEvolve: !!(input.canEvolve ?? false),
      weight: weights?.[input.species] ?? null,
    };
  }

  function speed(s, field) {
    let v = Math.floor(s.stats[5] * stageMultiplier(s.boosts.spe));
    if (s.item === 'Choice Scarf') v = Math.floor(v * 1.5);
    const w = field.weather;
    if (
      (w === 'rain' && s.abilities.includes('Swift Swim')) ||
      (w === 'sun' && s.abilities.includes('Chlorophyll')) ||
      (w === 'sand' && s.abilities.includes('Sand Rush')) ||
      (w === 'hail' && s.abilities.includes('Slush Rush'))
    )
      v = Math.floor(v * 1.5);
    if (s.status === 'paralysed') v = Math.floor(v / 2);
    return v;
  }

  // Damage rolls (16, from 85% to 100%) of one move, with each step of the working.
  function damage(catalog, attackerInput, defenderInput, moveId, field = {}, weights = null) {
    field = {
      weather: 'none',
      crit: false,
      doubles: false,
      reflect: false,
      lightScreen: false,
      ...field,
    };
    const a = side(catalog, attackerInput, weights),
      d = side(catalog, defenderInput, weights),
      move = catalog.moves[moveId];
    const steps = [],
      unmodelled = new Set();
    if (!move) return { rolls: [], steps: ['Unknown move.'], unmodelled: [] };
    const split = move.split;
    if (split === 2)
      return { rolls: [], steps: ['Status move: no damage.'], status: true, unmodelled: [] };
    const hooks = (s, which) =>
      [...s.abilities.map(n => ABILITIES[n]), ITEMS[s.item]].filter(h => h && h[which]);
    const moveTypeName = catalog.types[move.types[0]];
    const c = { move: { ...move, typeName: moveTypeName }, field, attacker: a, defender: d };
    c.moveType = moveTypeName;
    for (const h of hooks(a, 'changeType')) {
      const t = h.changeType(c);
      if (t) {
        c.moveType = t;
        steps.push(`Type becomes ${t}.`);
      }
    }
    // Category: ER's mixed attacks pick a side.
    const atkPhys = a.stats[1] * stageMultiplier(a.boosts.atk),
      atkSpec = a.stats[3] * stageMultiplier(a.boosts.spa);
    let category = split === 0 || split === 6 ? 'Physical' : 'Special';
    if (split === 3 || split === 5) category = atkPhys >= atkSpec ? 'Physical' : 'Special';
    c.category = category;
    const targetsDef = split === 0 || split === 4 || (split !== 6 && category === 'Physical');
    const has = (s, key) => s.abilities.some(n => ABILITIES[n]?.[key]);
    c.effectiveness = effectiveness(c.moveType, d.types);
    if (
      has(a, 'hitsGhost') &&
      (c.moveType === 'Normal' || c.moveType === 'Fighting') &&
      d.types.includes('Ghost')
    ) {
      c.effectiveness = effectiveness(
        c.moveType,
        d.types.filter(t => t !== 'Ghost'),
      );
      steps.push('Scrappy: Normal and Fighting moves hit Ghost types.');
    }
    // Immunities
    const overwhelm =
      a.abilities.includes('Overwhelm') && c.moveType === 'Dragon' && d.types.includes('Fairy');
    if (overwhelm) {
      c.effectiveness = effectiveness(
        'Dragon',
        d.types.filter(t => t !== 'Fairy'),
      );
      steps.push('Overwhelm: Dragon moves hit Fairy types.');
    }
    for (const h of hooks(d, 'immune'))
      if (h.immune(c))
        return {
          rolls: [],
          steps: [...steps, `${d.species.name} is immune.`],
          immune: true,
          effectiveness: 0,
          category,
          moveType: c.moveType,
          unmodelled: [],
        };
    if (c.effectiveness === 0)
      return {
        rolls: [],
        steps: [...steps, `${c.moveType} has no effect on ${d.types.join('/')}.`],
        immune: true,
        effectiveness: 0,
        category,
        moveType: c.moveType,
        unmodelled: [],
      };

    // Fixed damage
    const fixed = SPECIAL_POWER[move.name];
    if (fixed !== undefined) {
      const n =
        fixed === 'level'
          ? a.level
          : fixed === 'half'
            ? Math.max(1, Math.floor((d.stats[0] * d.hpPct) / 200))
            : fixed;
      return {
        rolls: Array(16).fill(n),
        steps: [`${move.name} deals fixed damage: ${n}.`],
        fixed: true,
        effectiveness: c.effectiveness,
        category,
        moveType: c.moveType,
        unmodelled: [],
      };
    }
    // Base power, including the common variable-power moves.
    let bp = move.power || 0;
    if (['Low Kick', 'Grass Knot'].includes(move.name) && d.weight) bp = weightPower(d.weight);
    if (['Heavy Slam', 'Heat Crash'].includes(move.name) && a.weight && d.weight) {
      const r = a.weight / d.weight;
      bp = r >= 5 ? 120 : r >= 4 ? 100 : r >= 3 ? 80 : r >= 2 ? 60 : 40;
    }
    if (['Eruption', 'Water Spout', 'Dragon Energy'].includes(move.name))
      bp = Math.max(1, Math.floor((150 * a.hpPct) / 100));
    if (move.name === 'Gyro Ball')
      bp = Math.min(150, Math.floor((25 * speed(d, field)) / Math.max(1, speed(a, field))) + 1);
    if (move.name === 'Facade' && a.status !== 'healthy') bp *= 2;
    if (!bp)
      return {
        rolls: [],
        steps: [`${move.name} has variable or no power; not calculated.`],
        effectiveness: c.effectiveness,
        category,
        moveType: c.moveType,
        unmodelled: [],
      };
    c.basePower = bp;
    let power = bp;
    for (const h of hooks(a, 'power')) {
      const m = h.power(c);
      if (m !== 1) power *= m;
    }
    if (TYPE_ITEMS[a.item] === c.moveType) power *= 1.2;
    if (power !== bp) steps.push(`Power ${bp} → ${Math.floor(power)} from abilities and items.`);
    else steps.push(`Power ${bp}.`);
    // Attack and defence stats
    const atkIdx = category === 'Physical' ? 1 : 3,
      atkKey = category === 'Physical' ? 'atk' : 'spa';
    let atkStat = a.stats[atkIdx],
      atkStage = a.boosts[atkKey];
    if (move.name === 'Body Press') {
      atkStat = a.stats[2];
      atkStage = a.boosts.def;
    }
    if (move.name === 'Foul Play') {
      atkStat = d.stats[1];
      atkStage = d.boosts.atk;
    }
    const defIdx = targetsDef ? 2 : 4,
      defKey = targetsDef ? 'def' : 'spd';
    if (has(a, 'higherAttack') && atkIdx !== 2) {
      atkStat = Math.max(a.stats[1], a.stats[3]);
    }
    const critical = (field.crit || move.flags.includes('Always Crits')) && !has(d, 'noCrit');
    if ((field.crit || move.flags.includes('Always Crits')) && !critical)
      steps.push(`${d.species.name} can't be hit critically.`);
    if (critical && atkStage < 0) atkStage = 0;
    let defStage = d.boosts[defKey];
    if ((critical || has(a, 'ignoreDefenseBoosts')) && defStage > 0) defStage = 0;
    let A = Math.floor(atkStat * stageMultiplier(atkStage));
    for (const h of hooks(a, 'attack')) A = Math.floor(A * h.attack(c));
    for (const h of hooks(a, 'attackAdd')) A += Math.floor(h.attackAdd(c));
    let D = Math.floor(d.stats[defIdx] * stageMultiplier(defStage));
    if (!targetsDef && ITEMS[d.item]?.spDefense) D = Math.floor(D * 1.5);
    if (d.item === 'Eviolite' && d.canEvolve) D = Math.floor(D * 1.5);
    if (field.weather === 'sand' && !targetsDef && d.types.includes('Rock'))
      D = Math.floor(D * 1.5);
    steps.push(
      `${a.species.name}'s ${category === 'Physical' ? 'Attack' : 'Sp. Atk'} ${A} against ${targetsDef ? 'Defense' : 'Sp. Def'} ${D}.`,
    );
    const L = a.level;
    const base =
      Math.floor(Math.floor((Math.floor((2 * L) / 5 + 2) * Math.floor(power) * A) / D) / 50) + 2;
    steps.push(`Base damage ${base}.`);
    // Modifiers in game order
    let mods = [];
    if (field.doubles && /Both foes|All other/.test(move.target)) mods.push(['Spread move', 0.75]);
    if (field.weather === 'sun') {
      if (c.moveType === 'Fire') mods.push(['Sun', 1.5]);
      if (c.moveType === 'Water') mods.push(['Sun', 0.5]);
    }
    if (field.weather === 'rain') {
      if (c.moveType === 'Water') mods.push(['Rain', 1.5]);
      if (c.moveType === 'Fire') mods.push(['Rain', 0.5]);
    }
    if (critical) mods.push(['Critical hit', has(a, 'critMultiplier') ? 2.25 : 1.5]);
    const stabTypes = new Set(a.types);
    let stab = 1;
    if (stabTypes.has(c.moveType) || has(a, 'stabAll')) stab = has(a, 'stab') ? 2 : 1.5;
    if (stab !== 1) mods.push(['Same-type bonus', stab]);
    if (c.effectiveness !== 1)
      mods.push([c.effectiveness > 1 ? 'Super effective' : 'Not very effective', c.effectiveness]);
    if (
      category === 'Physical' &&
      a.status === 'burned' &&
      !a.abilities.some(n => ABILITIES[n]?.ignoreBurn) &&
      move.name !== 'Facade'
    )
      mods.push(['Burn', 0.5]);
    if (!critical && ((targetsDef && field.reflect) || (!targetsDef && field.lightScreen)))
      mods.push(['Screen', field.doubles ? 2 / 3 : 0.5]);
    const final = [];
    for (const n of a.abilities) {
      const h = ABILITIES[n];
      if (h?.multiHit && (!h.multiHitIf || h.multiHitIf(c)))
        final.push([`${n} (${h.multiHit[0]})`, h.multiHit[1]]);
    }
    for (const h of hooks(a, 'final')) {
      const m = h.final(c);
      if (m !== 1) final.push([a.item || 'Item', m]);
    }
    for (const n of d.abilities) {
      const h = ABILITIES[n];
      if (h?.defense) {
        const m = h.defense(c);
        if (m !== 1) final.push([n, m]);
      }
    }
    // Abilities with damage wording that this calculator does not model, on both sides.
    for (const s of [a, d])
      for (const n of s.abilities)
        if (!ABILITIES[n]) {
          const desc = Object.values(catalog.abilities).find(x => x.name === n)?.desc || '';
          if (DAMAGE_WORDS.test(desc)) unmodelled.add(n);
        }
    const rolls = [];
    for (let r = 85; r <= 100; r++) {
      let dmg = base;
      for (const [, m] of mods) dmg = Math.floor(dmg * m);
      dmg = Math.floor((dmg * r) / 100);
      for (const [, m] of final) dmg = Math.floor(dmg * m);
      rolls.push(Math.max(1, dmg));
    }
    for (const [label, m] of [...mods, ...final])
      steps.push(`${label} ×${Math.round(m * 100) / 100}.`);
    steps.push('Random factor 85–100%.');
    rolls.sort((x, y) => x - y);
    return {
      rolls,
      steps,
      effectiveness: c.effectiveness,
      category,
      moveType: c.moveType,
      power: Math.floor(power),
      unmodelled: [...unmodelled],
    };
  }

  // Chance that n hits of these rolls KO a target with `hp` HP left (n = 1..4).
  function koChances(rolls, hp, maxHits = 4) {
    if (!rolls.length || rolls[rolls.length - 1] <= 0) return [];
    const out = [];
    let dist = new Map([[0, 1]]);
    for (let n = 1; n <= maxHits; n++) {
      const next = new Map();
      for (const [total, p] of dist)
        for (const r of rolls) {
          const t = Math.min(hp, total + r);
          next.set(t, (next.get(t) || 0) + p / rolls.length);
        }
      dist = next;
      out.push(dist.get(hp) || 0);
    }
    return out;
  }
  function koText(rolls, hp) {
    if (!rolls.length) return '';
    const ch = koChances(rolls, hp);
    for (let i = 0; i < ch.length; i++) {
      const p = ch[i];
      if (p >= 0.9999) return i === 0 ? 'Guaranteed OHKO' : `Guaranteed ${i + 1}HKO`;
      if (p > 0)
        return `${(p * 100).toFixed(p < 0.1 ? 2 : 1)}% chance to ${i === 0 ? 'OHKO' : `${i + 1}HKO`}`;
    }
    const hits = Math.ceil(hp / rolls[0]);
    return `Takes ${hits > 9 ? '9 or more' : hits} hits`;
  }

  return {
    TYPES,
    CHART,
    STAT_NAMES,
    effectiveness,
    stat,
    stats,
    natureMultiplier,
    stageMultiplier,
    speed: (catalog, input, field = {}, weights) => speed(side(catalog, input, weights), field),
    damage,
    koChances,
    koText,
    ABILITIES,
    ITEMS,
  };
});
