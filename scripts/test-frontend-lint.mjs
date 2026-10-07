// The browser code never builds HTML from strings, so user data can't become markup.
// Run: node scripts/test-frontend-lint.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Legacy files still being replaced; this list must be empty when the redesign lands.
const LEGACY = new Set([
  'public/js/admin-dashboard.js', 'public/js/student-dashboard.js', 'public/js/api-client.js',
  'public/js/auth.js', 'public/js/app-data.js',
  'public/index.html', 'public/admin-dashboard.html', 'public/student-dashboard.html'
]);

const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
const files = walk('public').filter(f => /\.(html|js)$/.test(f) && !LEGACY.has(f));

const rules = [
  [/\.innerHTML\s*=(?!\s*''\s*;)/, 'assigns innerHTML'],
  [/\.outerHTML\s*=|insertAdjacentHTML|document\.write/, 'writes HTML strings'],
  [/<[a-z][^>]*\son[a-z]+\s*=/i, 'inline event handler attribute'],
  [/\bstyle\s*=\s*["']/i, 'inline style attribute'],
  [/<script(?![^>]*\bsrc=)[^>]*>/i, 'inline <script> block']
];
const problems = [];
for (const file of files) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const [re, why] of rules) if (re.test(line)) problems.push(`${file}:${i + 1} ${why}: ${line.trim().slice(0, 90)}`);
  });
}
assert.deepEqual(problems, [], `\n${problems.join('\n')}`);
assert.ok(files.some(f => f.endsWith('core/dom.js')), 'core/dom.js exists and is linted');
console.log(`frontend lint ok (${files.length} files, ${LEGACY.size} legacy pending)`);
