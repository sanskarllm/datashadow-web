// Market pay ranges. These are SAMPLE figures made up for this demo, not survey data:
// replace `median()` with a licensed dataset before relying on them.
//
// The service only understands job groups. A request may contain nothing but the four
// coarse values below, so there is no place to put a name, a salary or an employee id.

const GROUP = {
  family: { engineering: 1650000, data: 1750000, product: 1900000, design: 1350000, people: 1200000, sales: 1250000, finance: 1150000, operations: 950000, other: 1000000 },
  level: { junior: 0.62, mid: 1, senior: 1.4, lead: 1.75, manager: 1.95 },
  experience: { '0-2': 0.85, '3-5': 1, '6-10': 1.12, '11+': 1.28 },
  city: { metro: 1, 'non-metro': 0.83 },
};
const FIELDS = Object.keys(GROUP);
const MAX_GROUPS = 60;

const valid = (g) => g && typeof g === 'object' && !Array.isArray(g)
  && Object.keys(g).length === FIELDS.length
  && FIELDS.every((f) => typeof g[f] === 'string' && Object.hasOwn(GROUP[f], g[f]));

const round = (n) => Math.round(n / 10000) * 10000;
const median = (g) => FIELDS.reduce((n, f) => n * GROUP[f][g[f]], 1);

// Returns null when the request holds anything other than well-formed job groups.
export function marketRanges(body) {
  if (!body || Object.keys(body).length !== 1 || !Array.isArray(body.groups)) return null;
  if (!body.groups.length || body.groups.length > MAX_GROUPS || !body.groups.every(valid)) return null;
  return body.groups.map((g) => { const m = median(g); return { low: round(m * 0.8), median: round(m), high: round(m * 1.25) }; });
}
