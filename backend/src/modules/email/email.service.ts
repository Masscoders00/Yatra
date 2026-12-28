import nodemailer, { type Transporter } from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import type { Env } from '../../config/env.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Domain code depends on this interface only, so the SMTP provider can be swapped later. */
export interface EmailService {
  send(message: EmailMessage): Promise<void>;
}

export function createEmailService(env: Env, log: { info: (o: object, m: string) => void }): EmailService {
  const gmail = env.GMAIL_USER && env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN;
  if (gmail && env.GMAIL_SEND_VIA === 'https') return gmailApiService(env);
  const configured = Boolean(gmail || env.SMTP_HOST);
  const transporter: Transporter = gmail
    ? nodemailer.createTransport({
        service: 'gmail',
        auth: {
          type: 'OAuth2', user: env.GMAIL_USER, clientId: env.GMAIL_CLIENT_ID,
          clientSecret: env.GMAIL_CLIENT_SECRET, refreshToken: env.GMAIL_REFRESH_TOKEN,
        },
      })
    : env.SMTP_HOST
      ? nodemailer.createTransport({
          host: env.SMTP_HOST,
          port: env.SMTP_PORT,
          secure: env.SMTP_PORT === 465,
          auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
        })
      : nodemailer.createTransport({ jsonTransport: true });

  return {
    async send(message) {
      const info = await transporter.sendMail({ from: env.EMAIL_FROM, ...message });
      // Without SMTP configured, surface the email in the console for local development.
      if (!configured) log.info({ email: JSON.parse(String(info.message)) }, 'DEV email (no mail provider configured)');
    },
  };
}

/** Sends through the Gmail API over HTTPS. Nodemailer still builds the message. */
export function gmailApiService(env: Env, request: typeof fetch = fetch): EmailService {
  let token = { value: '', expires: 0 };
  const call = async (url: string, init: RequestInit) => {
    const res = await request(url, { ...init, signal: AbortSignal.timeout(20_000) });
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string | { message?: string } };
    if (!res.ok) {
      if (res.status === 401) token = { value: '', expires: 0 };
      throw new Error(`Gmail API ${res.status}: ${typeof body.error === 'string' ? body.error : body.error?.message ?? 'request failed'}`);
    }
    return body;
  };
  return {
    async send(message) {
      if (token.expires < Date.now()) {
        const t = await call('https://oauth2.googleapis.com/token', {
          method: 'POST',
          body: new URLSearchParams({
            client_id: env.GMAIL_CLIENT_ID!, client_secret: env.GMAIL_CLIENT_SECRET!, refresh_token: env.GMAIL_REFRESH_TOKEN!, grant_type: 'refresh_token',
          }),
        });
        token = { value: t.access_token!, expires: Date.now() + ((t.expires_in ?? 3600) - 60) * 1000 };
      }
      const raw = (await new MailComposer({ from: env.EMAIL_FROM, ...message }).compile().build()).toString('base64url');
      await call('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST', headers: { authorization: `Bearer ${token.value}`, 'content-type': 'application/json' }, body: JSON.stringify({ raw }),
      });
    },
  };
}
