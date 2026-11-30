// The browser code never builds HTML from strings, so user data can't become markup.
// Run: tsx scripts/test-frontend-lint.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Legacy files still being replaced; this list must be empty when the redesign lands.
const LEGACY = new Set<string>();

const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
const files: string[] = [
  ...walk('src').filter(f => /\.ts$/.test(f)),
  ...walk('public').filter(f => /\.(html|js)$/.test(f))
].filter(f => !LEGACY.has(f));

const rules: Array<[RegExp, string]> = [
  [/\.innerHTML\s*=(?!\s*''\s*;)/, 'assigns innerHTML'],
  [/\.outerHTML\s*=|insertAdjacentHTML|document\.write/, 'writes HTML strings'],
  [/<[a-z][^>]*\son[a-z]+\s*=/i, 'inline event handler attribute'],
  [/\bstyle\s*=\s*["']/i, 'inline style attribute'],
  [/<script(?![^>]*\bsrc=)[^>]*>/i, 'inline <script> block']
];
const problems: string[] = [];
for (const file of files) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const [re, why] of rules) if (re.test(line)) problems.push(`${file}:${i + 1} ${why}: ${line.trim().slice(0, 90)}`);
  });
}
assert.deepEqual(problems, [], `\n${problems.join('\n')}`);
assert.ok(files.includes('src/js/core/dom.ts'), 'src/js/core/dom.ts exists and is linted');
assert.ok(files.includes('public/js/core/dom.js'), 'generated core/dom.js exists and is linted');
assert.ok(files.includes('public/index.html'), 'deployed HTML is included in frontend lint');
console.log(`frontend lint ok (${files.length} source and generated files, ${LEGACY.size} legacy pending)`);
