// Runs the real browser client (auth.js, store.js) against the real service (core.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, ConflictError } from '../api/core.mjs';
import { Session } from '../public/js/auth.js';
import { Vault } from '../public/js/store.js';

const db = {}, wire = [];
const tick = () => new Promise((r) => setTimeout(r, 1));
const api = createApi({
  store: {
    get: async (k) => { await tick(); return db[k] ? structuredClone(db[k]) : null; },
    create: async (k, v) => { if (db[k]) return false; db[k] = { ...structuredClone(v), _v: 1 }; return true; },
    set: async (k, v) => { await tick(); if (db[k]._v !== v._v) throw new ConflictError(); db[k] = { ...structuredClone(v), _v: v._v + 1 }; },
  },
});
globalThis.fetch = (path, init = {}) => { wire.push(init.body || ''); const { cache, ...rest } = init; return api(new Request(`http://localhost${path}`, rest)); };

const PW = 'correct horse battery staple', PW2 = 'violet tractor monsoon lamp';
const acct = { account: 'Test Co', username: 'amara' };
const admin = new Session();
let code, file;

test('register, then seal a vault with the account key', async () => {
  code = await admin.register({ ...acct, holderName: 'Amara N', password: PW });
  assert.equal(admin.isAdmin, true);
  const v = new Vault();
  await v.create(admin, [{ id: 'e1', name: 'Secret Person' }]);
  const text = await v.sealed();
  assert.ok(!text.includes('Secret Person'));
  file = new File([text], 'a.dshr');
});

test('a second account cannot take the same name', async () => {
  await assert.rejects(new Session().register({ ...acct, account: 'test  co', holderName: 'X', password: PW }), /taken/);
});

test('sign in on another device opens the same vault', async () => {
  const s = new Session();
  await s.login({ ...acct, password: PW });
  const v = new Vault();
  await v.open(file, s);
  assert.equal(v.state.employees[0].name, 'Secret Person');
});

test('a different account cannot open the vault', async () => {
  const other = new Session();
  await other.register({ account: 'Other Co', username: 'zed', holderName: 'Z', password: PW });
  await assert.rejects(new Vault().open(file, other), /different account/);
});

test('member: temporary password, forced change, no admin access', async () => {
  const temp = await admin.addUser({ username: 'ravi', holderName: 'Ravi K', role: 'member' });
  const m = new Session();
  await m.login({ account: 'Test Co', username: 'ravi', password: temp });
  assert.equal(m.user.mustChangePassword, true);
  await assert.rejects(m.call('GET', '/account'), /temporary password/);
  await m.changePassword(temp, PW2);
  await assert.rejects(m.call('GET', '/users'), /Admins only/);
  const own = await m.call('GET', '/account');
  assert.deepEqual(own.users.map((u) => u.username), ['ravi']);
  const v = new Vault();
  await v.open(file, m);
  assert.equal(v.state.employees.length, 1);
  await admin.updateUser('ravi', { disabled: true });
  await assert.rejects(m.call('GET', '/me'), /expired/);
  await assert.rejects(admin.updateUser('amara', { role: 'member' }), /at least one admin/);
});

test('changing the password signs out other sessions; old files still open', async () => {
  const old = new Session();
  await old.login({ ...acct, password: PW });
  await admin.changePassword(PW, PW2);
  await assert.rejects(old.call('GET', '/me'), /expired/);
  await assert.rejects(new Session().login({ ...acct, password: PW }), /incorrect/);
  await new Vault().open(file, admin);
});

test('recovery code resets the password and keeps the same vault key', async () => {
  await assert.rejects(new Session().recover({ ...acct, code: 'AAAA-BBBB', password: PW }), /incorrect/);
  await new Session().recover({ ...acct, code: code.toLowerCase(), password: PW });
  const s = new Session();
  await s.login({ ...acct, password: PW });
  await new Vault().open(file, s);
});

test('parallel wrong guesses still trigger the lockout', async () => {
  const guess = () => api(new Request('http://localhost/api/login', { method: 'POST', body: JSON.stringify({ ...acct, authKey: 'x'.repeat(44) }) })).then((r) => r.status);
  for (let i = 0; i < 3; i++) await Promise.all([guess(), guess(), guess()]);
  await assert.rejects(new Session().login({ ...acct, password: PW }), /Too many failed/);
});

test('forged tokens are rejected', async () => {
  const s = new Session();
  const body = Buffer.from(JSON.stringify({ t: 'session', a: 'test-co', u: 'amara', v: 3, exp: 9e15 })).toString('base64url');
  for (const t of ['a.b', `${body}.AAAA`, `${body}.${'A'.repeat(43)}`]) {
    s.token = t;
    await assert.rejects(s.call('GET', '/me'), /expired/);
  }
});

test('the service refuses employee data', async () => {
  await assert.rejects(new Session().call('POST', '/prelogin', { ...acct, employees: [] }), /never accepts employee data/);
});

test('no password, recovery code or raw key was ever sent or stored', () => {
  const everything = wire.join('\n') + JSON.stringify(db);
  const raw = Buffer.from(admin.vaultKey).toString('base64');
  for (const secret of [PW, PW2, code, code.replaceAll('-', ''), raw, 'Secret Person']) assert.ok(!everything.includes(secret));
  const sent = JSON.parse(wire.find((w) => w.includes('"holderName"')));
  assert.ok(!JSON.stringify(db).includes(sent.authKey), 'the auth key is only stored hashed');
});
