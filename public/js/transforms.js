// Local computation: analytics, masking, duplicate detection, pay insights, staffing.
// Everything here runs on data in memory; nothing is sent anywhere.
import { scanText, classifyRecord, FIELD_SCHEMA } from './classifier.js';

const YEAR = 365.25 * 24 * 3600 * 1000;
const enc = new TextEncoder();
export const bytes = (o) => enc.encode(typeof o === 'string' ? o : JSON.stringify(o)).length;
export const fmtBytes = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
export const fmtINR = (n) => (n || n === 0 ? '₹' + Math.round(Number(n)).toLocaleString('en-IN') : '—');
export const fmtLakh = (n) => (n ? `₹${(n / 100000).toFixed(n >= 1e7 ? 0 : 1)} L` : '—');

export function toDate(s) {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(s);
  return m ? new Date(+m[1], +m[2] - 1, +(m[3] || 1)) : null;
}
const endOf = (e, now) => (e.status === 'exited' && e.exitDate ? toDate(e.exitDate) || now : now);

export function tenureYears(e, now = new Date()) {
  const d = toDate(e.joinDate);
  return d ? Math.max(0, (endOf(e, now) - d) / YEAR) : 0;
}

// Total experience = union of all job intervals (overlaps merged) incl. the current job.
export function experienceYears(e, now = new Date()) {
  const iv = [];
  for (const w of e.workHistory || []) {
    const a = toDate(w.from);
    if (a) iv.push([+a, +(w.to ? toDate(w.to) || now : now)]);
  }
  const j = toDate(e.joinDate);
  if (j) iv.push([+j, +endOf(e, now)]);
  iv.sort((x, y) => x[0] - y[0]);
  let total = 0, cs = null, ce = null;
  for (const [s, en] of iv) {
    if (cs === null) { cs = s; ce = en; continue; }
    if (s <= ce) ce = Math.max(ce, en);
    else { total += ce - cs; cs = s; ce = en; }
  }
  if (cs !== null) total += ce - cs;
  return total / YEAR;
}

const CITIES = ['Bengaluru', 'Bangalore', 'Mumbai', 'New Delhi', 'Delhi', 'Hyderabad', 'Chennai', 'Pune', 'Kolkata', 'Gurugram', 'Gurgaon', 'Noida', 'Kochi', 'Indore', 'Coimbatore', 'Ahmedabad', 'Jaipur', 'Lucknow', 'Chandigarh', 'Bhubaneswar', 'Thiruvananthapuram', 'Mysuru', 'Nagpur', 'Surat', 'Visakhapatnam'];
export function cityFromAddress(addr = '') {
  if (!addr) return '';
  for (const c of CITIES) if (new RegExp(`\\b${c}\\b`, 'i').test(addr)) return c === 'Bangalore' ? 'Bengaluru' : c === 'Gurgaon' ? 'Gurugram' : c;
  const m = /,\s*([A-Za-z ]+?)\s*[-–]?\s*\d{6}/.exec(addr);
  return m ? m[1].trim() : '';
}

// ---- masking for display
export function mask(key, v, rec = {}) {
  if (v == null || v === '') return '—';
  const s = String(v);
  const d = s.replace(/\D/g, '');
  switch (key) {
    case 'aadhaar': return `XXXX XXXX ${d.slice(-4)}`;
    case 'pan': return `XXXXXX${s.slice(-4)}`;
    case 'phone': return `+91 XXXXX X${d.slice(-4)}`;
    case 'email': { const [u, dm] = s.split('@'); return `${u[0]}•••@${dm || ''}`; }
    case 'bankAccount': return `XXXXXXXX${d.slice(-4)}`;
    case 'salary': return '₹ ••,••,•••';
    case 'dob': return '••/••/••••';
    case 'address': return `•••••, ${rec.city || '•••'}`;
    case 'ifsc': return `${s.slice(0, 4)}0XXXXXX`;
    default: return '••••••';
  }
}

