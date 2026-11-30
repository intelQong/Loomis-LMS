// Applies every migration, in order, to an empty database. Run: tsx scripts/check-sql.ts
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { migrationFiles } from './lib/d1.js';

const db = new DatabaseSync(':memory:');
const files = migrationFiles();
for (const file of files) {
  try {
    db.exec(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    console.error(`Migration failed: ${file}\n${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
console.log(`migrations ok (${files.length} files)`);
