// Minimal D1 stand-in over node:sqlite so API handlers can be tested without wrangler.
// Covers the subset the API uses: prepare().bind().first()/all()/run(), and batch().
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

type SQLiteStatement = ReturnType<DatabaseSync['prepare']>;
type SQLiteRow = NonNullable<ReturnType<SQLiteStatement['get']>>;
type SQLiteRunResult = ReturnType<SQLiteStatement['run']>;

export interface TestStatement {
  bind(...values: SQLInputValue[]): TestStatement;
  first(): Promise<SQLiteRow | null>;
  all(): Promise<{ results: SQLiteRow[] }>;
  run(): Promise<{ meta: SQLiteRunResult }>;
  _exec(): SQLiteRunResult;
}

export interface TestDatabase {
  prepare(sql: string): TestStatement;
  batch(stmts: TestStatement[]): Promise<Array<{ meta: SQLiteRunResult }>>;
}

export interface TestEnvironment {
  DB: TestDatabase;
  SUPER_ADMIN_EMAIL?: string;
  CENTER_TZ?: string;
}

export interface TestClient {
  cookie: string;
  user?: { id: string };
  call(method: string, pathname: string, body?: unknown): Promise<{ status: number; body: any }>;
}

export interface AuthenticatedTestClient extends TestClient {
  user: { id: string };
}

export function migrationFiles(dir = 'migrations'): string[] {
  return fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort().map(f => path.join(dir, f));
}

export function createDb({ upTo = Infinity }: { upTo?: number } = {}): { raw: DatabaseSync; DB: TestDatabase } {
  const db = new DatabaseSync(':memory:');
  for (const file of migrationFiles()) {
    if (Number(path.basename(file).slice(0, 4)) > upTo) break;
    db.exec(fs.readFileSync(file, 'utf8'));
  }
  return { raw: db, DB: wrap(db) };
}

function wrap(db: DatabaseSync): TestDatabase {
  const statement = (sql: string, params: SQLInputValue[] = []): TestStatement => ({
    bind: (...values) => statement(sql, values),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => ({ meta: db.prepare(sql).run(...params) }),
    _exec: () => db.prepare(sql).run(...params)
  });
  return {
    prepare: sql => statement(sql),
    batch: async (stmts: TestStatement[]) => {
      db.exec('BEGIN');
      try { const out = stmts.map(s => ({ meta: s._exec() })); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  };
}

// Calls the Pages Function the way the runtime does and returns { status, body, cookie }.
let nextIp = 1;

export function client(
  onRequest: typeof import('../../functions/api/[[path]].js').onRequest,
  env: TestEnvironment,
  origin = 'https://lms.test'
): TestClient {
  let cookie = '';
  const ip = `10.0.0.${nextIp++}`; // each client is its own visitor for rate limiting
  return {
    get cookie() { return cookie; },
    set cookie(v) { cookie = v; },
    async call(method: string, pathname: string, body?: unknown) {
      const headers = new Headers({ 'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': ip });
      if (cookie) headers.set('Cookie', cookie);
      const context = {
        request: new Request(origin + pathname, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
        env: env as unknown as Env
      } as Parameters<typeof onRequest>[0];
      const res = await onRequest(context);
      const set = res.headers.get('Set-Cookie');
      if (set) cookie = set.split(';')[0];
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    }
  };
}
