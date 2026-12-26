'use strict';
// Static pages for search engines. The editor itself is one page with #/ routes, which Google
// treats as a single URL, so people searching for "Elite Redux abilities" or "Elite Redux damage
// calculator" would never find the right part of it. These pages are plain HTML generated from the
// same game data at build time: real text a crawler can read, each with its own URL, title,
// description and share image, and a link into the matching part of the editor.
const fs = require('fs');
const path = require('path');

const SITE = 'https://rchalasani93.github.io/EliteReduxSavEditor/';
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

const SPLITS = [
  'Physical',
  'Special',
  'Status',
  'Best of both',
  'Special (hits Def)',
  'Highest damage',
];
const DIFF = { ace: 'Ace', elite: 'Elite', hell: 'Hell' };

const CSS = `
@font-face{font-family:'Fraunces';font-weight:600;font-display:swap;src:url(../fonts/fraunces-600.woff2) format('woff2')}
:root{color-scheme:light dark;--bg:#f3eee3;--panel:#fbf8f1;--line:#d8cdb9;--ink:#1f2623;--muted:#5d625b;--faint:#8b8a80;--accent:#b3302a;--accent-text:#9e2a24;--accent-ink:#fff8f1;--head:'Fraunces',Georgia,serif}
@media (prefers-color-scheme:dark){:root{--bg:#0e1517;--panel:#131d20;--line:#273739;--ink:#e3eae5;--muted:#95a49e;--faint:#6b7a75;--accent:#3fb8a8;--accent-text:#6fd3c4;--accent-ink:#04201c}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
a{color:var(--accent-text)}header,main,footer{max-width:1080px;margin:0 auto;padding:0 20px}
header{display:flex;flex-wrap:wrap;align-items:center;gap:10px 22px;padding-top:18px;padding-bottom:14px;border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:10px;color:var(--ink);text-decoration:none;font:600 19px var(--head)}
.mark{width:32px;height:32px;display:grid;place-items:center;background:var(--accent);color:var(--accent-ink);font:600 19px var(--head)}
header nav{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:14px}header nav a{color:var(--muted);text-decoration:none}header nav a[aria-current]{color:var(--ink);font-weight:600;text-decoration:underline;text-underline-offset:5px}
h1{font:600 clamp(32px,5vw,48px)/1.1 var(--head);margin:34px 0 14px}h2{font:600 26px/1.2 var(--head);margin:36px 0 10px}h3{font:600 19px/1.3 var(--head);margin:24px 0 6px}
.lede{font-size:17px;color:var(--muted);max-width:720px;margin:0 0 20px}
.open{display:inline-block;padding:11px 18px;background:var(--accent);color:var(--accent-ink);font-weight:600;text-decoration:none;border-radius:4px}
.open:hover{filter:brightness(1.08)}
.wrap{overflow-x:auto;border:1px solid var(--line);background:var(--panel);margin-top:14px}
table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:left;padding:7px 10px;border-bottom:1px solid var(--line);vertical-align:top}th{position:sticky;top:0;background:var(--panel);font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}td small{display:block;color:var(--muted)}
ul.team{list-style:none;padding:0;margin:4px 0 12px;display:grid;gap:4px}ul.team li{padding:6px 10px;background:var(--panel);border:1px solid var(--line)}
dl.steps dt{font-weight:600;margin-top:12px}dl.steps dd{margin:2px 0 0;color:var(--muted)}
footer{margin-top:48px;padding-top:18px;padding-bottom:40px;border-top:1px solid var(--line);font-size:13px;color:var(--muted)}footer nav{display:flex;flex-wrap:wrap;gap:6px 16px;margin-bottom:10px}
`;

