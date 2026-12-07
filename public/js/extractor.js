// Local document processing: finds name, contact details, Aadhaar, PAN, address,
// work history, active projects, skills and more in a resume or joining form.
// Pure JavaScript, no network.
import { scanText, verhoeffValid } from './classifier.js';
import { cityFromAddress } from './transforms.js';

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MON = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const DATE = `(?:${MON}\\s*,?\\s*)?(?:19|20)\\d{2}`;
const RANGE = new RegExp(`(${DATE})\\s*(?:-|–|—|to|till|until)\\s*(${DATE}|present|current|now|till date|date|ongoing)`, 'i');
const ROLE_WORDS = /\b(engineer|developer|manager|analyst|designer|lead|intern|executive|consultant|specialist|head|director|associate|officer|architect|scientist|administrator|tester|qa|sde|founder|partner|trainee)\b/i;

const HEADERS = [
  [/^(work\s*history|work\s*experience|experience|employment(\s*history)?|professional\s*experience|career\s*history)\s*:?$/i, 'work'],
  [/^(active|current|ongoing)\s*projects\s*:?$/i, 'projects-active'],
  [/^(past|previous|completed)\s*projects\s*:?$/i, 'projects-done'],
  [/^(key\s*)?projects\s*:?$/i, 'projects'],
  [/^(key\s*|technical\s*|core\s*)?skills\s*:?$/i, 'skills'],
  [/^(education|academics|qualifications|certifications?|languages|hobbies|interests|references|personal details|declaration|summary|objective)\s*:?$/i, 'other'],
];
const LABEL_LINE = /^[A-Za-z][\w .\/()&-]{0,30}:\s/;

function toYM(s) {
  if (!s) return null;
  const y = /(19|20)\d{2}/.exec(s)?.[0];
  const m = /([a-z]{3})/i.exec(s)?.[1]?.toLowerCase();
  return y ? `${y}-${String(MONTHS[m] || 1).padStart(2, '0')}` : null;
}

export function toISODate(s) {
  if (!s) return '';
  let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s);
  if (m) {
    const y = m[3].length === 2 ? (+m[3] > 30 ? '19' : '20') + m[3] : m[3];
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  const t = Date.parse(s);
  return isNaN(t) ? '' : new Date(t).toISOString().slice(0, 10);
}

export function parseINR(s) {
  if (!s) return null;
  const n = parseFloat(String(s).replace(/[^\d.]/g, ''));
  if (isNaN(n)) return null;
  if (/lpa|lakh|\bl\b/i.test(s)) return Math.round(n * 100000);
  if (/\bcr\b|crore/i.test(s)) return Math.round(n * 10000000);
  if (/\bk\b/i.test(s)) return Math.round(n * 1000);
  return Math.round(n);
}

export function parseWorkLine(line) {
  const m = RANGE.exec(line);
  if (!m) return null;
  const rest = (line.slice(0, m.index) + ' ' + line.slice(m.index + m[0].length))
    .replace(/[()[\]]/g, ' ').replace(/^[\s•*·\-–—]+/, '').replace(/[\s,|:\-–—]+$/, '').replace(/\s{2,}/g, ' ').trim();
  let role = '', company = '';
  const at = /\s+(?:at|@)\s+/i;
  if (at.test(rest)) [role, company] = rest.split(at);
  else {
    const parts = rest.split(/\s+[|–—-]\s+|\s*,\s*|\s*\|\s*/).filter(Boolean);
    if (parts.length >= 2) {
      if (ROLE_WORDS.test(parts[0]) && !ROLE_WORDS.test(parts[1])) [role, company] = parts;
      else [company, role] = parts;
    } else company = parts[0] || '';
  }
  return {
    company: (company || '').trim(),
    role: (role || '').trim(),
    from: toYM(m[1]),
    to: /present|current|now|date|ongoing/i.test(m[2]) ? null : toYM(m[2]),
  };
}

export function parseProjectLine(line, defaultStatus = 'active') {
  let s = line.replace(/^[\s•*·\-–—]+|^\d+[.)]\s*/g, '').trim();
  if (!s) return null;
  let status = defaultStatus;
  const st = /\((active|ongoing|current|in progress|completed|done|delivered|closed|on hold)\)/i.exec(s) || /\b(active|ongoing|in progress|completed|delivered|on hold)\s*$/i.exec(s);
  if (st) {
    status = /complete|done|deliver|closed/i.test(st[1]) ? 'completed' : /hold/i.test(st[1]) ? 'on-hold' : 'active';
    s = s.replace(st[0], '').trim();
  }
  const [name, ...r] = s.split(/\s+[–—-]\s+|\s*:\s+|\s*\|\s*/);
  if (!name || name.length > 80) return null;
  return { name: name.trim(), role: r.join(' – ').trim(), status };
}

const splitList = (s) => s.split(/[,;|•]/).map((x) => x.trim()).filter((x) => x && x.length < 40);

