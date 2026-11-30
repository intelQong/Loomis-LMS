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
let dir: string | undefined;
const portLockPaths: string[] = [];
let server: ReturnType<typeof spawn> | undefined;
let test: ReturnType<typeof spawn> | undefined;
let log = '';
let code = 1;
let shutdownSignal: NodeJS.Signals | undefined;
let cleanupPromise: Promise<void> | undefined;
let resolveShutdown!: (signal: NodeJS.Signals) => void;
const shutdownRequested = new Promise<NodeJS.Signals>(resolve => { resolveShutdown = resolve; });
const spawnSettled = new WeakSet<ReturnType<typeof spawn>>();

function hasExited(child: ReturnType<typeof spawn>) {
  return child.exitCode !== null || child.signalCode !== null;
}

function throwIfShuttingDown() {
  if (shutdownSignal) throw new Error(`Received ${shutdownSignal}`);
}

async function awaitOrShutdown<T>(operation: Promise<T>) {
  throwIfShuttingDown();
  return Promise.race([
    operation,
    shutdownRequested.then(signal => { throw new Error(`Received ${signal}`); })
  ]);
}

async function closeListener(listener: ReturnType<typeof createServer>) {
  await new Promise<void>((resolve, reject) => {
    listener.close(error => error ? reject(error) : resolve());
  });
}

async function reserveAvailablePort() {
  for (let attempt = 0; attempt < 100; attempt++) {
    throwIfShuttingDown();
    const listener = createServer();
    let reservedPort: number | undefined;

    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (error: Error) => {
          listener.off('listening', onListening);
          reject(error);
        };
        const onListening = () => {
          listener.off('error', onError);
          resolve();
        };
        listener.once('error', onError);
        listener.once('listening', onListening);
        listener.listen(0, '127.0.0.1');
      });

      throwIfShuttingDown();
      const address = listener.address();
      if (!address || typeof address === 'string') throw new Error('Unable to determine an available local port');

      const lockPath = path.join(buildDir, `e2e-port-${address.port}.lock`);
      try {
        const lock = fs.openSync(lockPath, 'wx');
        portLockPaths.push(lockPath);
        fs.closeSync(lock);
        reservedPort = address.port;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    } finally {
      if (listener.listening) await closeListener(listener);
    }

    if (reservedPort !== undefined) return reservedPort;
  }

  throw new Error('Unable to reserve a unique local port for the E2E server');
}

function reserveExplicitPort(value: string) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`E2E_PORT must be a valid TCP port; received "${value}"`);
  }

  const lockPath = path.join(buildDir, `e2e-port-${port}.lock`);
  try {
    const lock = fs.openSync(lockPath, 'wx');
    portLockPaths.push(lockPath);
    fs.closeSync(lock);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(`E2E_PORT ${value} is already reserved by another E2E run`);
    }
    throw error;
  }
  return value;
}

function waitForSpawn(child: ReturnType<typeof spawn>) {
  return new Promise<void>((resolve, reject) => {
    const onSpawn = () => {
      spawnSettled.add(child);
      child.off('error', onError);
      resolve();
    };
    const onError = (error: Error) => {
      spawnSettled.add(child);
      child.off('spawn', onSpawn);
      reject(error);
    };
    child.once('spawn', onSpawn);
    child.once('error', onError);
  });
}

function waitForExit(child: ReturnType<typeof spawn>) {
  return new Promise<number>((resolve, reject) => {
    const onError = (error: Error) => {
      child.off('exit', onExit);
      reject(error);
    };
    const onExit = (exitCode: number | null, signal: NodeJS.Signals | null) => {
      child.off('error', onError);
      if (signal) {
        reject(new Error(`E2E test process exited from signal ${signal}`));
        return;
      }
      resolve(exitCode ?? 1);
    };
    child.once('error', onError);
    child.once('exit', onExit);
  });
}

function waitForSpawnOrExit(child: ReturnType<typeof spawn>) {
  if (child.pid || hasExited(child) || spawnSettled.has(child)) return Promise.resolve();
  return new Promise<void>(resolve => {
    const done = () => {
      spawnSettled.add(child);
      child.off('spawn', done);
      child.off('error', done);
      child.off('exit', done);
      resolve();
    };
    child.once('spawn', done);
    child.once('error', done);
    child.once('exit', done);
  });
}

