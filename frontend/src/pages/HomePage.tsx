import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { TripCard } from '../components/TripCard';
import { api } from '../lib/api';
import type { Trip } from '../lib/types';
import { TIERS, covers, type Tier } from '../lib/membership';
import { Plans } from '../features/memberships/Plans';
import { useMe } from '../features/auth/useAuth';

export function HomePage() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const navigate = useNavigate();
  const trips = useQuery({ queryKey: ['trips', 'home'], queryFn: () => api<{ items: Trip[]; total: number }>('/trips?pageSize=50') });
  const [tier, setTier] = useState<Tier | null>(null);
  const all = trips.data?.items ?? [];
  const shown = all.filter((x) => !tier || x.minTier === tier);
  const plan = me?.membership.tier ?? 'free';
  const organizer = me?.roles.includes('organizer');
  const search = (form: FormData) => {
    const params = new URLSearchParams();
    for (const k of ['q', 'departureCity', 'dateFrom']) {
      const v = String(form.get(k) ?? '').trim();
      if (v) params.set(k, v);
    }
    navigate(`/trips?${params.toString()}`);
  };
  const input = 'mt-1 w-full rounded border border-stone-300 bg-white px-3 py-2';

  return (
    <>
      <section className="relative overflow-hidden bg-teal-900 text-white">
        <Scene />
        <div className="relative mx-auto max-w-5xl px-4 pb-56 pt-14 sm:pb-16 sm:pt-20">
          <div className="sm:max-w-md">
            <h1 className="text-4xl font-bold sm:text-5xl">{t('home.title')}</h1>
            <p className="mt-4 text-lg text-teal-50">{t('home.subtitle')}</p>
            <Link to={me ? '/trips' : '/register'} className="mt-6 inline-block rounded-full bg-lime-500 px-7 py-3 font-semibold text-teal-900 hover:bg-lime-400">
              {me ? t('nav.explore') : t('home.cta')}
            </Link>
          </div>
          <form onSubmit={(e) => { e.preventDefault(); search(new FormData(e.currentTarget)); }}
            className="mt-10 grid gap-3 rounded-lg bg-white p-4 text-sm font-medium text-stone-700 shadow-lg sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
            <label>{t('home.where')}<input name="q" className={input} /></label>
            <label>{t('trip.departure')}<input name="departureCity" className={input} /></label>
            <label>{t('explore.dateFrom')}<input name="dateFrom" type="date" className={input} /></label>
            <button className="rounded bg-teal-700 px-6 py-2.5 text-white hover:bg-teal-800">{t('home.find')}</button>
          </form>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-16">
        <h2 className="text-center text-3xl font-bold text-teal-900">{t('home.stepsTitle')}</h2>
        <ol className="mt-8 grid gap-6 sm:grid-cols-3">
          {([1, 2, 3] as const).map((n) => (
            <li key={n} className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
              <span aria-hidden className={`flex h-10 w-10 items-center justify-center rounded-lg text-lg font-bold text-teal-900 ${['bg-teal-100', 'bg-gold-300', 'bg-lime-400'][n - 1]}`}>{n}</span>
              <h3 className="mt-4 font-semibold text-teal-900">{t(`home.step${n}Title`)}</h3>
              <p className="mt-1 text-stone-600">{t(`home.step${n}Text`)}</p>
            </li>
          ))}
        </ol>
        <section className="mt-16">
          <h2 className="text-center text-3xl font-bold text-teal-900">{t('plans.title')}</h2>
          <p className="mb-8 mt-2 text-center text-stone-600">{t('plans.subtitle')}</p>
          <Plans />
        </section>
        {all.length > 0 && (
          <section className="mt-16">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-3xl font-bold text-teal-900">{t('home.upcoming')}</h2>
                <p className="mt-1 text-stone-600">{t('home.planAccess', { plan: t(`tier.${plan}`), n: all.filter((x) => covers(plan, x.minTier)).length, total: all.length })}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {[null, ...TIERS].map((x) => (
                  <button key={x ?? 'all'} aria-pressed={tier === x} onClick={() => setTier(x)}
                    className={`rounded-full px-4 py-1.5 text-sm font-semibold ${tier === x ? 'bg-teal-900 text-white' : 'bg-teal-50 text-teal-900 hover:bg-teal-100'}`}>
                    {x ? t(`tier.${x}`) : t('home.allTrips')} ({x ? all.filter((y) => y.minTier === x).length : all.length})
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{shown.slice(0, 6).map((x) => <TripCard key={x.id} trip={x} />)}</div>
            {shown.length > 6 && <Link to={tier ? `/trips?tier=${tier}` : '/trips'} className="mt-6 inline-block font-semibold text-teal-700 underline">{t('home.seeAll', { n: shown.length })}</Link>}
          </section>
        )}
        <div className="mt-16 flex flex-wrap items-center justify-between gap-4 rounded-lg bg-gold-400 p-6 text-teal-900">
          <div>
            <h2 className="text-2xl font-bold">{t('home.organizeTitle')}</h2>
            <p>{t('home.organizeText')}</p>
          </div>
          <Link to={organizer ? '/organizer/trips' : '/organizer/apply'} className="rounded-full bg-white px-6 py-2.5 font-semibold text-teal-900 hover:bg-teal-50">
            {organizer ? t('organizer.myTrips') : t('home.organizeCta')}
          </Link>
        </div>
      </section>
    </>
  );
}

/** Golden sky, hills and a dotted route, drawn in the brand colours. */
function Scene() {
  return (
    <svg aria-hidden viewBox="0 0 600 500" preserveAspectRatio="xMidYMax slice" className="absolute bottom-0 right-0 h-52 w-full sm:h-full sm:w-[52%]">
      <path className="fill-gold-500" d="M190 0 172 38l14 34-38 30 8 42-40 34 12 40-44 36 6 46-38 32 8 44-36 30 4 48-28 46h602V0z" />
      <circle className="fill-gold-300" cx="430" cy="130" r="52" />
      <path className="fill-teal-600" d="M150 500 300 270l60 80 80-130 162 212v68z" />
      <path className="fill-white" d="m440 220-31 50 20-8 14 14 16-14 15 8z" />
      <path className="fill-teal-800" d="M60 500 210 370l90 70 110-90 192 111v39z" />
      <path className="stroke-white" fill="none" strokeWidth="3" strokeDasharray="7 8" d="M170 210C230 90 300 190 350 110S470 40 540 62" />
      <path className="fill-white" d="m574 58-46-18 9 20-14 18z" />
    </svg>
  );
}
