import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, assetUrl } from '../lib/api';
import { formatMoney, type Trip } from '../lib/types';
import { covers } from '../lib/membership';
import { useMe } from '../features/auth/useAuth';
import { useMyApplications } from '../features/auth/useMyApplications';
import { cover } from './cover';
import { Icon } from './icons';

const PILL = 'rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide shadow-sm';

/** Photo-first card used on the Explore page. */
export function ExploreCard({ trip }: { trip: Trip }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === 'hi' ? 'hi-IN' : 'en-IN';
  const { data: me, isPending: checkingSignIn } = useMe();
  const navigate = useNavigate();
  const { search } = useLocation();
  const qc = useQueryClient();
  const saved = useQuery({ queryKey: ['saved-trips', me?.id], enabled: !!me, queryFn: () => api<{ tripIds: string[] }>('/saved-trips') });
  const isSaved = !!saved.data?.tripIds.includes(trip.id);
  const toggle = useMutation({
    mutationFn: () => api(`/saved-trips/${trip.id}`, { method: isSaved ? 'DELETE' : 'PUT' }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['saved-trips'] });
      await qc.invalidateQueries({ queryKey: ['trips'] });
    },
  });
  const applied = useMyApplications().data?.applications.some((a) => a.tripId === trip.id && a.status !== 'withdrawn');
  const locked = !covers(me?.membership.tier ?? 'free', trip.minTier);
  const days = Math.round((Date.parse(trip.endDate) - Date.parse(trip.startDate)) / 86_400_000) + 1;
  const topHost = (trip.rating ?? 0) >= 4.5 && (trip.ratingCount ?? 0) >= 3;
  const fewLeft = trip.spotsLeft !== undefined && trip.spotsLeft <= 2;
  const tags = trip.interests.slice(0, 2);

  return (
    <article className="group relative">
      <div className={`relative aspect-[4/3] overflow-hidden rounded-3xl bg-gradient-to-br ${cover(trip.id)}`}>
        {trip.photoUrl && <img src={assetUrl(trip.photoUrl)} alt="" loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />}
        <div className="absolute left-4 right-16 top-4 flex flex-wrap gap-2">
          {fewLeft && <span className={`${PILL} bg-red-50 text-red-700`}>{trip.spotsLeft === 0 ? t('card.full') : t('card.lastSeats', { count: trip.spotsLeft })}</span>}
          {topHost && <span className={`${PILL} bg-teal-50 text-teal-700`}>{t('card.topHost')}</span>}
          {trip.minTier !== 'free' && <span className={`${PILL} flex items-center gap-1 bg-gold-300 text-teal-900`}>{locked && <Icon name="lock" className="h-3 w-3" />}{t(`tier.${trip.minTier}`)}</span>}
          {applied && <span className={`${PILL} bg-lime-400 text-teal-900`}>{t('trip.applied')}</span>}
        </div>
        <span className="absolute bottom-4 right-4 rounded-full bg-white px-4 py-1.5 text-sm font-bold text-teal-700 shadow group-hover:hidden">
          {formatMoney(trip.price.amountMinor, trip.price.currency, locale)} · {t('trip.days', { count: days })}
        </span>
        <span aria-hidden="true" className="absolute bottom-4 right-4 hidden rounded-full bg-gold-300 px-4 py-1.5 text-sm font-bold text-teal-900 shadow group-hover:block">{t('card.view')}</span>
      </div>
      <button
        type="button" aria-pressed={isSaved} aria-label={t('card.save', { title: trip.title })} disabled={checkingSignIn || (!!me && !saved.data) || toggle.isPending}
        onClick={() => (me ? toggle.mutate() : navigate('/login', { state: { from: `/trips${search}` } }))}
        className="absolute right-4 top-4 z-10 grid h-11 w-11 place-items-center rounded-full bg-white/95 shadow hover:bg-white"
      >
        <Icon name="heart" className={`h-5 w-5 ${isSaved ? 'fill-current text-red-600' : 'text-teal-900'}`} />
      </button>
      <div className="mt-3 flex items-baseline justify-between gap-2 text-sm text-stone-600">
        <p className="truncate first-letter:uppercase">{trip.category} · {trip.destination.name}, {trip.destination.state}</p>
        {trip.rating != null && (
          <p className="flex items-center gap-1 font-bold text-stone-900"><Icon name="star" className="h-4 w-4 fill-current text-gold-500" /><span className="sr-only">{t('card.rating')}</span>{trip.rating.toFixed(1)}</p>
        )}
      </div>
      <h3 className="mt-1 line-clamp-2 text-lg font-bold leading-snug text-stone-900">
        {/* The link covers the whole card; the heart sits above it. */}
        <Link to={`/trips/${trip.id}`} className="after:absolute after:inset-0">{trip.title}</Link>
      </h3>
      {tags.length > 0 && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-stone-600">
          {t('card.goodFor')}
          {tags.map((x) => <span key={x} className="rounded-full bg-stone-100 px-3 py-1 text-stone-800">{x}</span>)}
          {trip.interests.length > tags.length && <span>+{trip.interests.length - tags.length}</span>}
        </p>
      )}
    </article>
  );
}
