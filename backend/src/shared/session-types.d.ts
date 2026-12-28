import 'express-session';

declare module 'express-session' {
  interface SessionData {
    userId?: string;
    csrfToken?: string;
    /** A code was emailed and not entered yet. This does not count as being signed in. */
    pendingCode?: { purpose: 'login' | 'enable'; userId: string; hash: string; expires: number; tries: number };
  }
}

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; roles: string[]; emailVerified: boolean };
    }
  }
}

export {};
