const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = f => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8');

test('every Material icon the site asks for is in material-icons.json', () => {
  const icons = JSON.parse(src('material-icons.json'));
  const names = new Set();
  const micons = src('micons.js');
  for (const m of micons.matchAll(/\/, '([a-z_]+)'\],/g)) names.add(m[1]);
  for (const m of micons.matchAll(/: '([a-z_]+)',/g)) names.add(m[1]);
  for (const f of fs
    .readdirSync(path.join(__dirname, '../src'))
    .filter(f => /\.(js|html)$/.test(f))) {
    const text = src(f);
    for (const m of text.matchAll(/data-icon="([a-z_]+)"/g)) if (m[1] !== 'none') names.add(m[1]);
    for (const m of text.matchAll(/ERIcons\.svg\('([a-z_]+)'\)/g)) names.add(m[1]);
  }
  names.delete('none');
  assert.ok(names.size > 40, `found ${names.size} icon names`);
  for (const n of names) assert.ok(icons[n], `missing icon ${n}`);
  for (const d of Object.values(icons)) assert.match(d, /^[MmLlHhVvCcSsQqTtAaZz0-9.,\-\s]+$/);
});

test('the service worker isolates only the Play page and emulator files', () => {
  const sw = src('sw.js');
  assert.match(sw, /Cross-Origin-Opener-Policy', 'same-origin'/);
  assert.match(sw, /Cross-Origin-Embedder-Policy', 'require-corp'/);
  assert.match(sw, /play\.html/);
  assert.match(sw, /'emu\/'/);
  // The main page keeps its normal headers (analytics and links are unaffected).
  assert.doesNotMatch(sw.split('function isolate')[0], /Embedder-Policy/);
});

test('the bundled emulator files are intact', () => {
  const dir = path.join(__dirname, '../vendor/mgba');
  const wasm = fs.readFileSync(path.join(dir, 'mgba.wasm'));
  assert.deepEqual([...wasm.subarray(0, 4)], [0x00, 0x61, 0x73, 0x6d]);
  assert.match(fs.readFileSync(path.join(dir, 'mgba.wrapper.js'), 'utf8'), /mgba\.wasm/);
  assert.match(
    fs.readFileSync(path.join(dir, 'LICENSE.txt'), 'utf8'),
    /Mozilla Public License Version 2\.0/,
  );
});

// Runs catchnow.js against the real encounter data with a minimal guide around it.
function catchPage(badges) {
  const guide = JSON.parse(src('guide.json'));
  const catalog = require('../src/catalog.json');
  let view;
  const tools = src('tools.js');
  const order = JSON.parse(
    `[${tools.split('const ROUTE_ORDER = [')[1].split('];')[0].replace(/'/g, '"').replace(/,\s*$/, '')}]`,
  );
  const window = {
    ERGuide: {
      register: (name, v) => (view = v),
      data: () => guide,
      routeOrder: order,
      runInfo: () => ({ name: 'Run', badges, encounters: {} }),
      render() {},
      helpers: {
        esc: s => String(s),
        page: (h, intro, body) => body,
        empty: t => `<p>${t}</p>`,
        icon: () => '',
        speciesOf: id => catalog.species[id],
        notReady: () => '',
      },
    },
    ERApp: {
      trainer: () => ({ name: 'T', badges }),
      dex: () => ({ caught: () => false, seen: () => false }),
    },
    ERIcons: { svg: () => '' },
  };
  vm.runInNewContext(src('catchnow.js'), { window, document: {}, setTimeout, clearTimeout });
  return view.render();
}

test('Catch now opens areas by badges', () => {
  const sections = html =>
    Object.fromEntries(
      html
        .split(/<(?:section|details) class="panel wide">/)
        .slice(1)
        .map(part => {
          const title = part.match(/<h2>([^<]+)<\/h2>/)[1];
          return [title, [...part.matchAll(/<h3>([^<]+)<\/h3>/g)].map(m => m[1])];
        }),
    );
  const start = sections(catchPage(0));
  assert.ok(start['Open now'].includes('Route 101'));
  assert.ok(!start['Open now'].includes('Route 119'));
  assert.ok(start['Later in the story'].includes('Route 119'));
  assert.ok(
    start['Not sure when it opens'].some(
      n => n.startsWith('Ember Path') || n.startsWith('Tree Stage'),
    ),
  );
  const five = sections(catchPage(5));
  assert.ok(five['Open now'].includes('Route 119'));
  assert.ok(
    five['After your next badge'].includes('Mossdeep City') ||
      five['After your next badge'].some(n => n.startsWith('Route 124')),
  );
});

test('Community escapes everything players write', () => {
  const code = src('community.js');
  // Player-written fields only ever reach the page through esc() or paragraphs() (which escapes).
  // Lines that build HTML (they contain a tag) are checked; toasts and prompts are plain text.
  const htmlLines = code.split('\n').filter(l => /<[a-z]/.test(l));
  for (const line of htmlLines)
    for (const field of ['name', 'username', 'description', 'body', 'reason', 'nickname'])
      for (const m of line.matchAll(new RegExp(`\\$\\{([^}]*\\.${field})\\}`, 'g')))
        assert.fail(`unescaped \${${m[1]}} in community.js`);
  assert.match(code, /const paragraphs = text => esc\(text\)/);
  assert.doesNotMatch(
    code,
    /service_role|eyJhbGciOi/,
    'only the publishable key belongs in the page',
  );
});

test('the sign-in return page clears tokens from the address', () => {
  const page = src('auth.html');
  assert.match(page, /history\.replaceState\(null, '', location\.pathname\)/);
  assert.match(page, /location\.replace\(/);
  assert.match(page, /no-referrer/);
});

test('pages carry a hash-based Content Security Policy and refuse to be framed', () => {
  const build = fs.readFileSync(path.join(__dirname, '../scripts/build.cjs'), 'utf8');
  assert.match(build, /function withCsp/);
  for (const page of ['index.html', 'play.html', 'auth.html'])
    assert.match(build, new RegExp(`'${page.replace('.', '\\.')}'\\), withCsp\\(`));
  assert.match(build, /object-src 'none'/);
  assert.match(build, /base-uri 'none'/);
  assert.doesNotMatch(build, /'unsafe-eval'/);
  assert.doesNotMatch(build, /script-src[^`]*'unsafe-inline'/);
  for (const page of ['index.html', 'play.html'])
    assert.match(src(page), /window\.top !== window\.self/);
});

test('search pages: each has its own title, description, canonical and one h1; sitemap lists them', () => {
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-'));
  const core = require('../src/core.js');
  const base = JSON.parse(src('catalog.json'));
  const patches = JSON.parse(src('catalog-patches.json'));
  const slugs = require('../scripts/seo-pages.cjs').build({
    dist: dir,
    dev: false,
    version: '2.65.1',
    catalog: core.applyCatalogPatch(base, patches['2.65.1']),
    guide: JSON.parse(src('guide.json')),
    withCsp: page => page,
  });
  const titles = new Set();
  for (const slug of slugs) {
    const page = fs.readFileSync(path.join(dir, slug, 'index.html'), 'utf8');
    const title = /<title>([^<]+)<\/title>/.exec(page)[1];
    assert.ok(title.length >= 30 && title.length <= 65, `${slug} title length ${title.length}`);
    titles.add(title);
    const desc = /name="description" content="([^"]+)"/.exec(page)[1];
    assert.ok(
      desc.length >= 110 && desc.length <= 170,
      `${slug} description length ${desc.length}`,
    );
    assert.match(
      page,
      new RegExp(
        `rel="canonical" href="https://rchalasani93\\.github\\.io/EliteReduxSavEditor/${slug}/"`,
      ),
    );
    assert.equal((page.match(/<h1[\s>]/g) || []).length, 1, `${slug} has one h1`);
    assert.doesNotMatch(page, /noindex/);
    assert.match(page, /og:image" content="https:\/\//);
  }
  assert.equal(titles.size, slugs.length, 'titles are unique');
  const sitemap = fs.readFileSync(path.join(dir, 'sitemap.xml'), 'utf8');
  for (const slug of slugs)
    assert.match(sitemap, new RegExp(`/EliteReduxSavEditor/${slug}/</loc>`));
  assert.match(fs.readFileSync(path.join(dir, '404.html'), 'utf8'), /noindex/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('service worker keeps only the editor page as its offline copy', () => {
  const sw = src('sw.js');
  assert.match(sw, /const isApp = url\.pathname === new URL\('\.\/', scope\)\.pathname/);
  assert.match(sw, /if \(res\.ok && isApp\)/);
});

test('editor tabs split into sub-tabs whose sections exist in the page markup', () => {
  const app = src('app.js');
  for (const id of [
    'pokemon-abilities',
    'identity-panel',
    'condition-panel',
    'stats-panel',
    'moves-panel',
    'more-details',
    'lab-abilities',
    'search-panel',
    'preview-panel',
    'trainer-form',
    'money-form',
    'boxes-form',
    'bag-panel',
    'dex-panel',
    'stats-form',
    'nuzlocke-form',
    'clock-form',
    'roaming-panel',
    'league-panel',
    'elite-panel',
    'story-panel',
    'data-profile-panel',
    'changes-panel',
    'export-panel',
    'integrity-panel',
  ]) {
    assert.match(app, new RegExp(`'#${id}'`), `${id} is a sub-tab section`);
    assert.match(app, new RegExp(`id="${id}"`), `${id} is rendered`);
  }
  assert.match(app, /addEventListener\('invalid', e => subtabReveal\?\.\(e\.target\), true\)/);
});

test('welcome plate swaps one Pokémon every 3 seconds from the whole Pokédex', () => {
  const app = src('app.js');
  assert.match(app, /setInterval\(\(\) => \{\s*if \(paused \|\| document\.hidden/);
  assert.match(app, /\}, 3000\);/);
  assert.match(app, /sp\.key && sp\.dex > 0/);
});
