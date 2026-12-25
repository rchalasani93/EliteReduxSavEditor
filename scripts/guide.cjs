// Builds src/guide.json, the data behind the Pokédex, Trainers and Run tracker, from an ER Nextdex
// gameData file of the same build (for 2.65.1: gameDataV2.65-final.json).
//
//   node scripts/guide.cjs <gameData.json> [version] [--rom <rom.gba>]
//
// With --rom, the names of the game's map sections (where a Pokémon was met) are read from the
// ROM's region map table, found by the pointer to "Littleroot Town" (map section 0).
//
// The catalog read from the ROM stays the source for names, stats, abilities and learnsets. This
// file adds what the ROM data in the catalog does not carry: level-up levels, egg moves,
// evolution methods, Pokédex entries, height and weight, egg groups, wild encounters and
// trainer teams. Every species, move and item ID is checked against the catalog by name first,
// so a Nextdex file from a different build is refused instead of mislabelling everything.
const fs = require('node:fs');
const path = require('node:path');
const core = require('../src/core.js');

const root = path.resolve(__dirname, '..');
const DIFFICULTIES = [
  ['party', 'ace'],
  ['insane', 'elite'],
  ['hell', 'hell'],
];

function norm(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/é/g, 'e')
    .replace(/[^a-z0-9]+/g, '');
}

function idCheck(kind, theirs, ours, { allow = 0.01 } = {}) {
  let compared = 0,
    differ = 0;
  const examples = [];
  for (const entry of theirs) {
    const mine = ours[entry.id];
    if (!entry.id || !mine) continue;
    compared++;
    if (norm(mine.name) !== norm(entry.name)) {
      differ++;
      if (examples.length < 5) examples.push(`${entry.id}: ${entry.name} / ${mine.name}`);
    }
  }
  if (!compared || differ / compared > allow)
    throw new Error(
      `Nextdex ${kind} IDs do not match the catalog (${differ} of ${compared} differ: ${examples.join('; ')}). Is it the same build?`,
    );
  return { compared, differ };
}

function int(v, min, max) {
  return Number.isInteger(v) && v >= min && v <= max ? v : null;
}

function party(list, catalog) {
  const out = [];
  for (const p of list || []) {
    const spc = int(p.spc, 1, 4095);
    if (!spc || !catalog.species[spc]) continue;
    const moves = (p.moves || []).filter(m => int(m, 1, 4095) && catalog.moves[m]);
    const evs = (p.evs || []).slice(0, 6).map(v => int(v, 0, 255) ?? 0);
    const ivs = (p.ivs || []).slice(0, 6).map(v => int(v, 0, 31) ?? 31);
    // [species, ability slot, item, nature, moves, EVs, IVs (left out when all 31)]
    const entry = [
      spc,
      int(p.abi, 0, 2) ?? 0,
      catalog.items[p.item] ? p.item : 0,
      int(p.nature, 0, 24) ?? 0,
      moves,
      evs.length === 6 ? evs : [0, 0, 0, 0, 0, 0],
    ];
    if (ivs.length === 6 && ivs.some(v => v !== 31)) entry.push(ivs);
    out.push(entry);
  }
  return out;
}

