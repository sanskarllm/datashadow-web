import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../api/core.mjs';
import { marketRanges } from '../api/market.mjs';
import { Session } from '../public/js/auth.js';
import { seedEmployees } from '../public/js/seed.js';
import { TASKS, decide } from '../public/js/decide.js';
import { compareWithMarket, results, groupOf, comparable, buildRequest } from '../public/js/market.js';

const db = {}, wire = [];
const api = createApi({ store: {
  get: async (k) => (db[k] ? structuredClone(db[k]) : null),
  create: async (k, v) => { if (db[k]) return false; db[k] = { ...structuredClone(v), _v: 1 }; return true; },
  set: async (k, v) => { db[k] = { ...structuredClone(v), _v: v._v + 1 }; },
} });
globalThis.fetch = (path, init = {}) => { wire.push([path, init.body || '']); const { cache, ...rest } = init; return api(new Request(`http://localhost${path}`, rest)); };

const s = new Session();
await s.register({ account: 'Pay Co', username: 'amara', holderName: 'Amara N', password: 'lantern river copper nine' });
const send = (body) => s.call('POST', '/market', body);

test('the rule picks a place from sensitivity, need and connection', () => {
  const place = (t, o) => decide(t, o).place;
  assert.equal(place(TASKS.search), 'browser');
  assert.equal(place(TASKS.intake, { online: false }), 'browser');
  assert.equal(place(TASKS.users), 'server');
  assert.equal(place(TASKS.market), 'both');
  assert.equal(place(TASKS.market, { online: false }), 'wait');
  assert.equal(place(TASKS.market, { online: false, saved: true }), 'browser');
  assert.equal(place({ inputs: ['aadhaar'], needs: 'a check' }), 'blocked');
  assert.equal(place({ inputs: ['somethingNew'], needs: 'a check' }), 'blocked', 'unknown fields are treated as restricted');
});

test('only job groups are sent, and salaries are compared in the browser', async () => {
  const state = { employees: seedEmployees() };
  wire.length = 0;
  const run = await compareWithMarket(state, send);
  assert.equal(run.decision.place, 'both');
  assert.equal(wire.length, 1);
  const sent = JSON.parse(wire[0][1]);
  assert.deepEqual(Object.keys(sent), ['groups']);
  assert.ok(sent.groups.length >= run.missing * 1.5, 'random groups are mixed in');
  for (const g of sent.groups) assert.deepEqual(Object.keys(g).sort(), ['city', 'experience', 'family', 'level']);
  for (const e of state.employees) for (const v of [e.name, e.id, e.email, e.aadhaar, String(e.salary), e.address, e.role]) assert.ok(!wire[0][1].includes(v), v);
  const r = results(state);
  assert.equal(r.length, comparable(state).length);
  assert.ok(r.every((x) => x.range && x.verdict));
  assert.ok(new Set(r.map((x) => x.verdict)).size > 1);
  for (const x of r) assert.equal(x.verdict, x.e.salary < x.range.low ? 'below' : x.e.salary > x.range.high ? 'above' : 'within');
  assert.ok(!JSON.stringify(db).includes('non-metro'), 'the service does not keep the groups');

  // second run: nothing is sent, even without a connection
  wire.length = 0;
  assert.equal((await compareWithMarket(state, send, { online: false })).decision.place, 'browser');
  assert.equal(wire.length, 0);
});

test('one person is hidden among other groups', () => {
  assert.ok(buildRequest([groupOf(seedEmployees()[0])]).groups.length >= 6);
});

test('offline: waits without sending, then works when the connection is back', async () => {
  const state = { employees: seedEmployees() };
  const lost = () => { throw new Error('network'); };
  assert.equal((await compareWithMarket(state, lost, { online: false })).decision.place, 'wait');
  assert.equal((await compareWithMarket(state, lost)).decision.place, 'wait', 'a dropped connection also waits');
  assert.equal(state.market, undefined);
  assert.equal((await compareWithMarket(state, send)).updated, true);
});

test('the service refuses anything that is not a plain job group', async () => {
  const g = { family: 'data', level: 'mid', experience: '3-5', city: 'metro' };
  assert.equal(marketRanges({ groups: [g] }).length, 1);
  for (const bad of [{}, { groups: [] }, { groups: [{ ...g, note: 'Priya' }] }, { groups: [{ ...g, city: 'Kochi' }] }, { groups: [{ ...g, family: 'constructor' }] }, { groups: [g], who: 'x' }, { groups: Array(61).fill(g) }]) {
    await assert.rejects(send(bad), (e) => e.status === 400);
  }
  await assert.rejects(new Session().call('POST', '/market', { groups: [g] }), (e) => e.status === 401);
});
