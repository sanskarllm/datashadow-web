// Local search over decrypted records: weighted fields, prefix + typo-tolerant matching,
// filters (dept:, skill:, project:, status:, city:, company:, role:) and Aadhaar last-4 lookup.
// The index never leaves memory.

const norm = (s) => String(s ?? '').toLowerCase();
const tok = (s) => norm(s).split(/[^a-z0-9.+#]+/).filter(Boolean);

function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

const FILTERS = { dept: 'department', department: 'department', role: 'role', skill: 'skills', skills: 'skills', project: 'projects', status: 'status', city: 'city', company: 'company' };

export function parseQuery(q) {
  const filters = [];
  let rest = String(q || '').replace(/\b(\d{4})[ -](\d{4})[ -](\d{4})\b/g, '$1$2$3');
  rest = rest.replace(/(\w+):("([^"]*)"|\S+)/g, (all, k, v, quoted) => {
    const field = FILTERS[k.toLowerCase()];
    if (!field) return all;
    filters.push({ field, value: quoted ?? v });
    return ' ';
  });
  return { filters, terms: tok(rest) };
}

function filterValue(e, f) {
  if (f === 'skills') return (e.skills || []).join(' | ');
  if (f === 'projects') return (e.projects || []).map((p) => p.name).join(' | ');
  if (f === 'company') return (e.workHistory || []).map((w) => w.company).join(' | ');
  return e[f];
}

const fieldsOf = (e) => [
  ['name', e.name, 5],
  ['role', e.role, 3],
  ['skills', (e.skills || []).join(' '), 3],
  ['projects', (e.projects || []).map((p) => `${p.name} ${p.role || ''}`).join(' '), 3],
  ['department', e.department, 2],
  ['work history', (e.workHistory || []).map((w) => `${w.company} ${w.role}`).join(' '), 2],
  ['city', e.city, 1],
  ['email', e.email, 1],
  ['notes', e.notes, 0.5],
];

export function searchEmployees(list, q) {
  const { filters, terms } = parseQuery(q);
  const out = [];
  for (const e of list) {
    let ok = filters.every((f) => norm(filterValue(e, f.field)).includes(norm(f.value)));
    if (!ok) continue;
    let score = 0;
    const matched = new Set(filters.map((f) => f.field));
    for (const t of terms) {
      let best = 0, bestField = null;
      const aad = String(e.aadhaar || '').replace(/\D/g, '');
      if (aad && ((/^\d{4}$/.test(t) && aad.endsWith(t)) || (/^\d{12}$/.test(t) && aad === t))) { best = 4; bestField = 'aadhaar'; }
      if (/^[a-z]{5}\d{4}[a-z]$/.test(t) && norm(e.pan) === t) { best = 5; bestField = 'pan'; }
      for (const [fname, val, w] of fieldsOf(e)) {
        if (!val) continue;
        let s = 0;
        for (const x of tok(val)) {
          if (x === t) { s = 1; break; }
          if (x.startsWith(t)) s = Math.max(s, 0.7);
          else if (t.length >= 4 && lev(x, t) <= (t.length >= 7 ? 2 : 1)) s = Math.max(s, 0.45);
        }
        if (!s && t.length >= 3 && norm(val).includes(t)) s = 0.5;
        if (s * w > best) { best = s * w; bestField = fname; }
      }
      if (!best) { ok = false; break; }
      score += best;
      matched.add(bestField);
    }
    if (!ok) continue;
    if (!terms.length) score = 1;
    if (e.status === 'exited') score *= 0.9;
    out.push({ emp: e, score, matched: [...matched] });
  }
  return out.sort((a, b) => b.score - a.score || a.emp.name.localeCompare(b.emp.name));
}
