import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMe } from '../features/auth/useAuth';

export function HomePage() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  return (
    <section className="py-16 text-center">
      <h1 className="text-4xl font-bold text-stone-900 sm:text-5xl">{t('home.title')}</h1>
      <p className="mx-auto mt-4 max-w-xl text-lg text-stone-600">{t('home.subtitle')}</p>
      <Link to={me ? '/trips' : '/register'} className="mt-8 inline-block rounded bg-teal-700 px-6 py-3 font-medium text-white hover:bg-teal-800">
        {me ? t('nav.explore') : t('home.cta')}
      </Link>
    </section>
  );
}
