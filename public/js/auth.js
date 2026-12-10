// Enhanced account sign-in with 2FA, sessions, more features.
// Original zero-knowledge design preserved.
import { toB64, fromB64 } from './crypto.js';

const enc = new TextEncoder();
const ITERATIONS = 600000;
const SECRET_FIELDS = { authKey: '‹derived proof, not the password›', currentAuthKey: '‹derived proof›', recoveryAuthKey: '‹derived proof›', token: '‹session token›', wrappedKey: '‹encrypted vault key›', totp: '‹TOTP secret›' };
const redact = (o) => (o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, SECRET_FIELDS[k] || redact(v)])) : o);

export async function derive(password, kdf) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromB64(kdf.salt), iterations: kdf.iterations, hash: 'SHA-256' }, base, 512));
  const authKey = toB64(bits.slice(0, 32));
  const kek = await crypto.subtle.importKey('raw', bits.slice(32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  bits.fill(0);
  return { authKey, kek };
}
async function wrap(kek, raw) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv: toB64(iv), ct: toB64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, raw)) };
}
const unwrap = async (kek, w) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(w.iv) }, kek, fromB64(w.ct)));

async function credential(password, vaultKey) {
  const kdf = { alg: 'PBKDF2-SHA256', iterations: ITERATIONS, salt: toB64(crypto.getRandomValues(new Uint8Array(16))) };
  const { authKey, kek } = await derive(password, kdf);
  return { authKey, kdf, wrappedKey: await wrap(kek, vaultKey) };
}
async function keyIdOf(raw) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
  return [...h.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomCode = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => ALPHA[b % 32]).join('').match(/.{1,4}/g).join('-');
const normCode = (c) => String(c).toUpperCase().replace(/[^A-Z0-9]/g, '');

export function passwordProblem(pw, words = []) {
  if (pw.length < 12) return 'Use at least 12 characters.';
  if (new Set(pw.toLowerCase()).size < 6) return 'Too repetitive. Use more varied characters.';
  if (/password|qwerty|letmein|welcome|admin123|123456/i.test(pw)) return 'Contains a very common password.';
  if (words.some((w) => w && w.length >= 4 && pw.toLowerCase().includes(w.toLowerCase()))) return "Don't include your name, username or account name.";
  return '';
}
export function passwordScore(pw) {
  if (!pw) return 0;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  return Math.min(4, (pw.length >= 12) + (pw.length >= 16) + (classes >= 3) + (pw.length >= 20 || classes === 4));
}

// Simple TOTP helpers (client-side generation for setup)
export async function generateTotpSecret() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return toB64(bytes).replace(/=/g, '');
}
export function totpUri(secret, account, username) {
  return `otpauth://totp/DataShadow:${encodeURIComponent(account)}:${encodeURIComponent(username)}?secret=${secret}&issuer=DataShadow`;
}

export class Session {
  constructor() { this.egress = []; this.onEgress = null; this.clear(); }
  clear() {
    this.vaultKey?.fill(0);
    this.token = null; this.user = null; this.account = null; this.kdf = null; this.vaultKey = null; this.keyId = null; this.expiresAt = 0; this.totpEnabled = false;
  }
  get active() { return !!this.token; }
  get isAdmin() { return this.user?.role === 'admin'; }

  async call(method, path, body) {
    const text = body ? JSON.stringify(body) : '';
    const entry = { ts: Date.now(), endpoint: `${method} /api${path}`, payload: body ? redact(body) : null, bytes: enc.encode(text).length, status: 'sent' };
    let r;
    try {
      r = await fetch(`/api${path}`, { method, cache: 'no-store', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}) }, body: body ? text : undefined });
    } catch {
      entry.status = 'offline';
      this.log(entry);
      throw new Error("Can't reach the account service. Check your connection and try again.");
    }
    this.log(entry);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || `Account service error (${r.status})`), { status: r.status });
    return j;
  }
  log(entry) { this.egress.unshift(entry); this.egress = this.egress.slice(0, 200); this.onEgress?.(entry); }

  accept(res, vaultKey) {
    Object.assign(this, { token: res.token, expiresAt: res.expiresAt, user: res.user, account: res.account, kdf: res.kdf, keyId: res.keyId, vaultKey, totpEnabled: !!res.user?.totpEnabled });
  }

  async register({ account, holderName, username, password }) {
    const vaultKey = crypto.getRandomValues(new Uint8Array(32));
    const code = randomCode(24);
    const [cred, recovery, keyId] = await Promise.all([credential(password, vaultKey), credential(normCode(code), vaultKey), keyIdOf(vaultKey)]);
    this.accept(await this.call('POST', '/register', { account, holderName, username, ...cred, recovery, keyId }), vaultKey);
    return code;
  }

  async login({ account, username, password, totp }) {
    const { kdf } = await this.call('POST', '/prelogin', { account, username });
    const { authKey, kek } = await derive(password, kdf);
    const res = await this.call('POST', '/login', { account, username, authKey, totp });
    const vaultKey = await unwrap(kek, res.wrappedKey);
    if ((await keyIdOf(vaultKey)) !== res.keyId) throw new Error('The stored key does not match this account. Contact your admin.');
    this.accept(res, vaultKey);
  }

  async changePassword(current, next) {
    const { authKey } = await derive(current, this.kdf);
    const cred = await credential(next, this.vaultKey);
    const res = await this.call('POST', '/password', { currentAuthKey: authKey, ...cred });
    Object.assign(this, { token: res.token, expiresAt: res.expiresAt, user: res.user, kdf: res.kdf });
  }

  async recover({ account, username, code, password }) {
    const { kdf } = await this.call('POST', '/recover/start', { account });
    const { authKey, kek } = await derive(normCode(code), kdf);
    const r = await this.call('POST', '/recover/unlock', { account, recoveryAuthKey: authKey });
    const vaultKey = await unwrap(kek, r.wrappedKey);
    const cred = await credential(password, vaultKey);
    vaultKey.fill(0);
    await this.call('POST', '/recover/reset', { token: r.token, username, ...cred });
  }

  // ---- admin & new features
  async addUser({ username, holderName, role }) {
    const temp = randomCode(16);
    await this.call('POST', '/users', { username, holderName, role, ...(await credential(temp, this.vaultKey)) });
    return temp;
  }
  async resetUser(username) {
    const temp = randomCode(16);
    await this.call('PATCH', `/users/${encodeURIComponent(username)}`, { reset: await credential(temp, this.vaultKey) });
    return temp;
  }
  updateUser(username, patch) { return this.call('PATCH', `/users/${encodeURIComponent(username)}`, patch); }
  removeUser(username) { return this.call('DELETE', `/users/${encodeURIComponent(username)}`); }
  async newRecoveryCode() {
    const code = randomCode(24);
    await this.call('POST', '/recovery', { recovery: await credential(normCode(code), this.vaultKey) });
    return code;
  }
  async renameAccount(name) { return this.call('POST', '/account/rename', { name }); }
  async deleteAccount() { return this.call('POST', '/account/delete', {}); }
  async listSessions() { return this.call('GET', '/sessions'); }
  async revokeSession(id) { return this.call('DELETE', `/sessions/${id}`); }
  async enableTotp(secret, code) { return this.call('POST', '/totp/enable', { secret, code }); }
  async disableTotp(code) { return this.call('POST', '/totp/disable', { code }); }
  signOut() { if (this.token) this.call('POST', '/logout', {}).catch(() => {}); this.clear(); }
}