// ---- analytics
export function computeAnalytics(E, now = new Date()) {
  const active = E.filter((e) => e.status !== 'exited');
  const byDept = {};
  for (const e of active) byDept[e.department || 'Unassigned'] = (byDept[e.department || 'Unassigned'] || 0) + 1;
  const projMap = new Map();
  for (const e of E) for (const p of e.projects || []) {
    const k = (p.name || '').trim();
    if (!k) continue;
    if (!projMap.has(k)) projMap.set(k, { name: k, members: [], status: 'completed' });
    const pr = projMap.get(k);
    pr.members.push({ id: e.id, name: e.name, role: p.role, status: p.status, exited: e.status === 'exited' });
    if (p.status === 'active' && e.status !== 'exited') pr.status = 'active';
    else if (p.status === 'on-hold' && pr.status !== 'active') pr.status = 'on-hold';
  }
  const rank = (s) => (s === 'active' ? 0 : s === 'on-hold' ? 1 : 2);
  const projects = [...projMap.values()].sort((a, b) => rank(a.status) - rank(b.status) || b.members.length - a.members.length);
  const avgTenure = active.length ? active.reduce((s, e) => s + tenureYears(e, now), 0) / active.length : 0;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const anniversaries = [];
  for (const e of active) {
    const j = toDate(e.joinDate);
    if (!j) continue;
    let next = new Date(today.getFullYear(), j.getMonth(), j.getDate());
    if (next < today) next = new Date(today.getFullYear() + 1, j.getMonth(), j.getDate());
    const days = Math.round((next - today) / 86400000);
    const years = next.getFullYear() - j.getFullYear();
    if (days <= 90 && years > 0) anniversaries.push({ e, days, years, date: next });
  }
  anniversaries.sort((a, b) => a.days - b.days);
  const payroll = active.reduce((s, e) => s + (Number(e.salary) || 0), 0);
  return {
    total: E.length, activeCount: active.length, exited: E.length - active.length,
    attrition: E.length ? (E.length - active.length) / E.length : 0,
    onLeave: E.filter((e) => e.status === 'on-leave').length,
    byDept, projects, activeProjects: projects.filter((p) => p.status === 'active'),
    avgTenure, anniversaries, payroll,
  };
}

export function inventory(E) {
  const byLevel = [0, 0, 0, 0];
  const byType = {};
  let fields = 0;
  for (const e of E) {
    const c = classifyRecord(e);
    for (const [k, f] of Object.entries(c.fields)) {
      fields++;
      byLevel[f.level]++;
      if ((FIELD_SCHEMA[k]?.level ?? 0) >= 2) byType[FIELD_SCHEMA[k].label] = (byType[FIELD_SCHEMA[k].label] || 0) + 1;
      else for (const fd of f.findings) if (fd.level >= 2) byType[`${fd.label} (in ${FIELD_SCHEMA[k]?.label || k})`] = (byType[`${fd.label} (in ${FIELD_SCHEMA[k]?.label || k})`] || 0) + 1;
    }
  }
  return { byLevel, byType, fields };
}

// ---- duplicate identities (same Aadhaar / PAN / email on different records)
export function findDuplicates(E) {
  const idx = {};
  for (const e of E) {
    const keys = [['Aadhaar', String(e.aadhaar || '').replace(/\D/g, '')], ['PAN', String(e.pan || '').toUpperCase()], ['email', String(e.email || '').toLowerCase()]];
    for (const [kind, v] of keys) if (v) (idx[`${kind}:${v}`] ||= { kind, ids: [] }).ids.push(e.id);
  }
  const groups = new Map();
  for (const g of Object.values(idx)) {
    if (g.ids.length < 2) continue;
    const k = [...g.ids].sort().join(',');
    if (!groups.has(k)) groups.set(k, { ids: g.ids, kinds: [] });
    groups.get(k).kinds.push(g.kind);
  }
  return [...groups.values()];
}

