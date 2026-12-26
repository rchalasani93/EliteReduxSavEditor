// Community: accounts, shared teams, ratings, comments and reports, backed by Supabase.
// Everything goes through Supabase's REST API with the project's publishable key (safe to ship:
// row level security in the database decides what anyone may read or write). Sign-in tokens are
// kept in memory; "Keep me signed in" also keeps the refresh token in this browser.
(() => {
  'use strict';
  const G = window.ERGuide;
  const H = G.helpers;
  const { esc, page, empty, icon, speciesOf, named } = H;
  const app = () => window.ERApp;
  const notify = (t, e) => app().notify(t, e);
  const SB = {
    url: 'https://zzbtwrqwqidivqolshhg.supabase.co',
    key: 'sb_publishable_iDma5k-2TmiLcrcWFK5vxw_ziJ5DYVP',
  };
  const PROVIDERS = [
    ['discord', 'Discord'],
    ['github', 'GitHub'],
    ['google', 'Google'],
  ];
  const KEEP = 'er-auth-keep',
    STORE = 'er-auth',
    HANDOFF = 'er-auth-handoff',
    RETURN = 'er-auth-return';
  const PAGE_SIZE = 20;
  // Supabase's password policy for this project: 8+ characters with a lower-case letter, an
  // upper-case letter, a number and a symbol. Checked here too, so people see why before sending.
  const PASSWORD_RULE =
    'At least 8 characters, with an upper-case letter, a lower-case letter, a number and a symbol.';
  const passwordProblem = pw =>
    pw.length < 8 ||
    !/[a-z]/.test(pw) ||
    !/[A-Z]/.test(pw) ||
    !/[0-9]/.test(pw) ||
    !/[^A-Za-z0-9]/.test(pw)
      ? PASSWORD_RULE
      : pw.length > 72
        ? 'Passwords can be up to 72 characters.'
        : '';
  const authPage = () => new URL('auth.html', location.href.split('#')[0]).href;
  const ls = {
    get: k => {
      try {
        return localStorage.getItem(k);
      } catch {
        return null;
      }
    },
    set: (k, v) => {
      try {
        if (v == null) localStorage.removeItem(k);
        else localStorage.setItem(k, v);
      } catch {}
    },
  };

  // ---- Session ------------------------------------------------------------------------------
  let session = null; // { access_token, refresh_token, expires_at, user }
  let profile; // undefined: not loaded, null: no username yet, { username }
  let recovery = false; // signed in from a password-reset link: ask for a new password
  let isMod = false; // the moderator role is granted in the database, never from the page
  // The header link reads "Sign in", or the community name once signed in.
  function syncHeader() {
    const a = document.getElementById('account-link');
    if (!a) return;
    const label = !session ? 'Sign in' : profile ? `@${profile.username}` : 'Account';
    if (a.textContent.trim() !== label) {
      a.dataset.icon = session ? 'account_circle' : 'login';
      a.textContent = label;
    }
    a.href = session ? '#/community/account' : '#/community/signin';
    a.title = session ? 'Your Community account' : 'Sign in to the Community';
  }
  const keep = () => ls.get(KEEP) === '1';
  function setSession(s) {
    session = s && s.access_token ? s : null;
    if (session && !session.expires_at)
      session.expires_at = Math.floor(Date.now() / 1000) + (+session.expires_in || 3600);
    ls.set(
      STORE,
      session && keep() ? JSON.stringify({ refresh_token: session.refresh_token }) : null,
    );
    if (!session) {
      profile = undefined;
      isMod = false;
    }
    syncHeader();
  }
  async function http(url, { method = 'GET', body, auth = true, headers = {} } = {}) {
    const h = { apikey: SB.key, ...headers };
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (auth && session) h.Authorization = `Bearer ${await accessToken()}`;
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: h,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Error('Can’t reach the Community server. Check your connection.');
    }
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {}
    if (!res.ok) {
      const msg =
        data?.msg ||
        data?.message ||
        data?.error_description ||
        data?.error ||
        `Error ${res.status}`;
      const err = new Error(friendly(msg));
      err.status = res.status;
      throw err;
    }
    return { data, res };
  }
  function friendly(msg) {
    if (/Password should/i.test(msg)) return PASSWORD_RULE;
    if (/Invalid login credentials/i.test(msg))
      return 'That email and password don’t match an account.';
    if (/Email not confirmed/i.test(msg))
      return 'Confirm your email first: open the link we sent you.';
    if (/User already registered/i.test(msg))
      return 'There’s already an account with that email. Sign in instead.';
    if (/Email address not authorized/i.test(msg))
      return 'Email sign-up isn’t open yet. Use Discord, GitHub or Google for now.';
    if (/provider is not enabled|Unsupported provider/i.test(msg))
      return 'That sign-in option isn’t switched on yet.';
    if (/profiles_username_key|duplicate key/i.test(msg)) return 'That name is taken. Try another.';
    if (/profiles_username_check/i.test(msg))
      return 'Names are 3–20 letters, numbers or _ (lower case).';
    if (/rate limit|Slow down/i.test(msg))
      return msg.replace(/01:00:00/, 'hour').replace(/1 day/, 'day');
    if (/JWT expired/i.test(msg)) return 'Your sign-in expired. Sign in again.';
    return msg;
  }
  const authApi = (path, opts) => http(`${SB.url}/auth/v1/${path}`, opts);
  const rest = (path, opts) => http(`${SB.url}/rest/v1/${path}`, opts);

  let refreshing = null;
  async function refresh(token) {
    refreshing ||= authApi('token?grant_type=refresh_token', {
      method: 'POST',
      auth: false,
      body: { refresh_token: token },
    })
      .then(({ data }) => setSession(data))
      .catch(e => {
        setSession(null);
        throw e;
      })
      .finally(() => (refreshing = null));
    return refreshing;
  }
  async function accessToken() {
    if (session && session.expires_at - 60 < Date.now() / 1000)
      await refresh(session.refresh_token);
    if (!session) throw new Error('Sign in again to continue.');
    return session.access_token;
  }
  async function loadUser() {
    const { data } = await authApi('user');
    session.user = data;
    await loadProfile();
  }
  async function loadProfile() {
    if (!session?.user) return;
    const [p, m] = await Promise.all([
      rest(`profiles?id=eq.${session.user.id}&select=username`),
      rest(`moderators?user_id=eq.${session.user.id}&select=user_id`).catch(() => ({ data: [] })),
    ]);
    profile = p.data?.[0] || null;
    isMod = !!m.data?.length;
    syncHeader();
  }
  // Tokens arriving from auth.html (email links and Discord/GitHub/Google), or a kept refresh token.
  const ready = (async () => {
    let hand = null;
    try {
      hand = JSON.parse(sessionStorage.getItem(HANDOFF) || 'null');
      sessionStorage.removeItem(HANDOFF);
    } catch {}
    try {
      if (hand?.error) setTimeout(() => notify(hand.error, true));
      else if (hand?.access_token) {
        setSession(hand);
        recovery = hand.type === 'recovery';
        await loadUser();
        if (hand.type === 'signup') setTimeout(() => notify('Email confirmed. Welcome!'));
      } else {
        const kept = JSON.parse(ls.get(STORE) || 'null');
        if (kept?.refresh_token && keep()) {
          await refresh(kept.refresh_token);
          await loadUser();
        }
      }
    } catch {
      setSession(null);
    }
    syncHeader();
    if (G.current()?.route === 'community') G.render();
  })();

  async function signOut() {
    try {
      if (session) await authApi('logout', { method: 'POST' });
    } catch {}
    setSession(null);
    notify('Signed out.');
    G.render();
  }

  // ---- Data ---------------------------------------------------------------------------------
  const st = {
    sort: 'top',
    q: '',
    mine: false,
    list: null,
    key: '',
    offset: 0,
    more: false,
    loading: false,
    error: '',
    detail: new Map(), // id -> { team, comments, mine }
    authMode: 'signin',
    sent: '',
    share: null,
  };
  const SORTS = {
    top: 'avg_stars.desc,ratings.desc,created_at.desc',
    new: 'created_at.desc',
    talked: 'comments.desc,created_at.desc',
  };
  function speciesQuery() {
    const q = st.q.trim().toLowerCase();
    if (!q) return '';
    const hit = Object.values(app().catalog().species).find(s => s.name.toLowerCase() === q);
    return hit ? `&species=cs.%7B${hit.id}%7D` : null;
  }
  function listKey() {
    return JSON.stringify([st.sort, st.q.trim().toLowerCase(), st.mine && session?.user?.id]);
  }
  async function loadList(append = false) {
    const key = listKey();
    if (!append) {
      st.key = key;
      st.offset = 0;
    }
    const sp = speciesQuery();
    if (sp === null) {
      st.list = [];
      st.more = false;
      st.error = '';
      return G.render();
    }
    st.loading = true;
    try {
      const mine = st.mine && session?.user ? `&user_id=eq.${session.user.id}` : '';
      const { data } = await rest(
        `team_summaries?select=*&order=${SORTS[st.sort]}&limit=${PAGE_SIZE + 1}&offset=${st.offset}${sp}${mine}`,
        { auth: !!session },
      );
      if (key !== st.key) return;
      const rows = data || [];
      st.more = rows.length > PAGE_SIZE;
      st.list = append
        ? [...(st.list || []), ...rows.slice(0, PAGE_SIZE)]
        : rows.slice(0, PAGE_SIZE);
      st.error = '';
    } catch (e) {
      st.error = e.message;
      if (!append) st.list = [];
    } finally {
      st.loading = false;
      if (G.current()?.route === 'community') G.render();
    }
  }
  async function loadDetail(id) {
    st.detail.set(id, { loading: true });
    try {
      const [team, comments, mine] = await Promise.all([
        rest(`team_summaries?id=eq.${id}&select=*`, { auth: !!session }),
        rest(
          `comments?team_id=eq.${id}&select=id,body,created_at,user_id,profiles(username)&order=created_at.asc&limit=200`,
          { auth: !!session },
        ),
        session?.user
          ? rest(`ratings?team_id=eq.${id}&user_id=eq.${session.user.id}&select=stars`)
          : Promise.resolve({ data: [] }),
      ]);
      st.detail.set(id, {
        team: team.data?.[0] || null,
        comments: comments.data || [],
        mine: mine.data?.[0]?.stars || 0,
      });
    } catch (e) {
      st.detail.set(id, { error: e.message });
    }
    if (G.current()?.route === 'community') G.render();
  }
  const uuid = s => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s || '');

  // ---- Views --------------------------------------------------------------------------------
  const stars = (avg, n) =>
    `<span class="stars" aria-label="${n ? `${(+avg).toFixed(1)} out of 5 from ${n} rating${n === 1 ? '' : 's'}` : 'No ratings yet'}">${[
      1, 2, 3, 4, 5,
    ]
      .map(i => `<span class="star${+avg >= i - 0.25 ? ' on' : ''}" aria-hidden="true">★</span>`)
      .join('')}<small>${n ? `${(+avg).toFixed(1)} · ${n}` : 'No ratings'}</small></span>`;
  const when = iso => {
    const d = new Date(iso);
    return Number.isNaN(+d)
      ? ''
      : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  };
  const paragraphs = text => esc(text).replace(/\n/g, '<br>');
  const cleanSets = team =>
    G.cleanTeam ? G.cleanTeam({ name: team.name, sets: team.sets }).sets : [];

  function accountBar() {
    if (!session)
      return `<div class="community-account"><span>Sign in to share teams, rate and comment. Browsing is open to everyone.</span><a class="button-like" href="#/community/signin" data-icon="person_add">Sign in</a></div>`;
    return `<div class="community-account"><span>Signed in${profile ? ` as <b>@${esc(profile.username)}</b>` : ''}${isMod ? ' · moderator' : ''}</span>${isMod ? '<a class="button-like" href="#/community/moderation" data-icon="admin_panel_settings">Moderation</a>' : ''}<a class="button-like" href="#/community/account" data-icon="settings">Account</a><button type="button" id="cm-signout" data-icon="arrow_back">Sign out</button></div>`;
  }

  function signInView() {
    const mode = st.authMode;
    if (st.sent)
      return `<section class="panel narrow-panel"><h2>Check your email</h2><p>${esc(st.sent)}</p><button type="button" id="cm-back-signin">Back</button></section>`;
    const social = PROVIDERS.map(
      ([id, label]) =>
        `<button type="button" class="social-button" data-provider="${id}" data-icon="link">Continue with ${label}</button>`,
    ).join('');
    return `<section class="panel narrow-panel auth-panel">
      <div class="segmented" role="group" aria-label="Account"><button type="button" data-auth-mode="signin" class="${mode === 'signin' ? 'active' : ''}" aria-pressed="${mode === 'signin'}">Sign in</button><button type="button" data-auth-mode="signup" class="${mode === 'signup' ? 'active' : ''}" aria-pressed="${mode === 'signup'}">Create account</button><button type="button" data-auth-mode="forgot" class="${mode === 'forgot' ? 'active' : ''}" aria-pressed="${mode === 'forgot'}">Forgot password</button></div>
      <div class="social-list">${social}</div>
      <p class="auth-or"><span>or with email</span></p>
      <form id="cm-auth" class="auth-form" novalidate>
        <label>Email<input type="email" name="email" autocomplete="email" required maxlength="254"></label>
        ${mode !== 'forgot' ? `<label>Password<input type="password" name="password" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" required minlength="8" maxlength="72"></label>` : ''}
        ${mode === 'signup' ? `<p class="field-help">${PASSWORD_RULE}</p>` : ''}
        <label class="check"><input type="checkbox" name="keep"${keep() ? ' checked' : ''}> Keep me signed in on this device</label>
        <button type="submit" class="primary" data-icon="${mode === 'forgot' ? 'link' : 'check'}">${mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Email me a reset link'}</button>
      </form>
      <p class="field-help">Your email is only used to sign you in. Other players see your community name, never your email. Without “Keep me signed in”, you’re signed out when you close the page.</p>
    </section>`;
  }

  function usernameView() {
    return `<section class="panel narrow-panel"><h2>Choose your community name</h2><p>Shown next to the teams and comments you post.</p>
      <form id="cm-name" class="auth-form"><label>Name<input name="username" required minlength="3" maxlength="20" pattern="[a-z0-9_]{3,20}" autocomplete="nickname" autocapitalize="off" spellcheck="false" placeholder="e.g. hoenn_ace"></label><p class="field-help">3–20 characters: lower-case letters, numbers and _.</p><button type="submit" class="primary" data-icon="check">Save name</button></form></section>`;
  }

  function recoveryView() {
    return `<section class="panel narrow-panel"><h2>Set a new password</h2><form id="cm-newpass" class="auth-form"><label>New password<input type="password" name="password" autocomplete="new-password" required minlength="8" maxlength="72"></label><button type="submit" class="primary" data-icon="check">Save password</button></form></section>`;
  }

  function accountView() {
    if (!session) return signInView();
    return `<section class="panel narrow-panel"><h2>Account</h2>
      <dl class="facts"><dt>Email</dt><dd>${esc(session.user?.email || 'Signed in with a provider')}</dd><dt>Community name</dt><dd>${profile ? `@${esc(profile.username)}` : 'Not set'}</dd></dl>
      <form id="cm-name" class="auth-form"><label>Change name<input name="username" required minlength="3" maxlength="20" pattern="[a-z0-9_]{3,20}" value="${esc(profile?.username || '')}" autocapitalize="off" spellcheck="false"></label><button type="submit" data-icon="check">Save name</button></form>
      <h3>Delete account</h3><p class="field-help">Removes your sign-in and everything you posted: teams, ratings and comments. This can’t be undone.</p>
      <button type="button" class="danger" id="cm-delete-account" data-icon="delete">Delete my account</button></section>`;
  }

  function teamCard(t) {
    const sets = cleanSets(t);
    return `<li><a class="community-team" href="#/community/${esc(t.id)}"><span class="ct-mons">${sets.map(s => icon(speciesOf(s.species))).join('')}</span><span class="ct-main"><b>${esc(t.name)}</b><small>@${esc(t.username)} · ${when(t.created_at)}${t.format === 'doubles' ? ' · Doubles' : ''}${t.game_version ? ` · ${esc(t.game_version)}` : ''}</small></span><span class="ct-score">${stars(t.avg_stars, t.ratings)}<small>${t.comments} comment${t.comments === 1 ? '' : 's'}</small></span></a></li>`;
  }

  function feedView() {
    if (listKey() !== st.key && !st.loading) loadList();
    const filters = `<form class="filter-bar" id="cm-filters" aria-label="Filter shared teams">
      <label class="grow">Has this Pokémon<input type="search" name="q" value="${esc(st.q)}" list="cm-species" placeholder="e.g. Garchomp" autocomplete="off"></label>
      <label>Sort<select name="sort"><option value="top"${st.sort === 'top' ? ' selected' : ''}>Top rated</option><option value="new"${st.sort === 'new' ? ' selected' : ''}>Newest</option><option value="talked"${st.sort === 'talked' ? ' selected' : ''}>Most discussed</option></select></label>
      ${session ? `<label class="check"><input type="checkbox" name="mine"${st.mine ? ' checked' : ''}> Only my teams</label>` : ''}
    </form><datalist id="cm-species">${Object.values(app().catalog().species)
      .filter(s => s.dex)
      .map(s => `<option value="${esc(s.name)}">`)
      .join('')}</datalist>`;
    let body;
    if (st.error) body = `<p class="notice warning">${esc(st.error)}</p>`;
    else if (!st.list) body = '<p class="field-help">Loading teams…</p>';
    else if (!st.list.length)
      body = empty(
        st.q
          ? 'No shared teams with that Pokémon yet.'
          : 'No teams shared yet. Be the first: open the Team builder and choose Share to Community.',
      );
    else
      body = `<ul class="community-list">${st.list.map(teamCard).join('')}</ul>${st.more ? `<button type="button" id="cm-more" data-icon="keyboard_arrow_down"${st.loading ? ' disabled' : ''}>Show more</button>` : ''}`;
    return `${filters}${body}`;
  }

  function detailView(id) {
    if (!uuid(id)) return empty('That team link isn’t valid.');
    const d = st.detail.get(id);
    if (!d) {
      loadDetail(id);
      return '<p class="field-help">Loading the team…</p>';
    }
    if (d.loading) return '<p class="field-help">Loading the team…</p>';
    if (d.error) return `<p class="notice warning">${esc(d.error)}</p>`;
    const t = d.team;
    if (!t) return empty('This team was deleted or never existed.');
    const sets = cleanSets(t);
    const own = session?.user?.id === t.user_id;
    const setHtml = s => {
      const sp = speciesOf(s.species);
      const ability = s.ability ?? sp.abilities[s.abilitySlot || 0];
      const evs = s.evs.some(Boolean)
        ? ['HP', 'Atk', 'Def', 'SpA', 'SpD', 'Spe']
            .map((k, i) => (s.evs[i] ? `${s.evs[i]} ${k}` : ''))
            .filter(Boolean)
            .join(' / ')
        : '';
      return `<article class="panel mon-set"><header>${icon(sp)}<div><h3><a href="#/pokedex/${sp.id}">${esc(s.nickname || sp.name)}</a></h3>${app().typeTags(sp.types)}</div></header><dl class="facts"><dt>Level</dt><dd>${s.level}</dd><dt>Ability</dt><dd>${esc(named('abilities', ability))}</dd><dt>Item</dt><dd>${s.item ? esc(named('items', s.item)) : '–'}</dd><dt>Nature</dt><dd>${esc(app().natureLabel(s.nature))}</dd>${evs ? `<dt>EVs</dt><dd>${evs}</dd>` : ''}</dl><ul class="set-moves">${s.moves.map(m => `<li><a href="#/moves/${m}">${esc(named('moves', m))}</a></li>`).join('')}</ul></article>`;
    };
    const rate = session
      ? own
        ? '<p class="field-help">You can’t rate your own team.</p>'
        : `<div class="rate-row" role="group" aria-label="Your rating">${[1, 2, 3, 4, 5].map(i => `<button type="button" class="rate-star${d.mine >= i ? ' on' : ''}" data-rate="${i}" aria-pressed="${d.mine === i}" aria-label="${i} star${i === 1 ? '' : 's'}" data-icon="none">★</button>`).join('')}<small>${d.mine ? `You gave ${d.mine}` : 'Rate it'}</small></div>`
      : '<p class="field-help"><a href="#/community/signin">Sign in</a> to rate and comment.</p>';
    const comments = d.comments
      .map(
        c =>
          `<li><div class="comment-head"><b>@${esc(c.profiles?.username || 'someone')}</b><small>${when(c.created_at)}</small>${session?.user?.id === c.user_id ? `<button type="button" class="quiet" data-del-comment="${esc(c.id)}" data-icon="delete">Delete</button>` : session ? `<button type="button" class="quiet" data-report-comment="${esc(c.id)}" data-icon="flag">Report</button>${isMod ? `<button type="button" class="quiet" data-del-comment="${esc(c.id)}" data-icon="gavel">Remove</button>` : ''}` : ''}</div><p>${paragraphs(c.body)}</p></li>`,
      )
      .join('');
    return `<p><a href="#/community" class="icon-link" data-icon="arrow_back">All shared teams</a></p>
      <section class="panel wide"><div class="panel-heading"><h2>${esc(t.name)}</h2><span>@${esc(t.username)} · ${when(t.created_at)}${t.format === 'doubles' ? ' · Doubles' : ''}${t.game_version ? ` · Elite Redux ${esc(t.game_version)}` : ''}</span></div>
        ${t.description ? `<p>${paragraphs(t.description)}</p>` : ''}
        <div class="community-actions">${stars(t.avg_stars, t.ratings)}${rate}</div>
        <div class="actions-inline"><button type="button" class="primary" id="cm-import" data-icon="library_add">Copy to my teams</button><button type="button" id="cm-card" data-icon="share">Share as image</button><button type="button" id="cm-link" data-icon="link">Copy link</button>${own ? '<button type="button" class="danger" id="cm-delete-team" data-icon="delete">Delete team</button>' : session ? `<button type="button" id="cm-report-team" data-icon="flag">Report</button>${isMod ? '<button type="button" class="danger" id="cm-delete-team" data-icon="gavel">Delete as moderator</button>' : ''}` : ''}</div>
      </section>
      <div class="trainer-sets">${sets.map(setHtml).join('')}</div>
      ${sets.length < (t.sets?.length || 0) ? '<p class="field-help">Some Pokémon on this team don’t exist in the game version you’ve chosen, so they aren’t shown.</p>' : ''}
      <section class="panel wide"><div class="panel-heading"><h2>Comments</h2><span>${d.comments.length}</span></div>
        ${d.comments.length ? `<ul class="comment-list">${comments}</ul>` : '<p class="field-help">No comments yet.</p>'}
        ${session && profile ? `<form id="cm-comment" class="auth-form"><label>Add a comment<textarea name="body" rows="3" maxlength="1000" required></textarea></label><button type="submit" class="primary" data-icon="check">Post comment</button></form>` : session ? '<p class="field-help">Choose a community name to comment.</p>' : ''}
      </section>`;
  }

  // ---- Moderation (moderators only; the database refuses everyone else) -------------------
  const mod = { reports: null, log: null, loading: false, error: '' };
  async function loadModeration() {
    mod.loading = true;
    try {
      const [r, l] = await Promise.all([
        rest(
          'reports?select=id,reason,created_at,team_id,comment_id,profiles(username),teams(id,name),comments(id,body,team_id)&order=created_at.desc&limit=100',
        ),
        rest(
          'mod_log?select=action,target_type,detail,created_at,profiles(username)&order=id.desc&limit=30',
        ),
      ]);
      mod.reports = r.data || [];
      mod.log = l.data || [];
      mod.error = '';
    } catch (e) {
      mod.error = e.message;
    } finally {
      mod.loading = false;
      if (G.current()?.route === 'community') G.render();
    }
  }
  function moderationView() {
    if (!session) return signInView();
    if (!isMod) return empty('Moderation is only for moderators.');
    if (!mod.reports && !mod.loading && !mod.error) loadModeration();
    if (mod.error) return `<p class="notice warning">${esc(mod.error)}</p>`;
    if (!mod.reports) return '<p class="field-help">Loading reports…</p>';
    const rows = mod.reports
      .map(r => {
        const target = r.comments
          ? `Comment on <a href="#/community/${esc(r.comments.team_id)}">a team</a>: “${esc(r.comments.body.slice(0, 200))}”`
          : r.teams
            ? `Team <a href="#/community/${esc(r.teams.id)}">${esc(r.teams.name)}</a>`
            : 'Already deleted';
        const del = r.comments
          ? `<button type="button" class="danger" data-mod-del="comments" data-id="${esc(r.comments.id)}" data-icon="gavel">Remove comment</button>`
          : r.teams
            ? `<button type="button" class="danger" data-mod-del="teams" data-id="${esc(r.teams.id)}" data-icon="gavel">Remove team</button>`
            : '';
        return `<li><div class="comment-head"><b>@${esc(r.profiles?.username || 'someone')}</b><small>${when(r.created_at)}</small></div><p>${target}</p><p class="field-help">Reason: ${esc(r.reason)}</p><div class="actions-inline">${del}<button type="button" data-mod-dismiss="${esc(r.id)}" data-icon="check">Dismiss report</button></div></li>`;
      })
      .join('');
    const log = (mod.log || [])
      .map(
        l =>
          `<li><b>@${esc(l.profiles?.username || 'moderator')}</b> ${esc(l.action)} ${esc(l.target_type)}${l.detail?.name ? ` “${esc(l.detail.name)}”` : l.detail?.body ? ` “${esc(String(l.detail.body).slice(0, 80))}”` : l.detail?.reason ? ` (${esc(l.detail.reason)})` : ''} <small>${when(l.created_at)}</small></li>`,
      )
      .join('');
    return `<section class="panel wide"><div class="panel-heading"><h2>Open reports</h2><span>${mod.reports.length}</span></div>${rows ? `<ul class="comment-list">${rows}</ul>` : '<p class="field-help">No open reports.</p>'}</section>
      <section class="panel wide"><div class="panel-heading"><h2>Moderation log</h2><span>Last 30 actions</span></div>${log ? `<ul class="mod-log">${log}</ul>` : '<p class="field-help">Nothing yet.</p>'}<p class="field-help">Every moderator removal and dismissed report is recorded here automatically. Add or remove moderators in the Supabase dashboard.</p></section>`;
  }

  function shareView() {
    if (!session) {
      st.authMode = 'signin';
      return `<p class="notice">Sign in to share your team.</p>${signInView()}`;
    }
    if (!profile) return usernameView();
    const t = st.share || G.currentTeam?.();
    if (!t?.sets?.length)
      return empty('Your current team is empty. Add Pokémon in the Team builder first.');
    return `<section class="panel wide"><h2>Share “${esc(t.name)}”</h2><div class="mon-chips">${t.sets.map(s => `<span>${icon(speciesOf(s.species))}<span>${esc(s.nickname || speciesOf(s.species).name)}</span></span>`).join('')}</div>
      <form id="cm-share" class="auth-form"><label>Name<input name="name" value="${esc(t.name)}" required maxlength="40"></label><label>Description (optional)<textarea name="description" rows="4" maxlength="500" placeholder="How to use it, which fights it's for"></textarea></label><label>Format<select name="format"><option value="singles"${t.format !== 'doubles' ? ' selected' : ''}>Singles</option><option value="doubles"${t.format === 'doubles' ? ' selected' : ''}>Doubles</option></select></label><button type="submit" class="primary" data-icon="forum">Share to Community</button></form>
      <p class="field-help">Everyone can see shared teams, under your community name. You can delete it at any time.</p></section>`;
  }

  function render(r) {
    const intro = 'Teams shared by other players, with ratings and comments.';
    const id = r.id;
    let body;
    if (recovery && session) body = recoveryView();
    else if (session && profile === null && id !== 'account') body = usernameView();
    else if (id === 'signin') body = session ? feedView() : signInView();
    else if (id === 'account') body = accountView();
    else if (id === 'share') body = shareView();
    else if (id === 'moderation') body = moderationView();
    else if (id) body = detailView(id);
    else body = feedView();
    return page('Community', intro, `${accountBar()}${body}`);
  }

  // ---- Actions ------------------------------------------------------------------------------
  const busy = async (btn, fn) => {
    if (btn) btn.disabled = true;
    try {
      await fn();
    } catch (e) {
      notify(e.message, true);
    } finally {
      if (btn?.isConnected) btn.disabled = false;
    }
  };
  function bind(r) {
    const view = document.getElementById('guide');
    const $ = id => document.getElementById(id);
    $('cm-signout')?.addEventListener('click', signOut);
    view.querySelectorAll('[data-auth-mode]').forEach(b =>
      b.addEventListener('click', () => {
        st.authMode = b.dataset.authMode;
        G.render();
      }),
    );
    $('cm-back-signin')?.addEventListener('click', () => {
      st.sent = '';
      G.render();
    });
    view.querySelectorAll('[data-provider]').forEach(b =>
      b.addEventListener('click', () => {
        const kept = view.querySelector('#cm-auth [name="keep"]')?.checked;
        ls.set(KEEP, kept ? '1' : null);
        try {
          sessionStorage.setItem(
            RETURN,
            location.hash.includes('/share') ? '#/community/share' : '#/community',
          );
        } catch {}
        location.href = `${SB.url}/auth/v1/authorize?provider=${b.dataset.provider}&redirect_to=${encodeURIComponent(authPage())}`;
      }),
    );
    $('cm-auth')?.addEventListener('submit', e => {
      e.preventDefault();
      const f = e.currentTarget.elements;
      const email = f.email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        return notify('Enter a valid email address.', true);
      ls.set(KEEP, f.keep.checked ? '1' : null);
      busy(e.submitter, async () => {
        if (st.authMode === 'forgot') {
          await authApi(`recover?redirect_to=${encodeURIComponent(authPage())}`, {
            method: 'POST',
            auth: false,
            body: { email },
          });
          st.sent = `If there’s an account for ${email}, a reset link is on its way.`;
          return G.render();
        }
        const password = f.password.value;
        if (st.authMode === 'signup' && passwordProblem(password))
          throw new Error(passwordProblem(password));
        if (!password) throw new Error('Enter your password.');
        if (st.authMode === 'signup') {
          const { data } = await authApi(`signup?redirect_to=${encodeURIComponent(authPage())}`, {
            method: 'POST',
            auth: false,
            body: { email, password },
          });
          if (data?.access_token) {
            setSession(data);
            await loadUser();
          } else
            st.sent = `We sent a confirmation link to ${email}. Open it to finish creating your account.`;
          return G.render();
        }
        const { data } = await authApi('token?grant_type=password', {
          method: 'POST',
          auth: false,
          body: { email, password },
        });
        setSession(data);
        await loadUser();
        notify('Signed in.');
        if (r.id === 'signin') G.go('#/community');
        else G.render();
      });
    });
    $('cm-name')?.addEventListener('submit', e => {
      e.preventDefault();
      const username = e.currentTarget.elements.username.value.trim().toLowerCase();
      if (!/^[a-z0-9_]{3,20}$/.test(username))
        return notify('Names are 3–20 letters, numbers or _ (lower case).', true);
      busy(e.submitter, async () => {
        if (profile)
          await rest(`profiles?id=eq.${session.user.id}`, {
            method: 'PATCH',
            body: { username },
            headers: { Prefer: 'return=minimal' },
          });
        else
          await rest('profiles', {
            method: 'POST',
            body: { username },
            headers: { Prefer: 'return=minimal' },
          });
        profile = { username };
        syncHeader();
        st.key = '';
        notify(`You’re @${username}.`);
        G.render();
      });
    });
    $('cm-newpass')?.addEventListener('submit', e => {
      e.preventDefault();
      const password = e.currentTarget.elements.password.value;
      if (passwordProblem(password)) return notify(passwordProblem(password), true);
      busy(e.submitter, async () => {
        await authApi('user', { method: 'PUT', body: { password } });
        recovery = false;
        notify('Password changed.');
        G.render();
      });
    });
    $('cm-delete-account')?.addEventListener('click', e => {
      if (!confirm('Delete your account and everything you posted? This can’t be undone.')) return;
      busy(e.currentTarget, async () => {
        await rest('rpc/delete_my_account', { method: 'POST', body: {} });
        setSession(null);
        st.key = '';
        st.detail.clear();
        notify('Your account and posts were deleted.');
        G.go('#/community');
      });
    });
    // Feed
    const filters = $('cm-filters');
    if (filters) {
      let timer;
      filters.addEventListener('input', e => {
        if (e.target.name !== 'q') return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          st.q = e.target.value;
          loadList();
        }, 350);
      });
      filters.addEventListener('change', e => {
        if (e.target.name === 'sort') st.sort = e.target.value;
        if (e.target.name === 'mine') st.mine = e.target.checked;
        if (e.target.name === 'q') st.q = e.target.value;
        loadList();
      });
      filters.addEventListener('submit', e => e.preventDefault());
    }
    $('cm-more')?.addEventListener('click', () => {
      st.offset += PAGE_SIZE;
      loadList(true);
    });
    // Detail
    const id = r.id;
    const d = uuid(id) ? st.detail.get(id) : null;
    if (d?.team) {
      const t = d.team;
      $('cm-import')?.addEventListener('click', () => {
        try {
          const copy = G.importTeam({ name: t.name, format: t.format, sets: t.sets });
          notify(`“${copy.name}” is in your teams.`);
          G.go('#/team');
        } catch (e) {
          notify(e.message, true);
        }
      });
      $('cm-card')?.addEventListener('click', () => {
        const sets = cleanSets(t).map(s => ({
          ...s,
          ability: s.ability ?? speciesOf(s.species).abilities[s.abilitySlot || 0],
        }));
        window.ERTeamCard.open(sets, { title: `${t.name} by @${t.username}` });
      });
      $('cm-link')?.addEventListener('click', async () => {
        const url = `${location.origin}${location.pathname}#/community/${t.id}`;
        try {
          await navigator.clipboard.writeText(url);
          notify('Link copied.');
        } catch {
          prompt('Copy this link:', url);
        }
      });
      $('cm-delete-team')?.addEventListener('click', e => {
        if (!confirm(`Delete “${t.name}” from the Community? Ratings and comments go with it.`))
          return;
        busy(e.currentTarget, async () => {
          await rest(`teams?id=eq.${t.id}`, {
            method: 'DELETE',
            headers: { Prefer: 'return=minimal' },
          });
          st.detail.delete(t.id);
          st.key = '';
          notify('Team deleted.');
          G.go('#/community');
        });
      });
      const report = (body, label) =>
        busy(null, async () => {
          const reason = prompt(`What’s wrong with this ${label}? (spam, abuse, cheating…)`);
          if (!reason || !reason.trim()) return;
          await rest('reports', {
            method: 'POST',
            body: { ...body, reason: reason.trim().slice(0, 500) },
            headers: { Prefer: 'return=minimal' },
          });
          notify('Thanks. The report was sent.');
        });
      $('cm-report-team')?.addEventListener('click', () => report({ team_id: t.id }, 'team'));
      view
        .querySelectorAll('[data-report-comment]')
        .forEach(b =>
          b.addEventListener('click', () =>
            report({ comment_id: b.dataset.reportComment }, 'comment'),
          ),
        );
      view.querySelectorAll('[data-rate]').forEach(b =>
        b.addEventListener('click', () =>
          busy(b, async () => {
            const stars = +b.dataset.rate;
            const { data } = await rest(
              `ratings?team_id=eq.${t.id}&user_id=eq.${session.user.id}`,
              {
                method: 'PATCH',
                body: { stars },
                headers: { Prefer: 'return=representation' },
              },
            );
            if (!data?.length)
              await rest('ratings', {
                method: 'POST',
                body: { team_id: t.id, stars },
                headers: { Prefer: 'return=minimal' },
              });
            st.key = '';
            await loadDetail(t.id);
          }),
        ),
      );
      $('cm-comment')?.addEventListener('submit', e => {
        e.preventDefault();
        const body = e.currentTarget.elements.body.value.trim();
        if (!body) return;
        busy(e.submitter, async () => {
          await rest('comments', {
            method: 'POST',
            body: { team_id: t.id, body: body.slice(0, 1000) },
            headers: { Prefer: 'return=minimal' },
          });
          st.key = '';
          await loadDetail(t.id);
        });
      });
      view.querySelectorAll('[data-del-comment]').forEach(b =>
        b.addEventListener('click', () => {
          if (!confirm('Delete this comment?')) return;
          busy(b, async () => {
            await rest(`comments?id=eq.${b.dataset.delComment}`, {
              method: 'DELETE',
              headers: { Prefer: 'return=minimal' },
            });
            await loadDetail(t.id);
          });
        }),
      );
    }
    // Moderation
    view.querySelectorAll('[data-mod-del]').forEach(b =>
      b.addEventListener('click', () => {
        const kind = b.dataset.modDel === 'teams' ? 'teams' : 'comments';
        if (
          !confirm(
            `Remove this ${kind === 'teams' ? 'team' : 'comment'} for everyone? This is logged.`,
          )
        )
          return;
        busy(b, async () => {
          await rest(`${kind}?id=eq.${b.dataset.id}`, {
            method: 'DELETE',
            headers: { Prefer: 'return=minimal' },
          });
          st.key = '';
          st.detail.clear();
          notify('Removed.');
          await loadModeration();
        });
      }),
    );
    view.querySelectorAll('[data-mod-dismiss]').forEach(b =>
      b.addEventListener('click', () =>
        busy(b, async () => {
          await rest(`reports?id=eq.${b.dataset.modDismiss}`, {
            method: 'DELETE',
            headers: { Prefer: 'return=minimal' },
          });
          notify('Report dismissed.');
          await loadModeration();
        }),
      ),
    );
    // Share
    $('cm-share')?.addEventListener('submit', e => {
      e.preventDefault();
      const f = e.currentTarget.elements;
      const t = st.share || G.currentTeam();
      busy(e.submitter, async () => {
        const { data } = await rest('teams?select=id', {
          method: 'POST',
          body: {
            name: f.name.value.trim().slice(0, 40) || t.name,
            description: f.description.value.trim().slice(0, 500),
            format: f.format.value === 'doubles' ? 'doubles' : 'singles',
            game_version: String(app().version()).slice(0, 20),
            sets: t.sets,
          },
          headers: { Prefer: 'return=representation' },
        });
        st.share = null;
        st.key = '';
        notify('Shared. Others can now find, rate and comment on it.');
        G.go(`#/community/${data[0].id}`);
      });
    });
  }

  G.register('community', { title: () => 'Community', render, bind });
  window.ERCommunity = {
    startShare(team) {
      st.share = team;
      G.go('#/community/share');
    },
    ready,
  };
})();
