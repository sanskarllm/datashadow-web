// Compares salaries with market ranges without sending a salary.
//   1. each person is reduced to a coarse job group (family, level, experience, city type)
//   2. only the groups are sent, mixed with random ones, in random order
//   3. the server returns a pay range per group
//   4. the browser puts each real salary next to its range
import { TASKS, decide } from './decide.js';
import { experienceYears } from './transforms.js';

const FRESH_DAYS = 30;
const MIN_GROUPS = 6; // a request never holds fewer groups than this

const OPTIONS = {
  family: ['engineering', 'data', 'product', 'design', 'people', 'sales', 'finance', 'operations', 'other'],
  level: ['junior', 'mid', 'senior', 'lead', 'manager'],
  experience: ['0-2', '3-5', '6-10', '11+'],
  city: ['metro', 'non-metro'],
};
const FAMILY = [
  ['data', /\bdata\b|machine learning|scientist|analytics/i], ['design', /design|\bux\b|\bui\b/i], ['product', /product/i],
  ['people', /\bhr\b|human resource|people|talent|recruit/i], ['sales', /sales|business development|account executive/i], ['finance', /financ|accountant|audit|\btax\b/i],
  ['operations', /operation|logistic|supply|admin/i], ['engineering', /engineer|developer|devops|\bqa\b|architect|programmer|software/i],
];
const METRO = new Set(['bengaluru', 'bangalore', 'mumbai', 'delhi', 'new delhi', 'hyderabad', 'chennai', 'pune', 'kolkata', 'gurugram', 'gurgaon', 'noida']);

const familyOf = (text) => FAMILY.find(([, re]) => re.test(text || ''))?.[0];
function levelOf(role = '') {
  if (/director|\bvp\b|\bhead\b|chief/i.test(role) || (/manager/i.test(role) && !/product manager/i.test(role))) return 'manager';
  if (/\blead\b|principal|staff/i.test(role)) return 'lead';
  if (/senior|\bsr\b/i.test(role)) return 'senior';
  if (/junior|\bjr\b|associate|intern|trainee/i.test(role)) return 'junior';
  return 'mid';
}
const band = (years) => (years < 3 ? '0-2' : years < 6 ? '3-5' : years < 11 ? '6-10' : '11+');

export const groupOf = (e) => ({
  family: familyOf(e.role) || familyOf(e.department) || 'other',
  level: levelOf(e.role),
  experience: band(experienceYears(e)),
  city: METRO.has(String(e.city || '').trim().toLowerCase()) ? 'metro' : 'non-metro',
});
export const groupKey = (g) => [g.family, g.level, g.experience, g.city].join('|');

const rand = (n) => Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * n);
const randomGroup = () => Object.fromEntries(Object.entries(OPTIONS).map(([k, v]) => [k, v[rand(v.length)]]));

export function buildRequest(groups) {
  const all = new Map(groups.map((g) => [groupKey(g), g]));
  const target = Math.max(MIN_GROUPS, Math.ceil(all.size * 1.5));
  while (all.size < target) { const g = randomGroup(); all.set(groupKey(g), g); }
  const list = [...all.values()];
  for (let i = list.length - 1; i > 0; i--) { const j = rand(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  return { groups: list };
}

export const comparable = (state) => state.employees.filter((e) => e.status !== 'exited' && Number(e.salary) > 0 && e.role);

// Uses only the vault: what each salary looks like against the ranges saved so far.
export function results(state) {
  const ranges = state.market || {};
  return comparable(state).map((e) => {
    const group = groupOf(e), range = ranges[groupKey(group)];
    if (!range) return { e, group };
    const verdict = e.salary < range.low ? 'below' : e.salary > range.high ? 'above' : 'within';
    return { e, group, range, verdict, gap: e.salary / range.median - 1 };
  });
}

// Job groups whose range isn't saved yet, or is too old to use.
export function missingGroups(state, now = Date.now()) {
  const groups = new Map(comparable(state).map((e) => { const g = groupOf(e); return [groupKey(g), g]; }));
  return { total: groups.size, missing: [...groups].filter(([k]) => !(now - state.market?.[k]?.at < FRESH_DAYS * 86400000)).map(([, g]) => g) };
}

// Runs the comparison and returns a record of what happened. `send` makes the server call.
export async function compareWithMarket(state, send, { online = true, now = Date.now() } = {}) {
  const { total, missing } = missingGroups(state, now);
  const run = { at: now, people: comparable(state).length, groups: total, missing: missing.length, sent: null, updated: false };
  run.decision = decide(TASKS.market, { online, saved: !missing.length });

  if (run.decision.place === 'both') {
    const request = buildRequest(missing);
    let reply;
    try { reply = await send(request); } catch (err) {
      if (err.status) throw err; // the server answered and refused: a real error, not a lost connection
      run.decision = decide(TASKS.market, { online: false });
      return run;
    }
    run.sent = request;
    state.market = { ...(state.market || {}) };
    request.groups.forEach((g, i) => { state.market[groupKey(g)] = { ...reply.ranges[i], at: now }; });
    run.updated = true;
  }
  return run;
}
