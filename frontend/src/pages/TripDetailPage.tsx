import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { formatMoney, type Trip } from '../lib/types';
import { ErrorText, StatusBadge } from '../components/ui';
import { ApplyForm } from '../components/ApplyForm';
import { useMe } from '../features/auth/useAuth';

export function TripDetailPage() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const { data: me } = useMe();
  const q = useQuery({ queryKey: ['trip', id], queryFn: () => api<{ trip: Trip }>(`/trips/${id}`) });

  const reviews = useQuery({
    queryKey: ['organizer-reviews', id], enabled: q.data?.trip.status === 'published',
    queryFn: () => api<{ reviews: { id: string; rating: number; comment: string; reviewer: string; tripTitle: string }[] }>(`/trips/${id}/organizer-reviews`),
  });

  if (q.isPending) return <p>{t('common.loading')}</p>;
  if (q.error || !q.data) return <ErrorText error={q.error} />;
  const trip = q.data.trip;
  const locale = i18n.resolvedLanguage === 'hi' ? 'hi-IN' : 'en-IN';
  const rows: [string, string][] = [
    [t('trip.dates'), `${trip.startDate} → ${trip.endDate}`],
    [t('trip.departure'), trip.departureCity],
    [t('trip.pace'), t(`pace.${trip.pace}`)],
    [t('trip.accommodation'), t(`accommodation.${trip.accommodation}`)],
    [t('trip.group'), t('trip.groupOf', { min: trip.groupSize.min, max: trip.groupSize.max })],
    [t('trip.deadline'), new Date(trip.applicationDeadline).toLocaleString(locale, { timeZone: trip.timezone })],
    [t('trip.organizer'), trip.organizer.displayName ?? '—'],
  ];

  return (
    <article className="mx-auto max-w-3xl space-y-6">
      <header>
        <div className="flex items-center gap-3">
          <h1 className="text-3xl font-bold">{trip.title}</h1>
          {trip.status !== 'published' && <StatusBadge status={trip.status} />}
        </div>
        <p className="mt-1 text-stone-600">{trip.destination.name}, {trip.destination.state}</p>
        <p className="mt-3 text-2xl font-semibold text-teal-700">{formatMoney(trip.price.amountMinor, trip.price.currency, locale)}</p>
      </header>
      <p className="text-lg text-stone-700">{trip.summary}</p>
      <dl className="grid gap-x-6 gap-y-2 rounded-lg border border-stone-200 bg-white p-4 sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k}><dt className="text-xs uppercase text-stone-500">{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
      <section><h2 className="mb-1 font-semibold">{t('trip.about')}</h2><p className="whitespace-pre-line text-stone-700">{trip.description}</p></section>
      <div className="grid gap-4 sm:grid-cols-2">
        <section><h2 className="mb-1 font-semibold">{t('trip.included')}</h2><p className="whitespace-pre-line text-stone-700">{trip.inclusions}</p></section>
        <section><h2 className="mb-1 font-semibold">{t('trip.excluded')}</h2><p className="whitespace-pre-line text-stone-700">{trip.exclusions}</p></section>
      </div>
      <p className="rounded bg-stone-100 p-3 text-sm text-stone-600">{t('trip.paymentNote')}</p>
      {trip.status === 'published' && me?.id !== undefined && trip.organizer && <ApplyForm trip={trip} />}
      {trip.status === 'published' && !me && <ApplyForm trip={trip} />}
      {!!reviews.data?.reviews.length && (
        <section>
          <h2 className="mb-1 font-semibold">{t('trip.organizerReviews')}</h2>
          <ul className="space-y-2">{reviews.data.reviews.map((r) => (
            <li key={r.id}><p>{t('hub.stars', { count: r.rating })}{r.comment ? `: ${r.comment}` : ''}</p><p className="text-sm text-stone-600">{r.reviewer}, {r.tripTitle}</p></li>
          ))}</ul>
        </section>
      )}
      {trip.history && (
        <section>
          <h2 className="mb-1 font-semibold">{t('trip.history')}</h2>
          <ul className="space-y-1 text-sm text-stone-600">
            {trip.history.map((h) => (
              <li key={h.id}>{new Date(h.createdAt).toLocaleString(locale)} · {h.fromStatus ?? '∅'} → {h.toStatus}{h.note ? ` — ${h.note}` : ''}</li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
