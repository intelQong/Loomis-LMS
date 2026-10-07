// Applies every migration, in order, to an empty database. Run: node scripts/check-sql.mjs
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { migrationFiles } from './lib/d1.mjs';

const db = new DatabaseSync(':memory:');
const files = migrationFiles();
for (const file of files) {
  try {
    db.exec(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    console.error(`Migration failed: ${file}\n${e.message}`);
    process.exit(1);
  }
}
console.log(`migrations ok (${files.length} files)`);
