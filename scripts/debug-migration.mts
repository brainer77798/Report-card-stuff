/* eslint-disable no-console -- CLI script: console output is its interface */
// Debug helper: runs one migration statement-by-statement to locate the failing statement.
import type { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';

function splitSql(sql: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inDollar = false;
  for (let i = 0; i < sql.length; i++) {
    if (sql.startsWith('$$', i)) {
      inDollar = !inDollar;
      cur += '$$';
      i++;
      continue;
    }
    if (!inDollar && sql.startsWith('--', i)) {
      const nl = sql.indexOf('\n', i);
      i = nl === -1 ? sql.length : nl;
      cur += '\n';
      continue;
    }
    const ch = sql[i]!;
    cur += ch;
    if (ch === ';' && !inDollar) {
      out.push(cur.trim());
      cur = '';
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}
const [file, upto] = process.argv.slice(2);
const { createTestDbUntil } = await import('../tests/integration/helpers/debug-db');
const pg: PGlite = await createTestDbUntil(file!);
const stmts = splitSql(fs.readFileSync(file!, 'utf8'));
for (const s of stmts) {
  try {
    await pg.exec(s);
  } catch (e) {
    console.error('FAILED:', (e as Error).message, '\n---\n', s.slice(-700));
    process.exit(1);
  }
}
console.log('all', stmts.length, 'statements ok');
void upto;
