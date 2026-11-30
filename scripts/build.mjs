import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const publicDir = path.join(root, 'public');
const dataDir = path.join(publicDir, 'data');

const run = script => execFileSync('npm', ['run', script], { cwd: root, stdio: 'inherit' });

run('types:cloudflare');
run('check:types');
run('check:browser');

fs.rmSync(path.join(publicDir, 'js'), { recursive: true, force: true });
fs.mkdirSync(dataDir, { recursive: true });
for (const entry of fs.readdirSync(dataDir, { withFileTypes: true })) {
  if (entry.isFile() && path.extname(entry.name) === '.js') {
    fs.rmSync(path.join(dataDir, entry.name));
  }
}
fs.rmSync(path.join(publicDir, 'sw.js'), { force: true });

run('compile:browser');
