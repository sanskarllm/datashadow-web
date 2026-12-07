// DataShadow HR — UI. All data lives in memory (vault.state) and is saved only as an
// encrypted .dshr file the user downloads and re-opens next session. The AI features
// are a simulated LLM that runs locally; "send" actions are simulated and transmit nothing.
import { Vault, pickFileTypes } from './store.js';
import { Session } from './auth.js';
import { installAccount } from './accountui.js';
import { LEVELS, FIELD_SCHEMA, classifyRecord, scanText, verhoeffValid } from './classifier.js';
import * as T from './transforms.js';
import { searchEmployees } from './search.js';
import { extractProfile, toISODate, parseINR } from './extractor.js';
import { seedEmployees, SAMPLES } from './seed.js';
import { ensureWorkspace, projectStats, detectRisks, workload, refreshInbox, briefingDraft, liveTasks, STATUSES, PRIORITIES, COLORS, uid, isoIn, daysUntil, shortDate } from './workspace.js';
import { respond } from './assistant.js';
import { TASKS, PLACES, decide } from './decide.js';
import { compareWithMarket, results as marketResults, missingGroups } from './market.js';

const vault = new Vault();
const session = new Session();
const ui = {
  auth: { screen: 'signin' }, pending: null, page: 'dashboard', param: null,
  query: '', dept: '', status: '', taskTab: 'all', inboxTab: 'all', editing: null,
  revealed: new Set(), intake: { text: '', result: null }, scan: '',
  chat: [], usedActions: new Set(), assign: null, lastActive: Date.now(),
};
const app = document.getElementById('app');
const $ = (id) => document.getElementById(id);
const S = () => vault.state;

// ------------------------------------------------------------------ helpers
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lvl = (n) => `<span class="lvl lvl-${n}">${LEVELS[n]}</span>`;
const emps = () => S().employees;
const byId = (id) => emps().find((e) => e.id === id);
const prj = (id) => S().projects.find((p) => p.id === id);
const first = (n = '') => n.split(' ')[0];
const initials = (n = '') => n.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
const pct = (x) => `${Math.round(x * 100)}%`;
const hue = (s = '?') => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
function timeAgo(ts) {
  if (!ts) return 'never';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
const fmtDate = (s) => { const d = T.toDate(s); return d ? d.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: s.length > 7 ? 'numeric' : undefined }) : '—'; };
const fmtYM = (s) => { const d = T.toDate(s); return d ? d.toLocaleDateString('en-IN', { year: 'numeric', month: 'short' }) : ''; };
const statusPill = (s) => `<span class="pill st-${esc(s || 'active')}">${esc((s || 'active').replace('-', ' '))}</span>`;
const avatar = (e, cls = '') => e ? `<span class="av ${cls}" style="--h:${hue(e.name)}" title="${esc(e.name)}">${esc(initials(e.name))}</span>` : `<span class="av ${cls} none" title="Unassigned">?</span>`;
const avStack = (list, max = 3) => `<span class="avstack">${list.slice(0, max).map((e) => avatar(e, 'sm')).join('')}${list.length > max ? `<span class="av sm more">+${list.length - max}</span>` : ''}</span>`;
const healthBadge = (h) => `<span class="health h-${h.toLowerCase().replace(/\s+/g, '-')}">${esc(h)}</span>`;
const prio = (p) => `<span class="prio p-${p}">${p}</span>`;
const pdot = (p, sm = '') => `<span class="pdot ${sm}" style="background:${p?.color || '#9ca3af'}"></span>`;

const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  board: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v10"/>',
  tasks: '<path d="M10 6h11M10 12h11M10 18h11M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>',
  people: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  sparkle: '<path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  id: '<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="8" cy="12" r="2.5"/><path d="M14 10h5M14 14h3"/>',
  doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3M18 5l2 2"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>',
  scale: '<path d="M12 3v18M7 21h10M4 7h16M4 7l-2.5 6a3 3 0 0 0 5 0zM20 7l-2.5 6a3 3 0 0 0 5 0z"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
  cloud: '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
  cpu: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/>',
  alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<path d="M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  checkc: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  circle: '<circle cx="12" cy="12" r="9"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  review: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>',
  send: '<path d="m22 2-7 20-4-9-9-4zM22 2 11 13"/>',
  chev: '<path d="m9 18 6-6-6-6"/>',
  filter: '<path d="M22 3H2l8 9.46V19l4 2v-8.54z"/>',
};
const icon = (n, s = 16) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const STATUS_ICON = { todo: ['circle', 'var(--muted2)'], 'in-progress': ['clock', '#f59e0b'], review: ['review', '#8b5cf6'], done: ['checkc', '#10b981'] };
const logo = () => `<span class="logo"><svg viewBox="0 0 32 32" width="18" height="18"><circle cx="16" cy="16" r="11" fill="none" stroke="currentColor" stroke-width="3"/><path d="M16 5a11 11 0 0 1 0 22z" fill="currentColor"/></svg></span>`;

function toast(msg, kind = 'info') {
  const box = $('toasts') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'toasts' }));
  const t = Object.assign(document.createElement('div'), { className: `toast ${kind}`, innerHTML: esc(msg) });
  box.appendChild(t);
  setTimeout(() => t.classList.add('out'), 3800);
  setTimeout(() => t.remove(), 4300);
}

function highlight(text, findings) {
  let out = '', i = 0;
  for (const f of findings) {
    out += esc(text.slice(i, f.start));
    out += `<mark class="hl hl-${f.level}" title="${esc(f.label)} · ${LEVELS[f.level]}">${esc(text.slice(f.start, f.end))}</mark>`;
    i = f.end;
  }
  return out + esc(text.slice(i));
}

function mdLite(src) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
  let html = '', list = false, quote = [];
  const flushQ = () => { if (quote.length) { html += `<blockquote>${mdLite(quote.join('\n'))}</blockquote>`; quote = []; } };
  for (const l of String(src || '').split('\n')) {
    if (l.startsWith('>')) { if (list) { html += '</ul>'; list = false; } quote.push(l.replace(/^> ?/, '')); continue; }
    flushQ();
    if (/^- /.test(l)) { if (!list) { html += '<ul>'; list = true; } html += `<li>${inline(l.slice(2))}</li>`; continue; }
    if (list) { html += '</ul>'; list = false; }
    if (l.startsWith('### ')) html += `<h4>${inline(l.slice(4))}</h4>`;
    else if (!l.trim()) html += '<div class="sp"></div>';
    else html += `<p>${inline(l)}</p>`;
  }
  flushQ();
  if (list) html += '</ul>';
  return html;
}

// Every mutation: audit trail + "unsaved changes".
function changed(action, detail = '') {
  S().audit.unshift({ ts: Date.now(), action, detail });
  S().audit = S().audit.slice(0, 500);
  vault.dirty = true;
  renderChrome();
}
function addActivity(text, ai = false) {
  S().activity.unshift({ ts: Date.now(), text, ai });
  S().activity = S().activity.slice(0, 200);
}

function normalizeEmployee(raw) {
  const now = new Date().toISOString();
  return {
    id: raw.id || uid('emp'),
    name: String(raw.name || '').trim(),
    role: raw.role || '', department: raw.department || '', status: raw.status || 'active',
    joinDate: toISODate(raw.joinDate) || '', exitDate: toISODate(raw.exitDate) || '',
    email: raw.email || '', phone: raw.phone || '', dob: toISODate(raw.dob) || '',
    address: raw.address || '', city: raw.city || T.cityFromAddress(raw.address || ''),
    aadhaar: raw.aadhaar ? String(raw.aadhaar).replace(/\D/g, '').replace(/(\d{4})(\d{4})(\d{4})/, '$1 $2 $3') : '',
    pan: String(raw.pan || '').toUpperCase(), bankAccount: String(raw.bankAccount || '').replace(/\D/g, ''), ifsc: String(raw.ifsc || '').toUpperCase(),
    salary: typeof raw.salary === 'number' ? raw.salary : parseINR(raw.salary) || null,
    skills: Array.isArray(raw.skills) ? raw.skills : String(raw.skills || '').split(/[;,|]/).map((s) => s.trim()).filter(Boolean),
    workHistory: Array.isArray(raw.workHistory) ? raw.workHistory : [],
    projects: Array.isArray(raw.projects) ? raw.projects : String(raw.projects || '').split(/;/).map((s) => s.trim()).filter(Boolean).map((s) => {
      const m = /^(.*?)\s*\((active|completed|on-hold)\)\s*$/i.exec(s);
      return { name: m ? m[1] : s, role: '', status: m ? m[2].toLowerCase() : 'active' };
    }),
    emergencyContact: raw.emergencyContact || '', notes: raw.notes || '',
    createdAt: raw.createdAt || now, updatedAt: now,
  };
}

// ------------------------------------------------------------------ session start
function startSession(msg, demo = false) {
  ensureWorkspace(S(), { demo });
  S().owner = session.user.holderName;
  S().signature ||= S().owner;
  ui.revealed.clear();
  ui.chat = [];
  ui.usedActions.clear();
  ui.lastActive = Date.now();
  renderShell();
  if (!location.hash || location.hash === '#/' || location.hash === '#') location.hash = '#/dashboard';
  else route();
  toast(msg, 'ok');
}

// ------------------------------------------------------------------ shell
const NAV = [
  ['dashboard', 'Dashboard', 'dashboard'],
  ['board', 'Board', 'board'],
  ['tasks', 'Tasks', 'tasks'],
  ['team', 'Team', 'people'],
  ['inbox', 'Inbox', 'inbox'],
  ['assistant', 'AI Assistant', 'sparkle'],
];
const NAV_HR = [
  ['people', 'People records', 'id'],
  ['documents', 'Document intake', 'doc'],
  ['market', 'Market pay', 'scale'],
  ['privacy', 'Privacy & data', 'shield'],
  ['account', 'Account & users', 'key'],
];
const unread = () => S().inbox.filter((n) => !n.read).length;

function renderShell() {
  app.innerHTML = `
  <div class="shell">
    <aside class="side" id="side"></aside>
    <div class="main">
      <header class="top">
        <div class="ttl"><h1 id="pg-title"></h1><p id="pg-sub"></p></div>
        <div class="search-wrap">
          ${icon('search', 15)}
          <input id="gsearch" placeholder="Search people, tasks, projects…" autocomplete="off" spellcheck="false">
          <kbd>/</kbd>
          <div id="gresults" class="gresults"></div>
        </div>
        <a class="icon-btn bell" href="#/inbox" id="bell" title="Inbox">${icon('bell', 18)}</a>
        <button class="btn" data-act="reset-ask" title="Clear everything and load a saved file">${icon('reset', 14)} Reset</button>
        <div id="filestatus" class="filestatus"></div>
        <button class="btn dark" data-act="new-task">${icon('plus', 14)} New task</button>
      </header>
      <section id="view" class="view"></section>
    </div>
  </div>
  <div id="drawer"></div><div id="modal"></div><div id="toasts"></div>`;
  wireSearch();
  renderChrome();
}

function renderSide() {
  const side = $('side');
  if (!side) return;
  const n = unread();
  const link = ([id, label, ic]) => `<a href="#/${id}" class="${ui.page === id ? 'active' : ''}">${icon(ic, 15)}<span>${label}</span>${id === 'inbox' && n ? `<span class="badge-n">${n}</span>` : ''}${id === 'assistant' ? '<span class="badge-llm">LLM</span>' : ''}</a>`;
  const owner = S().owner || vault.env.account;
  side.innerHTML = `
    <div class="brand">${logo()}<b>DataShadow</b></div>
    <div class="side-scroll">
      <p class="side-h">WORKSPACE</p>
      <nav>${NAV.map(link).join('')}</nav>
      <p class="side-h">PEOPLE & PRIVACY</p>
      <nav>${NAV_HR.map(link).join('')}</nav>
      <p class="side-h">PROJECTS</p>
      <nav class="plist-nav">
        ${S().projects.map((p) => `<a href="#/board/${p.id}" class="${ui.page === 'board' && ui.param === p.id ? 'active' : ''}">${pdot(p)}<span class="ell">${esc(p.name)}</span></a>`).join('')}
        <a href="#" data-act="new-project" class="faint">${icon('plus', 14)}<span>New project</span></a>
      </nav>
    </div>
    <div class="side-foot">
      <a href="#/settings" class="${ui.page === 'settings' ? 'active' : ''}">${icon('gear', 15)}<span>Vault & settings</span></a>
      <div class="me">
        <span class="av" style="--h:${hue(owner)}">${esc(initials(owner))}</span>
        <div class="grow"><b class="ell">${esc(owner)}</b><small class="ell">${session.isAdmin ? 'Admin' : 'Member'} · ${esc(vault.env.account)}</small></div>
        <button class="icon-btn" data-act="lock" title="Sign out & close vault">${icon('lock', 15)}</button>
      </div>
    </div>`;
}

