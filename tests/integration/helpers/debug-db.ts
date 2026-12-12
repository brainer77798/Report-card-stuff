import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';

// Applies bootstrap + every migration that sorts before `file` (debugging aid).
export async function createTestDbUntil(file: string) {
  const src = fs.readFileSync(path.resolve(__dirname, 'db.ts'), 'utf8');
  const bootstrap = /const BOOTSTRAP = `([\s\S]*?)`;/.exec(src)![1]!;
  const pg = new PGlite();
  await pg.exec(bootstrap);
  const dir = path.resolve(__dirname, '../../../supabase/migrations');
  for (const f of fs
    .readdirSync(dir)
    .filter((x) => x.endsWith('.sql'))
    .sort()) {
    if (path.resolve(dir, f) === path.resolve(file)) break;
    await pg.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  }
  return pg;
}
