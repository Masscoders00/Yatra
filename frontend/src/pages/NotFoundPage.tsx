import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <section className="space-y-3">
      <h1 className="text-2xl font-bold">{t('notFound.title')}</h1>
      <p>{t('notFound.text')} <Link to="/trips" className="text-teal-700 underline">{t('nav.explore')}</Link></p>
    </section>
  );
}
