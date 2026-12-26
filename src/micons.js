// Material Symbols icons for buttons, tabs and links. Markup can ask for one by name with data-icon
// (data-icon="none" for no icon); otherwise a button's label picks one from the rules below.
// Pages render new buttons all the time, so a MutationObserver decorates them as they appear.
(() => {
  'use strict';
  const PATHS = JSON.parse(document.getElementById('material-icons').textContent);
  const svg = (name, label) =>
    PATHS[name]
      ? `<svg class="mi" viewBox="0 -960 960 960" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'} focusable="false"><path d="${PATHS[name]}"/></svg>`
      : '';

  const NAV = {
    save: 'edit_document',
    pokedex: 'menu_book',
    abilities: 'bolt',
    moves: 'swords',
    items: 'backpack',
    trainers: 'groups',
    team: 'diversity_3',
    calc: 'calculate',
    run: 'route',
    prep: 'strategy',
    play: 'sports_esports',
    history: 'history',
    more: 'more_horiz',
    types: 'grid_view',
    natures: 'mood',
    compare: 'compare_arrows',
    community: 'forum',
    rom: 'memory',
    catch: 'explore',
  };
  // The save editor's own tabs.
  const TABS = {
    pokemon: 'pets',
    randomizer: 'science',
    finder: 'stars',
    trainer: 'backpack',
    progress: 'trophy',
    story: 'flag',
    settings: 'settings',
    review: 'fact_check',
  };
  // First match wins. Labels are matched in lower case with leading symbols removed.
  const RULES = [
    [/^(dark mode)/, 'dark_mode'],
    [/^(light mode)/, 'light_mode'],
    [/^(how to use|help)$/, 'help'],
    [/^install/, 'install_desktop'],
    [/^(export anyway|export|download|save a copy)/, 'download'],
    [/^(save to file|save back|save to the same file)/, 'save'],
    [/^(open another|open|choose)/, 'folder_open'],
    [/^undo/, 'undo'],
    [/^redo/, 'redo'],
    [/^(revert|use bundled|start over|reset)/, 'restart_alt'],
    [/^(discard|cancel|no thanks|close|×|quit)/, 'close'],
    [/^stop/, 'stop'],
    [/^(clear selection|clear shown|remove all shown|clear all shown)/, 'deselect'],
    [/^(delete|remove|release|clear|forget)/, 'delete'],
    [/^(mark shown|own all)/, 'done_all'],
    [/^(select shown|set all shown)/, 'select_all'],
    [/^(copy share link|share link)/, 'link'],
    [/^(share|team card)/, 'share'],
    [/^(copy|duplicate)/, 'content_copy'],
    [/^(paste|import)/, 'content_paste'],
    [/^compare/, 'compare_arrows'],
    [/^(heal|restore pp)/, 'healing'],
    [/^max friendship/, 'favorite'],
    [/^(move|swap)/, 'swap_horiz'],
    [/^(find|search)/, 'search'],
    [/^(random|reroll)/, 'casino'],
    [/^(calculate|damage calc)/, 'calculate'],
    [/^(fill in|bring in|fill blanks|refresh)/, 'sync'],
    [/^give all 8 badges/, 'workspace_premium'],
    [/^party to level cap/, 'trending_up'],
    [/^evs for each nature/, 'tune'],
    [/^(teach|add|＋|new |put in my save|send to save)/, 'add'],
    [/^(apply|save$|done$|keep it|keep editing|use$|use this|allow|ok$)/, 'check'],
    [/^(show more|more details|details|show$|preview|review)/, 'visibility'],
    [/^(terms|privacy)/, 'info'],
    [/^(go back|‹ all|back)/, 'arrow_back'],
    [/^(‹|prev)/, 'chevron_left'],
    [/^(next|›)/, 'chevron_right'],
    [/^(change)/, 'edit'],
    [/^(try it with a demo|play|start)/, 'play_arrow'],
    [/^pause/, 'pause'],
    [/^enlist/, 'person_add'],
    [/^ability lab/, 'science'],
    [/^turn on/, 'shuffle'],
    [/^shift clock/, 'schedule'],
    [/^optimal specimen/, 'stars'],
    [/^original backup/, 'history'],
    [/^(check|run the check)/, 'fact_check'],
    [/^(plan|build)/, 'construction'],
  ];
  // Text that is only a symbol gets the icon instead of the symbol.
  const GLYPHS = /^[×‹›＋+]\s*|\s*[›]$/;
  const ELEMENTS = 'button, a.button-like, label.button-like, a[data-nav], a.icon-link, summary';
  const CHEVRON = () => svg('chevron_right').replace('class="mi"', 'class="mi chev"');
  // Disclosure rows get a chevron that turns when open (CSS rotates .chev).
  function decorateSummary(el) {
    if (el.querySelector('.chev') || el.dataset.icon === 'none') return;
    const heading = el.firstElementChild?.matches('h2, h3') ? el.firstElementChild : el;
    heading.insertAdjacentHTML('afterbegin', CHEVRON());
  }

  function pick(el) {
    const named = el.dataset.icon;
    if (named) return named === 'none' ? null : named;
    if (el.closest('[data-no-icons]')) return null;
    if (el.matches('a[data-nav]')) return NAV[el.dataset.nav] || null;
    if (el.dataset.tab && el.closest('nav.tabs')) return TABS[el.dataset.tab] || null;
    // Segmented controls, tabs and table sort headers stay plain.
    if (
      el.closest('[role="tablist"], .segmented, .seg, .pager-pages, th') ||
      el.getAttribute('role') === 'tab'
    )
      return null;
    const text = (el.getAttribute('aria-label') || el.textContent || '').trim().toLowerCase();
    if (!text) return null;
    for (const [rule, name] of RULES) if (rule.test(text)) return name;
    return null;
  }

  function decorate(el) {
    if (el.tagName === 'SUMMARY') return decorateSummary(el);
    if (el.firstElementChild?.classList.contains('mi')) return;
    if (el.querySelector(':scope > svg, :scope > img')) return;
    const name = pick(el);
    if (!name || !PATHS[name]) return;
    // Replace a leading or trailing symbol, keeping the words.
    const first = el.firstChild;
    if (first?.nodeType === 3 && GLYPHS.test(first.nodeValue)) {
      const rest = first.nodeValue.replace(GLYPHS, '');
      if (!rest.trim() && el.childNodes.length === 1 && !el.getAttribute('aria-label'))
        el.setAttribute('aria-label', name === 'close' ? 'Close' : first.nodeValue.trim());
      first.nodeValue = rest;
    }
    const last = el.lastChild;
    if (last?.nodeType === 3 && /\s*›$/.test(last.nodeValue))
      last.nodeValue = last.nodeValue.replace(/\s*›$/, '');
    el.insertAdjacentHTML('afterbegin', svg(name));
    el.classList.add('has-mi');
    if (!el.textContent.trim()) el.classList.add('mi-only');
  }

  function scan(root) {
    if (root.nodeType !== 1) return;
    if (root.matches(ELEMENTS)) decorate(root);
    root.querySelectorAll(ELEMENTS).forEach(decorate);
  }

  let queued = new Set();
  let scheduled = false;
  const flush = () => {
    scheduled = false;
    const roots = queued;
    queued = new Set();
    roots.forEach(scan);
  };
  const observer = new MutationObserver(records => {
    for (const r of records) {
      if (r.type === 'childList') {
        r.addedNodes.forEach(n => n.nodeType === 1 && queued.add(n));
        // A button whose label was replaced lost its icon; look at it again.
        if (r.target.nodeType === 1 && r.target.matches(ELEMENTS)) queued.add(r.target);
      } else if (r.type === 'characterData' && r.target.parentElement?.matches(ELEMENTS))
        queued.add(r.target.parentElement);
    }
    if (queued.size && !scheduled) {
      scheduled = true;
      queueMicrotask(flush);
    }
  });

  const start = () => {
    scan(document.body);
    observer.observe(document.body, { childList: true, subtree: true });
  };
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);

  window.ERIcons = { svg, has: name => !!PATHS[name], decorate: scan };
})();
