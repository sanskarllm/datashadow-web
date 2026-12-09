// Sign-in screens (sign in, create account, recovery, forced password change, open vault)
// and the "Account & users" page. Plugs its handlers into the app's action tables.
import { passwordProblem, passwordScore } from './auth.js';
import { readHeader } from './store.js';

export function installAccount(c) {
  const { session, vault, ui, app, $, VIEWS, ACT, FORMS, BIND, CHANGE, esc, icon, logo, toast, modal, avatar, timeAgo, startSession, renderView, seedEmployees, pickFileTypes, fmtBytes } = c;

  const pwFields = (label = 'Password') => `
    <label>${label}<input type="password" name="pass" required minlength="12" autocomplete="new-password" data-bind="pw" placeholder="At least 12 characters"></label>
    <div class="meter" id="meter"><i></i><i></i><i></i><i></i><span class="xs muted">Tip: four or five random words work well</span></div>
    <label>Confirm password<input type="password" name="pass2" required autocomplete="new-password"></label>`;
  const accountField = () => `<label>Account name<input name="account" required maxlength="64" autocomplete="organization" value="${esc(ui.auth.account || '')}" placeholder="e.g. Acme Corp"></label>`;
  const userField = (label = 'Username') => `<label>${label}<input name="username" required minlength="3" maxlength="64" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(ui.auth.username || '')}" placeholder="e.g. amara"></label>`;
  const codeBox = (code, name) => `<code class="bigcode" id="${name}">${esc(code)}</code><button type="button" class="btn sm" data-act="copy-code" data-v="${name}">Copy</button>`;

  const SCREENS = {
    signin: () => `
      <h2>Sign in</h2>
      <form data-form="signin" class="stack">
        ${accountField()}${userField()}
        <label>Password<input type="password" name="pass" required autocomplete="current-password"></label>
        <button class="btn dark block">${icon('lock')} Sign in</button>
      </form>
      <div class="row between sm links"><a href="#" data-act="auth-go" data-v="register">Create an account</a><a href="#" data-act="auth-go" data-v="recover">Forgot password?</a></div>`,

    register: () => `
      <h2>Create an account</h2>
      <p class="muted sm">You'll be the account's admin and can add other people later.</p>
      <form data-form="register" class="stack">
        ${accountField()}
        <label>Account holder's full name<input name="holderName" required maxlength="80" autocomplete="name" placeholder="e.g. Amara Nwosu"></label>
        ${userField()}${pwFields()}
        <button class="btn dark block">Create account</button>
      </form>
      <div class="row sm links"><a href="#" data-act="auth-go" data-v="signin">I already have an account</a></div>`,

    code: () => `
      <h2>Save your recovery code</h2>
      <p class="sm">If every admin forgets their password, this code is the <b>only</b> way back into your vault files. It's shown once and isn't stored anywhere in readable form.</p>
      <div class="codewrap">${codeBox(ui.auth.code, 'rcode')}</div>
      <p class="muted xs">Write it down or keep it in a password manager, away from your vault file.</p>
      <form data-form="code-saved" class="stack">
        <label class="check"><input type="checkbox" required> I've saved the recovery code</label>
        <button class="btn dark block">Continue</button>
      </form>`,

    recover: () => `
      <h2>Reset with recovery code</h2>
      <p class="muted sm">For admins. If you're a member, ask your admin to reset your password.</p>
      <form data-form="recover" class="stack">
        ${accountField()}${userField('Admin username')}
        <label>Recovery code<input name="code" required autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"></label>
        ${pwFields('New password')}
        <button class="btn dark block">Reset password</button>
      </form>
      <div class="row sm links"><a href="#" data-act="auth-go" data-v="signin">Back to sign in</a></div>`,

    mustchange: () => `
      <h2>Choose your own password</h2>
      <p class="muted sm">Welcome, ${esc(session.user.holderName)}. Your temporary password only works until you replace it.</p>
      <form data-form="mustchange" class="stack">${pwFields('New password')}<button class="btn dark block">Save and continue</button></form>
      <div class="row sm links"><a href="#" data-act="auth-signout">Sign out</a></div>`,

    vault: () => {
      const p = ui.pending, legacy = p && p.header.keyMode !== 'account';
      return `
      <div class="signed">${avatar({ name: session.user.holderName })}<div class="grow"><b>${esc(session.user.holderName)}</b><small>${session.isAdmin ? 'Admin' : 'Member'} · ${esc(session.account.name)}</small></div><button class="btn sm ghost" data-act="auth-signout">Sign out</button></div>
      <h2>Open your vault</h2>
      <form data-form="openvault" class="stack">
        <div class="dropzone ${p ? 'has' : ''}" id="dropzone" data-act="pick-file" role="button" tabindex="0">${icon(p ? 'lock' : 'upload', 24)}<div>${p
          ? `<b>${esc(p.file.name)}</b><small>${esc(p.header.account)} · saved ${p.header.savedAt ? esc(new Date(p.header.savedAt).toLocaleString()) : '—'} · ${fmtBytes(p.file.size)}</small>`
          : '<b>Choose your .dshr vault file</b><small>or drop it here. It stays on this computer.</small>'}</div></div>
        <input type="file" id="f-open" accept=".dshr" hidden data-change="open-file">
        ${legacy ? `<label>Passphrase for this older vault<input type="password" name="passphrase" required autocomplete="off"></label><p class="muted xs">It will be moved to your account key. Save it once to finish.</p>` : ''}
        <button class="btn dark block" ${p ? '' : 'disabled'}>${icon('lock')} Open vault</button>
      </form>
      <div class="or"><span>or</span></div>
      <form data-form="newvault" class="stack">
        <label class="check"><input type="checkbox" name="demo" ${ui.auth.noDemo ? '' : 'checked'}> Include a demo team, projects and tasks</label>
        <button class="btn block">${icon('plus')} Start a new vault</button>
      </form>`;
    },
  };

  function renderLock(msg = '', kind = 'err') {
    app.innerHTML = `
    <div class="lock">
      <div class="lock-card">
        <div class="brand big">${logo()}<div><b>DataShadow</b><small>Zero-trust HR & project workspace</small></div></div>
        <div id="lock-msg" role="alert">${msg ? `<div class="alert ${kind}">${esc(msg)}</div>` : ''}</div>
        ${SCREENS[ui.auth.screen]()}
      </div>
      <div class="lock-side">
        <p class="eyebrow">WHAT IS KEPT WHERE</p>
        <h2>Your team's records never leave this computer.</h2>
        <div class="split">
          <div><h3>${icon('cloud')} Account service</h3><ul><li>Account name, users' names and usernames</li><li>Who is an admin, and sign-in history</li><li>A one-way check of your password</li><li>Your vault key, locked with your password</li></ul></div>
          <div><h3>${icon('lock')} Only on this computer</h3><ul><li>Your actual password</li><li>The unlocked vault key</li><li>Every employee record, Aadhaar, salary, task and document</li><li>Your encrypted <code>.dshr</code> file</li></ul></div>
        </div>
      </div>
    </div>`;
    const dz = $('dropzone');
    if (dz) {
      dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); dz.click(); } });
      dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
      dz.addEventListener('dragleave', () => dz.classList.remove('over'));
      dz.addEventListener('drop', async (e) => {
        e.preventDefault();
        const file = e.dataTransfer.files[0];
        const item = e.dataTransfer.items?.[0];
        let handle = null;
        if (item?.getAsFileSystemHandle) try { handle = await item.getAsFileSystemHandle(); } catch { /* not supported */ }
        if (file) setPending(file, handle?.kind === 'file' ? handle : null);
      });
    }
    app.querySelector('.lock-card input:not([type=checkbox]):not([hidden])')?.focus();
  }
  const go = (screen, msg, kind) => { ui.auth.screen = screen; renderLock(msg, kind); };

  async function setPending(file, handle) {
    try { ui.pending = { file, handle, header: await readHeader(file) }; renderLock(); }
    catch (err) { ui.pending = null; renderLock(err.message); }
  }

  // Runs slow key work with the button disabled; errors keep what the person typed.
  async function busy(form, label, fn) {
    const btn = form.querySelector('button.dark') || form.querySelector('button');
    const html = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = label;
    try { await fn(); }
    catch (err) {
      const box = $('lock-msg');
      if (box) box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`;
      else toast(err.message, 'err');
    }
    if (btn.isConnected) { btn.disabled = false; btn.innerHTML = html; }
  }
  function newPassword(fd, words = []) {
    const pw = fd.get('pass');
    const problem = passwordProblem(pw, words);
    if (problem) throw new Error(problem);
    if (pw !== fd.get('pass2')) throw new Error('The two passwords are different.');
    return pw;
  }
  const remember = (fd) => { for (const k of ['account', 'username']) if (fd.get(k)) ui.auth[k] = String(fd.get(k)).trim(); };

  Object.assign(FORMS, {
    signin: (form, fd) => busy(form, 'Checking…', async () => {
      remember(fd);
      const password = fd.get('pass');
      await session.login({ account: ui.auth.account, username: ui.auth.username, password });
      if (session.user.mustChangePassword) { ui.auth.temp = password; go('mustchange'); } else go('vault');
    }),
    register: (form, fd) => busy(form, 'Creating your keys…', async () => {
      remember(fd);
      const holderName = String(fd.get('holderName')).trim();
      const password = newPassword(fd, [ui.auth.account, ui.auth.username, ...holderName.split(/\s+/)]);
      ui.auth.code = await session.register({ account: ui.auth.account, username: ui.auth.username, holderName, password });
      go('code');
    }),
    'code-saved': () => { ui.auth.code = null; go('vault'); },
    recover: (form, fd) => busy(form, 'Recovering…', async () => {
      remember(fd);
      const password = newPassword(fd, [ui.auth.account, ui.auth.username]);
      await session.recover({ account: ui.auth.account, username: ui.auth.username, code: fd.get('code'), password });
      go('signin', 'Password reset. Sign in with your new password.', 'okay');
    }),
    mustchange: (form, fd) => busy(form, 'Saving…', async () => {
      const password = newPassword(fd, [session.user.username, ...session.user.holderName.split(/\s+/)]);
      if (password === ui.auth.temp) throw new Error('Choose a password that is different from the temporary one.');
      await session.changePassword(ui.auth.temp, password);
      ui.auth.temp = null;
      go('vault');
    }),
    openvault: (form, fd) => busy(form, 'Decrypting…', async () => {
      const { file, handle } = ui.pending;
      const r = await vault.open(file, session, { handle, passphrase: fd.get('passphrase') || '' });
      ui.pending = null;
      startSession(r.upgraded ? `${file.name} opened. Save it to finish moving it to your account key.` : `${file.name} opened: ${vault.state.employees.length} people`);
    }),
    newvault: (form, fd) => busy(form, 'Creating…', async () => {
      const demo = !!fd.get('demo');
      await vault.create(session, demo ? seedEmployees() : []);
      startSession('Vault created in memory. Save it to a file before you close the tab.', demo);
    }),
    password: (form, fd) => busy(form, 'Saving…', async () => {
      const next = newPassword(fd, [session.user.username, session.account.name, ...session.user.holderName.split(/\s+/)]);
      await session.changePassword(fd.get('current'), next);
      toast('Password changed. Your other sessions were signed out.', 'ok');
      renderView();
    }),
    'add-user': (form, fd) => busy(form, 'Adding…', async () => {
      const username = String(fd.get('username')).trim(), holderName = String(fd.get('holderName')).trim();
      const temp = await session.addUser({ username, holderName, role: fd.get('role') });
      showTemp(holderName, username, temp);
      renderView();
    }),
  });

  function showTemp(name, username, temp) {
    modal(`<h2 class="serif">Temporary password for ${esc(name)}</h2>
      <p class="sm">Share this with them privately. It's shown once, and they must replace it when they first sign in.</p>
      <dl class="dl"><dt>Account</dt><dd>${esc(session.account.name)}</dd><dt>Username</dt><dd>${esc(username)}</dd></dl>
      <div class="codewrap">${codeBox(temp, 'tcode')}</div>
      <div class="row end"><button class="btn dark" data-act="close-modal">Done</button></div>`);
  }

  Object.assign(ACT, {
    'auth-go': (el) => go(el.dataset.v),
    'auth-signout': () => { session.signOut(); ui.pending = null; ui.auth = { screen: 'signin' }; renderLock(); },
    async 'pick-file'() {
      if (!('showOpenFilePicker' in window)) return $('f-open').click();
      try { const [h] = await window.showOpenFilePicker({ types: pickFileTypes }); await setPending(await h.getFile(), h); }
      catch (err) { if (err.name !== 'AbortError') renderLock(err.message); }
    },
    async 'copy-code'(el) { await navigator.clipboard.writeText($(el.dataset.v).textContent); el.textContent = 'Copied'; },
    async 'user-reset'(el) {
      const { u, n } = el.dataset;
      if (!confirm(`Reset the password for ${n}?\n\nTheir current password stops working and they are signed out.`)) return;
      showTemp(n, u, await session.resetUser(u));
      renderView();
    },
    async 'user-toggle'(el) { await session.updateUser(el.dataset.u, { disabled: el.dataset.v === '1' }); renderView(); },
    async 'user-unlock'(el) { await session.updateUser(el.dataset.u, { unlock: true }); renderView(); },
    async 'user-remove'(el) {
      if (!confirm(`Remove ${el.dataset.n} from this account?\n\nThey can no longer sign in.`)) return;
      await session.removeUser(el.dataset.u);
      renderView();
    },
    async 'new-recovery'() {
      if (!confirm('Create a new recovery code?\n\nThe old code stops working.')) return;
      const code = await session.newRecoveryCode();
      modal(`<h2 class="serif">New recovery code</h2><p class="sm">Shown once. The previous code no longer works.</p><div class="codewrap">${codeBox(code, 'rcode')}</div><div class="row end"><button class="btn dark" data-act="close-modal">I've saved it</button></div>`);
      renderView();
    },
  });

  BIND.pw = (el) => {
    const n = passwordScore(el.value), m = $('meter');
    m.dataset.n = n;
    m.querySelector('span').textContent = el.value ? passwordProblem(el.value) || ['', 'Okay', 'Good', 'Strong', 'Very strong'][n] : '';
  };
  CHANGE['open-file'] = (el) => { if (el.files[0]) setPending(el.files[0], null); };
  CHANGE['user-role'] = async (el) => {
    try { await session.updateUser(el.dataset.u, { role: el.value }); toast('Role updated', 'ok'); } catch (err) { toast(err.message, 'err'); }
    renderView();
  };

  CHANGE['log-filter'] = (el) => {
    const k = el.dataset.k;
    if (k) ui.log[k] = el.value;
    renderView();
  };

  const EVENTS = {
    'account.created': 'Account created', 'login.success': 'Signed in', 'login.failed': 'Wrong password', 'login.blocked': 'Sign-in blocked', 'user.locked': 'Locked for 15 minutes', logout: 'Signed out',
    'password.changed': 'Changed password', 'password.change_failed': 'Password change refused', 'user.created': 'Added user', 'user.removed': 'Removed user', 'user.disabled': 'Disabled user', 'user.enabled': 'Enabled user',
    'user.unlocked': 'Unlocked user', 'user.role_changed': 'Changed role', 'user.password_reset': 'Reset password', 'recovery.regenerated': 'New recovery code', 'recovery.failed': 'Wrong recovery code',
    'recovery.unlocked': 'Recovery code used', 'recovery.password_reset': 'Password reset by recovery',
  };

  // Enhanced account activity / logging state
  if (!ui.log) ui.log = { q: '', event: '', user: '', ok: '', limit: 50 };

  Object.assign(ACT, {
    'log-filter': (el) => {
      const k = el.dataset.k, v = el.value ?? el.dataset.v;
      if (k) ui.log[k] = v;
      if (el.dataset.reset) ui.log = { q: '', event: '', user: '', ok: '', limit: 50 };
      if (el.dataset.more) ui.log.limit = (ui.log.limit || 50) + 50;
      renderView();
    },
    'log-export': () => {
      const rows = [['When', 'User', 'Event', 'OK', 'Detail']];
      (ui.logFiltered || []).forEach(a => rows.push([new Date(a.ts).toISOString(), a.username || '', EVENTS[a.event] || a.event, a.ok, a.detail || '']));
      const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `account-activity-${session.account.slug}-${Date.now()}.csv`; a.click();
      URL.revokeObjectURL(url);
      toast('Activity log exported', 'ok');
    },
  });

  VIEWS.account = async () => {
    const me = session.user;
    let users = [], audit = [], error = '';
    if (session.isAdmin) {
      try { [{ users }, { audit }] = await Promise.all([session.call('GET', '/users'), session.call('GET', '/audit')]); } catch (err) { error = err.message; }
    }
    const state = (u) => (u.disabled ? '<span class="pill">Disabled</span>' : u.locked ? '<span class="pill st-on-leave">Locked</span>' : u.mustChangePassword ? '<span class="pill st-on-leave">Invited</span>' : '<span class="pill st-active">Active</span>');
    const row = (u) => {
      const self = u.username === me.username, d = `data-u="${esc(u.username)}" data-n="${esc(u.holderName)}"`;
      return `<tr><td><b>${esc(u.holderName)}</b>${self ? ' <span class="muted xs">you</span>' : ''}</td><td class="mono">${esc(u.username)}</td>
        <td>${self ? (u.role === 'admin' ? 'Admin' : 'Member') : `<select data-change="user-role" ${d} aria-label="Role for ${esc(u.holderName)}"><option value="member" ${u.role === 'member' ? 'selected' : ''}>Member</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option></select>`}</td>
        <td>${state(u)}</td><td>${timeAgo(u.lastLogin)}</td>
        <td><div class="row gap end">${self ? '' : `${u.locked ? `<button class="btn sm" data-act="user-unlock" ${d}>Unlock</button>` : ''}<button class="btn sm" data-act="user-reset" ${d}>Reset password</button><button class="btn sm ghost" data-act="user-toggle" ${d} data-v="${u.disabled ? 0 : 1}">${u.disabled ? 'Enable' : 'Disable'}</button><button class="btn sm ghost danger" data-act="user-remove" ${d}>Remove</button>`}</div></td></tr>`;
    };
    return `
    ${error ? `<div class="alert err">${esc(error)}</div>` : ''}
    <div class="grid2">
      <div class="card"><h3>${icon('key')} Your sign-in</h3>
        <dl class="dl"><dt>Account</dt><dd>${esc(session.account.name)}</dd><dt>Holder</dt><dd>${esc(me.holderName)}</dd><dt>Username</dt><dd>${esc(me.username)}</dd><dt>Role</dt><dd>${session.isAdmin ? 'Admin' : 'Member'}</dd><dt>Session</dt><dd>ends ${esc(new Date(session.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</dd><dt>Vault key ID</dt><dd><code>${esc(session.keyId)}</code></dd></dl>
        ${session.isAdmin ? '<button class="btn" data-act="new-recovery">Create a new recovery code</button>' : '<p class="muted sm">An admin manages users and can reset your password.</p>'}
      </div>
      <div class="card"><h3>Change password</h3>
        <form data-form="password" class="stack"><label>Current password<input type="password" name="current" required autocomplete="current-password"></label>${pwFields('New password')}<button class="btn dark">Change password</button></form>
      </div>
      ${session.isAdmin && !error ? `
      <div class="card span2"><h3>Users <span class="muted sm">everyone here can open this account's vault files</span></h3>
        <div class="tscroll"><table class="tbl"><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead><tbody>${users.map(row).join('')}</tbody></table></div>
        <form data-form="add-user" class="adduser"><label>Full name<input name="holderName" required maxlength="80" autocomplete="off"></label><label>Username<input name="username" required minlength="3" maxlength="64" autocomplete="off" autocapitalize="none"></label><label>Role<select name="role"><option value="member">Member</option><option value="admin">Admin</option></select></label><button class="btn dark">${icon('plus', 14)} Add user</button></form>
        <p class="muted xs">Admins manage users. Members have the same access to vault contents. Removing someone stops them signing in, but can't take back vault files they already opened.</p>
      </div>
      <div class="card span2"><h3>Account activity log <span class="muted sm">${audit.length} events kept</span></h3>
        ${(() => {
          const f = ui.log;
          const q = (f.q || '').toLowerCase();
          const filtered = audit.filter(a => {
            if (f.event && a.event !== f.event) return false;
            if (f.user && a.username !== f.user) return false;
            if (f.ok === '1' && !a.ok) return false;
            if (f.ok === '0' && a.ok) return false;
            if (q && !(`${a.username||''} ${a.event} ${a.detail||''}`.toLowerCase().includes(q))) return false;
            return true;
          });
          ui.logFiltered = filtered;
          const shown = filtered.slice(0, f.limit || 50);
          const usersSet = [...new Set(audit.map(a => a.username).filter(Boolean))].sort();
          const eventsSet = [...new Set(audit.map(a => a.event))].sort();
          const stats = {
            total: audit.length, shown: filtered.length,
            success: audit.filter(a => a.event === 'login.success').length,
            failed: audit.filter(a => a.event === 'login.failed' || a.event === 'login.blocked').length,
            last: audit[0]?.ts,
          };
          const rel = (ts) => timeAgo(ts);
          return `
          <div class="row gap wrap sm" style="margin-bottom:12px">
            <div class="stat"><b>${stats.total}</b><small>Total</small></div>
            <div class="stat"><b>${stats.success}</b><small>Logins</small></div>
            <div class="stat"><b>${stats.failed}</b><small>Failed</small></div>
            <div class="stat"><b>${stats.last ? rel(stats.last) : '—'}</b><small>Last</small></div>
          </div>
          <div class="row gap wrap" style="margin-bottom:10px; align-items:end">
            <label class="grow">Search<input type="search" data-change="log-filter" data-k="q" value="${esc(f.q)}" placeholder="user, event, detail…"></label>
            <label>Event<select data-change="log-filter" data-k="event"><option value="">All events</option>${eventsSet.map(e => `<option value="${esc(e)}" ${f.event===e?'selected':''}>${esc(EVENTS[e]||e)}</option>`).join('')}</select></label>
            <label>User<select data-change="log-filter" data-k="user"><option value="">All users</option>${usersSet.map(u => `<option value="${esc(u)}" ${f.user===u?'selected':''}>${esc(u)}</option>`).join('')}</select></label>
            <label>Status<select data-change="log-filter" data-k="ok"><option value="">Any</option><option value="1" ${f.ok==='1'?'selected':''}>Success</option><option value="0" ${f.ok==='0'?'selected':''}>Failed</option></select></label>
            <button class="btn sm" data-act="log-filter" data-reset="1">Reset</button>
            <button class="btn sm" data-act="log-export">Export CSV</button>
          </div>
          <div class="tscroll"><table class="tbl"><thead><tr><th>When</th><th>User</th><th>Event</th><th>Status</th><th>Detail</th></tr></thead>
          <tbody>${shown.map(a => `<tr><td title="${esc(new Date(a.ts).toISOString())}">${esc(new Date(a.ts).toLocaleString())}<br><small class="muted">${esc(rel(a.ts))}</small></td>
            <td class="mono">${esc(a.username || '—')}</td>
            <td>${esc(EVENTS[a.event] || a.event)}</td>
            <td class="${a.ok ? '' : 'bad'}">${a.ok ? '✓' : '✗'}</td>
            <td class="muted">${esc(a.detail || '')}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No matching events</td></tr>'}</tbody></table></div>
          <div class="row between sm" style="margin-top:8px">
            <span class="muted xs">Showing ${shown.length} of ${filtered.length} matching (${audit.length} total, capped at 300 server-side)</span>
            ${filtered.length > shown.length ? `<button class="btn sm" data-act="log-filter" data-more="1">Show more</button>` : ''}
          </div>`;
        })()}
      </div>` : ''}
    </div>`;
  };

  return renderLock;
}
