// DataShadow HR — local server for development and single-computer use.
//   1. Serves the app's static files. It never receives employee data.
//   2. Runs the account service (/api/*) from api/core.mjs, the same code Netlify runs.
//
// No dependencies. Run: node server.js  → http://localhost:4310

import http from 'node:http';
import { promises as fs, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi, ConflictError } from './api/core.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const CLOUD_DIR = process.env.ACCOUNTS_DIR || path.join(ROOT, 'cloud-data');
const ACCOUNTS_FILE = path.join(CLOUD_DIR, 'accounts.json');
const PORT = Number(process.env.PORT) || 4310;
const HOST = '127.0.0.1';
mkdirSync(CLOUD_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};

// The page may only talk to this origin — a bug or injected script cannot send data elsewhere.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readBody(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('payload too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// ---------------------------------------------------------------- account service
// Same code as the Netlify Function (api/core.mjs), with a JSON file instead of Netlify Database.
let db = {};
try { db = JSON.parse(readFileSync(ACCOUNTS_FILE, 'utf8')); } catch { /* first run */ }
let writing = Promise.resolve();
const persist = () => (writing = writing.catch(() => {}).then(() => fs.writeFile(ACCOUNTS_FILE, JSON.stringify(db, null, 1))));
const api = createApi({
  secret: process.env.SESSION_SECRET,
  store: {
    get: async (k) => (db[k] ? structuredClone(db[k]) : null),
    set: async (k, v) => {
      if (db[k]?._v !== v._v) throw new ConflictError();
      db[k] = { ...structuredClone(v), _v: v._v + 1 };
      await persist();
    },
    create: async (k, v) => { if (db[k]) return false; db[k] = { ...structuredClone(v), _v: 1 }; await persist(); return true; },
  },
});

async function handleApi(req, res, url) {
  const hasBody = !['GET', 'HEAD', 'DELETE'].includes(req.method);
  const r = await api(new Request(url, {
    method: req.method,
    headers: { authorization: req.headers.authorization || '', 'content-type': 'application/json' },
    body: hasBody ? await readBody(req, 64 * 1024) : undefined,
  }));
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(await r.text());
}

// ---------------------------------------------------------------- static files
async function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.resolve(PUBLIC_DIR, '.' + rel);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return json(res, 403, { error: 'forbidden' });
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
}

http.createServer(async (req, res) => {
  try {
    const host = (req.headers.host || '').replace(/:\d+$/, '');
    if (!['localhost', '127.0.0.1'].includes(host)) return json(res, 403, { error: 'local access only' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return await serveStatic(req, res, url);
  } catch (err) {
    console.error(err);
    json(res, 500, { error: err.message });
  }
}).listen(PORT, HOST, () => {
  console.log(`\n  DataShadow HR →  http://localhost:${PORT}`);
  console.log(`  Employee data stays in the browser tab and in the .dshr files you download.`);
  console.log(`  Local stand-in for Netlify account storage: ${ACCOUNTS_FILE}\n`);
});
