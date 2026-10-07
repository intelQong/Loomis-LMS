// Minimal D1 stand-in over node:sqlite so API handlers can be tested without wrangler.
// Covers the subset the API uses: prepare().bind().first()/all()/run(), and batch().
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function migrationFiles(dir = 'migrations') {
  return fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort().map(f => path.join(dir, f));
}

export function createDb({ upTo = Infinity } = {}) {
  const db = new DatabaseSync(':memory:');
  for (const file of migrationFiles()) {
    if (Number(path.basename(file).slice(0, 4)) > upTo) break;
    db.exec(fs.readFileSync(file, 'utf8'));
  }
  return { raw: db, DB: wrap(db) };
}

function wrap(db) {
  const statement = (sql, params = []) => ({
    bind: (...values) => statement(sql, values),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => ({ meta: db.prepare(sql).run(...params) }),
    _exec: () => db.prepare(sql).run(...params)
  });
  return {
    prepare: sql => statement(sql),
    batch: async stmts => {
      db.exec('BEGIN');
      try { const out = stmts.map(s => ({ meta: s._exec() })); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  };
}

// Calls the Pages Function the way the runtime does and returns { status, body, cookie }.
let nextIp = 1;

export function client(onRequest, env, origin = 'https://lms.test') {
  let cookie = '';
  const ip = `10.0.0.${nextIp++}`; // each client is its own visitor for rate limiting
  return {
    get cookie() { return cookie; },
    set cookie(v) { cookie = v; },
    async call(method, pathname, body) {
      const headers = { 'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': ip };
      if (cookie) headers.Cookie = cookie;
      const res = await onRequest({
        request: new Request(origin + pathname, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
        env
      });
      const set = res.headers.get('Set-Cookie');
      if (set) cookie = set.split(';')[0];
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    }
  };
}
