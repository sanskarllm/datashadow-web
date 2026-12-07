// Sensitive-data classification — runs entirely in the browser.
// Two signals are combined: what a field *is* (schema) and what a value *contains*
// (pattern detectors, e.g. an Aadhaar number pasted into a "notes" box).

export const LEVELS = ['PUBLIC', 'INTERNAL', 'CONFIDENTIAL', 'RESTRICTED'];
export const L = { PUBLIC: 0, INTERNAL: 1, CONFIDENTIAL: 2, RESTRICTED: 3 };

export const FIELD_SCHEMA = {
  account: { level: 1, label: 'Account name', why: 'Workspace name the user chose to share with the cloud' },
  id: { level: 1, label: 'Record ID', why: 'Random internal identifier' },
  name: { level: 2, label: 'Full name', why: 'Direct identifier (PII)' },
  email: { level: 2, label: 'Email', why: 'Direct contact identifier' },
  phone: { level: 2, label: 'Phone', why: 'Direct contact identifier' },
  dob: { level: 2, label: 'Date of birth', why: 'Quasi-identifier; age-discrimination risk' },
  address: { level: 2, label: 'Home address', why: 'Physically locates a person' },
  city: { level: 1, label: 'City', why: 'Coarse location' },
  aadhaar: { level: 3, label: 'Aadhaar', why: 'Government ID — regulated under UIDAI rules & DPDP Act' },
  pan: { level: 3, label: 'PAN', why: 'Tax identifier — financial fraud risk' },
  bankAccount: { level: 3, label: 'Bank account', why: 'Financial account number' },
  ifsc: { level: 2, label: 'IFSC', why: 'Identifies the bank branch' },
  salary: { level: 2, label: 'Salary (CTC)', why: 'Compensation is confidential' },
  emergencyContact: { level: 2, label: 'Emergency contact', why: 'Third-party personal data' },
  workHistory: { level: 2, label: 'Work history', why: 'Career record — re-identifying when combined' },
  role: { level: 1, label: 'Role', why: 'Org-internal' },
  department: { level: 1, label: 'Department', why: 'Org-internal' },
  status: { level: 1, label: 'Status', why: 'Org-internal' },
  joinDate: { level: 1, label: 'Join date', why: 'Org-internal' },
  exitDate: { level: 1, label: 'Exit date', why: 'Org-internal' },
  manager: { level: 1, label: 'Manager', why: 'Org-internal' },
  skills: { level: 1, label: 'Skills', why: 'Professional; not identifying on its own' },
  projects: { level: 1, label: 'Projects', why: 'Org-internal' },
  notes: { level: 1, label: 'Notes', why: 'Free text — scanned for sensitive content' },
};

const SKIP = new Set(['createdAt', 'updatedAt', 'source']);

// ---- Verhoeff checksum (Aadhaar's check digit) — separates real IDs from random 12-digit numbers
const VD = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const VP = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
const VINV = [0,4,3,2,1,5,6,7,8,9];

export function verhoeffValid(num) {
  const s = String(num || '').replace(/\D/g, '');
  if (!s) return false;
  let c = 0;
  [...s].reverse().forEach((d, i) => { c = VD[c][VP[i % 8][+d]]; });
  return c === 0;
}
export function verhoeffDigit(num) {
  let c = 0;
  [...String(num)].reverse().forEach((d, i) => { c = VD[c][VP[(i + 1) % 8][+d]]; });
  return VINV[c];
}

