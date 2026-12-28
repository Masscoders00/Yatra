import { mkdirSync, writeFileSync } from 'node:fs';
import { loadEnv } from '../config/env.js';
import { createPool } from '../db/client.js';
import { createBackup, parseKey, readBackup } from '../ops/backup.js';

const key = parseKey(process.env.BACKUP_KEY);
const dir = process.env.BACKUP_DIR ?? 'backups';
const pool = createPool(loadEnv().DATABASE_URL);
try {
  const { data, counts } = await createBackup(pool, key);
  readBackup(data, key); // prove the file can be opened before keeping it
  mkdirSync(dir, { recursive: true });
  const file = `${dir}/yatra-${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;
  writeFileSync(file, data);
  console.log(`Backup written: ${file} (${data.length} bytes, ${Object.values(counts).reduce((a, b) => a + b, 0)} rows)`);
} finally { await pool.end(); }
