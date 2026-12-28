import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import type pg from 'pg';

/**
 * Logical backup of the application's tables: one consistent snapshot, compressed and encrypted
 * (AES-256-GCM). Rows are stored in PostgreSQL's own text form, so every type round-trips exactly.
 * Sessions are left out on purpose. The schema itself comes from the migrations.
 */
const MAGIC = Buffer.from('YATRABK1');
const SKIP = ['session', 'spatial_ref_sys'];
interface TableDump { name: string; columns: string[]; rows: string[] }
interface Dump { createdAt: string; tables: TableDump[] }

export function parseKey(hex: string | undefined): Buffer {
  if (!hex || !/^[0-9a-f]{64}$/i.test(hex)) throw new Error('BACKUP_KEY must be 64 hex characters (see docs/RUNBOOK.md)');
  return Buffer.from(hex, 'hex');
}
const ident = (s: string) => `"${s.replaceAll('"', '""')}"`;

/** Tables of the current schema, parents before children. */
async function orderedTables(c: pg.ClientBase): Promise<string[]> {
  const { rows } = await c.query<{ name: string; deps: string[] }>(`
    select c.relname as name, coalesce(array_agg(distinct p.relname::text) filter (where p.oid is not null and p.oid <> c.oid), '{}') as deps
    from pg_class c
    left join pg_constraint k on k.conrelid = c.oid and k.contype = 'f'
    left join pg_class p on p.oid = k.confrelid
    where c.relnamespace = current_schema()::regnamespace and c.relkind = 'r' and c.relname <> all($1)
    group by c.oid, c.relname order by c.relname`, [SKIP]);
  const left = new Map(rows.map((r) => [r.name, r.deps]));
  const out: string[] = [];
  while (left.size) {
    const ready = [...left].filter(([, deps]) => deps.every((d) => !left.has(d))).map(([n]) => n);
    if (!ready.length) throw new Error('Circular foreign keys: cannot order tables');
    for (const n of ready) { out.push(n); left.delete(n); }
  }
  return out;
}
const columnsOf = async (c: pg.ClientBase, table: string) =>
  (await c.query<{ n: string }>(`select attname::text n from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped order by attnum`, [ident(table)])).rows.map((r) => r.n);

export async function createBackup(pool: pg.Pool, key: Buffer): Promise<{ data: Buffer; counts: Record<string, number> }> {
  const c = await pool.connect();
  const dump: Dump = { createdAt: new Date().toISOString(), tables: [] };
  try {
    await c.query('begin isolation level repeatable read read only');
    for (const name of await orderedTables(c)) {
      const { rows } = await c.query<{ r: string }>(`select t::text r from ${ident(name)} t`);
      dump.tables.push({ name, columns: await columnsOf(c, name), rows: rows.map((x) => x.r) });
    }
    await c.query('commit');
  } catch (e) { await c.query('rollback').catch(() => undefined); throw e; } finally { c.release(); }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(gzipSync(JSON.stringify(dump))), cipher.final()]);
  return {
    data: Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]),
    counts: Object.fromEntries(dump.tables.map((t) => [t.name, t.rows.length])),
  };
}

export function readBackup(data: Buffer, key: Buffer): Dump {
  if (!data.subarray(0, 8).equals(MAGIC)) throw new Error('Not a YATRA backup file');
  const d = createDecipheriv('aes-256-gcm', key, data.subarray(8, 20));
  d.setAuthTag(data.subarray(20, 36));
  // Fails if the key is wrong or the file was altered or cut short.
  return JSON.parse(gunzipSync(Buffer.concat([d.update(data.subarray(36)), d.final()])).toString('utf8')) as Dump;
}

/** Restores into an empty, already-migrated database. All or nothing; refuses to touch existing rows. */
export async function restoreBackup(pool: pg.Pool, data: Buffer, key: Buffer): Promise<Record<string, number>> {
  const dump = readBackup(data, key);
  const c = await pool.connect();
  try {
    await c.query('begin');
    for (const t of dump.tables) {
      const { rows } = await c.query(`select 1 from ${ident(t.name)} limit 1`);
      if (rows.length) throw new Error(`Table ${t.name} is not empty: restore only into a new database`);
      if ((await columnsOf(c, t.name)).join() !== t.columns.join()) throw new Error(`Table ${t.name} has different columns: run the migrations of the version that made this backup`);
    }
    for (const t of dump.tables) {
      for (let i = 0; i < t.rows.length; i += 500) {
        await c.query(`insert into ${ident(t.name)} select (q.r).* from (select unnest($1::text[])::${ident(t.name)} as r) q`, [t.rows.slice(i, i + 500)]);
      }
    }
    await c.query('commit');
  } catch (e) { await c.query('rollback').catch(() => undefined); throw e; } finally { c.release(); }
  return Object.fromEntries(dump.tables.map((t) => [t.name, t.rows.length]));
}