function waitForChildExit(child: ReturnType<typeof spawn>) {
  if (hasExited(child)) return Promise.resolve();
  return new Promise<void>(resolve => child.once('exit', () => resolve()));
}

function waitForChildExitOrTimeout(child: ReturnType<typeof spawn>, timeoutMs: number) {
  if (hasExited(child)) return Promise.resolve(true);
  return new Promise<boolean>(resolve => {
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      child.off('exit', onExit);
      resolve(false);
    }, timeoutMs);
    child.once('exit', onExit);
  });
}

async function terminateChild(child: ReturnType<typeof spawn>, processGroup: boolean) {
  await waitForSpawnOrExit(child);
  if (!child.pid || (!processGroup && hasExited(child))) return;

  const signalChild = (signal: NodeJS.Signals) => {
    try {
      if (processGroup) process.kill(-child.pid!, signal);
      else child.kill(signal);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
  };

  signalChild('SIGTERM');
  if (hasExited(child)) return;
  if (await waitForChildExitOrTimeout(child, 5000)) return;

  signalChild('SIGKILL');
  await waitForChildExit(child);
}

function cleanup() {
  if (!cleanupPromise) {
    cleanupPromise = (async () => {
      let cleanupError: unknown;
      if (test) {
        try {
          await terminateChild(test, false);
        } catch (error) {
          cleanupError = error;
        }
      }
      if (server) {
        try {
          await terminateChild(server, true);
        } catch (error) {
          cleanupError ??= error;
        }
      }
      if (cleanupError) throw cleanupError;

      for (const lockPath of portLockPaths) fs.rmSync(lockPath, { force: true });
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    })();
  }
  return cleanupPromise;
}

function requestShutdown(signal: NodeJS.Signals) {
  if (shutdownSignal) return;
  shutdownSignal = signal;
  process.exitCode = signal === 'SIGINT' ? 130 : 143;
  resolveShutdown(signal);
  void cleanup().catch(error => {
    console.error('E2E cleanup failed:', error);
    process.exitCode = 1;
  });
}

process.on('SIGINT', () => requestShutdown('SIGINT'));
process.on('SIGTERM', () => requestShutdown('SIGTERM'));

try {
  fs.mkdirSync(buildDir, { recursive: true });
  dir = fs.mkdtempSync(path.join(buildDir, 'e2e-'));
  throwIfShuttingDown();

  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'loomis_lms', '--local', '--persist-to', dir], {
    cwd: root,
    stdio: 'ignore'
  });
  throwIfShuttingDown();

  const port = process.env.E2E_PORT
    ? reserveExplicitPort(process.env.E2E_PORT)
    : String(await reserveAvailablePort());
  const inspectorPort = String(await reserveAvailablePort());
  throwIfShuttingDown();

  server = spawn('npx', [
    'wrangler', 'pages', 'dev', 'public', '--port', port, '--inspector-port', inspectorPort, '--persist-to', dir,
    '--binding', `SUPER_ADMIN_EMAIL=${SUPER}`, '--binding', `CENTER_TZ=${CENTER_TZ}`
  ], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  server.stdout?.on('data', data => { log += data; });
  server.stderr?.on('data', data => { log += data; });
  await awaitOrShutdown(waitForSpawn(server));

  test = spawn(process.execPath, ['--import', 'tsx', '--disable-warning=ExperimentalWarning', 'scripts/e2e-test.ts'], {
    stdio: 'inherit',
    cwd: root,
    env: { ...process.env, BASE_URL: `http://127.0.0.1:${port}`, SUPER_ADMIN_EMAIL: SUPER, CENTER_TZ }
  });
  await awaitOrShutdown(waitForSpawn(test));
  code = await awaitOrShutdown(waitForExit(test));
  if (code !== 0) console.error('\n--- wrangler log (tail) ---\n' + log.split('\n').slice(-40).join('\n'));
} catch (error) {
  if (!shutdownSignal) throw error;
} finally {
  await cleanup();
}

process.exitCode = shutdownSignal
  ? shutdownSignal === 'SIGINT' ? 130 : 143
  : code;