const PAGE_META = {
  dashboard: () => { const h = new Date().getHours(); return ['Dashboard', `Good ${h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'}, ${first(S().owner || vault.env.account)}. Here's your week at a glance.`]; },
  board: () => { const p = prj(ui.param); return [p ? p.name : 'Board', p ? p.description || 'Project board' : 'Drag cards between columns to update status']; },
  tasks: () => { const t = liveTasks(S()); return ['My Tasks', `${t.length} tasks across ${new Set(t.map((x) => x.projectId)).size} projects`]; },
  team: () => ['Team', `${emps().filter((e) => e.status === 'active').length} active members · hover a card to assign`],
  inbox: () => ['Inbox', `${unread()} unread · AI-drafted messages and reminders`],
  assistant: () => ['AI Assistant', 'Simulated LLM that runs in this tab · 0 bytes sent'],
  people: () => ['People records', 'HR records with sensitive fields masked'],
  documents: () => ['Document intake', 'Extract profiles from resumes and joining forms locally'],
  market: () => ['Market pay', 'Compare salaries with the market without sending a salary'],
  privacy: () => ['Privacy & data', 'Classification, egress log and the cloud\'s view'],
  account: () => ['Account & users', `${session.account?.name} · signed in as ${session.user?.username}`],
  settings: () => ['Vault & settings', 'Encryption, file and session'],
};

function renderChrome() {
  if (!vault.state) return;
  renderSide();
  const [t, s] = (PAGE_META[ui.page] || PAGE_META.dashboard)();
  if ($('pg-title')) { $('pg-title').textContent = t; $('pg-sub').textContent = s; }
  const bell = $('bell');
  if (bell) bell.classList.toggle('dot', unread() > 0);
  const el = $('filestatus');
  if (el) {
    el.innerHTML = vault.dirty
      ? `<button class="chip warn" data-act="save" title="Changes exist only in memory. Click to save the encrypted vault file.">● Unsaved · Save</button>`
      : `<button class="chip ok" data-act="save" title="${esc(vault.fileName || '')}">${icon('check', 12)} Saved ${timeAgo(vault.savedAt)}</button>`;
  }
}

function wireSearch() {
  const input = $('gsearch'), box = $('gresults');
  const draw = () => {
    const q = input.value.trim();
    if (!q) { box.classList.remove('open'); return; }
    const people = searchEmployees(emps(), q).slice(0, 5);
    const lq = q.toLowerCase();
    const tasks = liveTasks(S()).filter((t) => t.title.toLowerCase().includes(lq) || (t.tag || '').includes(lq)).slice(0, 5);
    const projects = S().projects.filter((p) => p.name.toLowerCase().includes(lq)).slice(0, 3);
    box.innerHTML = (people.length || tasks.length || projects.length) ? `
      ${people.length ? `<p class="gh">PEOPLE</p>${people.map((r) => `<a href="#" class="gr" data-act="open-emp" data-id="${r.emp.id}">${avatar(r.emp, 'sm')}<div><b>${esc(r.emp.name)}</b><small>${esc(r.emp.role)} · matched ${esc(r.matched.join(', '))}</small></div></a>`).join('')}` : ''}
      ${tasks.length ? `<p class="gh">TASKS</p>${tasks.map((t) => `<a href="#" class="gr" data-act="edit-task" data-id="${t.id}">${icon(STATUS_ICON[t.status][0], 15)}<div><b>${esc(t.title)}</b><small>${esc(prj(t.projectId)?.name)}</small></div>${prio(t.priority)}</a>`).join('')}` : ''}
      ${projects.length ? `<p class="gh">PROJECTS</p>${projects.map((p) => `<a href="#/board/${p.id}" class="gr">${pdot(p)}<div><b>${esc(p.name)}</b></div>${healthBadge(projectStats(S(), p).health)}</a>`).join('')}` : ''}`
      : `<div class="gr empty">No matches. Search runs locally.</div>`;
    box.classList.add('open');
  };
  input.addEventListener('input', draw);
  input.addEventListener('focus', draw);
  input.addEventListener('blur', () => setTimeout(() => box.classList.remove('open'), 180));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { ui.query = input.value.trim(); location.hash = '#/people'; renderView(); input.blur(); }
    if (e.key === 'Escape') { input.value = ''; input.blur(); }
  });
}

// ------------------------------------------------------------------ routing
function route() {
  if (!vault.unlocked) return;
  const [, page = 'dashboard', param] = (location.hash || '#/dashboard').split('/');
  ui.page = page;
  ui.param = param ? decodeURIComponent(param) : null;
  renderChrome();
  renderView();
}

async function renderView() {
  const view = $('view');
  if (!view || !vault.state) return;
  const page = ui.page;
  const html = await (VIEWS[page] || VIEWS.dashboard)();
  if (ui.page !== page || !vault.state) return;
  view.innerHTML = html;
  view.dataset.page = page;
  if (page === 'assistant') { const m = $('msgs'); if (m) m.scrollTop = m.scrollHeight; }
}
function refresh() {
  renderChrome();
  renderView();
  const d = document.querySelector('.drawer');
  if (d) openDrawer(d.dataset.id, false);
}

// ------------------------------------------------------------------ views
const kpi = (label, value, sub, color) => `<div class="kpi"><small>${esc(label)}</small><b>${value}</b><span>${sub}</span><i style="background:${color}"></i></div>`;

function projectCard(p) {
  const s = projectStats(S(), p);
  return `<a class="pcard" href="#/board/${p.id}">
    <div class="pc-h">${pdot(p)}<b class="ell">${esc(p.name)}</b>${healthBadge(s.health)}</div>
    <p class="pc-d">${esc(p.description || 'No description')}</p>
    <div class="pc-m"><span>${s.done} of ${s.total} tasks</span><span>${pct(s.progress)}</span></div>
    <div class="prog"><i style="width:${s.progress * 100}%;background:${p.color}"></i></div>
    <div class="pc-f">${avStack(s.members)}<span class="mono muted">${icon('cal', 12)} ${shortDate(p.due)}</span></div>
  </a>`;
}

function taskCard(t) {
  const p = prj(t.projectId), e = byId(t.assigneeId), n = daysUntil(t.due);
  return `<div class="tcard" draggable="true" data-task="${t.id}" data-act="edit-task" data-id="${t.id}">
    <div class="tc-p mono">${pdot(p, 'sm')}${esc(p?.name || '—')}</div>
    <div class="tc-t">${esc(t.title)}</div>
    ${t.tag ? `<span class="tagc mono">${esc(t.tag)}</span>` : ''}
    <div class="tc-f">${avatar(e, 'sm')}<span class="grow"></span>${prio(t.priority)}<span class="mono due ${t.status !== 'done' && n < 0 ? 'late' : ''}">${shortDate(t.due)}</span></div>
  </div>`;
}

