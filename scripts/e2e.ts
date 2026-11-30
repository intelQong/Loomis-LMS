// Runs the e2e suite against a throwaway local deployment. Run: npm run test:e2e
// Fresh D1 in an ignored project-local directory every time; never touches .wrangler/.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SUPER = 'admin@test.com';
const CENTER_TZ = process.env.CENTER_TZ || 'Asia/Dhaka';
const root = fileURLToPath(new URL('../', import.meta.url));
const buildDir = path.join(root, '.build');
fs.mkdirSync(buildDir, { recursive: true });
const dir = fs.mkdtempSync(path.join(buildDir, 'e2e-'));
let server: ReturnType<typeof spawn> | undefined;
let test: ReturnType<typeof spawn> | undefined;
let log = '';
let code = 1;

async function findAvailablePort() {
  const listener = createServer();
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });

  try {
    const address = listener.address();
    if (!address || typeof address === 'string') throw new Error('Unable to determine an available local port');
    return address.port;
  } finally {
    await new Promise<void>((resolve, reject) => {
      listener.close(error => error ? reject(error) : resolve());
    });
  }
}

function waitForSpawn(child: ReturnType<typeof spawn>) {
  return new Promise<void>((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });
}

function waitForExit(child: ReturnType<typeof spawn>) {
  return new Promise<number>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (exitCode, signal) => {
      if (signal) {
        reject(new Error(`E2E test process exited from signal ${signal}`));
        return;
      }
      resolve(exitCode ?? 1);
    });
  });
}

async function stopServer(child: ReturnType<typeof spawn>) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }

  if (child.exitCode === null && child.signalCode === null) {
    await new Promise<void>(resolve => child.once('exit', () => resolve()));
  }
}

try {
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'loomis_lms', '--local', '--persist-to', dir], {
    cwd: root,
    stdio: 'ignore'
  });

  const port = process.env.E2E_PORT || String(await findAvailablePort());
  server = spawn('npx', [
    'wrangler', 'pages', 'dev', 'public', '--port', port, '--persist-to', dir,
    '--binding', `SUPER_ADMIN_EMAIL=${SUPER}`, '--binding', `CENTER_TZ=${CENTER_TZ}`
  ], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  server.stdout?.on('data', data => { log += data; });
  server.stderr?.on('data', data => { log += data; });
  await waitForSpawn(server);

  test = spawn(process.execPath, ['--import', 'tsx', '--disable-warning=ExperimentalWarning', 'scripts/e2e-test.ts'], {
    stdio: 'inherit',
    cwd: root,
    env: { ...process.env, BASE_URL: `http://127.0.0.1:${port}`, SUPER_ADMIN_EMAIL: SUPER, CENTER_TZ }
  });
  await waitForSpawn(test);
  code = await waitForExit(test);
  if (code !== 0) console.error('\n--- wrangler log (tail) ---\n' + log.split('\n').slice(-40).join('\n'));
} finally {
  try {
    if (test?.pid && test.exitCode === null && test.signalCode === null) {
      test.kill('SIGTERM');
      await new Promise<void>(resolve => test?.once('exit', () => resolve()));
    }
    if (server) await stopServer(server);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
process.exitCode = code;
