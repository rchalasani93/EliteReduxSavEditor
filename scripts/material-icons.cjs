// Builds src/material-icons.json: the path data of the Material Symbols icons the site uses.
// Usage: node scripts/material-icons.cjs <path to @material-symbols/svg-400/outlined>
'use strict';
const fs = require('fs');
const path = require('path');

const NAMES = [
  // tabs
  'edit_document',
  'menu_book',
  'bolt',
  'swords',
  'backpack',
  'groups',
  'diversity_3',
  'calculate',
  'route',
  'strategy',
  'history',
  'more_horiz',
  'sports_esports',
  'explore',
  'military_tech',
  'fact_check',
  'image',
  'forum',
  'grid_view',
  'mood',
  'compare_arrows',
  'memory',
  // actions
  'save',
  'download',
  'upload',
  'folder_open',
  'undo',
  'redo',
  'check',
  'close',
  'add',
  'remove',
  'delete',
  'content_copy',
  'content_paste',
  'link',
  'search',
  'filter_list',
  'tune',
  'settings',
  'dark_mode',
  'light_mode',
  'help',
  'info',
  'warning',
  'error',
  'check_circle',
  'visibility',
  'arrow_back',
  'arrow_forward',
  'chevron_left',
  'chevron_right',
  'keyboard_arrow_down',
  'keyboard_arrow_up',
  'open_in_new',
  'restart_alt',
  'healing',
  'favorite',
  'swap_horiz',
  'casino',
  'workspace_premium',
  'flag',
  'rule',
  'pause',
  'play_arrow',
  'fast_forward',
  'volume_up',
  'volume_off',
  'fullscreen',
  'fullscreen_exit',
  'keyboard',
  'install_desktop',
  'done_all',
  'select_all',
  'deselect',
  'library_add',
  'person_add',
  'stars',
  'trending_up',
  'science',
  'sync',
  'share',
  'edit',
  'schedule',
  'block',
  'shuffle',
  'construction',
  'map',
  'lock',
  'save_as',
  'trophy',
  'leaderboard',
  'pets',
  'egg',
  'water_drop',
  'stop',
  'account_circle',
  'login',
  'admin_panel_settings',
  'gavel',
];

const dir = process.argv[2];
if (!dir) {
  console.error(
    'Usage: node scripts/material-icons.cjs <path to @material-symbols/svg-400/outlined>',
  );
  process.exit(1);
}
const out = {};
for (const name of [...new Set(NAMES)]) {
  const svg = fs.readFileSync(path.join(dir, `${name}.svg`), 'utf8');
  const d = svg.match(/<path d="([^"]+)"/);
  if (!d || !/viewBox="0 -960 960 960"/.test(svg)) throw new Error(`Unexpected SVG for ${name}`);
  out[name] = d[1];
}
fs.writeFileSync(path.join(__dirname, '../src/material-icons.json'), JSON.stringify(out));
console.log(`Wrote ${Object.keys(out).length} icons.`);