// ---- Pattern detectors for free text and values
const DETECTORS = [
  { type: 'aadhaar', label: 'Aadhaar number', level: 3, re: /\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b/g, validate: (v) => verhoeffValid(v) },
  { type: 'pan', label: 'PAN', level: 3, re: /\b[A-Z]{3}[PCHFATBLJG][A-Z]\d{4}[A-Z]\b/g },
  { type: 'passport', label: 'Passport number', level: 3, re: /(?<=passport[^A-Za-z0-9]{0,15}(?:no\.?|number)?[^A-Za-z0-9]{0,5})[A-Z]\d{7}\b/gi },
  { type: 'bank_account', label: 'Bank account number', level: 3, re: /(?<=(?:a\/c|account|acct)[^0-9]{0,20})\d{9,18}\b/gi },
  { type: 'health', label: 'Health information', level: 3, re: /\b(?:diabet\w*|asthma\w*|pregnan\w*|disabilit\w*|hiv|cancer|tumou?r|medical leave|depress\w*|anxiety disorder|surgery|chemotherapy|blood group\s*[:\-]?\s*(?:ab|a|b|o)[+-])/gi },
  { type: 'ifsc', label: 'IFSC code', level: 2, re: /\b[A-Z]{4}0[A-Z0-9]{6}\b/g },
  { type: 'email', label: 'Email address', level: 2, re: /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g },
  { type: 'phone', label: 'Phone number', level: 2, re: /(?:\+91[ -]?)?\b[6-9]\d{4}[ -]?\d{5}\b/g },
  { type: 'dob', label: 'Date of birth', level: 2, re: /(?<=(?:dob|d\.o\.b\.?|date of birth|born on)[^0-9]{0,12})(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2})/gi },
  { type: 'address', label: 'Postal address', level: 2, re: /(?<=address\s*[:\-]\s*)[^\n]{8,}/gi },
  { type: 'pincode', label: 'PIN code', level: 2, re: /(?<=(?:pin(?:\s?code)?\s*[:\-]?\s*|[A-Za-z]+\s?[-–]\s?))[1-9]\d{5}\b/gi },
  { type: 'salary', label: 'Salary figure', level: 2, re: /(?:₹|\brs\.?|\binr)\s?[\d,]+(?:\.\d+)?(?:\s?(?:lpa|lakhs?|cr|k)\b)?|\b\d+(?:\.\d+)?\s?(?:lpa|lakhs? per annum)\b/gi },
];

export function scanText(text) {
  if (!text) return [];
  text = String(text);
  const all = [];
  for (const d of DETECTORS) {
    d.re.lastIndex = 0;
    let m;
    while ((m = d.re.exec(text))) {
      if (!m[0]) { d.re.lastIndex++; continue; }
      if (d.validate && !d.validate(m[0])) continue;
      all.push({ type: d.type, label: d.label, level: d.level, start: m.index, end: m.index + m[0].length, value: m[0] });
    }
  }
  all.sort((a, b) => a.start - b.start || b.level - a.level || (b.end - b.start) - (a.end - a.start));
  const out = [];
  for (const f of all) {
    const last = out[out.length - 1];
    if (last && f.start < last.end) {
      // overlapping spans: keep the more sensitive, then the longer one
      if (f.level > last.level || (f.level === last.level && f.end - f.start > last.end - last.start)) out[out.length - 1] = f;
      continue;
    }
    out.push(f);
  }
  return out;
}

const flatten = (v) => (v == null ? '' : typeof v === 'object' ? (Array.isArray(v) ? v.map(flatten).join(' \n ') : Object.values(v).map(flatten).join(' | ')) : String(v));

export function classifyValue(key, value) {
  const schema = FIELD_SCHEMA[key];
  let level = schema?.level ?? 1;
  const reasons = [schema ? schema.why : 'Unknown field — treated as internal'];
  const findings = key === 'aadhaar' || key === 'pan' ? [] : scanText(flatten(value));
  for (const f of findings) {
    if (f.level > level) { level = f.level; }
    if (f.level >= 2) reasons.push(`contains ${f.label.toLowerCase()}`);
  }
  return { level, reasons: [...new Set(reasons)], findings };
}

export function classifyRecord(rec) {
  const fields = {};
  let max = 0;
  const counts = [0, 0, 0, 0];
  for (const [k, v] of Object.entries(rec || {})) {
    if (SKIP.has(k) || v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
    const c = classifyValue(k, v);
    fields[k] = c;
    counts[c.level]++;
    if (c.level > max) max = c.level;
  }
  return { fields, max, counts };
}
