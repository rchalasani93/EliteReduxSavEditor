const fs = require('node:fs'),
  path = require('node:path'),
  { createHash } = require('node:crypto');
const png = require('./png.cjs');
const root = path.resolve(__dirname, '..');
// Sprites are stored as the verified original PNGs (src/icons.json) and re-encoded here as
// indexed PNGs: identical pixels at under a third of the size, so the page loads faster.
function compactIcons(text) {
  const icons = JSON.parse(text);
  for (const [key, value] of Object.entries(icons.images)) {
    const prefix = 'data:image/png;base64,';
    if (!value.startsWith(prefix)) throw new Error(`Sprite ${key} is not PNG data.`);
    icons.images[key] =
      prefix + png.compact(Buffer.from(value.slice(prefix.length), 'base64')).toString('base64');
  }
  return JSON.stringify(icons);
}
// Content Security Policy, set in the page (GitHub Pages can't send headers). Inline scripts are
// allowed by their SHA-256 hash, so a script injected into the page would not run. JSON and
// text/plain script blocks are data and need no hash.
const SUPABASE = 'https://zzbtwrqwqidivqolshhg.supabase.co';
const ANALYTICS = [
  'https://www.googletagmanager.com',
  'https://*.google-analytics.com',
  'https://*.analytics.google.com',
  'https://www.google.com',
];
function withCsp(
  page,
  { connect = [], scriptHosts = [], images = [], wasm = false, strict = false } = {},
) {
  const hashes = [];
  for (const m of page.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
    const attrs = m[1] || '';
    if (
      /\ssrc=/.test(attrs) ||
      /type="(application\/json|application\/ld\+json|text\/plain)"/.test(attrs)
    )
      continue;
    hashes.push(`'sha256-${createHash('sha256').update(m[2]).digest('base64')}'`);
  }
  const policy = strict
    ? [
        `default-src 'none'`,
        `script-src ${hashes.join(' ')}`,
        `style-src 'unsafe-inline'`,
        `base-uri 'none'`,
        `form-action 'none'`,
      ]
    : [
        `default-src 'self'`,
        `script-src 'self' ${hashes.join(' ')}${wasm ? " 'wasm-unsafe-eval'" : ''}${scriptHosts.length ? ' ' + scriptHosts.join(' ') : ''}`,
        `style-src 'self' 'unsafe-inline'`,
        `img-src 'self' data: blob:${images.length ? ' ' + images.join(' ') : ''}`,
        `connect-src 'self'${connect.length ? ' ' + connect.join(' ') : ''}`,
        `font-src 'self' data:`,
        `worker-src 'self' blob:`,
        `manifest-src 'self'`,
        `object-src 'none'`,
        `base-uri 'none'`,
        `form-action 'self'`,
        `frame-src 'none'`,
      ];
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy.join('; ')}" />`;
  return page.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    ${meta}`);
}
const MAIN_CSP = {
  connect: [SUPABASE, ...ANALYTICS],
  scriptHosts: ['https://www.googletagmanager.com'],
  images: ANALYTICS,
};
const icons = compactIcons(fs.readFileSync(path.join(root, 'src/icons.json'), 'utf8'));
let html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
for (const [marker, file] of [
  ['STYLES', 'style.css'],
  ['CATALOG', 'catalog.json'],
  ['CATALOG_PATCHES', 'catalog-patches.json'],
  ['CORE', 'core.js'],
  ['RNG', 'rng.js'],
  ['STORY_DATA', 'story.json'],
  ['STORY', 'story.js'],
  ['MATERIAL_ICONS', 'material-icons.json'],
  ['MICONS', 'micons.js'],
  ['HTML', 'html.js'],
  ['APP', 'app.js'],
  ['CALC', 'calc.js'],
  ['GUIDE', 'guide.js'],
  ['TOOLS', 'tools.js'],
  ['HISTORY', 'history.js'],
  ['PREP', 'prep.js'],
  ['ROMTOOL', 'romtool.js'],
  ['CATCHNOW', 'catchnow.js'],
  ['TEAMCARD', 'teamcard.js'],
  ['COMMUNITY', 'community.js'],
  ['ROMWORKER', '../scripts/rom.cjs'],
])
  html = html.replace(`/* ${marker} */`, () =>
    fs.readFileSync(path.join(root, 'src', file), 'utf8').replace(/<\/script/gi, '<\\/script'),
  );
// The heading face (Fraunces, SIL OFL) goes into the page as a data URL, so the offline file
// shows the same type and nothing extra has to load before the first headline paints.
const FONT_FACE = `@font-face { font-family: 'Fraunces'; font-style: normal; font-weight: 600; font-display: swap; src: url(data:font/woff2;base64,${fs.readFileSync(path.join(root, 'src/fonts/fraunces-latin-600-normal.woff2')).toString('base64')}) format('woff2'); }`;
html = html.replace('/* FONT_FACE */', () => FONT_FACE);
html = html.replace('__VERSION__', require(path.join(root, 'package.json')).version);
// ER_CHANNEL=dev marks the preview build published under /dev/ from the develop branch.
if (process.env.ER_CHANNEL === 'dev') {
  html = html
    .replace(
      '<title>Elite Redux Save Editor – Redux Save Studio</title>',
      '<title>Redux Save Studio (dev)</title>',
    )
    .replace(
      '<meta charset="utf-8" />',
      '<meta charset="utf-8" />\n    <meta name="robots" content="noindex" />',
    )
    .replace(
      '<body>',
      '<body class="dev-build">\n    <div class="dev-banner" role="note">Development preview from the develop branch. Features may change or break; keep a backup of your save. <a href="../">Open the stable editor</a></div>',
    );
}
// ER_GA_ID adds Google Analytics (a GA4 measurement ID such as G-ABC123XYZ). The page loads it
// only after the visitor agrees, and only page views are sent: never save data.
const gaId = (process.env.ER_GA_ID || '').trim();
if (gaId) {
  if (!/^G-[A-Z0-9]{4,20}$/.test(gaId))
    throw new Error(`ER_GA_ID "${gaId}" is not a GA4 measurement ID.`);
  html = html.replace(
    '</head>',
    `  <script id="analytics-config">window.ER_ANALYTICS = { id: '${gaId}' };</script>\n  </head>`,
  );
}
// The standalone file (and the editor's offline download) carries the sprites inside it. The
// hosted site serves them as a separate file named by its content hash, so the page shows
// quickly and the sprites follow in the background; a changed sprite set gets a new name.
// The guide data (level-up moves, encounters, trainers) is handled the same way as the sprites.
const guide = JSON.stringify(
  JSON.parse(fs.readFileSync(path.join(root, 'src/guide.json'), 'utf8')),
);
const guideFile = `guide-${createHash('sha256').update(guide).digest('hex').slice(0, 16)}.json`;
const standalone = html
  .replace('/* ICONS */', () => icons.replace(/<\/script/gi, '<\\/script'))
  .replace('/* GUIDE_DATA */', () => guide.replace(/<\/script/gi, '<\\/script'));
const iconsFile = `icons-${createHash('sha256').update(icons).digest('hex').slice(0, 16)}.json`;
const hosted = html
  .replace('/* ICONS */', '{"images":{}}')
  .replace('/* GUIDE_DATA */', '{}')
  .replace(
    '<script id="guide-data" type="application/json">',
    `<script id="guide-data" type="application/json" data-src="${guideFile}">`,
  )
  .replace(
    '<script id="pokemon-icons" type="application/json">',
    `<script id="pokemon-icons" type="application/json" data-src="${iconsFile}">`,
  )
  .replace(
    '<meta charset="utf-8" />',
    `<meta charset="utf-8" />\n    <link rel="preload" href="${iconsFile}" as="fetch" crossorigin="anonymous" />\n    <link rel="manifest" href="manifest.webmanifest" />\n    <link rel="apple-touch-icon" href="apple-touch-icon.png" />\n    <meta name="apple-mobile-web-app-title" content="Save Studio" />`,
  );
const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });
for (const old of fs.readdirSync(dist))
  if (/^(icons|guide)-[a-f0-9]+\.json$/.test(old)) fs.rmSync(path.join(dist, old));
// Installable app: manifest, icons and a service worker (hosted site only; the standalone file
// is opened from disk, where none of these apply).
const dev = process.env.ER_CHANNEL === 'dev';
const appIcons = ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
for (const f of appIcons) fs.copyFileSync(path.join(root, 'src/app-icons', f), path.join(dist, f));
const manifest = {
  name: dev ? 'Redux Save Studio (dev)' : 'Redux Save Studio',
  short_name: dev ? 'Studio dev' : 'Save Studio',
  description: 'Elite Redux save editor, Pokédex, team builder, damage calculator and run tracker.',
  id: './',
  start_url: './',
  scope: './',
  display: 'standalone',
  background_color: '#f3eee3',
  theme_color: '#f3eee3',
  icons: [
    { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
  file_handlers: [{ action: './', accept: { 'application/octet-stream': ['.sav', '.srm'] } }],
  share_target: {
    action: './share-target',
    method: 'POST',
    enctype: 'multipart/form-data',
    params: { files: [{ name: 'save', accept: ['.sav', '.srm', 'application/octet-stream'] }] },
  },
};
fs.writeFileSync(path.join(dist, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));
// Play-test: its own page (it needs cross-origin isolation, which the service worker adds to it
// alone) plus the mGBA WebAssembly files in emu/, loaded only when someone opens it.
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
let play = read('src/play.html');
for (const [marker, file] of [
  ['STYLES', 'src/style.css'],
  ['MATERIAL_ICONS', 'src/material-icons.json'],
  ['MICONS', 'src/micons.js'],
  ['PLAY', 'src/play.js'],
])
  play = play.replace(`/* ${marker} */`, () => read(file).replace(/<\/script/gi, '<\\/script'));
play = play.replace('/* FONT_FACE */', () => FONT_FACE);
if (dev)
  play = play
    .replace(
      '<title>Play-test · Redux Save Studio</title>',
      '<title>Play-test (dev) · Redux Save Studio</title>',
    )
    .replace('<body class="play-page">', '<body class="play-page dev-build">');
fs.writeFileSync(path.join(dist, 'play.html'), withCsp(play, { wasm: true }));
// Sign-in return page for the Community (email links and Discord/GitHub/Google).
fs.writeFileSync(path.join(dist, 'auth.html'), withCsp(read('src/auth.html'), { strict: true }));
const emu = path.join(dist, 'emu');
fs.mkdirSync(emu, { recursive: true });
for (const f of ['mgba.js', 'mgba.wasm', 'mgba.data', 'mgba.wrapper.js', 'LICENSE.txt'])
  fs.copyFileSync(path.join(root, 'vendor/mgba', f), path.join(emu, f));
const precache = ['./', 'manifest.webmanifest', iconsFile, guideFile, ...appIcons];
const swVersion = createHash('sha256')
  .update(hosted + play + JSON.stringify(precache))
  .digest('hex')
  .slice(0, 16);
fs.writeFileSync(
  path.join(dist, 'sw.js'),
  fs
    .readFileSync(path.join(root, 'src/sw.js'), 'utf8')
    .replace('__VERSION__', swVersion)
    .replace('__FILES__', JSON.stringify(precache)),
);
fs.writeFileSync(path.join(dist, 'index.html'), withCsp(hosted, MAIN_CSP));
// Plain-HTML pages for search engines (Pokédex, abilities, moves, boss teams and the main tools),
// the 404 page and, on production only, the sitemap. The /dev/ preview copies are noindex.
{
  const core = require(path.join(root, 'src/core.js'));
  const base = JSON.parse(fs.readFileSync(path.join(root, 'src/catalog.json'), 'utf8'));
  const patches = JSON.parse(fs.readFileSync(path.join(root, 'src/catalog-patches.json'), 'utf8'));
  const version = /LATEST_VERSION = '([^']+)'/.exec(
    fs.readFileSync(path.join(root, 'src/app.js'), 'utf8'),
  )[1];
  require('./seo-pages.cjs').build({
    dist,
    dev,
    version,
    catalog: core.applyCatalogPatch(base, patches[version]),
    guide: JSON.parse(guide),
    withCsp: page => withCsp(page),
  });
  if (dev) fs.rmSync(path.join(dist, 'sitemap.xml'), { force: true });
}
fs.writeFileSync(path.join(dist, iconsFile), icons);
fs.writeFileSync(path.join(dist, guideFile), guide);
fs.writeFileSync(path.join(root, 'Redux Save Studio.html'), withCsp(standalone, MAIN_CSP));
const kb = text => Math.round(Buffer.byteLength(text) / 1024);
console.log(
  `Built the editor: site page ${kb(hosted)} KB + sprites ${kb(icons)} KB (${iconsFile}) + guide data ${kb(guide)} KB (${guideFile}); standalone file ${kb(standalone)} KB.`,
);
