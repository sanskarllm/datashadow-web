// DataShadow account service — runs as a Netlify Function in production and inside
// server.js locally. Same code, different storage adapter.
//
// What it stores per account: account name, holder names, usernames, roles,
// a scrypt hash of each user's *derived* auth key (never the password), each user's
// vault key encrypted with a key only their password can produce, a recovery copy of
// the vault key encrypted with a recovery code, and sign-in history.
// It never receives passwords, decrypted keys or employee data, and refuses requests
// that look like they contain employee records.
import crypto from 'node:crypto';
import { marketRanges } from './market.mjs';

const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const SESSION_MS = 8 * 60 * 60 * 1000;
const RECOVERY_TOKEN_MS = 10 * 60 * 1000;
const KDF_ITER = 600000;
const AUDIT_CAP = 300;

const json = (status, obj) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
});
const clean = (s, max = 64) => (typeof s === 'string' ? s.trim().slice(0, max) : '');
export const slugify = (s) => clean(s, 80).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
const userKey = (u) => clean(u, 64).toLowerCase();
const okUsername = (u) => /^[a-z0-9._@+-]{3,64}$/i.test(u || '');
const isB64 = (s, min, max) => typeof s === 'string' && s.length >= min && s.length <= max && /^[A-Za-z0-9+/=_-]+$/.test(s);
const okWrapped = (w) => w && isB64(w.iv, 12, 32) && isB64(w.ct, 40, 200);
const okKdf = (k) => k && k.alg === 'PBKDF2-SHA256' && Number.isInteger(k.iterations) && k.iterations >= 300000 && k.iterations <= 5000000 && isB64(k.salt, 16, 64);
const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));