const VIEWS = {
  dashboard() {
    const st = S();
    const live = st.projects.map((p) => ({ p, s: projectStats(st, p) })).filter((x) => x.s.health !== 'Done');
    const risks = detectRisks(st).filter((r) => r.sev >= 2);
    const open = liveTasks(st).filter((t) => t.status !== 'done');
    const soon = open.filter((t) => { const n = daysUntil(t.due); return n !== null && n <= 7; }).length;
    const team = emps().filter((e) => e.status === 'active');
    const avg = live.length ? live.reduce((a, x) => a + x.s.progress, 0) / live.length : 0;
    const dueQ = live.filter((x) => x.s.daysLeft !== null && x.s.daysLeft <= 90).length;
    const A = T.computeAnalytics(emps());
    const dups = T.findDuplicates(emps());
    const deadlines = [...live].sort((a, b) => (a.p.due || '').localeCompare(b.p.due || ''));
    return `
    ${vault.dirty && !vault.fileName ? `<div class="banner warn">${icon('alert', 15)}<span><b>Not saved yet.</b> This vault only exists in this tab's memory.</span><button class="btn sm" data-act="save">Save vault file</button></div>` : ''}
    ${risks.length ? `<div class="banner ai">${icon('sparkle', 15)}<span><b>AI detected ${risks.length} issue${risks.length > 1 ? 's' : ''}:</b> ${esc(risks.slice(0, 3).map((r) => r.short).join(', '))}${risks.length > 3 ? ` and ${risks.length - 3} more` : ''}.</span><a href="#" data-act="ask" data-v="What are the risks?">Ask AI ${icon('chev', 13)}</a></div>` : ''}
    <div class="kpis">
      ${kpi('TOTAL PROJECTS', live.length, `${dueQ} due this quarter`, '#7c3aed')}
      ${kpi('ACTIVE TASKS', open.length, `${soon} due within 7 days`, '#0891b2')}
      ${kpi('TEAM MEMBERS', team.length, `${A.onLeave} on leave · ${A.exited} exited`, '#059669')}
      ${kpi('AVG. COMPLETION', pct(avg), `${liveTasks(st).filter((t) => t.status === 'done').length} tasks done`, '#d97706')}
    </div>
    <div class="dash">
      <div class="dash-main">
        <div class="sec-h"><h2>Active Projects</h2><a href="#/board">View board ${icon('chev', 13)}</a></div>
        <div class="pcards">${live.map((x) => projectCard(x.p)).join('') || `<div class="empty card">No projects yet. <a href="#" data-act="new-project">Create one</a></div>`}</div>
        <div class="sec-h"><h2>People</h2><a href="#/team">View team ${icon('chev', 13)}</a></div>
        <div class="mini3">
          <div class="card"><h3>Work anniversaries</h3>${A.anniversaries.length ? `<ul class="rows">${A.anniversaries.slice(0, 4).map((a) => `<li><a href="#" data-act="open-emp" data-id="${a.e.id}">${avatar(a.e, 'sm')}<span><b>${esc(a.e.name)}</b><small>${a.years} yr${a.years > 1 ? 's' : ''} · ${a.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small></span></a><span class="mono muted">${a.days ? `${a.days}d` : 'today'}</span></li>`).join('')}</ul>` : '<p class="muted sm">None in the next 90 days.</p>'}</div>
          <div class="card"><h3>Identity checks</h3>${dups.length ? dups.map((g) => `<p class="sm">${icon('alert', 13)} ${g.ids.map((i) => `<a href="#" data-act="open-emp" data-id="${i}">${esc(byId(i)?.name)}</a>`).join(' ↔ ')} share the same ${esc(g.kinds.join(' & '))}.</p>`).join('') : '<p class="muted sm">No duplicate Aadhaar, PAN or email found.</p>'}<p class="muted xs">Checked locally across ${emps().length} records.</p></div>
          <div class="card"><h3>Where your data lives</h3>
            <div class="where2"><span><i class="g"></i>Tab memory</span><span><i class="b"></i>${esc(vault.fileName || '.dshr file (not saved yet)')}</span><span><i class="p"></i>Netlify: sign-in details & encrypted key</span></div>
            <a href="#/privacy" class="sm">See egress log ${icon('chev', 12)}</a></div>
        </div>
      </div>
      <aside class="dash-side">
        <div class="sec-h"><h2>Recent Activity</h2></div>
        <div class="card flush"><ul class="feed">${st.activity.slice(0, 7).map((a) => `<li class="${a.ai ? 'ai' : ''}">${a.ai ? icon('sparkle', 13) : '<span class="fdot"></span>'}<div><span>${esc(a.text)}</span><small class="mono">${timeAgo(a.ts)}</small></div></li>`).join('') || '<li class="muted">No activity yet.</li>'}</ul></div>
        <div class="sec-h"><h2>Deadlines</h2></div>
        <div class="card flush"><ul class="dl-list">${deadlines.map(({ p, s }) => `<li><a href="#/board/${p.id}">${pdot(p)}<span class="ell">${esc(p.name)}</span></a><span class="mono dchip ${s.daysLeft !== null && s.daysLeft <= 14 ? 'soon' : ''}">${shortDate(p.due)}</span></li>`).join('') || '<li class="muted">—</li>'}</ul></div>
      </aside>
    </div>`;
  },

  board() {
    const p = prj(ui.param);
    const tasks = liveTasks(S()).filter((t) => !p || t.projectId === p.id);
    const deferred = S().tasks.filter((t) => t.deferred && (!p || t.projectId === p.id)).length;
    const s = p ? projectStats(S(), p) : null;
    return `
    <div class="board-top">
      <div class="chips scroll">
        <a href="#/board" class="fchip ${!p ? 'on' : ''}">All projects</a>
        ${S().projects.map((x) => `<a href="#/board/${x.id}" class="fchip ${p?.id === x.id ? 'on' : ''}">${pdot(x, 'sm')}${esc(x.name)}</a>`).join('')}
      </div>
      ${p ? `<div class="row gap">${healthBadge(s.health)}<span class="mono muted sm">${s.done}/${s.total} done · due ${shortDate(p.due)}</span>${avStack(s.members, 5)}<button class="btn sm" data-act="edit-project" data-id="${p.id}">${icon('edit', 13)} Edit</button></div>` : ''}
    </div>
    ${deferred ? `<p class="muted sm">${deferred} task(s) deferred to Phase 2 and hidden. <a href="#" data-act="restore-deferred" data-id="${p?.id || ''}">Restore</a></p>` : ''}
    <div class="kanban">
      ${STATUSES.map(([k, label, color]) => {
        const list = tasks.filter((t) => t.status === k);
        return `<div class="col" data-col="${k}">
          <div class="col-h"><span class="pdot" style="background:${color}"></span><b>${label}</b><span class="cnt mono">${list.length}</span></div>
          <div class="col-b">${list.map(taskCard).join('')}</div>
          <button class="addtask" data-act="new-task" data-status="${k}" data-project="${p?.id || ''}">${icon('plus', 13)} Add task</button>
        </div>`;
      }).join('')}
    </div>`;
  },

  tasks() {
    const all = liveTasks(S());
    const order = { todo: 0, 'in-progress': 1, review: 2, done: 3 };
    const list = all.filter((t) => ui.taskTab === 'all' || t.status === ui.taskTab).sort((a, b) => order[a.status] - order[b.status] || (a.due || '').localeCompare(b.due || ''));
    return `
    <div class="row between tabs-row">
      <div class="seg flat">${[['all', 'All tasks'], ...STATUSES.map(([k, l]) => [k, l])].map(([k, l]) => `<button class="${ui.taskTab === k ? 'on' : ''}" data-act="task-tab" data-v="${k}">${l}</button>`).join('')}</div>
      <span class="mono muted sm">${icon('filter', 12)} ${list.length} tasks</span>
    </div>
    <div class="card flush">
      <div class="trow th mono"><span></span><span>TASK</span><span>PROJECT</span><span>PRIORITY</span><span></span><span>DUE</span></div>
      ${list.map((t) => {
        const p = prj(t.projectId), e = byId(t.assigneeId), n = daysUntil(t.due);
        const [ic, col] = STATUS_ICON[t.status];
        return `<div class="trow ${t.status === 'done' ? 'done' : ''}" data-act="edit-task" data-id="${t.id}">
          <button class="sbtn" style="color:${col}" data-act="cycle-status" data-id="${t.id}" title="Change status">${icon(ic, 16)}</button>
          <span class="tt">${esc(t.title)}</span>
          <span class="tp">${pdot(p, 'sm')}${esc(p?.name || '—')}</span>
          <span>${prio(t.priority)}</span>
          <span>${avatar(e, 'sm')}</span>
          <span class="mono ${t.status !== 'done' && n < 0 ? 'late' : ''}">${shortDate(t.due)}</span>
        </div>`;
      }).join('') || '<div class="empty">No tasks here.</div>'}
    </div>`;
  },

  team() {
    const wl = Object.fromEntries(workload(S()).map((w) => [w.e.id, w]));
    const list = emps().filter((e) => e.status !== 'exited').sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) return `<div class="card empty">${icon('people', 26)}<p>No team members yet.</p><button class="btn dark" data-act="add-emp">${icon('plus', 14)} Add employee</button></div>`;
    return `<div class="team-grid">${list.map((e) => {
      const w = wl[e.id] || { open: [], projects: (e.projects || []).filter((p) => p.status === 'active').length };
      return `<div class="mcard">
        <div class="mc-top">${avatar(e, 'lg')}<div class="grow"><b>${esc(e.name)}</b><small>${esc(e.role)}</small><small class="mono">${esc(e.department)}${e.status === 'on-leave' ? ' · on leave' : ''}</small></div></div>
        <div class="mc-nums"><div><b>${w.open.length}</b><small>open tasks</small></div><div><b>${w.projects}</b><small>projects</small></div><div><b>${T.tenureYears(e).toFixed(1)}</b><small>years</small></div></div>
        <div class="chips">${(e.skills || []).slice(0, 3).map((s) => `<span class="tagc mono">${esc(s)}</span>`).join('')}</div>
        <div class="mc-act"><button class="btn sm ghost" data-act="open-emp" data-id="${e.id}">Profile</button><button class="btn sm dark assign" data-act="assign" data-id="${e.id}">${icon('sparkle', 13)} Assign</button></div>
      </div>`;
    }).join('')}</div>`;
  },

  inbox() {
    const all = S().inbox;
    const TABS = [['all', 'All'], ['assignment', 'Assignments'], ['reminder', 'Reminders'], ['insight', 'Insights'], ['digest', 'Digests']];
    const list = all.filter((n) => ui.inboxTab === 'all' || n.type === ui.inboxTab).sort((a, b) => b.ts - a.ts);
    const sel = all.find((n) => n.id === ui.param) || list[0];
    if (sel && !sel.read) { sel.read = true; setTimeout(renderChrome); }
    return `
    <div class="row between tabs-row">
      <div class="seg flat">${TABS.map(([k, l]) => { const c = all.filter((n) => (k === 'all' || n.type === k) && !n.read).length; return `<button class="${ui.inboxTab === k ? 'on' : ''}" data-act="inbox-tab" data-v="${k}">${l}${c ? ` <span class="cnt-b">${c}</span>` : ''}</button>`; }).join('')}</div>
      <div class="row gap"><button class="btn sm" data-act="gen-reminders">${icon('sparkle', 13)} Generate smart reminders</button><button class="btn sm ghost" data-act="read-all">Mark all read</button></div>
    </div>
    <div class="inbox">
      <div class="card flush nlist">${list.map((n) => `<a href="#/inbox/${n.id}" class="nitem ${sel?.id === n.id ? 'sel' : ''} ${n.read ? '' : 'unread'}">
          <span class="ntype t-${n.type}">${icon(n.type === 'assignment' ? 'send' : n.type === 'reminder' ? 'clock' : n.type === 'insight' ? 'sparkle' : 'doc', 13)}</span>
          <div class="grow"><b class="ell">${esc(n.title)}</b><small class="ell">${esc(n.preview || '')}</small></div>
          <div class="nmeta"><small class="mono">${timeAgo(n.ts)}</small>${n.status === 'scheduled' ? '<span class="mini-tag">scheduled</span>' : n.status === 'draft' ? '<span class="mini-tag d">draft</span>' : n.status === 'sent' ? '<span class="mini-tag s">sent</span>' : ''}</div>
        </a>`).join('') || '<div class="empty">Nothing here.</div>'}</div>
      <div class="ndetail">
        ${sel ? notifDetail(sel) : '<div class="card empty">Select a notification.</div>'}
        <div class="card integ"><h3>Integrations <span class="mini-tag">simulated</span></h3>
          ${[['Slack', '#4a154b', 'S', true], ['Email', '#2563eb', '@', true], ['Google Calendar', '#0f9d58', '31', true], ['GitHub', '#24292f', 'GH', true], ['Jira', '#2684ff', 'J', false]].map(([n, c, l, on]) => `<div class="irow"><span class="itile" style="background:${c}">${l}</span><b>${n}</b>${on ? '<span class="ion">● Connected</span>' : `<button class="btn sm" data-act="connect" data-v="${n}">Connect</button>`}</div>`).join('')}
          <p class="muted xs">In this zero-trust build, “send” only marks a message as sent inside the vault. Nothing is sent to these services.</p>
        </div>
      </div>
    </div>`;
  },

  assistant() {
    const st = S();
    const live = st.projects.map((p) => ({ p, s: projectStats(st, p) })).filter((x) => x.s.health !== 'Done');
    const atRisk = [...live].sort((a, b) => b.s.gap - a.s.gap)[0]?.p;
    const small = [...live].sort((a, b) => a.s.total - b.s.total)[0]?.p;
    const newest = [...emps()].filter((e) => e.status === 'active').sort((a, b) => (b.joinDate || '').localeCompare(a.joinDate || ''))[0];
    const QUICK = [
      ['Project status', `What's the status of ${atRisk?.name || 'our projects'}?`],
      ['Workload', 'Who is overloaded right now?'],
      ['Risks', 'What are the top risks?'],
      ['Reminders', 'Which reminders should I send?'],
      ['Reduce scope', `How can we cut scope on ${atRisk?.name || 'the riskiest project'} to hit the deadline?`],
      ['Generate tasks', `Generate tasks for ${small?.name || 'a project'}`],
      ['Draft message', 'Draft a status update for leadership'],
      ['Onboarding', `Write an onboarding briefing for ${newest ? first(newest.name) : 'our newest hire'}`],
    ];
    const open = liveTasks(st).filter((t) => t.status !== 'done');
    return `
    <div class="ai-wrap">
      <div class="card chat">
        <div class="msgs" id="msgs">${ui.chat.length ? ui.chat.map(msgHTML).join('') : `
          <div class="ai-hello">${logo()}<h2>How can I help with your team today?</h2><p class="muted">I analyse projects, tasks and people <b>inside this tab</b>. No prompt or data is ever sent to a server.</p></div>`}</div>
        <div class="quick">${QUICK.map(([l, q]) => `<button class="qbtn" data-act="ask" data-v="${esc(q)}">${icon('sparkle', 12)} ${l}</button>`).join('')}</div>
        <form data-form="chat" class="chat-in"><input name="q" id="chat-q" placeholder="Ask about projects, workload, risks, reminders…" autocomplete="off"><button class="btn dark">${icon('send', 14)}</button></form>
      </div>
      <aside class="ai-ctx">
        <div class="card"><h3>Context</h3>
          <div class="ctx-grid">
            <div><b>${live.length}</b><small>active projects</small></div>
            <div><b>${open.length}</b><small>open tasks</small></div>
            <div><b>${emps().filter((e) => e.status === 'active').length}</b><small>team members</small></div>
            <div><b class="red">${open.filter((t) => daysUntil(t.due) < 0).length}</b><small>overdue</small></div>
          </div>
          <ul class="rows">${live.map(({ p, s }) => `<li><span>${pdot(p, 'sm')} ${esc(p.name)}</span>${healthBadge(s.health)}</li>`).join('')}</ul>
        </div>
        <div class="card"><h3>Model</h3>
          <p class="sm"><b>DataShadow Local</b> <span class="badge-llm">LLM</span></p>
          <p class="muted xs">Simulated language model: intent detection plus reasoning over your vault data, all on-device. Works offline. Sends 0 bytes.</p>
        </div>
      </aside>
    </div>`;
  },

  people() {
    const depts = [...new Set(emps().map((e) => e.department).filter(Boolean))].sort();
    return `
    <div class="row between tabs-row">
      <div class="toolbar">
        <div class="search-inline">${icon('search', 15)}<input id="empq" data-bind="empq" value="${esc(ui.query)}" placeholder="Filter… (python, project:orion, status:active, 4821)"></div>
        <select data-change="dept"><option value="">All departments</option>${depts.map((d) => `<option ${ui.dept === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select>
        <select data-change="status"><option value="">Any status</option>${['active', 'on-leave', 'exited'].map((s) => `<option value="${s}" ${ui.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
      </div>
      <div class="row gap">
        <button class="btn sm" data-act="import">${icon('upload', 13)} Import</button>
        <input type="file" id="f-import" accept=".csv,.json" hidden data-change="import-file">
        <button class="btn sm dark" data-act="add-emp">${icon('plus', 13)} Add employee</button>
      </div>
    </div>
    <div id="emp-table">${empTable()}</div>`;
  },

  documents() {
    const r = ui.intake.result;
    return `
    <div class="grid2 intake">
      <div class="card">
        <div class="row gap wrap">
          <button class="btn sm" data-act="sample" data-v="resume">Sample resume</button>
          <button class="btn sm" data-act="sample" data-v="joining">Sample joining form</button>
          <button class="btn sm" data-act="open-doc">${icon('upload', 13)} Open .txt / .md / .csv</button>
          <input type="file" id="f-doc" accept=".txt,.md,.csv,.json,.text" hidden data-change="doc-file">
        </div>
        <textarea id="intake-text" data-bind="intake" placeholder="Paste a resume or joining form here…">${esc(ui.intake.text)}</textarea>
        <button class="btn dark block" data-act="extract">${icon('cpu')} Extract & classify locally</button>
      </div>
      <div class="card">${r ? intakeResult(r) : `<div class="empty">${icon('doc', 28)}<p>Name, contact details, Aadhaar, PAN, address, work history, projects and skills will appear here.</p><small class="muted">Pattern detectors plus Aadhaar checksum validation. Nothing is uploaded.</small></div>`}</div>
    </div>`;
  },

  market() {
    const rows = marketResults(S()).sort((a, b) => (a.gap ?? 9) - (b.gap ?? 9) || a.e.name.localeCompare(b.e.name));
    const done = rows.filter((r) => r.range), m = ui.market;
    const count = (v) => done.filter((r) => r.verdict === v).length;
    if (!rows.length) return `<div class="card empty">${icon('scale', 26)}<p>No one to compare yet. Add people with a role and a salary.</p><button class="btn dark" data-act="add-emp">${icon('plus', 14)} Add employee</button></div>`;
    return `
    <div class="card mk-top">
      <div class="grow"><h3>Compare ${rows.length} ${rows.length === 1 ? 'salary' : 'salaries'} with the market</h3>
        <p class="sm">${done.length ? `<b>${count('below')}</b> below, <b>${count('within')}</b> within and <b>${count('above')}</b> above the typical range.${done.length < rows.length ? ` ${rows.length - done.length} not compared yet.` : ''}` : 'The browser sends job groups such as “data, mid level, 3-5 years, metro”. Names and salaries stay here.'}</p>
        <p class="muted xs">The ranges are sample figures made for this demo, not real survey data.</p></div>
      <button class="btn dark" data-act="market-run" ${m?.busy ? 'disabled' : ''}>${icon('scale', 14)} ${m?.busy ? 'Comparing…' : done.length ? 'Compare again' : 'Compare with market'}</button>
    </div>
    ${m?.run ? marketTrace(m.run) : ''}
    <div class="card flush tscroll"><table class="tbl"><thead><tr><th>Person</th><th>Job group</th><th>Typical range</th><th>Position</th><th>Result</th></tr></thead><tbody>
      ${rows.map(({ e, group, range, verdict, gap }) => `<tr data-act="open-emp" data-id="${e.id}" class="click"><td><div class="who">${avatar(e, 'sm')}<div><b>${esc(e.name)}</b><small>${esc(e.role)}</small></div></div></td>
        <td class="sm">${esc(groupText(group))}</td>
        <td class="mono nowrap">${range ? `${T.fmtLakh(range.low)} – ${T.fmtLakh(range.high)}` : '<span class="muted">—</span>'}</td>
        <td>${range ? marketBar(e.salary, range) : ''}</td>
        <td class="nowrap">${range ? `${verdictPill(verdict)} <span class="muted xs mono">${signed(gap)}</span>` : '<span class="muted sm">Not compared</span>'}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="muted xs">The percentage is the distance from the middle of the range, worked out in this tab.</p>`;
  },

  async privacy() {
    const inv = T.inventory(emps());
    const market = missingGroups(S());
    let cloud = null, cloudErr = '';
    try { cloud = await session.call('GET', '/account'); } catch (err) { cloudErr = err.message; }
    const log = session.egress;
    return `
    <div class="kpis">
      ${kpi('RECORDS IN MEMORY', emps().length, `${S().tasks.length} tasks · ${S().projects.length} projects`, '#059669')}
      ${kpi('RESTRICTED VALUES', inv.byLevel[3], 'Aadhaar, PAN, bank, health', '#dc2626')}
      ${kpi('BYTES SENT TO CLOUD', log.filter((x) => x.status === 'sent').reduce((a, x) => a + x.bytes, 0), 'sign-in, users and job groups', '#7c3aed')}
      ${kpi('EMPLOYEE RECORDS SENT', 0, 'the service refuses employee data', '#0891b2')}
    </div>
    <div class="grid2">
      <div class="card span2"><h3>Where each task runs <span class="muted sm">decided by one rule, for the connection you have now</span></h3>
        <div class="tscroll"><table class="tbl"><thead><tr><th>Task</th><th>Most sensitive input</th><th>Runs in</th><th>Why</th></tr></thead><tbody>${Object.entries(TASKS).map(([k, t]) => {
          const d = decide(t, { online: navigator.onLine, saved: k === 'market' && market.total > 0 && !market.missing.length });
          return `<tr><td><b>${esc(t.label)}</b></td><td>${lvl(d.level)}</td><td>${place(d.place)}</td><td class="muted sm">${esc(d.why)}</td></tr>`;
        }).join('')}</tbody></table></div>
      </div>
      <div class="card"><h3>Field classification policy</h3>
        <table class="tbl"><thead><tr><th>Field</th><th>Level</th><th>Why</th></tr></thead><tbody>
        ${Object.entries(FIELD_SCHEMA).filter(([k]) => !['id', 'account', 'exitDate', 'manager'].includes(k)).sort((a, b) => b[1].level - a[1].level).map(([, f]) => `<tr><td>${esc(f.label)}</td><td>${lvl(f.level)}</td><td class="muted sm">${esc(f.why)}</td></tr>`).join('')}
        </tbody></table>
      </div>
      <div class="card"><h3>Try the classifier</h3>
        <textarea class="short" data-bind="scan" placeholder="Paste any text: an email, chat message or form…">${esc(ui.scan)}</textarea>
        <div id="scanout">${scanOut(ui.scan)}</div>
        <h3 style="margin-top:18px">Sensitive values in this vault</h3>
        <div class="types">${Object.entries(inv.byType).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<div><span>${esc(t)}</span><b class="mono">${n}</b></div>`).join('')}</div>
      </div>
      <div class="card span2"><h3>${icon('cloud')} Egress log <span class="muted sm">every request this tab sent since you signed in</span></h3>
        ${log.length ? `<table class="tbl"><thead><tr><th>When</th><th>Endpoint</th><th>Payload (secrets shown as labels)</th><th>Size</th><th>Status</th></tr></thead><tbody>
          ${log.slice(0, 15).map((x) => `<tr><td>${new Date(x.ts).toLocaleString()}</td><td><code>${esc(x.endpoint)}</code></td><td><code class="wrapc">${x.payload ? esc(JSON.stringify(x.payload)) : '—'}</code></td><td class="mono">${x.bytes} B</td><td>${x.status === 'sent' ? '<span class="pill st-active">sent</span>' : '<span class="pill">offline</span>'}</td></tr>`).join('')}
        </tbody></table>` : '<p class="muted">Nothing has left this tab.</p>'}
        <p class="muted xs">People, tasks, documents, AI prompts, search queries and analytics never appear here because they are never sent.</p>
      </div>
      <div class="card span2"><h3>${icon('cloud')} Everything the account service stores <button class="btn sm ghost" data-act="refresh">Refresh</button></h3>
        ${cloud ? `<p class="sm">${esc(cloud.note)}</p><details><summary>Show the stored record</summary><pre class="code">${esc(JSON.stringify(cloud, null, 2))}</pre></details>` : `<p class="muted">${esc(cloudErr)}</p>`}
      </div>
    </div>`;
  },

  settings() {
    const st = S();
    return `
    <div class="grid2">
      <div class="card"><h3>${icon('lock')} Vault</h3>
        <dl class="dl">
          <dt>Account</dt><dd>${esc(vault.env.account)}</dd>
          <dt>File</dt><dd>${esc(vault.fileName || 'not saved yet')}</dd>
          <dt>Last saved</dt><dd>${vault.savedAt ? new Date(vault.savedAt).toLocaleString() : '—'}</dd>
          <dt>Encryption</dt><dd>${esc(vault.env.cipher)} with your account's vault key <code>${esc(vault.env.keyId)}</code></dd>
          <dt>Contents</dt><dd>${emps().length} people · ${st.projects.length} projects · ${st.tasks.length} tasks · ${T.fmtBytes(T.bytes(st))} in memory</dd>
          <dt>Save method</dt><dd>${vault.canWriteInPlace ? 'Writes back to the same file (File System Access API)' : 'Downloads a new copy each time'}</dd>
        </dl>
        <div class="row gap wrap"><button class="btn dark" data-act="save">${icon('save')} Save</button><button class="btn" data-act="save-as">${icon('download')} Save as new file…</button></div>
      </div>
      <div class="card"><h3>Messages</h3>
        <form data-form="profile" class="stack">
          <label>Message signature<input name="signature" value="${esc(st.signature || '')}"></label>
          <button class="btn">Save signature</button>
        </form>
      </div>
      <div class="card"><h3>Password & users</h3>
        <p class="sm">Your password, team members and recovery code are managed on the account page. Changing your password doesn't affect saved vault files.</p>
        <a class="btn" href="#/account">${icon('key')} Open Account & users</a>
      </div>
      <div class="card"><h3>Session & data</h3>
        <label class="row between">Auto-lock after inactivity
          <select data-change="autolock">${[5, 15, 30, 60, 0].map((m) => `<option value="${m}" ${st.settings.autoLockMin === m ? 'selected' : ''}>${m ? `${m} minutes` : 'never'}</option>`).join('')}</select>
        </label>
        <p class="muted xs">Locking signs you out and wipes decrypted data and keys from memory.</p>
        <div class="row gap wrap" style="margin-top:12px">
          <button class="btn sm" data-act="import">${icon('upload', 13)} Import CSV / JSON</button>
          <input type="file" id="f-import" accept=".csv,.json" hidden data-change="import-file">
          <button class="btn sm" data-act="export-csv">${icon('download', 13)} Export plain CSV</button>
        </div>
        <p class="muted xs">A plain CSV export is <b>not encrypted</b>.</p>
      </div>
    </div>`;
  },
};

const place = (p) => `<span class="place pl-${p}">${PLACES[p]}</span>`;
const signed = (x) => { const n = Math.round(x * 100); return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`; };
const groupText = (g) => `${g.family}, ${g.level}${g.level === 'mid' ? ' level' : ''}, ${g.experience} years, ${g.city}`;
const verdictPill = (v) => `<span class="pill ${{ below: 'st-on-leave', within: 'st-active', above: 'st-above' }[v]}">${v} range</span>`;
function marketBar(salary, r) {
  const min = r.low * 0.6, max = r.high * 1.4, at = (v) => Math.max(1, Math.min(99, ((v - min) / (max - min)) * 100));
  return `<div class="mkbar" title="Shaded area: typical range. Line: this salary."><i style="left:${at(r.low)}%;width:${at(r.high) - at(r.low)}%"></i><b style="left:${at(salary)}%"></b></div>`;
}
function marketTrace(run) {
  const sent = run.sent, bytes = sent ? T.bytes(sent) : 0, p = run.decision.place;
  return `<div class="card"><h3>What just happened</h3><ol class="trace">
    <li><b>Checked the inputs</b><p>Salary and work history are ${lvl(run.decision.level)}, so they can't be sent.</p></li>
    <li><b>Decided where to run</b><p>${place(p)} ${esc(run.decision.why)}</p></li>
    <li><b>${sent ? 'Sent a summary' : 'Sent nothing'}</b>${sent ? `<p>${run.people} people became ${run.groups} job groups. ${run.missing} ${run.missing === 1 ? 'was' : 'were'} needed, and ${sent.groups.length - run.missing} random ones were mixed in so the server can't be sure which are yours.</p>
      <div class="mk-split"><div><small>STAYED HERE</small><p>Names, salaries, employers, cities, job titles, and who belongs to which group</p></div><div><small>SENT · ${T.fmtBytes(bytes)}</small><details><summary>Show exactly what was sent</summary><pre class="code">${esc(sent.groups.map((g) => JSON.stringify(g)).join('\n'))}</pre></details></div></div>` : `<p>${p === 'wait' ? 'The comparison will run by itself when the connection is back, while this vault is open.' : 'The saved ranges were enough.'}</p>`}</li>
    ${p === 'wait' ? '' : '<li><b>Finished in this browser</b><p>Each salary was placed next to its range here. The server never sees the result.</p></li>'}
  </ol></div>`;
}

function msgHTML(m, i) {
  if (m.role === 'user') return `<div class="msg user"><div class="bubble">${esc(m.text)}</div></div>`;
  return `<div class="msg ai" id="msg-${i}"><span class="ai-av">${icon('sparkle', 14)}</span><div class="bubble">${m.typing && !m.text ? '<span class="dots"><i></i><i></i><i></i></span>' : mdLite(m.text)}${!m.typing && m.actions?.length ? `<div class="msg-acts">${m.actions.map((a, j) => { const key = `${i}:${j}`; return `<button class="btn sm ${ui.usedActions.has(key) ? '' : 'dark'}" data-act="ai-action" data-k="${key}" ${ui.usedActions.has(key) ? 'disabled' : ''}>${ui.usedActions.has(key) ? icon('check', 13) + ' Done' : esc(a.label)}</button>`; }).join('')}</div>` : ''}</div></div>`;
}

function notifDetail(n) {
  const e = byId(n.to), p = prj(n.projectId);
  const editing = ui.editing === n.id;
  const typeLabel = { assignment: 'Assignment', reminder: 'Smart reminder', insight: 'AI insight', digest: 'Digest' }[n.type];
  return `<div class="card nd">
    <div class="nd-h"><span class="ntype t-${n.type} wide">${typeLabel}</span><small class="mono muted">${new Date(n.ts).toLocaleString()}</small></div>
    <h2 class="serif">${esc(n.title)}</h2>
    ${p ? `<p class="sm">${pdot(p, 'sm')} <a href="#/board/${p.id}">${esc(p.name)}</a></p>` : ''}
    ${n.body ? `<div class="md">${mdLite(n.body)}</div>` : ''}
    ${n.draft ? `
      <div class="draftbox">
        <div class="db-h">${icon('sparkle', 13)} AI-drafted message${e ? ` · to <b>${esc(e.name)}</b>` : ''} · via
          <select data-change="ntf-channel" data-id="${n.id}" ${n.status === 'sent' ? 'disabled' : ''}>${['slack', 'email'].map((c) => `<option value="${c}" ${n.channel === c ? 'selected' : ''}>${c === 'slack' ? 'Slack' : 'Email'}</option>`).join('')}</select></div>
        ${editing ? `<textarea id="draft-edit" rows="9">${esc(n.draft)}</textarea>` : `<div class="db-text md">${mdLite(n.draft)}</div>`}
        <div class="db-actions">
          ${n.status === 'sent' ? `<span class="ok sm">${icon('check', 13)} Marked as sent via ${n.channel === 'email' ? 'Email' : 'Slack'} · ${timeAgo(n.sentAt)}</span>` : `
            ${editing ? `<button class="btn sm dark" data-act="ntf-save" data-id="${n.id}">Save draft</button><button class="btn sm ghost" data-act="ntf-cancel">Cancel</button>` : `
            <button class="btn sm dark" data-act="ntf-send" data-id="${n.id}">${icon('send', 13)} Send now</button>
            <button class="btn sm" data-act="ntf-edit" data-id="${n.id}">${icon('edit', 13)} Edit</button>
            ${n.status === 'scheduled' ? `<span class="mini-tag">⏰ ${new Date(n.scheduledFor).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span><button class="btn sm ghost" data-act="ntf-unschedule" data-id="${n.id}">Unschedule</button>` : `<button class="btn sm ghost" data-act="ntf-schedule" data-id="${n.id}">Schedule 9:00 tomorrow</button>`}`}
          `}
        </div>
      </div>` : ''}
    <div class="row gap wrap" style="margin-top:14px">
      ${n.type === 'insight' ? `<button class="btn sm" data-act="ask" data-v="${esc(p ? `How can we cut scope on ${p.name}?` : 'What are the risks?')}">${icon('sparkle', 13)} Ask AI about this</button>` : ''}
      ${n.taskId ? `<button class="btn sm" data-act="edit-task" data-id="${n.taskId}">Open task</button>` : ''}
      <button class="btn sm ghost" data-act="ntf-dismiss" data-id="${n.id}">${icon('trash', 13)} Dismiss</button>
    </div>
  </div>`;
}

function scanOut(text) {
  if (!text) return '<span class="muted sm">Detected values will be highlighted here.</span>';
  const f = scanText(text);
  const max = f.reduce((m, x) => Math.max(m, x.level), 0);
  return `<div class="row gap sm">Overall: ${lvl(max)} <span class="muted">${f.length} finding(s)</span></div><div class="hltext">${highlight(text, f)}</div>`;
}

function empTable() {
  let rows = ui.query ? searchEmployees(emps(), ui.query) : emps().map((e) => ({ emp: e, matched: [] })).sort((a, b) => a.emp.name.localeCompare(b.emp.name));
  if (ui.dept) rows = rows.filter((r) => r.emp.department === ui.dept);
  if (ui.status) rows = rows.filter((r) => r.emp.status === ui.status);
  if (!rows.length) return `<div class="empty card">${icon('search', 26)}<p>${emps().length ? 'No employees match.' : 'No employees yet. Add one or import a CSV.'}</p></div>`;
  return `<div class="card flush"><table class="tbl emp">
    <thead><tr><th>Employee</th><th>Department</th><th>Status</th><th>Active projects</th><th>Aadhaar</th><th>Tenure</th><th>Sensitivity</th></tr></thead>
    <tbody>${rows.map(({ emp: e, matched }) => {
      const act = (e.projects || []).filter((p) => p.status === 'active');
      return `<tr data-act="open-emp" data-id="${e.id}">
        <td><div class="who">${avatar(e)}<div><b>${esc(e.name)}</b><small>${esc(e.role)}${matched.length ? ` · <span class="match">matched ${esc(matched.join(', '))}</span>` : ''}</small></div></div></td>
        <td>${esc(e.department)}</td><td>${statusPill(e.status)}</td>
        <td><div class="chips">${act.slice(0, 2).map((p) => `<span class="tagc">${esc(p.name)}</span>`).join('')}${act.length > 2 ? `<span class="tagc">+${act.length - 2}</span>` : ''}${!act.length ? '<span class="muted">—</span>' : ''}</div></td>
        <td class="mono nowrap">${e.aadhaar ? esc(T.mask('aadhaar', e.aadhaar)) : '<span class="muted">—</span>'}</td>
        <td class="mono">${T.tenureYears(e).toFixed(1)}y</td>
        <td>${lvl(classifyRecord(e).max)}</td>
      </tr>`;
    }).join('')}</tbody></table></div>
    <p class="muted xs">${rows.length} of ${emps().length} records · searched locally</p>`;
}

function intakeResult(r) {
  const p = r.profile;
  const field = (k, label, type = 'text') => `<label class="xf ${p[k] ? 'found' : ''}"><span>${esc(label)} ${lvl(FIELD_SCHEMA[k]?.level ?? 1)}</span><input name="${k}" type="${type}" value="${esc(k === 'salary' ? p[k] ?? '' : p[k])}"></label>`;
  const opts = emps().map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('');
  return `
    <div class="row between"><h3>Extracted locally in ${r.ms} ms</h3><span class="chip ok">0 bytes uploaded</span></div>
    <div class="hltext doc">${highlight(ui.intake.text, r.findings)}</div>
    <div class="legend">${[3, 2].map((l) => `<span>${lvl(l)} ${r.findings.filter((f) => f.level === l).length}</span>`).join('')}<span class="muted sm">${r.found.length} fields found</span></div>
    <form data-form="intake" class="xform">
      <div class="xgrid">
        ${field('name', 'Name')}${field('role', 'Role')}${field('department', 'Department')}${field('joinDate', 'Join date', 'date')}
        ${field('email', 'Email')}${field('phone', 'Phone')}${field('dob', 'Date of birth', 'date')}${field('salary', 'Salary (₹/yr)', 'number')}
        <label class="xf wide ${p.aadhaar ? 'found' : ''}"><span>Aadhaar ${lvl(3)} ${p.aadhaar ? (p.aadhaarValid ? '<span class="ok sm">✓ valid checksum</span>' : '<span class="bad sm">✗ checksum fails</span>') : ''}</span><input name="aadhaar" value="${esc(p.aadhaar)}"></label>
        ${field('pan', 'PAN')}${field('bankAccount', 'Bank account')}${field('ifsc', 'IFSC')}
        <label class="xf wide ${p.address ? 'found' : ''}"><span>Address ${lvl(2)}</span><input name="address" value="${esc(p.address)}"></label>
        <label class="xf wide ${p.skills.length ? 'found' : ''}"><span>Skills ${lvl(1)}</span><input name="skills" value="${esc(p.skills.join(', '))}"></label>
        ${field('emergencyContact', 'Emergency contact')}${field('notes', 'Notes')}
      </div>
      <div class="xlists">
        <div><h4>Work history (${p.workHistory.length})</h4><ul class="timeline sm">${p.workHistory.map((w) => `<li><b>${esc(w.role || '—')}</b> · ${esc(w.company)}<small>${fmtYM(w.from)} – ${w.to ? fmtYM(w.to) : 'Present'}</small></li>`).join('') || '<li class="muted">None found</li>'}</ul></div>
        <div><h4>Projects (${p.projects.length})</h4><ul class="plist">${p.projects.map((x) => `<li>${esc(x.name)} ${statusPill(x.status)}<small>${esc(x.role)}</small></li>`).join('') || '<li class="muted">None found</li>'}</ul></div>
      </div>
      <div class="row gap wrap">
        <button class="btn dark" name="mode" value="new">${icon('plus', 14)} Save as new employee</button>
        ${opts ? `<select name="target">${opts}</select><button class="btn" name="mode" value="merge">Merge into selected</button>` : ''}
      </div>
    </form>`;
}

// ------------------------------------------------------------------ employee drawer
const DRAWER_FIELDS = ['email', 'phone', 'dob', 'address', 'aadhaar', 'pan', 'bankAccount', 'ifsc', 'salary', 'emergencyContact'];

function fieldRow(e, k, c) {
  const v = e[k];
  const key = `${e.id}:${k}`;
  const level = c?.level ?? FIELD_SCHEMA[k]?.level ?? 1;
  const open = level < 2 || ui.revealed.has(key);
  const display = k === 'salary' ? T.fmtINR(v) : k === 'dob' ? fmtDate(v) : v;
  const shown = !v ? '<span class="muted">—</span>' : open ? esc(display) : `<span class="masked">${esc(T.mask(k, v, e))}</span>`;
  const extra = k === 'aadhaar' && v ? (verhoeffValid(v) ? '<span class="ok sm" title="Verhoeff check digit valid">✓</span>' : '<span class="bad sm">✗ checksum</span>') : '';
  return `<div class="field"><div class="f-l">${esc(FIELD_SCHEMA[k]?.label || k)}</div><div class="f-v">${shown} ${extra}</div><div title="${esc((c?.reasons || []).join(' · '))}">${lvl(level)}</div><div>${v && level >= 2 ? `<button class="icon-btn sm ${open ? 'on' : ''}" data-act="reveal" data-id="${e.id}" data-k="${k}" title="${open ? 'Hide' : 'Reveal (logged in audit trail)'}">${icon('eye', 14)}</button>` : ''}</div></div>`;
}

function marketSection(e) {
  const r = marketResults(S()).find((x) => x.e.id === e.id);
  if (!r) return '';
  return `<section class="dr-sec"><h4>Market pay</h4>${r.range
    ? `${marketBar(e.salary, r.range)}<p class="sm">${verdictPill(r.verdict)} Typical range ${T.fmtLakh(r.range.low)} – ${T.fmtLakh(r.range.high)} for ${esc(groupText(r.group))}. <span class="muted">Sample figures.</span></p>`
    : `<p class="sm">Not compared yet. <a class="ul" href="#" data-act="go-market">Open Market pay</a></p>`}</section>`;
}

function openDrawer(id, animate = true) {
  const e = byId(id);
  if (!e) return closeDrawer();
  const cls = classifyRecord(e);
  const dup = T.findDuplicates(emps()).find((g) => g.ids.includes(id));
  const pay = T.payStats(emps())[e.department];
  const history = [...(e.workHistory || [])].sort((a, b) => (b.from || '').localeCompare(a.from || ''));
  const tasks = liveTasks(S()).filter((t) => t.assigneeId === id && t.status !== 'done');
  $('drawer').innerHTML = `
  <div class="drawer-bg" data-act="close-drawer"></div>
  <aside class="drawer ${animate ? '' : 'in'}" data-id="${e.id}">
    <div class="dr-head">
      ${avatar(e, 'xl')}
      <div class="grow">
        <h2 class="serif">${esc(e.name)}</h2>
        <div class="muted">${esc(e.role || '—')} · ${esc(e.department || '—')}${e.city ? ` · ${esc(e.city)}` : ''}</div>
        <div class="row gap sm">${statusPill(e.status)} ${lvl(cls.max)} <span class="muted xs mono">tenure ${T.tenureYears(e).toFixed(1)}y · experience ${T.experienceYears(e).toFixed(1)}y</span></div>
      </div>
      <button class="icon-btn" data-act="close-drawer" title="Close">${icon('x')}</button>
    </div>
    ${dup ? `<div class="alert warn">${icon('alert')} Possible duplicate identity: same ${esc(dup.kinds.join(', '))} as ${dup.ids.filter((i) => i !== id).map((i) => `<a href="#" data-act="open-emp" data-id="${i}">${esc(byId(i)?.name)}</a>`).join(', ')}.</div>` : ''}
    <section class="dr-sec"><h4>Open tasks (${tasks.length}) ${e.status !== 'exited' ? `<button class="btn sm dark" data-act="assign" data-id="${e.id}">${icon('sparkle', 12)} Assign to project</button>` : ''}</h4>
      ${tasks.length ? `<ul class="rows">${tasks.map((t) => `<li><a href="#" data-act="edit-task" data-id="${t.id}">${icon(STATUS_ICON[t.status][0], 14)} ${esc(t.title)}</a><span class="row gap">${prio(t.priority)}<span class="mono xs">${shortDate(t.due)}</span></span></li>`).join('')}</ul>` : '<p class="muted sm">No open tasks.</p>'}
    </section>
    <section class="dr-sec"><h4>Personal & sensitive <span class="muted xs">masked by default · every reveal is logged</span></h4>
      <div class="fields">${DRAWER_FIELDS.map((k) => fieldRow(e, k, cls.fields[k])).join('')}</div>
    </section>
    ${e.salary && pay && pay.n > 1 ? `<section class="dr-sec"><h4>Pay within ${esc(e.department)}</h4>
      <div class="pl-bar"><i style="left:${pay.max > pay.min ? ((e.salary - pay.min) / (pay.max - pay.min)) * 100 : 50}%"></i></div><div class="row between muted xs mono"><span>min ${T.fmtLakh(pay.min)}</span><span>median ${T.fmtLakh(pay.median)}</span><span>max ${T.fmtLakh(pay.max)}</span></div>
      <p class="sm">${(e.salary / pay.median).toFixed(2)}× the department median across ${pay.n} people. Computed in this tab.</p></section>` : ''}
    ${marketSection(e)}
    <section class="dr-sec"><h4>Projects</h4>
      ${(e.projects || []).length ? `<ul class="plist">${[...e.projects].sort((a, b) => (a.status === 'active' ? -1 : 1) - (b.status === 'active' ? -1 : 1)).map((p) => `<li><b>${esc(p.name)}</b> ${statusPill(p.status)}<small>${esc(p.role || '')}</small></li>`).join('')}</ul>` : '<p class="muted">No projects.</p>'}
    </section>
    <section class="dr-sec"><h4>Work history</h4>
      <ul class="timeline">
        ${e.joinDate ? `<li class="cur"><b>${esc(e.role)}</b> · ${esc(vault.env.account)}<small>${fmtYM(e.joinDate)} – ${e.status === 'exited' ? fmtYM(e.exitDate) || 'exited' : 'Present'}</small></li>` : ''}
        ${history.map((w) => `<li><b>${esc(w.role || '—')}</b> · ${esc(w.company)}<small>${fmtYM(w.from)} – ${w.to ? fmtYM(w.to) : 'Present'}</small></li>`).join('')}
      </ul>
    </section>
    <section class="dr-sec"><h4>Skills</h4><div class="chips">${(e.skills || []).map((s) => `<a class="tagc link" href="#" data-act="filter-skill" data-v="${esc(s)}">${esc(s)}</a>`).join('') || '<span class="muted">—</span>'}</div></section>
    ${e.notes ? `<section class="dr-sec"><h4>Notes ${lvl(cls.fields.notes?.level ?? 1)}</h4><div class="hltext">${highlight(e.notes, scanText(e.notes))}</div></section>` : ''}
    <div class="dr-actions">
      <button class="btn" data-act="edit-emp" data-id="${e.id}">${icon('edit')} Edit</button>
      <button class="btn danger ghost" data-act="del-emp" data-id="${e.id}">${icon('trash')} Delete</button>
    </div>
  </aside>`;
  if (animate) requestAnimationFrame(() => document.querySelector('.drawer')?.classList.add('in'));
}
function closeDrawer() { const d = $('drawer'); if (d) d.innerHTML = ''; }

// ------------------------------------------------------------------ modals
function modal(html, cls = '') {
  $('modal').innerHTML = `<div class="modal-bg" data-act="close-modal"></div><div class="modal ${cls}">${html}</div>`;
  $('modal').querySelector('input:not([type=hidden]),textarea')?.focus();
}
function closeModal() { $('modal').innerHTML = ''; ui.assign = null; }

function openEmpForm(e = null) {
  const v = (k) => esc(e?.[k] ?? '');
  const wh = (e?.workHistory || []).map((w) => [w.company, w.role, w.from || '', w.to || 'present'].join(' | ')).join('\n');
  const pr = (e?.projects || []).map((p) => [p.name, p.role || '', p.status].join(' | ')).join('\n');
  const input = (k, label, type = 'text', extra = '') => `<label><span>${label} ${lvl(FIELD_SCHEMA[k]?.level ?? 1)}</span><input name="${k}" type="${type}" value="${v(k)}" ${extra}></label>`;
  modal(`
    <div class="row between"><h2 class="serif">${e ? 'Edit' : 'Add'} employee</h2><button class="icon-btn" data-act="close-modal">${icon('x')}</button></div>
    <form data-form="emp" data-id="${e?.id || ''}" class="eform">
      <div class="egrid">
        ${input('name', 'Full name', 'text', 'required')}${input('role', 'Role')}${input('department', 'Department')}
        <label><span>Status ${lvl(1)}</span><select name="status">${['active', 'on-leave', 'exited'].map((s) => `<option ${e?.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        ${input('joinDate', 'Join date', 'date')}${input('exitDate', 'Exit date', 'date')}
        ${input('email', 'Email', 'email')}${input('phone', 'Phone')}${input('dob', 'Date of birth', 'date')}
        ${input('aadhaar', 'Aadhaar', 'text', 'inputmode="numeric" placeholder="XXXX XXXX XXXX"')}${input('pan', 'PAN', 'text', 'placeholder="ABCDE1234F"')}${input('salary', 'Salary ₹/yr', 'number')}
        ${input('bankAccount', 'Bank account')}${input('ifsc', 'IFSC')}${input('emergencyContact', 'Emergency contact')}
      </div>
      <label><span>Address ${lvl(2)}</span><input name="address" value="${v('address')}"></label>
      <label><span>Skills ${lvl(1)} <small class="muted">comma-separated</small></span><input name="skills" value="${esc((e?.skills || []).join(', '))}"></label>
      <div class="egrid two">
        <label><span>Work history ${lvl(2)} <small class="muted">Company | Role | YYYY-MM | YYYY-MM or present</small></span><textarea name="workHistory" rows="4">${esc(wh)}</textarea></label>
        <label><span>Projects ${lvl(1)} <small class="muted">Name | Role | active / completed / on-hold</small></span><textarea name="projects" rows="4">${esc(pr)}</textarea></label>
      </div>
      <label><span>Notes ${lvl(1)} <small class="muted">scanned for sensitive content</small></span><textarea name="notes" rows="2">${v('notes')}</textarea></label>
      <div class="row gap end"><button type="button" class="btn ghost" data-act="close-modal">Cancel</button><button class="btn dark">${e ? 'Save changes' : 'Add employee'}</button></div>
    </form>`, 'wide');
}

function openTaskForm(t = null, defaults = {}) {
  const d = { status: 'todo', priority: 'medium', projectId: S().projects[0]?.id, due: isoIn(7), ...defaults, ...(t || {}) };
  if (!S().projects.length) { toast('Create a project first', 'err'); return openProjectForm(); }
  modal(`
    <div class="row between"><h2 class="serif">${t ? 'Edit task' : 'New task'}</h2><button class="icon-btn" data-act="close-modal">${icon('x')}</button></div>
    <form data-form="task" data-id="${t?.id || ''}" class="eform">
      <label>Title<input name="title" required value="${esc(d.title || '')}" placeholder="What needs to be done?"></label>
      <div class="egrid">
        <label>Project<select name="projectId">${S().projects.map((p) => `<option value="${p.id}" ${d.projectId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        <label>Status<select name="status">${STATUSES.map(([k, l]) => `<option value="${k}" ${d.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Priority<select name="priority">${PRIORITIES.map((p) => `<option ${d.priority === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
        <label>Assignee<select name="assigneeId"><option value="">Unassigned</option>${emps().filter((e) => e.status !== 'exited').map((e) => `<option value="${e.id}" ${d.assigneeId === e.id ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>
        <label>Due date<input type="date" name="due" value="${esc(d.due || '')}"></label>
        <label>Tag<input name="tag" value="${esc(d.tag || '')}" placeholder="design, engineering…"></label>
      </div>
      <div class="row between">
        ${t ? `<button type="button" class="btn danger ghost" data-act="del-task" data-id="${t.id}">${icon('trash')} Delete</button>` : '<span></span>'}
        <div class="row gap"><button type="button" class="btn ghost" data-act="close-modal">Cancel</button><button class="btn dark">${t ? 'Save' : 'Create task'}</button></div>
      </div>
    </form>`);
}

function openProjectForm(p = null) {
  const d = p || { color: COLORS[S().projects.length % COLORS.length], start: isoIn(0), due: isoIn(60) };
  modal(`
    <div class="row between"><h2 class="serif">${p ? 'Edit project' : 'New project'}</h2><button class="icon-btn" data-act="close-modal">${icon('x')}</button></div>
    <form data-form="project" data-id="${p?.id || ''}" class="eform">
      <label>Name<input name="name" required value="${esc(d.name || '')}"></label>
      <label>Description<input name="description" value="${esc(d.description || '')}"></label>
      <div class="egrid">
        <label>Start<input type="date" name="start" value="${esc(d.start || '')}"></label>
        <label>Due<input type="date" name="due" value="${esc(d.due || '')}"></label>
        <label>Colour<span class="swatches">${COLORS.map((c) => `<label class="sw"><input type="radio" name="color" value="${c}" ${d.color === c ? 'checked' : ''}><i style="background:${c}"></i></label>`).join('')}</span></label>
      </div>
      <div class="row gap end"><button type="button" class="btn ghost" data-act="close-modal">Cancel</button><button class="btn dark">${p ? 'Save' : 'Create project'}</button></div>
    </form>`);
}

// Assignment flow: pick project → generating skeleton → AI briefing → send → success.
function renderAssign() {
  const a = ui.assign;
  if (!a) return;
  const e = byId(a.empId), p = prj(a.projectId);
  let body = '';
  if (a.stage === 'pick') {
    body = `<p class="muted sm">Choose a project. A briefing tailored to ${esc(first(e.name))}'s role and the project's current state will be drafted locally.</p>
      <div class="pick">${S().projects.map((x) => { const s = projectStats(S(), x); const member = s.members.some((m) => m.id === e.id); return `<button class="pick-row" data-act="assign-pick" data-id="${x.id}">${pdot(x)}<span class="grow"><b>${esc(x.name)}</b><small>${s.done}/${s.total} tasks · due ${shortDate(x.due)}${member ? ' · already a member' : ''}</small></span>${healthBadge(s.health)}</button>`; }).join('')}</div>`;
  } else if (a.stage === 'gen') {
    body = `<div class="gen"><p class="sm">${icon('sparkle', 14)} Drafting a personalized briefing for <b>${esc(e.name)}</b> on <b>${esc(p.name)}</b>…</p>${[92, 78, 85, 60, 88, 70, 40].map((w) => `<div class="skel" style="width:${w}%"></div>`).join('')}</div>`;
  } else if (a.stage === 'ready') {
    body = `<div class="row between"><span class="sm">${pdot(p)} <b>${esc(p.name)}</b> → ${avatar(e, 'sm')} <b>${esc(e.name)}</b></span>
        <div class="seg sm">${['slack', 'email'].map((c) => `<button type="button" class="${a.channel === c ? 'on' : ''}" data-act="assign-channel" data-v="${c}">${c === 'slack' ? 'Slack' : 'Email'}</button>`).join('')}</div></div>
      <textarea id="assign-text" rows="14" class="mono-ish">${esc(a.text)}</textarea>
      <p class="muted xs">Drafted on-device from the project's tasks, team and risks. Sending is simulated: it's recorded in your Inbox and nothing leaves this computer.</p>
      <div class="row gap end"><button class="btn ghost" data-act="close-modal">Cancel</button><button class="btn dark" data-act="assign-send">${icon('send', 14)} Send briefing</button></div>`;
  } else {
    body = `<div class="success">${icon('checkc', 44)}<h3>Briefing sent to ${esc(first(e.name))}</h3><p class="muted sm">via ${a.channel === 'slack' ? 'Slack' : 'Email'} · added to ${esc(p.name)} · logged in Inbox</p></div>`;
  }
  modal(`<div class="row between"><h2 class="serif">Assign ${esc(e.name)}</h2><button class="icon-btn" data-act="close-modal">${icon('x')}</button></div>${body}`, 'assign');
  ui.assign = a;
}

// ------------------------------------------------------------------ chat
function ask(q) {
  q = String(q || '').trim();
  if (!q) return;
  if (ui.page !== 'assistant') { location.hash = '#/assistant'; }
  ui.chat.push({ role: 'user', text: q });
  const r = respond(q, S());
  const m = { role: 'ai', text: '', full: r.text, actions: r.actions || [], typing: true };
  ui.chat.push(m);
  const idx = ui.chat.length - 1;
  setTimeout(async () => {
    await renderView();
    let i = 0;
    const step = () => {
      if (!vault.state || ui.chat[idx] !== m) return;
      i = Math.min(m.full.length, i + 3 + Math.floor(Math.random() * 4));
      m.text = m.full.slice(0, i);
      if (i >= m.full.length) m.typing = false;
      const el = $(`msg-${idx}`);
      if (el && ui.page === 'assistant') {
        el.outerHTML = msgHTML(m, idx);
        const box = $('msgs');
        if (box) box.scrollTop = box.scrollHeight;
      }
      if (m.typing) setTimeout(step, 14);
    };
    setTimeout(step, 450);
  }, 30);
}

async function runMarket() {
  if (ui.market?.busy) return;
  const state = S();
  ui.market = { busy: true, run: ui.market?.run };
  if (ui.page === 'market') renderView();
  let run = null;
  try { run = await compareWithMarket(state, (body) => session.call('POST', '/market', body), { online: navigator.onLine }); }
  catch (err) { toast(err.message, 'err'); }
  if (S() !== state) return; // signed out or reset meanwhile
  ui.market = { busy: false, run: run || ui.market?.run };
  if (run?.updated) changed('Market pay compared', `${run.people} people, ${run.sent.groups.length} job groups sent`);
  if (ui.page === 'market') renderView();
}
window.addEventListener('online', () => { if (vault.unlocked && ui.market?.run?.decision.place === 'wait') runMarket(); });

function setStatus(t, status) {
  if (t.status === status) return;
  t.status = status;
  t.statusSince = Date.now();
  const e = byId(t.assigneeId), p = prj(t.projectId);
  addActivity(status === 'done' ? `${e ? first(e.name) : 'Someone'} completed “${t.title}” in ${p?.name}` : `“${t.title}” moved to ${STATUSES.find((s) => s[0] === status)[1]}`);
  changed('Task status changed', `${t.title} → ${status}`);
}

function formToEmployee(fd, existing) {
  const raw = Object.fromEntries(fd.entries());
  raw.salary = raw.salary ? Number(raw.salary) : null;
  raw.workHistory = String(raw.workHistory || '').split('\n').map((l) => l.split('|').map((s) => s.trim())).filter((p) => p[0]).map(([company, role = '', from = '', to = '']) => ({ company, role, from: from.slice(0, 7), to: /present|current|^$/i.test(to) ? null : to.slice(0, 7) }));
  raw.projects = String(raw.projects || '').split('\n').map((l) => l.split('|').map((s) => s.trim())).filter((p) => p[0]).map(([name, role = '', status = 'active']) => ({ name, role, status: ['active', 'completed', 'on-hold'].includes(status.toLowerCase()) ? status.toLowerCase() : 'active' }));
  const e = normalizeEmployee({ ...existing, ...raw, city: '' });
  if (existing) { e.id = existing.id; e.createdAt = existing.createdAt; }
  return e;
}

// ------------------------------------------------------------------ actions
const ntf = (id) => S().inbox.find((n) => n.id === id);
const ACT = {
  lock() {
    if (vault.dirty && !confirm('You have unsaved changes. They will be lost when you sign out.\n\nCancel = go back and save · OK = discard and sign out')) return;
    doLock('Signed out. Decrypted data and keys were wiped from memory.');
  },
  async save() {
    try {
      changed('Vault saved');
      const r = await vault.saveToFile();
      renderChrome();
      toast(`Encrypted vault saved: ${r.name} (${T.fmtBytes(r.bytes)})`, 'ok');
      if (['dashboard', 'settings'].includes(ui.page)) renderView();
    } catch (err) { if (err.name !== 'AbortError') toast(err.message, 'err'); }
  },
  async 'save-as'() {
    try { const r = await vault.saveToFile({ saveAs: true }); renderChrome(); renderView(); toast(`Saved as ${r.name}`, 'ok'); }
    catch (err) { if (err.name !== 'AbortError') toast(err.message, 'err'); }
  },
  'open-emp': (el) => openDrawer(el.dataset.id),
  'close-drawer': () => closeDrawer(),
  'close-modal': () => closeModal(),
  'add-emp': () => openEmpForm(),
  'edit-emp': (el) => openEmpForm(byId(el.dataset.id)),
  'del-emp': (el) => {
    const e = byId(el.dataset.id);
    if (!e || !confirm(`Delete ${e.name} from this vault?\n\nThey remain in older saved copies of the vault file.`)) return;
    S().employees = emps().filter((x) => x.id !== e.id);
    S().tasks.forEach((t) => { if (t.assigneeId === e.id) t.assigneeId = null; });
    changed('Employee deleted', e.name);
    closeDrawer();
    refresh();
    toast(`${e.name} deleted`, 'ok');
  },
  reveal: (el) => {
    const key = `${el.dataset.id}:${el.dataset.k}`;
    const e = byId(el.dataset.id);
    if (ui.revealed.has(key)) ui.revealed.delete(key);
    else {
      ui.revealed.add(key);
      changed(`Revealed ${FIELD_SCHEMA[el.dataset.k]?.label}`, e.name);
      setTimeout(() => { if (ui.revealed.delete(key) && document.querySelector(`.drawer[data-id="${e.id}"]`)) openDrawer(e.id, false); }, 20000);
    }
    openDrawer(e.id, false);
  },
  'filter-skill': (el) => { closeDrawer(); ui.query = `skill:"${el.dataset.v}"`; location.hash = '#/people'; renderView(); },
  // tasks & projects
  'new-task': (el) => openTaskForm(null, { status: el.dataset.status || 'todo', projectId: el.dataset.project || ui.param && prj(ui.param)?.id || S().projects[0]?.id }),
  'edit-task': (el) => { const t = S().tasks.find((x) => x.id === el.dataset.id); if (t) openTaskForm(t); },
  'del-task': (el) => {
    const t = S().tasks.find((x) => x.id === el.dataset.id);
    if (!t || !confirm(`Delete task “${t.title}”?`)) return;
    S().tasks = S().tasks.filter((x) => x.id !== t.id);
    changed('Task deleted', t.title);
    closeModal();
    refresh();
  },
  'cycle-status': (el, ev) => {
    ev.stopPropagation();
    const t = S().tasks.find((x) => x.id === el.dataset.id);
    const order = STATUSES.map((s) => s[0]);
    setStatus(t, order[(order.indexOf(t.status) + 1) % order.length]);
    renderView();
  },
  'task-tab': (el) => { ui.taskTab = el.dataset.v; renderView(); },
  'new-project': () => openProjectForm(),
  'edit-project': (el) => openProjectForm(prj(el.dataset.id)),
  'restore-deferred': (el) => { S().tasks.forEach((t) => { if (t.deferred && (!el.dataset.id || t.projectId === el.dataset.id)) t.deferred = false; }); changed('Deferred tasks restored'); renderView(); },
  // assignment flow
  assign: (el) => { closeDrawer(); ui.assign = { empId: el.dataset.id, stage: 'pick', channel: 'slack' }; renderAssign(); },
  'assign-pick': (el) => {
    const a = ui.assign;
    a.projectId = el.dataset.id;
    a.stage = 'gen';
    renderAssign();
    setTimeout(() => { if (ui.assign !== a) return; a.text = briefingDraft(S(), byId(a.empId), prj(a.projectId)).replaceAll('**', ''); a.stage = 'ready'; renderAssign(); }, 1600);
  },
  'assign-channel': (el) => { ui.assign.text = $('assign-text').value; ui.assign.channel = el.dataset.v; renderAssign(); },
  'assign-send': () => {
    const a = ui.assign;
    a.text = $('assign-text').value;
    const e = byId(a.empId), p = prj(a.projectId);
    if (!(e.projects || []).some((x) => x.name === p.name && x.status === 'active')) (e.projects ||= []).push({ name: p.name, role: 'Contributor', status: 'active' });
    S().inbox.unshift({ id: uid('ntf'), key: `asg:${e.id}:${p.id}:${Date.now()}`, type: 'assignment', ts: Date.now(), read: false, to: e.id, projectId: p.id, title: `Assignment: ${e.name} → ${p.name}`, preview: `AI-drafted briefing · ${a.channel === 'slack' ? 'Slack' : 'Email'}`, draft: a.text, channel: a.channel, status: 'sent', sentAt: Date.now() });
    addActivity(`AI sent briefing to ${first(e.name)} for ${p.name}`, true);
    changed('Assigned to project', `${e.name} → ${p.name}`);
    a.stage = 'sent';
    renderAssign();
    setTimeout(() => { if (ui.assign === a) { closeModal(); refresh(); } }, 1600);
  },
  // inbox
  'inbox-tab': (el) => { ui.inboxTab = el.dataset.v; ui.param = null; history.replaceState(null, '', '#/inbox'); renderView(); },
  'gen-reminders': () => { const n = refreshInbox(S()); if (n) changed('Smart reminders generated', `${n} new`); toast(n ? `${n} new notification(s) generated locally` : 'Everything is already covered. No new reminders.', 'ok'); renderView(); },
  'read-all': () => { S().inbox.forEach((n) => { n.read = true; }); changed('Inbox marked read'); renderView(); },
  'ntf-send': (el) => {
    const n = ntf(el.dataset.id);
    n.status = 'sent'; n.sentAt = Date.now();
    addActivity(`${n.type === 'reminder' ? 'Reminder' : 'Message'} sent to ${byId(n.to)?.name || 'recipient'}: ${n.title}`, true);
    changed('Message marked sent', n.title);
    toast('Marked as sent (simulated). Nothing left this device.', 'ok');
    renderView();
  },
  'ntf-edit': (el) => { ui.editing = el.dataset.id; renderView(); },
  'ntf-cancel': () => { ui.editing = null; renderView(); },
  'ntf-save': (el) => { const n = ntf(el.dataset.id); n.draft = $('draft-edit').value; ui.editing = null; changed('Draft edited', n.title); renderView(); },
  'ntf-schedule': (el) => { const n = ntf(el.dataset.id); const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); n.status = 'scheduled'; n.scheduledFor = d.getTime(); changed('Reminder scheduled', n.title); renderView(); },
  'ntf-unschedule': (el) => { const n = ntf(el.dataset.id); n.status = 'draft'; n.scheduledFor = null; changed('Reminder unscheduled', n.title); renderView(); },
  'ntf-dismiss': (el) => { S().inbox = S().inbox.filter((n) => n.id !== el.dataset.id); changed('Notification dismissed'); history.replaceState(null, '', '#/inbox'); ui.param = null; renderView(); renderChrome(); },
  connect: (el) => toast(`${el.dataset.v} isn't connected: integrations are simulated in this zero-trust build.`, 'info'),
  // AI
  ask: (el) => { closeModal(); ask(el.dataset.v); },
  'ai-action': (el) => {
    const [i, j] = el.dataset.k.split(':').map(Number);
    const a = ui.chat[i]?.actions?.[j];
    if (!a || ui.usedActions.has(el.dataset.k)) return;
    if (a.act === 'ai-open-board') { location.hash = `#/board/${a.data}`; return; }
    if (a.act === 'ai-assign') { ui.assign = { empId: a.data.empId, projectId: a.data.projectId, stage: 'gen', channel: 'slack' }; renderAssign(); setTimeout(() => { const x = ui.assign; if (!x) return; x.text = briefingDraft(S(), byId(x.empId), prj(x.projectId)).replaceAll('**', ''); x.stage = 'ready'; renderAssign(); }, 1600); return; }
    ui.usedActions.add(el.dataset.k);
    if (a.act === 'ai-reminders') { const n = refreshInbox(S()); changed('Smart reminders generated', `${n} new`); toast(n ? `${n} reminder(s) queued in Inbox` : 'Reminders were already queued in Inbox', 'ok'); }
    if (a.act === 'ai-add-tasks') { S().tasks.push(...a.data.map((t) => ({ ...t, id: uid('tsk'), createdAt: Date.now(), statusSince: Date.now() }))); addActivity(`AI generated ${a.data.length} tasks for ${prj(a.data[0]?.projectId)?.name}`, true); changed('AI tasks added', `${a.data.length}`); toast(`${a.data.length} tasks added to the Board`, 'ok'); }
    if (a.act === 'ai-descope') { S().tasks.forEach((t) => { if (a.data.includes(t.id)) t.deferred = true; }); addActivity(`AI moved ${a.data.length} task(s) to Phase 2`, true); changed('Scope reduced', `${a.data.length} tasks deferred`); toast(`${a.data.length} task(s) deferred to Phase 2`, 'ok'); }
    renderView();
  },
  // documents
  sample: (el) => { ui.intake.text = SAMPLES[el.dataset.v]; ui.intake.result = extractProfile(ui.intake.text); renderView(); },
  'open-doc': () => $('f-doc').click(),
  extract: () => {
    ui.intake.text = $('intake-text').value;
    if (!ui.intake.text.trim()) return toast('Paste or open a document first', 'err');
    ui.intake.result = extractProfile(ui.intake.text);
    renderView();
  },
  import: () => $('f-import').click(),
  'export-csv': () => {
    if (!confirm('A CSV export is NOT encrypted. Anyone who gets the file can read every Aadhaar, PAN and salary in it.\n\nExport anyway?')) return;
    const url = URL.createObjectURL(new Blob([T.toCSV(emps())], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: 'employees-UNENCRYPTED.csv' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    changed('Exported plain CSV', `${emps().length} records`);
  },
  'go-market': () => { closeDrawer(); location.hash = '#/market'; },
  'market-run': () => runMarket(),
  'reset-ask': () => modal(`<h2 class="serif">Reset everything?</h2>
      <p>This clears all people, projects, tasks, inbox messages and history from this screen. You stay signed in and can then open a saved file.</p>
      <p>Files already saved on your computer aren't changed.</p>
      ${vault.dirty ? `<div class="alert warn">${icon('alert')} You have unsaved changes. Without saving, they're gone for good.</div>` : ''}
      <div class="row gap end wrap" style="margin-top:18px"><button class="btn ghost" data-act="close-modal">Cancel</button>${vault.dirty
        ? '<button class="btn danger" data-act="reset-now">Reset without saving</button><button class="btn dark" data-act="reset-save">Save, then reset</button>'
        : '<button class="btn dark" data-act="reset-now">Reset</button>'}</div>`),
  async 'reset-save'() { await ACT.save(); if (!vault.dirty) ACT['reset-now'](); }, // a cancelled save keeps everything
  'reset-now': () => {
    wipeWorkspace();
    ui.auth.screen = 'vault';
    ui.auth.noDemo = true;
    renderLock('Everything was cleared. Open a saved file, or start a new vault.', 'okay');
  },
  refresh: () => renderView(),
};

const FORMS = {
  emp(form, fd) {
    const existing = form.dataset.id ? byId(form.dataset.id) : null;
    const e = formToEmployee(fd, existing);
    if (!e.name) return toast('Name is required', 'err');
    if (e.aadhaar && !verhoeffValid(e.aadhaar) && !confirm('That Aadhaar number fails the checksum and is probably mistyped. Save anyway?')) return;
    if (e.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(e.pan) && !confirm('That PAN does not match the format ABCDE1234F. Save anyway?')) return;
    if (existing) Object.assign(existing, e); else S().employees.push(e);
    ensureWorkspace(S());
    changed(existing ? 'Employee updated' : 'Employee added', e.name);
    closeModal();
    toast(`${e.name} ${existing ? 'updated' : 'added'}`, 'ok');
    refresh();
    openDrawer(e.id, !existing);
  },
  task(form, fd) {
    const raw = Object.fromEntries(fd.entries());
    const existing = form.dataset.id ? S().tasks.find((t) => t.id === form.dataset.id) : null;
    const data = { title: raw.title.trim(), projectId: raw.projectId, priority: raw.priority, assigneeId: raw.assigneeId || null, due: raw.due, tag: raw.tag.trim().toLowerCase() };
    if (existing) {
      Object.assign(existing, data);
      setStatus(existing, raw.status);
      changed('Task updated', existing.title);
    } else {
      S().tasks.push({ id: uid('tsk'), ...data, status: raw.status, statusSince: Date.now(), createdAt: Date.now() });
      addActivity(`${S().owner ? first(S().owner) : 'You'} added “${data.title}” to ${prj(data.projectId)?.name}`);
      changed('Task created', data.title);
    }
    closeModal();
    refresh();
  },
  project(form, fd) {
    const raw = Object.fromEntries(fd.entries());
    const existing = form.dataset.id ? prj(form.dataset.id) : null;
    const name = raw.name.trim();
    if (existing) {
      const old = existing.name;
      Object.assign(existing, { name, description: raw.description, start: raw.start, due: raw.due, color: raw.color || existing.color });
      if (old !== name) emps().forEach((e) => (e.projects || []).forEach((p) => { if (p.name === old) p.name = name; }));
      changed('Project updated', name);
    } else {
      if (S().projects.some((p) => p.name.toLowerCase() === name.toLowerCase())) return toast('A project with that name exists', 'err');
      const p = { id: uid('prj'), name, description: raw.description, start: raw.start, due: raw.due, color: raw.color || COLORS[0], createdAt: Date.now() };
      S().projects.push(p);
      addActivity(`Project “${name}” created`);
      changed('Project created', name);
      closeModal();
      location.hash = `#/board/${p.id}`;
      return;
    }
    closeModal();
    refresh();
  },
  chat(form, fd) { const q = fd.get('q'); form.reset(); ask(q); },
  intake(form, fd, submitter) {
    const p = ui.intake.result.profile;
    const raw = Object.fromEntries(fd.entries());
    const data = { ...raw, salary: raw.salary ? Number(raw.salary) : null, skills: raw.skills, workHistory: p.workHistory, projects: p.projects };
    let target;
    if (submitter?.value === 'merge') {
      target = byId(raw.target);
      for (const [k, v] of Object.entries(normalizeEmployee(data))) {
        if (['id', 'createdAt', 'updatedAt'].includes(k)) continue;
        if (Array.isArray(v)) {
          const keyOf = (x) => (typeof x === 'string' ? x.toLowerCase() : `${x.name || x.company}|${x.role || ''}`.toLowerCase());
          const have = new Set((target[k] || []).map(keyOf));
          target[k] = [...(target[k] || []), ...v.filter((x) => !have.has(keyOf(x)))];
        } else if (v && !target[k]) target[k] = v;
      }
      changed('Document merged into employee', target.name);
    } else {
      target = normalizeEmployee(data);
      if (!target.name) return toast('Name is required', 'err');
      S().employees.push(target);
      addActivity(`${target.name} added from a document`);
      changed('Employee created from document', target.name);
    }
    ensureWorkspace(S());
    ui.intake = { text: '', result: null };
    toast(`${target.name} saved. Processed locally.`, 'ok');
    location.hash = '#/people';
    setTimeout(() => openDrawer(target.id), 50);
  },
  profile(form, fd) { S().signature = fd.get('signature').trim(); changed('Signature updated'); toast('Signature saved', 'ok'); },
};

const BIND = {
  empq: (el) => { ui.query = el.value; $('emp-table').innerHTML = empTable(); },
  intake: (el) => { ui.intake.text = el.value; },
  scan: (el) => { ui.scan = el.value; $('scanout').innerHTML = scanOut(ui.scan); },
};

const CHANGE = {
  dept: (el) => { ui.dept = el.value; $('emp-table').innerHTML = empTable(); },
  status: (el) => { ui.status = el.value; $('emp-table').innerHTML = empTable(); },
  autolock: (el) => { S().settings.autoLockMin = Number(el.value); changed('Auto-lock changed', `${el.value} min`); },
  'ntf-channel': (el) => { const n = ntf(el.dataset.id); n.channel = el.value; changed('Channel changed'); },
  async 'doc-file'(el) {
    const f = el.files[0];
    if (!f) return;
    ui.intake.text = await f.text();
    ui.intake.result = extractProfile(ui.intake.text);
    renderView();
  },
  async 'import-file'(el) {
    const f = el.files[0];
    if (!f) return;
    const text = await f.text();
    let list = [];
    try {
      if (/\.json$/i.test(f.name)) { const j = JSON.parse(text); list = Array.isArray(j) ? j : j.employees || []; }
      else {
        const rows = T.parseCSV(text);
        const head = rows.shift().map((h) => h.trim().toLowerCase().replace(/[^a-z]/g, ''));
        const map = Object.fromEntries(T.CSV_COLS.map((c) => [c.toLowerCase(), c]));
        Object.assign(map, { fullname: 'name', designation: 'role', dept: 'department', doj: 'joinDate', joiningdate: 'joinDate', mobile: 'phone', aadhar: 'aadhaar', ctc: 'salary', account: 'bankAccount' });
        list = rows.map((r) => Object.fromEntries(head.map((h, i) => [map[h] || h, r[i]])));
      }
    } catch (err) { return toast(`Could not read ${f.name}: ${err.message}`, 'err'); }
    const add = list.map(normalizeEmployee).filter((e) => e.name);
    S().employees.push(...add);
    ensureWorkspace(S());
    changed('Imported employees', `${add.length} from ${f.name}`);
    toast(`Imported ${add.length} employees. Processed locally.`, 'ok');
    el.value = '';
    refresh();
  },
};

document.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-act]');
  if (!a || !ACT[a.dataset.act]) return;
  if (a.tagName === 'A') e.preventDefault();
  if (a.closest('.tcard') && a.classList.contains('tcard') && document.querySelector('.tcard.dragging')) return;
  try { await ACT[a.dataset.act](a, e); } catch (err) { console.error(err); toast(err.message || String(err), 'err'); }
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  try { await FORMS[f.dataset.form](f, new FormData(f), e.submitter); } catch (err) { console.error(err); toast(err.message || String(err), 'err'); }
});
document.addEventListener('input', (e) => { const b = e.target.dataset?.bind; if (b && BIND[b]) BIND[b](e.target); });
document.addEventListener('change', (e) => { const c = e.target.dataset?.change; if (c && CHANGE[c]) CHANGE[c](e.target); });
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && vault.unlocked && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $('gsearch')?.focus(); }
  if (e.key === 'Escape') { if ($('modal')?.innerHTML) closeModal(); else closeDrawer(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && vault.unlocked) { e.preventDefault(); ACT.save(); }
});

// Kanban drag & drop
document.addEventListener('dragstart', (e) => {
  const c = e.target.closest?.('[data-task]');
  if (!c) return;
  e.dataTransfer.setData('text/plain', c.dataset.task);
  e.dataTransfer.effectAllowed = 'move';
  c.classList.add('dragging');
});
document.addEventListener('dragend', (e) => {
  e.target.closest?.('[data-task]')?.classList.remove('dragging');
  document.querySelectorAll('.col.over').forEach((x) => x.classList.remove('over'));
});
document.addEventListener('dragover', (e) => {
  const col = e.target.closest?.('[data-col]');
  if (!col) return;
  e.preventDefault();
  document.querySelectorAll('.col.over').forEach((x) => x !== col && x.classList.remove('over'));
  col.classList.add('over');
});
document.addEventListener('drop', (e) => {
  const col = e.target.closest?.('[data-col]');
  if (!col || !vault.state) return;
  e.preventDefault();
  const t = S().tasks.find((x) => x.id === e.dataTransfer.getData('text/plain'));
  if (t) setStatus(t, col.dataset.col);
  renderView();
});

window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', (e) => { if (vault.unlocked && vault.dirty) { e.preventDefault(); e.returnValue = ''; } });

// Auto-lock: wipe memory after inactivity.
['mousemove', 'keydown', 'click', 'scroll', 'touchstart'].forEach((ev) => window.addEventListener(ev, () => { ui.lastActive = Date.now(); }, { passive: true, capture: true }));
let autoLockWarned = false;
setInterval(async () => {
  if (!vault.unlocked) return;
  const min = S().settings.autoLockMin;
  if (!min || Date.now() - ui.lastActive < min * 60000) { autoLockWarned = false; return; }
  if (vault.dirty) {
    if (vault.fileHandle) { try { await vault.saveToFile(); } catch { return; } }
    else { if (!autoLockWarned) { toast('Auto-lock is paused because there are unsaved changes. Save the vault.', 'err'); autoLockWarned = true; } return; }
  }
  doLock('Auto-locked after inactivity. Memory wiped.');
}, 15000);
setInterval(() => { if (vault.unlocked) renderChrome(); }, 60000);

// Clears all decrypted data and lets go of the open file, so nothing can overwrite it later.
function wipeWorkspace() {
  vault.lock();
  ui.revealed.clear();
  ui.usedActions.clear();
  Object.assign(ui, { intake: { text: '', result: null }, scan: '', chat: [], assign: null, market: null, pending: null, editing: null, page: 'dashboard', param: null, query: '', dept: '', status: '', taskTab: 'all', inboxTab: 'all' });
  history.replaceState(null, '', location.pathname);
}

function doLock(msg) {
  wipeWorkspace();
  session.signOut();
  ui.auth = { screen: 'signin' };
  renderLock();
  toast(msg, 'ok');
}

const renderLock = installAccount({ session, vault, ui, app, $, S, VIEWS, ACT, FORMS, BIND, CHANGE, esc, icon, logo, toast, modal, closeModal, avatar, timeAgo, startSession, renderView, seedEmployees, pickFileTypes, fmtBytes: T.fmtBytes });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
renderLock();
