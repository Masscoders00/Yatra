import { useTranslation } from 'react-i18next';

const SUPPORT = import.meta.env.VITE_SUPPORT_EMAIL as string | undefined;

/** Text lives in the i18n files. Change POLICY_VERSION in the backend when the meaning changes. */
export function LegalPage({ doc }: { doc: 'terms' | 'privacy' }) {
  const { t } = useTranslation();
  const sections = t(`legal.${doc}`, { returnObjects: true }) as { h: string; p: string }[];
  return (
    <article className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold">{t(`legal.${doc}Title`)}</h1>
      {sections.map((s) => <section key={s.h}><h2 className="mb-1 font-semibold">{s.h}</h2><p className="text-stone-700">{s.p}</p></section>)}
      {SUPPORT && <p>{t('legal.contact')} <a className="text-teal-700 underline" href={`mailto:${SUPPORT}`}>{SUPPORT}</a></p>}
    </article>
  );
}
