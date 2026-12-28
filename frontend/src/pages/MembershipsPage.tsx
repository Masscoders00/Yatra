import { useTranslation } from 'react-i18next';
import { Plans } from '../features/memberships/Plans';

export function MembershipsPage() {
  const { t } = useTranslation();
  return (
    <div className="space-y-8">
      <header className="text-center">
        <h1 className="text-3xl font-bold text-teal-900">{t('plans.title')}</h1>
        <p className="mt-2 text-stone-600">{t('plans.subtitle')}</p>
      </header>
      <Plans />
    </div>
  );
}
