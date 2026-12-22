import { loadEnv } from '../config/env.js';
import { createDb, createPool, schema } from './client.js';
import { hashPassword } from '../modules/auth/password.js';
import { normalizeEmail } from '../modules/auth/auth.schemas.js';

// Creates the first admin from ADMIN_EMAIL / ADMIN_PASSWORD. Safe to re-run.
const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;
if (!email || !password || password.length < 10) {
  throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (min 10 chars) to seed an admin.');
}

const env = loadEnv();
const pool = createPool(env.DATABASE_URL);
const db = createDb(pool);
try {
  await db.transaction(async (tx) => {
    const normalized = normalizeEmail(email);
    const [user] = await tx
      .insert(schema.users)
      .values({
        email: normalized,
        passwordHash: await hashPassword(password),
        emailVerifiedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning({ id: schema.users.id });
    if (!user) {
      console.log('Admin already exists; nothing to do.');
      return;
    }
    await tx.insert(schema.userProfiles).values({ userId: user.id, fullName: 'Platform Admin' });
    await tx.insert(schema.userRoles).values([
      { userId: user.id, role: 'traveller' },
      { userId: user.id, role: 'admin' },
    ]);
    console.log(`Admin created: ${normalized}`);
  });
} finally {
  await pool.end();
}