async function hashAuth(authKey) {
  const salt = crypto.randomBytes(16);
  return { alg: 'scrypt-N16384-r8-p1', salt: salt.toString('base64'), hash: (await scrypt(authKey, salt)).toString('base64') };
}
async function verifyAuth(authKey, rec) {
  if (!rec) return false;
  const got = await scrypt(String(authKey || ''), Buffer.from(rec.salt, 'base64'));
  const want = Buffer.from(rec.hash, 'base64');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// Verhoeff (Aadhaar check digit) — used to refuse requests carrying employee identifiers
const VD = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const VP = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
const verhoeff = (n) => { let c = 0; [...n].reverse().forEach((d, i) => { c = VD[c][VP[i % 8][+d]]; }); return c === 0; };
const EMPLOYEE_KEYS = /"(employees|aadhaar|pan|salary|bankAccount|dob|address|workHistory|ifsc)"\s*:/i;
function looksLikeEmployeeData(text) {
  if (EMPLOYEE_KEYS.test(text)) return true;
  for (const m of text.matchAll(/(?<![A-Za-z0-9+/])[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?![A-Za-z0-9+/])/g)) if (verhoeff(m[0].replace(/\D/g, ''))) return true;
  return /(?<![A-Za-z0-9+/])[A-Z]{3}[PCHFATBLJG][A-Z]\d{4}[A-Z](?![A-Za-z0-9+/])/.test(text);
}

// Storage adapter contract:
//   get(key)          → document (with its version in _v) or null
//   create(key, doc)  → true, or false if the key already exists (atomic)
//   set(key, doc)     → saves only if the stored version is still doc._v, otherwise throws
//                       ConflictError. The request is then re-run, so parallel guesses
//                       can't overwrite each other's failed-attempt count.
export class ConflictError extends Error {}

export function createApi({ store, secret: envSecret }) {
  let secretP;
  const getSecret = () => (secretP ||= (async () => {
    if (envSecret && envSecret.length >= 32) return envSecret;
    let m = await store.get('meta/secret');
    if (!m) { await store.create('meta/secret', { secret: crypto.randomBytes(48).toString('base64'), createdAt: Date.now() }); m = await store.get('meta/secret'); }
    return m.secret;
  })());

  async function sign(payload) {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const mac = crypto.createHmac('sha256', await getSecret()).update(body).digest('base64url');
    return `${body}.${mac}`;
  }
  async function verifyToken(tok) {
    const [body, mac] = String(tok || '').split('.');
    if (!body || !mac) return null;
    const want = crypto.createHmac('sha256', await getSecret()).update(body).digest('base64url');
    if (want.length !== mac.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(mac))) return null;
    try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
  }
  async function fakeKdf(slug, u) {
    const salt = crypto.createHmac('sha256', await getSecret()).update(`fake:${slug}:${u}`).digest().subarray(0, 16).toString('base64');
    return { alg: 'PBKDF2-SHA256', iterations: KDF_ITER, salt };
  }

  const load = (slug) => store.get(`acct/${slug}`);
  const save = (acct) => store.set(`acct/${acct.slug}`, acct);
  const audit = (acct, event, username, ok = true, detail = '') => {
    acct.audit.unshift({ ts: Date.now(), event, username: username || null, ok, detail });
    acct.audit = acct.audit.slice(0, AUDIT_CAP);
  };
  const publicUser = (u) => ({
    username: u.username, holderName: u.holderName, role: u.role, disabled: !!u.disabled,
    mustChangePassword: !!u.mustChangePassword, locked: (u.lockedUntil || 0) > Date.now(),
    createdAt: u.createdAt, createdBy: u.createdBy || null, lastLogin: u.lastLogin || null, passwordChangedAt: u.passwordChangedAt || null,
  });
  const publicAccount = (a) => ({ name: a.name, slug: a.slug, createdAt: a.createdAt, keyId: a.keyId, users: Object.keys(a.users).length });

  async function issue(acct, u) {
    const exp = Date.now() + SESSION_MS;
    return { token: await sign({ t: 'session', a: acct.slug, u: userKey(u.username), v: u.tokenVersion || 0, exp }), expiresAt: exp };
  }

  async function authed(req) {
    const tok = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const p = await verifyToken(tok);
    if (!p || p.t !== 'session') return null;
    const acct = await load(p.a);
    const u = acct?.users[p.u];
    if (!u || u.disabled || (u.tokenVersion || 0) !== p.v) return null;
    return { acct, user: u };
  }

  function credentialFrom(b) {
    if (!isB64(b.authKey, 40, 64) || !okKdf(b.kdf) || !okWrapped(b.wrappedKey)) return null;
    return { authKey: b.authKey, kdf: { alg: b.kdf.alg, iterations: b.kdf.iterations, salt: b.kdf.salt }, wrappedKey: { iv: b.wrappedKey.iv, ct: b.wrappedKey.ct } };
  }
  async function setCredential(u, cred) {
    u.auth = await hashAuth(cred.authKey);
    u.kdf = cred.kdf;
    u.wrappedKey = cred.wrappedKey;
    u.tokenVersion = (u.tokenVersion || 0) + 1;
    u.fails = 0;
    u.lockedUntil = 0;
    u.passwordChangedAt = Date.now();
  }

  const routes = {
    'GET /health': async () => json(200, { ok: true, service: 'datashadow-accounts', time: Date.now() }),

    'POST /prelogin': async (b) => {
      const slug = slugify(b.account), u = userKey(b.username);
      const acct = slug && (await load(slug));
      const user = acct?.users[u];
      return json(200, { kdf: user ? user.kdf : await fakeKdf(slug, u) });
    },

    'POST /register': async (b) => {
      const name = clean(b.account, 64), slug = slugify(name);
      const holderName = clean(b.holderName, 80), username = clean(b.username, 64);
      if (!slug || slug.length < 2) return json(400, { error: 'Choose an account name with at least 2 letters or digits.' });
      if (!holderName) return json(400, { error: "Enter the account holder's full name." });
      if (!okUsername(username)) return json(400, { error: 'Username must be 3–64 characters: letters, digits, . _ @ + -' });
      const cred = credentialFrom(b);
      const rec = b.recovery && credentialFrom(b.recovery);
      if (!cred || !rec || !/^[0-9a-f]{16}$/.test(b.keyId || '')) return json(400, { error: 'Malformed key material.' });
      if (await load(slug)) return json(409, { error: 'That account name is taken. Choose another, or sign in.' });
      const now = Date.now();
      const user = { username, holderName, role: 'admin', createdAt: now, createdBy: 'self (account creator)', tokenVersion: 0 };
      await setCredential(user, cred);
      const acct = {
        slug, name, createdAt: now, keyId: b.keyId,
        users: { [userKey(username)]: user },
        recovery: { auth: await hashAuth(rec.authKey), kdf: rec.kdf, wrappedKey: rec.wrappedKey, createdAt: now, fails: 0, lockedUntil: 0 },
        audit: [],
      };
      audit(acct, 'account.created', username);
      user.lastLogin = now;
      // atomic: only succeeds if nobody claimed the name in the meantime
      if (!(await store.create(`acct/${slug}`, acct))) return json(409, { error: 'That account name is taken. Choose another, or sign in.' });
      return json(201, { ...(await issue(acct, user)), user: publicUser(user), account: publicAccount(acct), kdf: user.kdf, wrappedKey: user.wrappedKey, keyId: acct.keyId });
    },

    'POST /login': async (b) => {
      const slug = slugify(b.account), u = userKey(b.username);
      const acct = slug && (await load(slug));
      const user = acct?.users[u];
      const generic = json(401, { error: 'Account name, username or password is incorrect.' });
      if (!user) { await scrypt(String(b.authKey || ''), crypto.randomBytes(16)); return generic; }
      if ((user.lockedUntil || 0) > Date.now()) {
        audit(acct, 'login.blocked', user.username, false, 'locked');
        await save(acct);
        return json(423, { error: `Too many failed attempts. Try again in ${Math.ceil((user.lockedUntil - Date.now()) / 60000)} min, or ask an admin to reset your password.` });
      }
      if (!(await verifyAuth(b.authKey, user.auth))) {
        user.fails = (user.fails || 0) + 1;
        if (user.fails >= MAX_FAILS) { user.lockedUntil = Date.now() + LOCK_MS; user.fails = 0; audit(acct, 'user.locked', user.username, false, `${MAX_FAILS} failed attempts`); }
        audit(acct, 'login.failed', user.username, false);
        await save(acct);
        return generic;
      }
      if (user.disabled) { audit(acct, 'login.blocked', user.username, false, 'disabled'); await save(acct); return json(403, { error: 'This user has been disabled by an admin.' }); }
      user.fails = 0;
      user.lastLogin = Date.now();
      audit(acct, 'login.success', user.username);
      await save(acct);
      return json(200, { ...(await issue(acct, user)), user: publicUser(user), account: publicAccount(acct), kdf: user.kdf, wrappedKey: user.wrappedKey, keyId: acct.keyId });
    },

    'GET /me': async (_, ctx) => json(200, { user: publicUser(ctx.user), account: publicAccount(ctx.acct) }),

    // Pay ranges for coarse job groups. Nothing about the request is stored.
    'POST /market': async (b) => {
      const ranges = marketRanges(b);
      return ranges ? json(200, { ranges }) : json(400, { error: 'Refused: this request may only contain job groups.' });
    },

    'POST /password': async (b, ctx) => {
      const { acct, user } = ctx;
      if (!(await verifyAuth(b.currentAuthKey, user.auth))) { audit(acct, 'password.change_failed', user.username, false); await save(acct); return json(401, { error: 'Current password is incorrect.' }); }
      const cred = credentialFrom(b);
      if (!cred) return json(400, { error: 'Malformed key material.' });
      await setCredential(user, cred);
      user.mustChangePassword = false;
      audit(acct, 'password.changed', user.username);
      await save(acct);
      return json(200, { ...(await issue(acct, user)), user: publicUser(user), kdf: user.kdf });
    },

    'POST /logout': async (_, ctx) => { audit(ctx.acct, 'logout', ctx.user.username); await save(ctx.acct); return json(200, { ok: true }); },

    'GET /account': async (_, ctx) => {
      const { acct, user } = ctx;
      const users = Object.values(acct.users).filter((u) => user.role === 'admin' || u === user).map((u) => ({
        ...publicUser(u),
        passwordVerifier: { alg: u.auth.alg, salt: u.auth.salt, hash: u.auth.hash },
        kdf: u.kdf,
        wrappedVaultKey: u.wrappedKey,
      }));
      return json(200, {
        note: 'This is everything the account service stores for this account. There are no passwords, no decrypted keys and no employee data.',
        account: { name: acct.name, slug: acct.slug, createdAt: acct.createdAt, keyId: acct.keyId },
        users,
        recovery: user.role === 'admin' ? { createdAt: acct.recovery.createdAt, kdf: acct.recovery.kdf, wrappedVaultKey: acct.recovery.wrappedKey, verifier: { alg: acct.recovery.auth.alg } } : undefined,
        auditEntries: acct.audit.length,
      });
    },

    // ---- admin
    'GET /users': async (_, ctx) => json(200, { users: Object.values(ctx.acct.users).map(publicUser) }),

    'POST /users': async (b, ctx) => {
      const { acct, user } = ctx;
      const username = clean(b.username, 64), holderName = clean(b.holderName, 80);
      if (!okUsername(username)) return json(400, { error: 'Username must be 3–64 characters: letters, digits, . _ @ + -' });
      if (!holderName) return json(400, { error: 'Enter the full name.' });
      if (acct.users[userKey(username)]) return json(409, { error: 'That username already exists in this account.' });
      if (Object.keys(acct.users).length >= 200) return json(400, { error: 'User limit reached.' });
      const cred = credentialFrom(b);
      if (!cred) return json(400, { error: 'Malformed key material.' });
      const nu = { username, holderName, role: b.role === 'admin' ? 'admin' : 'member', createdAt: Date.now(), createdBy: user.username, mustChangePassword: true, tokenVersion: 0 };
      await setCredential(nu, cred);
      acct.users[userKey(username)] = nu;
      audit(acct, 'user.created', user.username, true, `${username} (${nu.role})`);
      await save(acct);
      return json(201, { user: publicUser(nu) });
    },

    'PATCH /users/:u': async (b, ctx, params) => {
      const { acct, user } = ctx;
      const target = acct.users[userKey(params.u)];
      if (!target) return json(404, { error: 'No such user.' });
      const admins = Object.values(acct.users).filter((x) => x.role === 'admin' && !x.disabled);
      const lastAdmin = target.role === 'admin' && admins.length <= 1;
      if (b.role && b.role !== target.role) {
        if (lastAdmin && b.role !== 'admin') return json(400, { error: 'An account needs at least one admin.' });
        target.role = b.role === 'admin' ? 'admin' : 'member';
        target.tokenVersion = (target.tokenVersion || 0) + 1;
        audit(acct, 'user.role_changed', user.username, true, `${target.username} → ${target.role}`);
      }
      if (typeof b.disabled === 'boolean' && b.disabled !== !!target.disabled) {
        if (b.disabled && (target === user || lastAdmin)) return json(400, { error: target === user ? "You can't disable yourself." : 'An account needs at least one active admin.' });
        target.disabled = b.disabled;
        target.tokenVersion = (target.tokenVersion || 0) + 1;
        audit(acct, b.disabled ? 'user.disabled' : 'user.enabled', user.username, true, target.username);
      }
      if (b.reset) {
        const cred = credentialFrom(b.reset);
        if (!cred) return json(400, { error: 'Malformed key material.' });
        await setCredential(target, cred);
        target.mustChangePassword = true;
        audit(acct, 'user.password_reset', user.username, true, target.username);
      }
      if (b.unlock) { target.lockedUntil = 0; target.fails = 0; audit(acct, 'user.unlocked', user.username, true, target.username); }
      await save(acct);
      return json(200, { user: publicUser(target) });
    },

    'DELETE /users/:u': async (_, ctx, params) => {
      const { acct, user } = ctx;
      const k = userKey(params.u), target = acct.users[k];
      if (!target) return json(404, { error: 'No such user.' });
      if (target === user) return json(400, { error: "You can't remove yourself." });
      if (target.role === 'admin' && Object.values(acct.users).filter((x) => x.role === 'admin' && !x.disabled).length <= 1) return json(400, { error: 'An account needs at least one admin.' });
      delete acct.users[k];
      audit(acct, 'user.removed', user.username, true, target.username);
      await save(acct);
      return json(200, { ok: true });
    },

    'GET /audit': async (_, ctx) => json(200, { audit: ctx.acct.audit.slice(0, 100) }),

    'POST /recovery': async (b, ctx) => {
      const rec = credentialFrom(b.recovery || {});
      if (!rec) return json(400, { error: 'Malformed key material.' });
      ctx.acct.recovery = { auth: await hashAuth(rec.authKey), kdf: rec.kdf, wrappedKey: rec.wrappedKey, createdAt: Date.now(), fails: 0, lockedUntil: 0 };
      audit(ctx.acct, 'recovery.regenerated', ctx.user.username);
      await save(ctx.acct);
      return json(200, { ok: true });
    },

    // ---- account recovery with the one-time recovery code
    'POST /recover/start': async (b) => {
      const slug = slugify(b.account);
      const acct = slug && (await load(slug));
      return json(200, { kdf: acct ? acct.recovery.kdf : await fakeKdf(slug, '#recovery') });
    },
    'POST /recover/unlock': async (b) => {
      const slug = slugify(b.account);
      const acct = slug && (await load(slug));
      const generic = json(401, { error: 'Account name or recovery code is incorrect.' });
      if (!acct) { await scrypt(String(b.recoveryAuthKey || ''), crypto.randomBytes(16)); return generic; }
      const r = acct.recovery;
      if ((r.lockedUntil || 0) > Date.now()) return json(423, { error: 'Too many attempts. Recovery is paused for 15 minutes.' });
      if (!(await verifyAuth(b.recoveryAuthKey, r.auth))) {
        r.fails = (r.fails || 0) + 1;
        if (r.fails >= MAX_FAILS) { r.lockedUntil = Date.now() + LOCK_MS; r.fails = 0; }
        audit(acct, 'recovery.failed', null, false);
        await save(acct);
        return generic;
      }
      r.fails = 0;
      audit(acct, 'recovery.unlocked', null);
      await save(acct);
      const token = await sign({ t: 'recovery', a: acct.slug, exp: Date.now() + RECOVERY_TOKEN_MS });
      return json(200, { token, wrappedKey: r.wrappedKey, admins: Object.values(acct.users).filter((u) => u.role === 'admin').map((u) => u.username) });
    },
    'POST /recover/reset': async (b) => {
      const p = await verifyToken(b.token);
      if (!p || p.t !== 'recovery') return json(401, { error: 'Recovery session expired. Start again.' });
      const acct = await load(p.a);
      const target = acct?.users[userKey(b.username)];
      if (!target || target.role !== 'admin') return json(400, { error: 'Recovery can only reset an admin user.' });
      const cred = credentialFrom(b);
      if (!cred) return json(400, { error: 'Malformed key material.' });
      await setCredential(target, cred);
      target.mustChangePassword = false;
      target.disabled = false;
      audit(acct, 'recovery.password_reset', target.username);
      await save(acct);
      return json(200, { ok: true });
    },
  };

  const PUBLIC = new Set(['GET /health', 'POST /prelogin', 'POST /register', 'POST /login', 'POST /recover/start', 'POST /recover/unlock', 'POST /recover/reset']);
  const ADMIN = new Set(['GET /users', 'POST /users', 'PATCH /users/:u', 'DELETE /users/:u', 'GET /audit', 'POST /recovery']);

  return async function handle(req) {
    try {
      const url = new URL(req.url);
      const path = url.pathname.replace(/^\/(\.netlify\/functions\/)?api/, '') || '/';
      let key = `${req.method} ${path}`, params = {};
      const m = /^\/users\/([^/]+)$/.exec(path);
      if (m) { key = `${req.method} /users/:u`; params = { u: decodeURIComponent(m[1]) }; }
      const fn = routes[key];
      if (!fn) return json(404, { error: 'Not found' });
      let body = {};
      if (req.method !== 'GET' && req.method !== 'DELETE') {
        const text = await req.text();
        if (text.length > 32 * 1024) return json(413, { error: 'Request too large.' });
        if (looksLikeEmployeeData(text)) return json(400, { error: 'Refused: the account service never accepts employee data.' });
        try { body = text ? JSON.parse(text) : {}; } catch { return json(400, { error: 'Invalid JSON.' }); }
      }
      const run = async () => {
      if (PUBLIC.has(key)) return await fn(body, null, params);
      const ctx = await authed(req);
      if (!ctx) return json(401, { error: 'Your session has expired. Please sign in again.' });
      if (ctx.user.mustChangePassword && !['POST /password', 'GET /me', 'POST /logout'].includes(key)) return json(403, { error: 'Change your temporary password first.' });
      if (ADMIN.has(key) && ctx.user.role !== 'admin') return json(403, { error: 'Admins only.' });
      return await fn(body, ctx, params);
      };
      for (let attempt = 0; attempt < 6; attempt++) {
        try { return await run(); } catch (err) { if (!(err instanceof ConflictError)) throw err; }
      }
      return json(503, { error: 'The account service is busy. Try again in a moment.' });
    } catch (err) {
      console.error('[api]', err);
      return json(500, { error: 'Account service error.' });
    }
  };
}
