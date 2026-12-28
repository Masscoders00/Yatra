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

const simple = {
  en: {
    confirmedSubject: (t: string) => `Your seat on ${t} is confirmed`,
    confirmedBody: (t: string, d: string) => `You're in! Your seat on "${t}" (starting ${d}) is confirmed. We'll remind you before departure.`,
    reminderSubject: (t: string) => `Reminder: ${t} is coming up`,
    reminder7: (t: string, d: string) => `"${t}" starts on ${d}, about a week from now. Time to check your packing list and travel plans.`,
    reminder1: (t: string, d: string) => `"${t}" starts tomorrow (${d}). Have a great trip!`,
    cta: 'View my trips',
  },
  hi: {
    confirmedSubject: (t: string) => `${t} में आपकी सीट कन्फ़र्म है`,
    confirmedBody: (t: string, d: string) => `बधाई! "${t}" (शुरुआत ${d}) में आपकी सीट कन्फ़र्म हो गई है। प्रस्थान से पहले हम आपको याद दिलाएँगे।`,
    reminderSubject: (t: string) => `याद दिलाना: ${t} नज़दीक है`,
    reminder7: (t: string, d: string) => `"${t}" ${d} को शुरू होगी, यानी लगभग एक सप्ताह बाद। अपनी पैकिंग और यात्रा योजना जाँच लें।`,
    reminder1: (t: string, d: string) => `"${t}" कल (${d}) शुरू हो रही है। शुभ यात्रा!`,
    cta: 'मेरी यात्राएँ देखें',
  },
} as const;

function simpleEmail(to: string, name: string, subject: string, body: string, cta: string, link: string, lang: Lang): EmailMessage {
  return {
    to, subject,
    text: `${copy[lang].hello(name)}\n\n${body}\n\n${link}`,
    html: `<p>${copy[lang].hello(escapeHtml(name))}</p><p>${escapeHtml(body)}</p><p><a href="${escapeHtml(link)}">${cta}</a></p>`,
  };
}

export const seatConfirmedEmail = (to: string, name: string, title: string, startDate: string, link: string, lang: Lang) =>
  simpleEmail(to, name, simple[lang].confirmedSubject(title), simple[lang].confirmedBody(title, startDate), simple[lang].cta, link, lang);

export const reminderEmail = (to: string, name: string, title: string, startDate: string, kind: '7d' | '1d', link: string, lang: Lang) =>
  simpleEmail(to, name, simple[lang].reminderSubject(title), kind === '7d' ? simple[lang].reminder7(title, startDate) : simple[lang].reminder1(title, startDate), simple[lang].cta, link, lang);

const notices = {
  membershipActive: {
    en: { subject: (t: string) => `Your ${t} membership is active`, body: (t: string) => `Your YATRA ${t} membership is now active for one year. You can apply to every trip in your plan.`, cta: 'Explore trips' },
    hi: { subject: (t: string) => `आपकी ${t} सदस्यता चालू है`, body: (t: string) => `आपकी YATRA ${t} सदस्यता अब एक वर्ष के लिए चालू है। आप अपने प्लान की सभी यात्राओं के लिए आवेदन कर सकते हैं।`, cta: 'यात्राएँ देखें' },
  },
  itinerary: {
    en: { subject: (t: string) => `Itinerary updated: ${t}`, body: (t: string) => `The organizer made an important change to the itinerary for "${t}". Please check the latest plan.`, cta: 'View itinerary' },
    hi: { subject: (t: string) => `यात्रा कार्यक्रम बदला: ${t}`, body: (t: string) => `आयोजक ने "${t}" के कार्यक्रम में एक महत्वपूर्ण बदलाव किया है। कृपया नया कार्यक्रम देखें।`, cta: 'कार्यक्रम देखें' },
  },
  tripCancelled: {
    en: { subject: (t: string) => `Trip cancelled: ${t}`, body: (t: string) => `"${t}" has been cancelled and will not go ahead. If you paid the organizer directly, please contact them about a refund.`, cta: 'View my applications' },
    hi: { subject: (t: string) => `यात्रा रद्द: ${t}`, body: (t: string) => `"${t}" रद्द कर दी गई है। यदि आपने आयोजक को सीधे भुगतान किया है, तो रिफंड के लिए कृपया उनसे संपर्क करें।`, cta: 'मेरे आवेदन देखें' },
  },
  incidentUpdate: {
    en: { subject: () => 'Update on your YATRA report', body: () => 'There is an update on a report you submitted. Sign in to read it.', cta: 'View my report' },
    hi: { subject: () => 'आपकी YATRA रिपोर्ट पर अपडेट', body: () => 'आपकी भेजी गई रिपोर्ट पर एक अपडेट है। पढ़ने के लिए साइन इन करें।', cta: 'मेरी रिपोर्ट देखें' },
  },
  // Deliberately carries no case details: email is not a confidential channel.
  incidentAlert: {
    en: { subject: () => 'Serious incident reported on YATRA', body: () => 'A high-severity incident report needs review. Sign in to see the details.', cta: 'Open moderation' },
    hi: { subject: () => 'YATRA पर गंभीर घटना की रिपोर्ट', body: () => 'एक गंभीर घटना की रिपोर्ट की समीक्षा आवश्यक है। विवरण देखने के लिए साइन इन करें।', cta: 'मॉडरेशन खोलें' },
  },
} as const;

