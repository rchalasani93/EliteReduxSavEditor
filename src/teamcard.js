// Team card: draws a party or team as a 1200×630 image (the size Reddit, Discord and social
// previews use) with sprites, types, ability, item, nature and moves. Download it, copy it, or
// share it straight from a phone.
(() => {
  'use strict';
  const app = () => window.ERApp;
  const W = 1200,
    H = 630;
  const THEMES = {
    light: {
      bg: '#f3eee3',
      panel: '#fbf8f1',
      line: '#ddd4c2',
      ink: '#1f2a2b',
      muted: '#6b6a63',
      accent: '#b3302a',
    },
    dark: {
      bg: '#0e1517',
      panel: '#162125',
      line: '#2a3a3f',
      ink: '#e6ece9',
      muted: '#93a29f',
      accent: '#3fb8a8',
    },
  };
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const font = () => css('--font') || 'system-ui, sans-serif';
  const headFont = () => css('--font-head') || 'Georgia, serif';

  const loadImage = src =>
    new Promise(resolve => {
      if (!src) return resolve(null);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });

  function fit(ctx, text, max) {
    if (ctx.measureText(text).width <= max) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
    return `${t}…`;
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // sets: [{ species, nickname, level, ability, item, nature, moves }]
  async function draw(sets, { title, theme = 'light' } = {}) {
    const cat = app().catalog();
    const c = THEMES[theme] || THEMES.light;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    await app().spritesReady?.();
    const sprites = await Promise.all(
      sets.map(s => loadImage(app().spriteUrl(cat.species[s.species]))),
    );

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, W, H);
    // Header
    ctx.fillStyle = c.accent;
    roundRect(ctx, 40, 30, 44, 44, 4);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `bold 30px ${headFont()}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('R', 62, 53);
    ctx.textAlign = 'left';
    ctx.fillStyle = c.ink;
    ctx.font = `bold 30px ${headFont()}`;
    ctx.fillText(fit(ctx, title || 'My team', 760), 100, 50);
    ctx.fillStyle = c.muted;
    ctx.font = `14px ${font()}`;
    ctx.textAlign = 'right';
    ctx.fillText(`Pokémon Elite Redux ${app().version()}`, W - 40, 44);
    ctx.fillText('Made with Redux Save Studio', W - 40, 64);
    ctx.textAlign = 'left';

    // Six cards, 3 × 2
    const cols = 3,
      gap = 16,
      top = 100,
      cw = (W - 80 - gap * (cols - 1)) / cols,
      ch = (H - top - 40 - gap) / 2;
    sets.slice(0, 6).forEach((s, i) => {
      const sp = cat.species[s.species];
      if (!sp) return;
      const x = 40 + (i % cols) * (cw + gap),
        y = top + Math.floor(i / cols) * (ch + gap);
      ctx.fillStyle = c.panel;
      roundRect(ctx, x, y, cw, ch, 6);
      ctx.fill();
      ctx.strokeStyle = c.line;
      ctx.lineWidth = 1;
      ctx.stroke();
      const img = sprites[i];
      if (img) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, x + 8, y + 18, 128, 128);
      }
      const tx = x + 144,
        tw = cw - 156;
      ctx.fillStyle = c.ink;
      ctx.font = `bold 20px ${font()}`;
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(fit(ctx, s.nickname || sp.name, tw), tx, y + 34);
      ctx.fillStyle = c.muted;
      ctx.font = `13px ${font()}`;
      const sub = `${s.nickname && s.nickname !== sp.name ? `${sp.name} · ` : ''}Lv ${s.level || 100}`;
      ctx.fillText(fit(ctx, sub, tw), tx, y + 53);
      // Types
      let px = tx;
      ctx.font = `bold 11px ${font()}`;
      for (const t of [...new Set(sp.types)]) {
        const label = (cat.types[t] || '').toUpperCase();
        const w = ctx.measureText(label).width + 14;
        ctx.fillStyle = app().typeColor(t);
        roundRect(ctx, px, y + 62, w, 18, 3);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(label, px + 7, y + 75);
        px += w + 5;
      }
      // Details
      const rows = [
        ['Ability', cat.abilities[s.ability]?.name],
        ['Item', s.item ? cat.items[s.item]?.name : ''],
        ['Nature', s.nature != null ? app().natureLabel(s.nature) : ''],
      ].filter(([, v]) => v);
      ctx.font = `13px ${font()}`;
      rows.forEach(([k, v], r) => {
        ctx.fillStyle = c.muted;
        ctx.fillText(k, tx, y + 102 + r * 19);
        ctx.fillStyle = c.ink;
        ctx.fillText(fit(ctx, v, tw - 56), tx + 56, y + 102 + r * 19);
      });
      // Moves, two columns along the bottom
      const moves = (s.moves || []).filter(Boolean).slice(0, 4);
      ctx.font = `14px ${font()}`;
      moves.forEach((m, k) => {
        const mx = x + 14 + (k % 2) * ((cw - 28) / 2),
          my = y + ch - 44 + Math.floor(k / 2) * 22;
        const move = cat.moves[m];
        ctx.fillStyle = app().typeColor(move?.types?.[0]);
        ctx.fillRect(mx, my - 11, 4, 14);
        ctx.fillStyle = c.ink;
        ctx.fillText(fit(ctx, move?.name || '?', (cw - 28) / 2 - 16), mx + 10, my);
      });
    });
    if (!sets.length) {
      ctx.fillStyle = c.muted;
      ctx.font = `18px ${font()}`;
      ctx.fillText('No Pokémon on this team yet.', 40, top + 30);
    }
    return canvas;
  }

  const toBlob = canvas => new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  const safeName = t =>
    (t || 'team')
      .replace(/[^\p{L}\p{N} ._-]+/gu, '')
      .trim()
      .slice(0, 60) || 'team';

  // Opens a dialog with the preview and the ways to get it out.
  async function open(sets, { title } = {}) {
    let dialog = document.getElementById('team-card-dialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'team-card-dialog';
      dialog.className = 'team-card-dialog';
      dialog.setAttribute('aria-labelledby', 'team-card-title');
      document.body.append(dialog);
    }
    let theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    const canShare = !!navigator.canShare;
    dialog.innerHTML = `<form method="dialog" class="team-card-head"><h2 id="team-card-title">Team card</h2><button value="close" aria-label="Close" data-icon="close"></button></form>
      <div class="team-card-preview"><p class="field-help">Drawing…</p></div>
      <div class="segmented" role="group" aria-label="Card colours"><button type="button" data-card-theme="light" aria-pressed="${theme === 'light'}" class="${theme === 'light' ? 'active' : ''}">Light</button><button type="button" data-card-theme="dark" aria-pressed="${theme === 'dark'}" class="${theme === 'dark' ? 'active' : ''}">Dark</button></div>
      <div class="actions-inline team-card-actions">${canShare ? '<button type="button" class="primary" data-card="share" data-icon="share">Share</button>' : ''}<button type="button" class="${canShare ? '' : 'primary'}" data-card="download" data-icon="download">Download PNG</button><button type="button" data-card="copy" data-icon="content_copy">Copy image</button></div>
      <p class="field-help">1200 × 630, the size Reddit, Discord and link previews use.</p>`;
    if (!dialog.open) dialog.showModal();
    let canvas;
    const paint = async () => {
      canvas = await draw(sets, { title, theme });
      const box = dialog.querySelector('.team-card-preview');
      box.replaceChildren(canvas);
      canvas.setAttribute('role', 'img');
      canvas.setAttribute(
        'aria-label',
        `Team card: ${sets
          .map(s => app().catalog().species[s.species]?.name)
          .filter(Boolean)
          .join(', ')}`,
      );
    };
    await paint();
    dialog.querySelectorAll('[data-card-theme]').forEach(b =>
      b.addEventListener('click', async () => {
        theme = b.dataset.cardTheme;
        dialog.querySelectorAll('[data-card-theme]').forEach(x => {
          x.classList.toggle('active', x === b);
          x.setAttribute('aria-pressed', x === b);
        });
        await paint();
      }),
    );
    const name = `${safeName(title)}.png`;
    dialog.querySelector('[data-card="download"]').addEventListener('click', async () => {
      const blob = await toBlob(canvas);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    dialog.querySelector('[data-card="copy"]').addEventListener('click', async () => {
      try {
        const blob = await toBlob(canvas);
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        app().notify('Team card copied. Paste it into Discord, Reddit or a message.');
      } catch {
        app().notify('This browser can’t copy images. Use Download PNG instead.', true);
      }
    });
    dialog.querySelector('[data-card="share"]')?.addEventListener('click', async () => {
      const file = new File([await toBlob(canvas)], name, { type: 'image/png' });
      if (!navigator.canShare({ files: [file] }))
        return app().notify('This browser can’t share images. Use Download PNG instead.', true);
      try {
        await navigator.share({ files: [file], title: title || 'My team' });
      } catch (e) {
        if (e.name !== 'AbortError')
          app().notify('Sharing didn’t work. Use Download PNG instead.', true);
      }
    });
  }

  window.ERTeamCard = { draw, open };
})();
