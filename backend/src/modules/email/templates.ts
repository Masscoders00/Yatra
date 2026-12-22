import type { EmailMessage } from './email.service.js';

export type Lang = 'en' | 'hi';

const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const copy = {
  en: {
    subject: 'Verify your YATRA email',
    hello: (n: string) => `Hi ${n},`,
    body: 'Welcome to YATRA. Please confirm your email address. This link expires in 24 hours.',
    cta: 'Verify email',
    ignore: 'If you did not create an account, you can ignore this email.',
  },
  hi: {
    subject: 'अपना YATRA ईमेल सत्यापित करें',
    hello: (n: string) => `नमस्ते ${n},`,
    body: 'YATRA में आपका स्वागत है। कृपया अपना ईमेल पता सत्यापित करें। यह लिंक 24 घंटे में समाप्त हो जाएगा।',
    cta: 'ईमेल सत्यापित करें',
    ignore: 'यदि आपने खाता नहीं बनाया है, तो इस ईमेल को अनदेखा करें।',
  },
} as const;

export function verificationEmail(
  to: string, fullName: string, link: string, lang: Lang,
): EmailMessage {
  const c = copy[lang];
  const name = escapeHtml(fullName);
  return {
    to,
    subject: c.subject,
    text: `${c.hello(fullName)}\n\n${c.body}\n\n${link}\n\n${c.ignore}`,
    html: `<p>${c.hello(name)}</p><p>${c.body}</p><p><a href="${escapeHtml(link)}">${c.cta}</a></p><p>${c.ignore}</p>`,
  };
}
