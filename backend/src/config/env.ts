import { z } from 'zod';
import { parseOrigins } from './cors.js';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  // Comma-separated list of frontend origins allowed by CORS, e.g. "http://localhost:5173,https://yatra.vercel.app"
  WEB_ORIGIN: z.string().default('http://localhost:5173').transform((raw, ctx) => {
    try {
      return parseOrigins(raw);
    } catch (e) {
      ctx.addIssue({ code: 'custom', message: (e as Error).message });
      return z.NEVER;
    }
  }),
  // Set to "true" only when frontend and backend are on different sites (e.g. vercel.app + onrender.com).
  // Makes the session cookie SameSite=None; Secure so the browser sends it cross-site.
  CROSS_SITE_COOKIES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  APP_URL: z.string().url().default('http://localhost:5173'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  // Gmail via Google OAuth2 (Google Cloud Console). Takes priority over SMTP_* when all four are set.
  GMAIL_USER: z.string().optional(),
  GMAIL_CLIENT_ID: z.string().optional(),
  GMAIL_CLIENT_SECRET: z.string().optional(),
  GMAIL_REFRESH_TOKEN: z.string().optional(),
  // "https" sends through the Gmail API instead of SMTP. Needed on hosts that block mail ports (Render's free
  // plan does) and requires the Gmail API to be enabled in the Google Cloud project.
  GMAIL_SEND_VIA: z.enum(['smtp', 'https']).default('smtp'),
  // Folder with the built website. When set, the API serves it too, so everything is on one address.
  WEB_DIR: z.string().optional(),
  // Days to keep chat after a trip ends / audit entries. Unset = keep (decide after legal review).
  RETENTION_CHAT_DAYS: z.coerce.number().int().positive().optional(),
  RETENTION_AUDIT_DAYS: z.coerce.number().int().positive().optional(),
  // Run the background worker inside the API process. Default: on in development, off in production
  // (production runs `npm run worker` as its own process). "false" disables it explicitly.
  RUN_WORKER: z.enum(['true', 'false']).optional(),
  EMAIL_FROM: z.string().default('YATRA <no-reply@yatra.example>'),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // Render provides the public address; it is the right default for links and allowed origins there.
  const url = source.RENDER_EXTERNAL_URL;
  const parsed = schema.safeParse(url ? { ...source, APP_URL: source.APP_URL || url, WEB_ORIGIN: source.WEB_ORIGIN || url } : source);
  if (!parsed.success) {
    console.error('Invalid environment configuration:', z.flattenError(parsed.error).fieldErrors);
    throw new Error('Invalid environment configuration');
  }
  return parsed.data;
}

let cached: Env | undefined;
export const env = (): Env => (cached ??= loadEnv());