// Map section names from the ROM: the region map table holds 8-byte entries whose first word
// points at the section's name. Section 0 is Littleroot Town, section 16 Route 101.
function mapSections(rom) {
  const findText = text => {
    const bytes = Buffer.from(core.encode(text, text.length + 1)).subarray(0, text.length + 1);
    const hits = [];
    for (let i = rom.indexOf(bytes); i !== -1; i = rom.indexOf(bytes, i + 1)) hits.push(i);
    return hits;
  };
  const pointerTo = offset => {
    const p = Buffer.alloc(4);
    p.writeUInt32LE(0x08000000 + offset);
    const hits = [];
    for (let i = rom.indexOf(p); i !== -1; i = rom.indexOf(p, i + 1)) hits.push(i);
    return hits;
  };
  const readName = ptr => {
    const o = ptr - 0x08000000;
    if (o < 0 || o >= rom.length) return null;
    let e = o;
    while (e < rom.length && rom[e] !== 0xff && e - o < 40) e++;
    return core.decode(rom.subarray(o, e + 1));
  };
  for (const at of findText('Littleroot Town'))
    for (const table of pointerTo(at)) {
      if (readName(rom.readUInt32LE(table + 16 * 8)) !== 'Route 101') continue;
      const names = [];
      for (let i = 0; i < 256 && table + i * 8 + 4 <= rom.length; i++) {
        const name = readName(rom.readUInt32LE(table + i * 8));
        if (name === null) break;
        // Kanto sections are stored in capitals ("PALLET TOWN"); a few carry text codes.
        // "{TEAM} Hideout" is stored with a text code that names Aqua or Magma in the game.
        const clean = name
          .replace(/^[^A-Za-z0-9]+(?= )/, 'Team')
          .replace(/[^\p{L}\p{N} .'é-]/gu, '')
          .trim();
        names.push(
          clean === clean.toUpperCase()
            ? clean.toLowerCase().replace(/(^|[ .-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())
            : clean,
        );
      }
      return names;
    }
  throw new Error('The region map table was not found in this ROM.');
}

function build(data, catalog, version, sections = null) {
  const checks = {
    // A few forms carry different names in Nextdex ("Dragonite Champ" for Dragonite Delivery).
    species: idCheck('species', data.species, catalog.species, { allow: 0.02 }),
    moves: idCheck('move', data.moves, catalog.moves),
    items: idCheck('item', data.items, catalog.items, { allow: 0.05 }),
  };
  const evoKinds = (data.evoKindT || []).map(k => String(k).replace(/^EVO_/, ''));
  const species = {};
  for (const s of data.species) {
    const mine = catalog.species[s.id];
    if (!s.id || !mine) continue;
    const learn = new Set(mine.learnset);
    const lv = (s.levelUpMoves || [])
      .filter(m => learn.has(m.id) && int(m.lv, 0, 100) !== null)
      .map(m => [m.id, m.lv]);
    const egg = (s.eggMoves || []).filter(id => catalog.moves[id]);
    const evo = (s.evolutions || [])
      .filter(e => catalog.species[e.in] && evoKinds[e.kd])
      .map(e => [evoKinds[e.kd], String(e.rs ?? '').slice(0, 40), e.in]);
    const entry = {};
    if (lv.length) entry.lv = lv;
    if (egg.length) entry.egg = egg;
    if (evo.length) entry.evo = evo;
    const dex = s.dex || {};
    if (typeof dex.desc === 'string' && dex.desc.trim()) entry.dex = dex.desc.trim().slice(0, 400);
    if (Array.isArray(dex.hw) && dex.hw.length === 2) {
      entry.h = int(dex.hw[0], 0, 10000);
      entry.w = int(dex.hw[1], 0, 100000);
    }
    const groups = (s.stats?.eggG || [])
      .map(g => (data.eggT || [])[g])
      .filter(Boolean)
      .map(g =>
        g
          .replace(/^EGG_GROUP_/, '')
          .toLowerCase()
          .replace(/_/g, ' ')
          .replace(/\b\w/g, c => c.toUpperCase()),
      );
    if (groups.length) entry.eggG = [...new Set(groups)];
    if (Object.keys(entry).length) species[s.id] = entry;
  }

  const maps = {};
  const mapName = id => {
    const name = (data.mapsT || [])[id];
    if (typeof name !== 'string') return null;
    maps[id] = name;
    return id;
  };
  const slots = list =>
    (list || [])
      .filter(e => Array.isArray(e) && catalog.species[e[2]])
      .map(e => [int(e[0], 1, 100) ?? 1, int(e[1], 1, 100) ?? 1, e[2]]);
  const loc = data.locations || {};
  const encounters = [];
  for (const m of loc.maps || []) {
    if (mapName(m.id) === null) continue;
    const e = { map: m.id };
    for (const kind of ['land', 'water', 'rock', 'fish', 'honey', 'hidden']) {
      const list = slots(m[kind]);
      if (list.length) e[kind] = list;
    }
    if (Object.keys(e).length > 1) encounters.push(e);
  }
  const rates = {};
  for (const [k, v] of Object.entries(loc))
    if (k !== 'maps' && Array.isArray(v) && v.every(n => int(n, 0, 100) !== null)) rates[k] = v;

  const trainers = [];
  for (const t of data.trainers || []) {
    if (!int(t.id, 0, 4095) || typeof t.name !== 'string') continue;
    const teams = {};
    for (const [from, to] of DIFFICULTIES) {
      const p = party(t[from], catalog);
      if (p.length) teams[to] = p;
    }
    if (!Object.keys(teams).length) continue;
    trainers.push({
      id: t.id,
      name: t.name.trim().slice(0, 60),
      cls: int(t.tclass, 0, 255) ?? 0,
      map: mapName(t.map) ?? null,
      db: !!t.db,
      teams,
    });
  }
  return {
    version,
    source: 'ER Nextdex, checked against the game data read from the ROM',
    checks,
    evoKinds,
    classes: (data.tclassT || []).map(String),
    maps,
    rates,
    species,
    encounters,
    trainers,
    sections: sections || [],
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const romAt = args.indexOf('--rom');
  const romFile = romAt >= 0 ? args.splice(romAt, 2)[1] : null;
  const [file, version = '2.65.1'] = args;
  if (!file) {
    console.error('Usage: node scripts/guide.cjs <gameData.json> [version]');
    process.exit(1);
  }
  const base = require('../src/catalog.json');
  const patches = require('../src/catalog-patches.json');
  const catalog = patches[version] ? core.applyCatalogPatch(base, patches[version]) : base;
  const sections = romFile ? mapSections(fs.readFileSync(romFile)) : null;
  const out = build(JSON.parse(fs.readFileSync(file, 'utf8')), catalog, version, sections);
  fs.writeFileSync(path.join(root, 'src/guide.json'), JSON.stringify(out));
  console.log(
    `Wrote src/guide.json for ${version}: ${Object.keys(out.species).length} species, ${out.encounters.length} encounter maps, ${out.trainers.length} trainers, ${out.sections.length} map sections.`,
    JSON.stringify(out.checks),
  );
}

module.exports = { build, mapSections };
