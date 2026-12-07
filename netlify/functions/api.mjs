// Netlify Function: the account service, stored in Netlify Database (Postgres).
import { getDatabase } from '@netlify/database';
import { createApi, ConflictError } from '../../api/core.mjs';

const { pool } = getDatabase();
const strip = ({ _v, ...doc }) => JSON.stringify(doc);

const handler = createApi({
  secret: Netlify.env.get('SESSION_SECRET'),
  store: {
    async get(key) {
      const { rows } = await pool.query('SELECT doc, version FROM account_docs WHERE key = $1', [key]);
      return rows[0] ? { ...rows[0].doc, _v: rows[0].version } : null;
    },
    async create(key, doc) {
      const r = await pool.query('INSERT INTO account_docs (key, doc) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO NOTHING', [key, strip(doc)]);
      return r.rowCount === 1;
    },
    async set(key, doc) {
      const r = await pool.query('UPDATE account_docs SET doc = $2::jsonb, version = version + 1, updated_at = NOW() WHERE key = $1 AND version = $3', [key, strip(doc), doc._v]);
      if (r.rowCount !== 1) throw new ConflictError();
    },
  },
});

export default (req) => handler(req);

export const config = {
  path: '/api/*',
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