function build({ dist, catalog, guide, dev, withCsp, version }) {
  const typeName = i => catalog.types[i] || '';
  const ability = i => catalog.abilities[i]?.name || '';
  const move = i => catalog.moves[i]?.name || '';
  const item = i => catalog.items[i]?.name || '';
  const species = Object.values(catalog.species).filter(s => s.key && s.name && s.name !== '-');
  const speciesById = new Map(species.map(s => [s.id, s]));
  const types = s => [...new Set(s.types)].map(typeName).filter(Boolean).join(' / ');
  const today = new Date().toISOString().slice(0, 10);

  const PAGES = [
    { slug: 'pokedex', nav: 'Pokédex', app: '#/pokedex' },
    { slug: 'abilities', nav: 'Abilities', app: '#/abilities' },
    { slug: 'moves', nav: 'Moves', app: '#/moves' },
    { slug: 'boss-teams', nav: 'Boss teams', app: '#/trainers' },
    { slug: 'damage-calculator', nav: 'Damage calc', app: '#/calc' },
    { slug: 'team-builder', nav: 'Team builder', app: '#/team' },
    { slug: 'nuzlocke-tracker', nav: 'Nuzlocke tracker', app: '#/run' },
  ];

  function shell(p, { title, description, h1, lede, cta, body, schema }) {
    const url = `${SITE}${p.slug}/`;
    const ld = [
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Redux Save Studio', item: SITE },
          { '@type': 'ListItem', position: 2, name: p.nav, item: url },
        ],
      },
      ...(schema ? [schema(url)] : []),
    ];
    const nav = PAGES.map(
      q =>
        `<a href="../${q.slug}/"${q.slug === p.slug ? ' aria-current="page"' : ''}>${esc(q.nav)}</a>`,
    ).join('');
    return withCsp(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    ${dev ? '<meta name="robots" content="noindex" />' : ''}
    <link rel="canonical" href="${url}" />
    <link rel="icon" href="../icon-192.png" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Redux Save Studio" />
    <meta property="og:url" content="${url}" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:image" content="${SITE}og-image.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="preload" href="../fonts/fraunces-600.woff2" as="font" type="font/woff2" crossorigin />
    <script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
    <style>${CSS}</style>
  </head>
  <body>
    <header>
      <a class="brand" href="../"><span class="mark" aria-hidden="true">R</span>Redux Save Studio</a>
      <nav aria-label="Pages">${nav}</nav>
    </header>
    <main>
      <h1>${esc(h1)}</h1>
      <p class="lede">${lede}</p>
      <p><a class="open" href="../${p.app}">${esc(cta)}</a></p>
      ${body}
    </main>
    <footer>
      <nav aria-label="More pages"><a href="../">Save editor</a>${nav}</nav>
      <p>Game data from Elite Redux ${esc(version)}. Redux Save Studio is a free fan project and is not affiliated with the Elite Redux team. Your save never leaves your device.</p>
    </footer>
  </body>
</html>
`);
  }

  const out = {};

  // Pokédex ---------------------------------------------------------------------------------
  out.pokedex = p =>
    shell(p, {
      title: 'Elite Redux Pokédex: Abilities, Innates and Stats',
      description: `All ${species.length.toLocaleString('en-US')} Pokémon and forms in Elite Redux ${version}, with types, their three abilities, three innates and base stats. Open any one for moves and locations.`,
      h1: 'Elite Redux Pokédex',
      lede: `Every Pokémon and form in Elite Redux ${esc(version)}: types, the three abilities you can roll, the three innates every one of them has, and base stat totals. Open the full Pokédex in the editor for level-up moves, evolutions and where to catch each one.`,
      cta: 'Open the full Pokédex',
      body: `<div class="wrap"><table><thead><tr><th class="n">No.</th><th>Pokémon</th><th>Types</th><th>Abilities</th><th>Innates</th><th class="n">HP/Atk/Def/SpA/SpD/Spe</th><th class="n">Total</th></tr></thead><tbody>${species
        .map(
          s =>
            `<tr><td class="n">${s.dex || ''}</td><td><a href="../#/pokedex/${s.id}">${esc(s.name)}</a></td><td>${esc(types(s))}</td><td>${s.abilities.map(ability).filter(Boolean).map(esc).join(', ')}</td><td>${s.innates.map(ability).filter(Boolean).map(esc).join(', ')}</td><td class="n">${s.base.join('/')}</td><td class="n">${s.base.reduce((a, b) => a + b, 0)}</td></tr>`,
        )
        .join('')}</tbody></table></div>`,
      schema: url => ({
        '@context': 'https://schema.org',
        '@type': 'Dataset',
        name: `Elite Redux ${version} Pokédex`,
        description: 'Types, abilities, innates and base stats for every Pokémon in Elite Redux.',
        url,
        isAccessibleForFree: true,
      }),
    });

  // Abilities -------------------------------------------------------------------------------
  const abilities = Object.values(catalog.abilities).filter(
    a => a.id && a.name && !/^-+$/.test(a.name) && a.desc,
  );
  out.abilities = p =>
    shell(p, {
      title: 'Elite Redux Abilities and Innates List with Effects',
      description: `All ${abilities.length.toLocaleString('en-US')} abilities in Elite Redux ${version} with what each one does. Find which Pokémon have an ability or innate in the editor.`,
      h1: 'Elite Redux abilities',
      lede: `Every ability in Elite Redux ${esc(version)} and its effect. In Elite Redux each Pokémon has one of three abilities plus three innates that are always active. The editor shows which Pokémon have each one, and can search for a PID that rolls the ability you want.`,
      cta: 'Search abilities in the editor',
      body: `<div class="wrap"><table><thead><tr><th>Ability</th><th>Effect</th></tr></thead><tbody>${abilities
        .map(
          a =>
            `<tr><td><a href="../#/abilities/${a.id}">${esc(a.name)}</a></td><td>${esc(a.desc)}</td></tr>`,
        )
        .join('')}</tbody></table></div>`,
    });

  // Moves -----------------------------------------------------------------------------------
  const moves = Object.values(catalog.moves).filter(m => m.id && m.name && m.name !== '-');
  out.moves = p =>
    shell(p, {
      title: 'Elite Redux Moves List: Power, Accuracy and Effects',
      description: `All ${moves.length.toLocaleString('en-US')} moves in Elite Redux ${version} with type, category, power, accuracy, PP and effect. Open any move to see which Pokémon learn it.`,
      h1: 'Elite Redux moves',
      lede: `Every move in Elite Redux ${esc(version)} with its type, category, power, accuracy, PP and what it does. Open the Moves page in the editor to filter them and see who learns each one.`,
      cta: 'Filter moves in the editor',
      body: `<div class="wrap"><table><thead><tr><th>Move</th><th>Type</th><th>Category</th><th class="n">Power</th><th class="n">Acc.</th><th class="n">PP</th></tr></thead><tbody>${moves
        .map(
          m =>
            `<tr><td><a href="../#/moves/${m.id}">${esc(m.name)}</a>${m.description ? `<small>${esc(m.description)}</small>` : ''}</td><td>${esc(typeName(m.types?.[0]))}</td><td>${esc(SPLITS[m.split] || '')}</td><td class="n">${m.power || '–'}</td><td class="n">${m.accuracy || '–'}</td><td class="n">${m.pp || '–'}</td></tr>`,
        )
        .join('')}</tbody></table></div>`,
    });

  // Boss teams ------------------------------------------------------------------------------
  const BOSS = new Set(['Leader', 'Elite Four', 'Champion', 'Aqua Leader', 'Magma Leader']);
  const bosses = guide.trainers.filter(
    t => BOSS.has(guide.classes[t.cls]) && !/\s[2-9]$/.test(t.name) && t.teams,
  );
  const monLine = m => {
    const s = speciesById.get(m[0]);
    if (!s) return '';
    const bits = [
      ability(s.abilities[m[1]]),
      m[2] ? item(m[2]) : '',
      (m[4] || []).map(move).filter(Boolean).join(', '),
    ].filter(Boolean);
    return `<li><b>${esc(s.name)}</b>${bits.length ? ` · ${bits.map(esc).join(' · ')}` : ''}</li>`;
  };
  out['boss-teams'] = p =>
    shell(p, {
      title: 'Elite Redux Gym Leader, Elite Four and Champion Teams',
      description: `Teams for every Elite Redux ${version} gym leader, Elite Four member and champion on Ace, Elite and Hell difficulty, with abilities, items and moves.`,
      h1: 'Elite Redux boss teams',
      lede: `The first battle with every gym leader, Elite Four member, champion and team leader in Elite Redux ${esc(version)}, on each difficulty: ability, held item and moves for every Pokémon. Boss prep in the editor checks these teams against the Pokémon in your own save.`,
      cta: 'Prepare for a boss with your save',
      body: bosses
        .map(
          t =>
            `<h2>${esc(t.name.replace(/\s1$/, ''))}</h2><p>${esc(guide.classes[t.cls])}${guide.maps[t.map] ? ` · ${esc(guide.maps[t.map])}` : ''}${t.db ? ' · Double battle' : ''} · <a href="../#/trainers/${t.id}">Open in the editor</a></p>${Object.entries(
              t.teams,
            )
              .map(
                ([d, team]) =>
                  `<h3>${esc(DIFF[d] || d)} difficulty</h3><ul class="team">${team.map(monLine).join('')}</ul>`,
              )
              .join('')}`,
        )
        .join(''),
    });

  // Tool pages ------------------------------------------------------------------------------
  const steps = rows =>
    `<dl class="steps">${rows.map(([t, d]) => `<dt>${esc(t)}</dt><dd>${esc(d)}</dd>`).join('')}</dl>`;
  out['damage-calculator'] = p =>
    shell(p, {
      title: 'Elite Redux Damage Calculator with Abilities and Innates',
      description:
        'Free damage calculator for Elite Redux: works out damage with Elite Redux abilities, innates, items and moves. Load a boss Pokémon or your own team in one click.',
      h1: 'Elite Redux damage calculator',
      lede: 'Work out how much damage a move does in Elite Redux, with the game’s own abilities, innates, items, weather and stat changes. It runs in your browser and is free.',
      cta: 'Open the damage calculator',
      body: `<h2>What it does</h2>${steps([
        [
          'Elite Redux rules',
          'Abilities and innates that change damage are applied, not just the vanilla ones.',
        ],
        [
          'Your own team',
          'Bring your party in from your save with the team builder, then pick any of them in the calculator.',
        ],
        [
          'Boss teams',
          'Pick a gym leader or Elite Four Pokémon on Ace, Elite or Hell and calculate against it.',
        ],
        [
          'KO chances',
          'Damage ranges and the chance to KO, with a swap button to see the hits you take.',
        ],
      ])}`,
      schema: url => ({
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: 'Elite Redux damage calculator',
        url,
        applicationCategory: 'GameApplication',
        operatingSystem: 'Any',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      }),
    });
  out['team-builder'] = p =>
    shell(p, {
      title: 'Elite Redux Team Builder with Share Links',
      description:
        'Build an Elite Redux team with abilities, innates, items and moves, check type coverage, share it with a link or image, and send it straight into your save.',
      h1: 'Elite Redux team builder',
      lede: 'Plan a team of six with Elite Redux abilities, innates, items, natures and moves, see its type weaknesses and coverage, then share it or put it into your save.',
      cta: 'Open the team builder',
      body: `<h2>What it does</h2>${steps([
        ['Elite Redux sets', 'Pick from each Pokémon’s three abilities and see its three innates.'],
        [
          'Coverage at a glance',
          'Weaknesses and resistances for the whole team, and which types your moves hit.',
        ],
        [
          'Share it',
          'Copy a link, export to Showdown, make a team card image, or post it to the Community page.',
        ],
        ['Into your save', 'Send the team to your save file and download a checked copy.'],
      ])}`,
    });
  out['nuzlocke-tracker'] = p =>
    shell(p, {
      title: 'Elite Redux Nuzlocke Tracker and Rule Checker',
      description:
        'Track an Elite Redux Nuzlocke from your save: encounters per route, what you can still catch, and a check for broken rules like dupes and level caps.',
      h1: 'Elite Redux Nuzlocke tracker',
      lede: 'Keep track of an Elite Redux Nuzlocke run, filled in from your save file. See your encounters by route, what you can still catch, and whether your team breaks any of your rules.',
      cta: 'Open the run tracker',
      body: `<h2>What it does</h2>${steps([
        [
          'Filled in from your save',
          'Open your save and the tracker reads your Pokémon and the routes you have used.',
        ],
        [
          'Rule check',
          'Flags duplicate encounters, Pokémon over the level cap, and other rules you turn on.',
        ],
        [
          'Catch now',
          'Wild Pokémon you can reach at your point in the story, with the ones you haven’t caught marked.',
        ],
        ['Boss prep', 'See how your team matches up with the next gym leader before the fight.'],
      ])}`,
    });

  // Write pages, the 404 page and the sitemap -------------------------------------------------
  fs.mkdirSync(path.join(dist, 'fonts'), { recursive: true });
  fs.copyFileSync(
    path.join(__dirname, '../src/fonts/fraunces-latin-600-normal.woff2'),
    path.join(dist, 'fonts/fraunces-600.woff2'),
  );
  fs.copyFileSync(path.join(__dirname, '../src/og-image.png'), path.join(dist, 'og-image.png'));
  for (const p of PAGES) {
    fs.mkdirSync(path.join(dist, p.slug), { recursive: true });
    fs.writeFileSync(path.join(dist, p.slug, 'index.html'), out[p.slug](p));
  }
  // GitHub Pages serves 404.html (with a 404 status) for any missing path on the site. It lives
  // at the root, so its links are absolute to this project.
  const base = dev ? '/EliteReduxSavEditor/dev/' : '/EliteReduxSavEditor/';
  fs.writeFileSync(
    path.join(dist, '404.html'),
    withCsp(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>Page not found · Redux Save Studio</title>
    <style>${CSS.replace(/\.\.\/fonts\//g, `${base}fonts/`)}</style>
  </head>
  <body>
    <header><a class="brand" href="${base}"><span class="mark" aria-hidden="true">R</span>Redux Save Studio</a></header>
    <main>
      <h1>Page not found</h1>
      <p class="lede">This page doesn’t exist. It may have moved.</p>
      <p><a class="open" href="${base}">Open the save editor</a></p>
      <p>${PAGES.map(q => `<a href="${base}${q.slug}/">${esc(q.nav)}</a>`).join(' · ')}</p>
    </main>
  </body>
</html>
`),
  );
  if (!dev)
    fs.writeFileSync(
      path.join(dist, 'sitemap.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[SITE, ...PAGES.map(p => `${SITE}${p.slug}/`)]
  .map(u => `  <url><loc>${u}</loc><lastmod>${today}</lastmod></url>`)
  .join('\n')}
</urlset>
`,
    );
  return PAGES.map(p => p.slug);
}

module.exports = { build, SITE };
