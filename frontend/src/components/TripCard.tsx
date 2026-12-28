import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatMoney, type Trip } from '../lib/types';

export function TripCard({ trip }: { trip: Trip }) {
  const { t, i18n } = useTranslation();
  return (
    <Link to={`/trips/${trip.id}`} className="block rounded-lg border border-t-4 border-stone-200 border-t-gold-400 bg-white p-4 transition hover:shadow-md">
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-semibold text-stone-900">{trip.title}</h2>
        <span className="whitespace-nowrap font-semibold text-teal-700">
          {formatMoney(trip.price.amountMinor, trip.price.currency, i18n.resolvedLanguage === 'hi' ? 'hi-IN' : 'en-IN')}
        </span>
      </div>
      <p className="mt-1 text-sm text-stone-600">{trip.destination.name}, {trip.destination.state}</p>
      <p className="mt-2 line-clamp-2 text-sm text-stone-700">{trip.summary}</p>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500">
        <span>{trip.startDate} → {trip.endDate}</span>
        <span>{t(`pace.${trip.pace}`)}</span>
        <span>{t('trip.groupOf', { min: trip.groupSize.min, max: trip.groupSize.max })}</span>
        {trip.distanceKm !== undefined && <span>{t('trip.kmAway', { km: trip.distanceKm })}</span>}
      </div>
    </Link>
  );
}
