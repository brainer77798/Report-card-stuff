/* eslint-disable no-console -- CLI script: console output is its interface */
// Quick smoke check: applies every migration to a fresh in-memory Postgres and reports errors.
import { createTestDb } from '../tests/integration/helpers/db';

createTestDb()
  .then(async ({ pg }) => {
    const r = await pg.query<{ n: number }>(
      `select count(*)::int as n from information_schema.tables where table_schema = 'public'`,
    );
    console.log(`OK: migrations applied, ${r.rows[0]!.n} public tables`);
  })
  .catch((e) => {
    console.error(String(e.message ?? e));
    process.exit(1);
  });
