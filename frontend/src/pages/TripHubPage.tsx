import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { ErrorText, StatusBadge } from '../components/ui';
import { ChatTab } from '../features/hub/ChatTab';
import { ItineraryTab } from '../features/hub/ItineraryTab';
import { ReviewsTab } from '../features/hub/ReviewsTab';
import { SafetyTab } from '../features/hub/SafetyTab';

export interface Hub {
  trip: { id: string; title: string; status: string; startDate: string; endDate: string; destination: string };
  role: 'organizer' | 'traveller';
  me: string;
  members: { userId: string; name: string; role: 'organizer' | 'traveller'; muted?: boolean }[];
  chatOpen: boolean;
  reviewsOpen: boolean;
}
const TABS = ['itinerary', 'chat', 'safety', 'reviews'] as const;

export function TripHubPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((x) => x === params.get('tab')) ?? 'itinerary';
  const q = useQuery({ queryKey: ['hub', id], queryFn: () => api<Hub>(`/trips/${id}/hub`) });
  if (q.isPending) return <p>{t('common.loading')}</p>;
  if (!q.data) return <ErrorText error={q.error} />;
  const hub = q.data;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">{hub.trip.title}</h1><StatusBadge status={hub.trip.status} /></div>
        <p className="text-stone-600">{hub.trip.destination}, {hub.trip.startDate} → {hub.trip.endDate}</p>
        <Link to={`/trips/${id}`} className="text-sm text-teal-700 underline">{t('hub.tripPage')}</Link>
      </header>
      <nav className="flex flex-wrap gap-4 border-b border-stone-200">
        {TABS.map((x) => (
          <button key={x} aria-current={x === tab ? 'page' : undefined} onClick={() => setParams({ tab: x }, { replace: true })}
            className={`-mb-px border-b-2 py-2 ${x === tab ? 'border-teal-700 font-semibold text-teal-800' : 'border-transparent text-stone-600'}`}>{t(`hub.tab_${x}`)}</button>
        ))}
      </nav>
      {tab === 'itinerary' && <ItineraryTab hub={hub} />}
      {tab === 'chat' && <ChatTab hub={hub} onChanged={() => void q.refetch()} />}
      {tab === 'safety' && <SafetyTab hub={hub} />}
      {tab === 'reviews' && <ReviewsTab hub={hub} />}
    </div>
  );
}
