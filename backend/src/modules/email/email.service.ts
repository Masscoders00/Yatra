import nodemailer, { type Transporter } from 'nodemailer';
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
