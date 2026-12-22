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

const holdCopy = {
  en: {
    subject: (t: string) => `You've been selected for ${t}: confirm your seat`,
    body: (t: string, until: string) => `Good news: the organizer selected you for "${t}". Your seat is held until ${until} (30 minutes). Please confirm before then, or it will be offered to someone else.`,
    cta: 'Confirm my seat',
  },
  hi: {
    subject: (t: string) => `${t} के लिए आपका चयन हुआ: अपनी सीट कन्फ़र्म करें`,
    body: (t: string, until: string) => `अच्छी खबर: आयोजक ने "${t}" के लिए आपका चयन किया है। आपकी सीट ${until} तक (30 मिनट) सुरक्षित है। कृपया तब तक कन्फ़र्म करें, नहीं तो सीट किसी और को दे दी जाएगी।`,
    cta: 'मेरी सीट कन्फ़र्म करें',
  },
} as const;

export function seatHoldEmail(
  to: string, fullName: string, tripTitle: string, link: string, expiresAt: Date, lang: Lang,
): EmailMessage {
  const c = holdCopy[lang];
  const until = expiresAt.toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' }) + ' IST';
  const hello = copy[lang].hello(fullName);
  const body = c.body(tripTitle, until);
  return {
    to,
    subject: c.subject(tripTitle),
    text: `${hello}\n\n${body}\n\n${link}`,
    html: `<p>${copy[lang].hello(escapeHtml(fullName))}</p><p>${escapeHtml(body)}</p><p><a href="${escapeHtml(link)}">${c.cta}</a></p>`,
  };
}