export function noticeEmail(kind: keyof typeof notices, to: string, name: string, title: string, link: string, lang: Lang): EmailMessage {
  const c = notices[kind][lang];
  return simpleEmail(to, name, c.subject(title), c.body(title), c.cta, link, lang);
}

export function signInCodeEmail(to: string, name: string, code: string, lang: Lang): EmailMessage {
  const c = lang === 'hi'
    ? { subject: 'आपका YATRA साइन-इन कोड', body: `आपका कोड ${code} है। यह 10 मिनट में समाप्त हो जाएगा। इसे किसी के साथ साझा न करें। यदि आपने साइन इन नहीं किया, तो अपना पासवर्ड बदलें।` }
    : { subject: 'Your YATRA sign-in code', body: `Your code is ${code}. It expires in 10 minutes. Do not share it with anyone. If you did not try to sign in, change your password.` };
  return { to, subject: c.subject, text: `${copy[lang].hello(name)}\n\n${c.body}`, html: `<p>${copy[lang].hello(escapeHtml(name))}</p><p>${c.body}</p>` };
}

const account = {
  passwordReset: {
    en: { subject: 'Reset your YATRA password', body: 'Use this link to choose a new password. It works once and expires in 30 minutes. If you did not ask for this, you can ignore this email.', cta: 'Reset password' },
    hi: { subject: 'अपना YATRA पासवर्ड रीसेट करें', body: 'नया पासवर्ड चुनने के लिए इस लिंक का उपयोग करें। यह एक बार काम करता है और 30 मिनट में समाप्त हो जाता है। यदि आपने यह अनुरोध नहीं किया, तो इस ईमेल को अनदेखा करें।', cta: 'पासवर्ड रीसेट करें' },
  },
  passwordChanged: {
    en: { subject: 'Your YATRA password was changed', body: 'Your password was changed and you were signed out on all devices. If this was not you, reset your password now.', cta: 'Reset password' },
    hi: { subject: 'आपका YATRA पासवर्ड बदल गया', body: 'आपका पासवर्ड बदल दिया गया है और आपको सभी डिवाइस से साइन आउट कर दिया गया है। यदि यह आपने नहीं किया, तो अभी पासवर्ड रीसेट करें।', cta: 'पासवर्ड रीसेट करें' },
  },
  exportReady: {
    en: { subject: 'Your YATRA data is ready', body: 'The copy of your data is ready. Sign in to download it within 7 days.', cta: 'Download my data' },
    hi: { subject: 'आपका YATRA डेटा तैयार है', body: 'आपके डेटा की कॉपी तैयार है। 7 दिनों के भीतर साइन इन करके डाउनलोड करें।', cta: 'मेरा डेटा डाउनलोड करें' },
  },
  deletionScheduled: {
    en: { subject: 'Your YATRA account will be deleted', body: 'Your account is locked and will be deleted in 7 days. To keep it, use the link below before then.', cta: 'Keep my account' },
    hi: { subject: 'आपका YATRA खाता हटा दिया जाएगा', body: 'आपका खाता लॉक है और 7 दिनों में हटा दिया जाएगा। इसे रखने के लिए उससे पहले नीचे दिए लिंक का उपयोग करें।', cta: 'मेरा खाता रखें' },
  },
} as const;

export function accountEmail(kind: keyof typeof account, to: string, name: string, link: string, lang: Lang): EmailMessage {
  const c = account[kind][lang];
  return simpleEmail(to, name, c.subject, c.body, c.cta, link, lang);
}
