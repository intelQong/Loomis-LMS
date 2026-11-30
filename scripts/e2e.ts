// Runs the e2e suite against a throwaway local deployment. Run: npm run test:e2e
// Fresh D1 in an ignored project-local directory every time; never touches .wrangler/.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = process.env.E2E_PORT || '8799';
const SUPER = 'admin@test.com';
const CENTER_TZ = process.env.CENTER_TZ || 'Asia/Dhaka';
const root = fileURLToPath(new URL('../', import.meta.url));
const dir = path.join(root, '.build/e2e');
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

try {
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'loomis_lms', '--local', '--persist-to', dir], { cwd: root, stdio: 'ignore' });
} catch (error) {
  fs.rmSync(dir, { recursive: true, force: true });
  throw error;
}

const server = spawn('npx', [
  'wrangler', 'pages', 'dev', 'public', '--port', PORT, '--persist-to', dir,
  '--binding', `SUPER_ADMIN_EMAIL=${SUPER}`, '--binding', `CENTER_TZ=${CENTER_TZ}`
], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let log = '';
server.stdout?.on('data', data => { log += data; });
server.stderr?.on('data', data => { log += data; });

const stop = () => {
  try {
    if (server.pid) process.kill(-server.pid, 'SIGTERM');
  } catch { /* already gone */ }
  fs.rmSync(dir, { recursive: true, force: true });
};

let code = 1;
try {
  const test = spawn(process.execPath, ['--import', 'tsx', '--disable-warning=ExperimentalWarning', 'scripts/e2e-test.ts'], {
    stdio: 'inherit',
    cwd: root,
    env: { ...process.env, BASE_URL: `http://127.0.0.1:${PORT}`, SUPER_ADMIN_EMAIL: SUPER, CENTER_TZ }
  });
  code = await new Promise((resolve, reject) => {
    test.once('error', reject);
    test.once('exit', exitCode => resolve(exitCode ?? 1));
  });
  if (code !== 0) console.error('\n--- wrangler log (tail) ---\n' + log.split('\n').slice(-40).join('\n'));
} finally {
  stop();
}
process.exitCode = code;
