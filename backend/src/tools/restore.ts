import { readFileSync } from 'node:fs';
import { createPool } from '../db/client.js';
import { parseKey, restoreBackup } from '../ops/backup.js';

// Usage: RESTORE_DATABASE_URL=... npm run db:restore -w @yatra/backend -- backups/<file>.bak
// Never falls back to DATABASE_URL, so the live database can't be targeted by accident.
const file = process.argv[2];
const url = process.env.RESTORE_DATABASE_URL;
if (!file || !url) throw new Error('Set RESTORE_DATABASE_URL to a new, migrated database and pass the backup file.');
const pool = createPool(url);
try { console.log('Restored rows:', await restoreBackup(pool, readFileSync(file), parseKey(process.env.BACKUP_KEY))); } finally { await pool.end(); }