// ---- pay insights by department
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export function payStats(E) {
  const by = {};
  for (const e of E) if (e.status !== 'exited' && Number(e.salary) > 0) (by[e.department || 'Unassigned'] ||= []).push(Number(e.salary));
  const out = {};
  for (const [d, arr] of Object.entries(by)) out[d] = { n: arr.length, median: median(arr), min: Math.min(...arr), max: Math.max(...arr), total: arr.reduce((s, x) => s + x, 0) };
  return out;
}

// ---- staffing suggestions (skills overlap, related skills, current load)
const RELATED = {
  react: ['typescript', 'javascript', 'css'], typescript: ['javascript', 'react', 'node.js'], javascript: ['typescript', 'react', 'node.js', 'css'],
  'node.js': ['javascript', 'typescript', 'graphql'], graphql: ['node.js', 'react'], css: ['javascript', 'react', 'figma'],
  java: ['kotlin', 'test automation'], kubernetes: ['terraform', 'aws', 'linux'], terraform: ['aws', 'kubernetes'], aws: ['terraform', 'kubernetes', 'linux'],
  linux: ['kubernetes', 'aws'], python: ['sql', 'machine learning', 'spark', 'pytorch'], sql: ['python', 'spark', 'excel'],
  'machine learning': ['python', 'pytorch'], pytorch: ['python', 'machine learning'], spark: ['python', 'airflow', 'sql'], airflow: ['spark', 'python'],
  figma: ['ux research', 'prototyping'], 'ux research': ['figma', 'prototyping'], prototyping: ['figma', 'ux research'],
  selenium: ['test automation', 'cypress'], 'test automation': ['selenium', 'cypress', 'playwright'], cypress: ['test automation', 'playwright'], playwright: ['test automation', 'cypress'],
  go: ['kubernetes', 'postgresql', 'grpc'], kafka: ['spark', 'go'], postgresql: ['sql', 'go'], excel: ['financial modelling', 'sql'], tableau: ['sql', 'excel'],
};
export function staffing(E) {
  const A = computeAnalytics(E);
  const avail = E.filter((e) => e.status === 'active');
  return A.activeProjects.map((p) => {
    const ids = new Set(p.members.map((m) => m.id));
    const needs = [...new Set(p.members.flatMap((m) => (E.find((e) => e.id === m.id)?.skills || []).map((s) => s.toLowerCase())))];
    const recs = avail.filter((e) => !ids.has(e.id)).map((e) => {
      const mine = (e.skills || []).map((s) => s.toLowerCase());
      const direct = needs.filter((n) => mine.includes(n));
      const related = needs.filter((n) => !direct.includes(n) && mine.some((m) => (RELATED[m] || []).includes(n)));
      const load = (e.projects || []).filter((x) => x.status === 'active').length;
      const score = Math.round(((direct.length + related.length * 0.4) / Math.max(1, needs.length)) * 100 - load * 8);
      return { e, direct, related, load, score };
    }).filter((r) => r.direct.length + r.related.length > 0 && r.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
    return { p, needs, recs };
  });
}

// ---- CSV
export function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const CSV_COLS = ['name', 'role', 'department', 'status', 'joinDate', 'email', 'phone', 'dob', 'address', 'aadhaar', 'pan', 'bankAccount', 'ifsc', 'salary', 'skills', 'projects', 'emergencyContact', 'notes'];
export function toCSV(E) {
  const lines = [CSV_COLS.join(',')];
  for (const e of E) lines.push(CSV_COLS.map((c) => csvCell(c === 'skills' ? (e.skills || []).join('; ') : c === 'projects' ? (e.projects || []).map((p) => `${p.name} (${p.status})`).join('; ') : e[c])).join(','));
  return lines.join('\n');
}

export function scanCount(text) { return scanText(text).length; }