export function extractProfile(text) {
  const t0 = performance.now();
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim());
  const findings = scanText(text);
  const first = (type) => findings.find((f) => f.type === type)?.value || '';
  const label = (re) => { for (const l of lines) { const m = re.exec(l); if (m) return m[1].trim(); } return ''; };

  const p = {
    name: '', email: '', phone: '', dob: '', address: '', city: '', aadhaar: '', pan: '', bankAccount: '', ifsc: '',
    salary: null, role: '', department: '', joinDate: '', skills: [], workHistory: [], projects: [], emergencyContact: '', notes: '',
  };

  p.name = label(/^(?:full\s+|candidate\s+|employee\s+)?name\s*[:\-]\s*(.+)$/i) ||
    lines.slice(0, 6).find((l) => /^[A-Z][a-z]+(?:\s+[A-Z][a-z.]*){1,3}$/.test(l) && !/curriculum|resume|vitae|profile|form/i.test(l)) || '';
  p.email = first('email');
  const ph = first('phone').replace(/\D/g, '').slice(-10);
  p.phone = ph ? `+91 ${ph.slice(0, 5)} ${ph.slice(5)}` : '';
  const aad = (label(/^(?:aadhaa?r|uid(?:ai)?)(?:\s*(?:no\.?|number|card))?\s*[:\-]\s*(.+)$/i) || first('aadhaar')).replace(/\D/g, '').slice(0, 12);
  p.aadhaar = aad.length === 12 ? aad.replace(/(\d{4})(\d{4})(\d{4})/, '$1 $2 $3') : '';
  p.aadhaarValid = p.aadhaar ? verhoeffValid(aad) : null;
  p.pan = (first('pan') || label(/^pan(?:\s*(?:no\.?|number|card))?\s*[:\-]\s*([A-Z0-9]{10})/i)).toUpperCase();
  p.dob = toISODate(label(/^(?:date of birth|dob|d\.o\.b\.?|born(?: on)?)\s*[:\-]\s*(.+)$/i) || first('dob'));
  p.address = label(/^(?:permanent\s+|current\s+|residential\s+|home\s+)?address\s*[:\-]\s*(.+)$/i) || first('address');
  p.city = cityFromAddress(p.address);
  p.bankAccount = (label(/^(?:bank\s*)?(?:a\/c|account)(?:\s*(?:no\.?|number))?\s*[:\-]\s*(.+)$/i).match(/\d{9,18}/)?.[0]) || first('bank_account');
  p.ifsc = first('ifsc');
  p.salary = parseINR(label(/^(?:expected\s+|current\s+|annual\s+)?(?:ctc|salary|compensation)\s*[:\-]\s*(.+)$/i) || first('salary'));
  p.role = label(/^(?:current\s+)?(?:role|designation|title|position|job title)\s*[:\-]\s*(.+)$/i);
  p.department = label(/^(?:department|dept\.?|team|division)\s*[:\-]\s*(.+)$/i);
  p.joinDate = toISODate(label(/^(?:date of joining|doj|joining date|start date|joined(?: on)?)\s*[:\-]\s*(.+)$/i));
  p.emergencyContact = label(/^emergency\s*contact\s*[:\-]\s*(.+)$/i);
  p.notes = label(/^(?:notes?|remarks|comments)\s*[:\-]\s*(.+)$/i);
  const sk = label(/^(?:key\s+|technical\s+|core\s+)?skills?(?:\s*set)?\s*[:\-]\s*(.+)$/i);
  if (sk) p.skills = splitList(sk);
  const inlineProj = label(/^(?:active|current|ongoing)\s*projects?\s*[:\-]\s*(.+)$/i);
  if (inlineProj) p.projects.push(...splitList(inlineProj).map((n) => ({ name: n, role: '', status: 'active' })));

  // section walk
  let mode = 'none';
  for (const line of lines) {
    if (!line) continue;
    const h = HEADERS.find(([re]) => re.test(line));
    if (h) { mode = h[1]; continue; }
    if (mode === 'work' || (mode === 'none' && !LABEL_LINE.test(line))) {
      const w = parseWorkLine(line);
      if (w && (w.company || w.role)) p.workHistory.push(w);
    } else if (mode.startsWith('projects') && !LABEL_LINE.test(line)) {
      const pr = parseProjectLine(line, mode === 'projects-done' ? 'completed' : 'active');
      if (pr && !p.projects.some((x) => x.name.toLowerCase() === pr.name.toLowerCase())) p.projects.push(pr);
    } else if (mode === 'skills' && !LABEL_LINE.test(line)) {
      p.skills.push(...splitList(line.replace(/^[\s•*·\-–—]+/, '')));
    }
  }
  p.skills = [...new Set(p.skills)];
  if (!p.role) p.role = p.workHistory.find((w) => !w.to)?.role || '';

  const found = Object.entries(p).filter(([k, v]) => k !== 'aadhaarValid' && (Array.isArray(v) ? v.length : v)).map(([k]) => k);
  return { profile: p, findings, found, ms: +(performance.now() - t0).toFixed(1) };
}
