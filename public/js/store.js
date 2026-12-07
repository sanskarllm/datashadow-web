// Storage model: employee data exists ONLY in this tab's memory while unlocked.
// To keep it between sessions you download a sealed vault file (.dshr, AES-256-GCM)
// and open it again next time after signing in.
// Nothing is written to a server, IndexedDB or localStorage.
import { deriveKeys, encryptJSON, decryptJSON } from './crypto.js';

export const FORMAT = 'datashadow-hr-vault';
const FILE_TYPES = [{ description: 'DataShadow HR vault', accept: { 'application/octet-stream': ['.dshr'] } }];

export async function readHeader(file) {
  let env;
  try { env = JSON.parse(await file.text()); } catch { throw new Error('That file is not a DataShadow vault.'); }
  if (env.format !== FORMAT || !env.data?.ct || (env.keyMode !== 'account' && !env.salt)) throw new Error('That file is not a DataShadow vault.');
  return env;
}

export class Vault {
  constructor() {
    this.env = null;      // public header: account name and key id (no employee data)
    this.keys = null;     // CryptoKeys, memory only
    this.state = null;    // decrypted data, memory only
    this.dirty = false;
    this.fileHandle = null;
    this.fileName = null;
    this.savedAt = null;
  }

  get unlocked() { return !!this.keys; }
  get canWriteInPlace() { return 'showSaveFilePicker' in window; }

  // Vaults are sealed with the account's random 256-bit vault key, which the account
  // service only holds in encrypted form (see auth.js).
  async useAccountKey(session) {
    this.keys = { aes: await crypto.subtle.importKey('raw', session.vaultKey, 'AES-GCM', false, ['encrypt', 'decrypt']) };
    this.env = { format: FORMAT, version: 2, account: session.account.name, keyMode: 'account', keyId: session.keyId, cipher: 'AES-256-GCM', createdAt: this.env?.createdAt || Date.now() };
  }

  async create(session, employees = []) {
    this.env = null;
    await this.useAccountKey(session);
    this.state = {
      employees,
      audit: [{ ts: Date.now(), action: 'Vault created', detail: `${employees.length} records` }],
      settings: { autoLockMin: 15 },
    };
    this.fileHandle = null;
    this.fileName = null;
    this.savedAt = null;
    this.dirty = true;
  }

  // Opens account vaults, and older passphrase vaults (which are then moved to the account key).
  async open(file, session, { handle = null, passphrase = '' } = {}) {
    const env = await readHeader(file);
    const legacy = env.keyMode !== 'account';
    if (!legacy && env.keyId !== session.keyId) throw new Error(`This vault was saved by a different account (“${env.account}”). Sign in to that account to open it.`);
    const aes = legacy
      ? (await deriveKeys(passphrase, env.salt)).aes
      : await crypto.subtle.importKey('raw', session.vaultKey, 'AES-GCM', false, ['encrypt', 'decrypt']);
    let state;
    try { state = await decryptJSON(aes, env.data); }
    catch { throw new Error(legacy ? 'Wrong passphrase for this older vault file.' : 'This vault file is damaged and could not be decrypted.'); }
    this.savedAt = env.savedAt || null;
    this.env = env;
    await this.useAccountKey(session);
    this.state = state;
    state.audit ||= [];
    state.settings ||= { autoLockMin: 15 };
    this.fileHandle = handle;
    this.fileName = file.name;
    this.dirty = legacy;
    return { upgraded: legacy };
  }

  async sealed() {
    const savedAt = Date.now();
    return JSON.stringify({ ...this.env, savedAt, data: await encryptJSON(this.keys.aes, this.state) });
  }

  suggestedName() {
    const slug = this.env.account.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vault';
    return `${slug}-hr-vault.dshr`;
  }

  // Save to disk. Chrome/Edge: write back to the same file you opened. Others: download.
  async saveToFile({ saveAs = false } = {}) {
    const text = await this.sealed();
    if (this.canWriteInPlace) {
      if (!this.fileHandle || saveAs) {
        this.fileHandle = await window.showSaveFilePicker({ suggestedName: this.fileName || this.suggestedName(), types: FILE_TYPES });
      }
      const w = await this.fileHandle.createWritable();
      await w.write(text);
      await w.close();
      this.fileName = this.fileHandle.name;
    } else {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: this.fileName || this.suggestedName() });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      this.fileName = a.download;
    }
    this.savedAt = Date.now();
    this.dirty = false;
    return { name: this.fileName, bytes: text.length };
  }

  lock() {
    this.keys = null;
    this.state = null;
    this.env = null;
    this.fileHandle = null;
    this.fileName = null;
    this.dirty = false;
  }
}

export const pickFileTypes = FILE_TYPES;
