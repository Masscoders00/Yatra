import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { schema } from '../../db/client.js';
import { requireAuth } from '../../middleware/auth.js';

const short = z.string().trim().min(1).max(60);
const tags = z.array(short).max(15).transform((a) => [...new Set(a.map((s) => s.toLowerCase()))]);

const preferencesSchema = z
  .object({
    homeCity: short.nullable(),
    homeState: short.nullable(),
    budgetMinInr: z.number().int().min(0).max(10_000_000).nullable(),
    budgetMaxInr: z.number().int().min(0).max(10_000_000).nullable(),
    pace: z.enum(['relaxed', 'moderate', 'fast']).nullable(),
    accommodation: z.enum(['hostel', 'budget_hotel', 'comfort_hotel', 'homestay', 'camping']).nullable(),
    experience: z.enum(['beginner', 'intermediate', 'experienced']).nullable(),
    interests: tags,
    languages: tags,
  })
  .partial()
  .strict()
  .refine((v) => v.budgetMinInr == null || v.budgetMaxInr == null || v.budgetMaxInr >= v.budgetMinInr, {
    message: 'budgetMaxInr must be >= budgetMinInr',
    path: ['budgetMaxInr'],
  });

const profileSchema = z
  .object({ fullName: z.string().trim().min(1).max(100), preferredLanguage: z.enum(['en', 'hi']) })
  .partial()
  .strict();

export function profilesRouter({ db }: { db: Db }): Router {
  const r = Router();
  r.use(requireAuth);

  r.get('/me', async (req, res) => {
    const userId = req.user!.id;
    const [profile] = await db.select().from(schema.userProfiles).where(eq(schema.userProfiles.userId, userId));
    const [preferences] = await db
      .select()
      .from(schema.travellerPreferences)
      .where(eq(schema.travellerPreferences.userId, userId));
    res.json({ profile, preferences: preferences ?? null });
  });

  r.patch('/me', async (req, res) => {
    const patch = profileSchema.parse(req.body);
    if (Object.keys(patch).length > 0) {
      await db
        .update(schema.userProfiles)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(schema.userProfiles.userId, req.user!.id));
    }
    const [profile] = await db.select().from(schema.userProfiles).where(eq(schema.userProfiles.userId, req.user!.id));
    res.json({ profile });
  });

  // Upsert: only supplied fields change. Submitted applications keep their own snapshot.
  r.put('/me/preferences', async (req, res) => {
    const values = preferencesSchema.parse(req.body);
    const userId = req.user!.id;
    const [row] = await db
      .insert(schema.travellerPreferences)
      .values({ userId, ...values })
      .onConflictDoUpdate({ target: schema.travellerPreferences.userId, set: { ...values, updatedAt: new Date() } })
      .returning();
    res.json({ preferences: row });
  });

  return r;
}
