// Runs the e2e suite against a throwaway local deployment. Run: npm run test:e2e
// Fresh D1 in a temp dir every time, so the suite is repeatable and never touches .wrangler/.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = process.env.E2E_PORT || '8799';
const SUPER = 'admin@test.com';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loomis-e2e-'));

try {
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'loomis_lms', '--local', '--persist-to', dir], { stdio: 'ignore' });
} catch (e) {
  fs.rmSync(dir, { recursive: true, force: true });
  throw e;
}

const server = spawn('npx', [
  'wrangler', 'pages', 'dev', 'public', '--port', PORT, '--persist-to', dir,
  '--binding', `SUPER_ADMIN_EMAIL=${SUPER}`, '--binding', 'CENTER_TZ=Asia/Dhaka'
], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let log = '';
server.stdout.on('data', d => { log += d; });
server.stderr.on('data', d => { log += d; });

const stop = () => {
  try { process.kill(-server.pid, 'SIGTERM'); } catch { /* already gone */ }
  fs.rmSync(dir, { recursive: true, force: true });
};

let code = 1;
try {
  const test = spawn(process.execPath, ['scripts/e2e-test.mjs'], {
    stdio: 'inherit',
    env: { ...process.env, BASE_URL: `http://127.0.0.1:${PORT}`, SUPER_ADMIN_EMAIL: SUPER }
  });
  code = await new Promise(resolve => test.on('exit', resolve));
  if (code !== 0) console.error('\n--- wrangler log (tail) ---\n' + log.split('\n').slice(-40).join('\n'));
} finally {
  stop();
}
process.exit(code);
