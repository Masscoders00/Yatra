import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatMoney, type Trip } from '../lib/types';
import { YEARLY_FEE, covers, rupees } from '../lib/membership';
import { useMe } from '../features/auth/useAuth';
import { useMyApplications } from '../features/auth/useMyApplications';
import { Icon } from './icons';

const COVERS = ['from-gold-500 to-teal-900', 'from-teal-600 to-teal-900', 'from-lime-700 to-teal-900', 'from-orange-600 to-orange-900', 'from-slate-700 to-teal-900', 'from-teal-900 to-sky-900'];
const cover = (id: string) => COVERS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % COVERS.length];

export function TripCard({ trip }: { trip: Trip }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === 'hi' ? 'hi-IN' : 'en-IN';
  const { data: me } = useMe();
  const locked = !covers(me?.membership.tier ?? 'free', trip.minTier);
  const applied = useMyApplications().data?.applications.some((a) => a.tripId === trip.id && a.status !== 'withdrawn');
  const [start, end] = [new Date(`${trip.startDate}T00:00:00Z`), new Date(`${trip.endDate}T00:00:00Z`)];
  const days = Math.round((+end - +start) / 86_400_000) + 1;
  const dates = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).formatRange(start, end);
  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm transition hover:shadow-md">
      <div className={`flex h-28 flex-col justify-between bg-gradient-to-br p-4 text-sm text-white ${cover(trip.id)}`}>
        <span className="flex items-start justify-between gap-2">
          <span className="rounded-full bg-white px-3 py-0.5 font-semibold text-teal-900">{t(`tierBadge.${trip.minTier}`)}</span>
          <span className="whitespace-nowrap rounded-full bg-teal-900 px-3 py-0.5 font-semibold">{t('trip.days', { count: days })}</span>
        </span>
        <span className="flex items-center gap-1.5 font-medium [text-shadow:0_1px_3px_rgb(0_0_0/0.6)]"><Icon name="pin" />{trip.destination.name}, {trip.destination.state}</span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="text-lg font-bold leading-snug text-teal-900"><Link to={`/trips/${trip.id}`} className="hover:underline">{trip.title}</Link></h3>
        <p className="line-clamp-2 text-sm text-stone-700">{trip.summary}</p>
        <ul className="space-y-1 text-sm text-stone-600">
          <li className="flex items-center gap-2"><Icon name="calendar" />{dates}</li>
          <li className="flex items-center gap-2"><Icon name="send" />{t('trip.from', { city: trip.departureCity })}</li>
          <li className="flex items-center gap-2"><Icon name="users" />{t(`pace.${trip.pace}`)}, {trip.spotsLeft === undefined ? t('trip.groupOf', { min: trip.groupSize.min, max: trip.groupSize.max }) : t('trip.spotsLeft', { count: trip.spotsLeft })}</li>
        </ul>
        {trip.distanceKm !== undefined && <p className="text-sm text-stone-600">{t('trip.kmAway', { km: trip.distanceKm })}</p>}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-stone-200 px-4 py-3">
        <p><span className="block text-xs text-stone-600">{t('trip.contribution')}</span><span className="text-lg font-bold text-teal-900">{formatMoney(trip.price.amountMinor, trip.price.currency, locale)}</span></p>
        {applied
          ? <span className="flex items-center gap-1 rounded-lg bg-teal-50 px-3 py-2 text-sm font-semibold text-teal-900"><Icon name="check" />{t('trip.applied')}</span>
          : trip.applicationsOpen && locked
            ? <Link to="/memberships" className="flex items-center gap-1.5 rounded-lg bg-teal-900 px-3 py-2 text-sm font-semibold text-gold-400 hover:bg-teal-800"><Icon name="lock" />{t('trip.unlock', { price: rupees(YEARLY_FEE[trip.minTier], locale === 'hi-IN') })}</Link>
          : trip.applicationsOpen
            ? <Link to={`/trips/${trip.id}`} className="rounded-lg bg-lime-500 px-4 py-2 text-sm font-semibold text-teal-900 hover:bg-lime-400">{t('trip.applyToJoin')}</Link>
            : <span className="text-sm text-stone-600">{t('status.applications_closed')}</span>}
      </div>
    </article>
  );
}
