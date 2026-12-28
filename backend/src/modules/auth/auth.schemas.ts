import { z } from 'zod';

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

const email = z.string().trim().max(254).email().transform(normalizeEmail);
const password = z.string().min(10, 'Password must be at least 10 characters').max(128);

export const registerSchema = z.object({
  email,
  password,
  fullName: z.string().trim().min(1).max(100),
  preferredLanguage: z.enum(['en', 'hi']).default('en'),
  acceptTerms: z.literal(true, { error: 'You must accept the terms and privacy policy' }),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
});

export const forgotPasswordSchema = z.object({ email });
export const resetPasswordSchema = z.object({ token: z.string().min(20).max(200), password });
export const verifyEmailSchema = z.object({ token: z.string().min(20).max(200) });
