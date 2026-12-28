import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { ACCOMMODATIONS, PACES, type Trip } from '../lib/types';
import { Button, ErrorText, SelectField } from '../components/ui';
import { TIERS } from '../lib/membership';
import { Field } from '../components/Field';
import { ExploreCard } from '../components/ExploreCard';
import { Icon } from '../components/icons';
import { useMe } from '../features/auth/useAuth';

interface Result { items: Trip[]; page: number; pageSize: number; total: number }
const FILTERS = ['q', 'state', 'departureCity', 'dateFrom', 'dateTo', 'pace', 'accommodation', 'tier', 'budgetMax', 'sort', 'saved'] as const;

export function ExplorePage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  const active = FILTERS.filter((k) => k !== 'q' && k !== 'sort' && params.get(k)).length;
  const page = Number(params.get('page') ?? 1);

  const search = useQuery({
    queryKey: ['trips', params.toString()],
    queryFn: () => api<Result>(`/trips?${params.toString()}`),
  });

  const apply = (form: FormData) => {
    const next = new URLSearchParams();
    for (const k of FILTERS) {
      const v = String(form.get(k) ?? '').trim();
      if (!v) continue;
      // Budget is typed in rupees; the API works in paise.
      next.set(k, k === 'budgetMax' ? String(Math.round(Number(v) * 100)) : v);
    }
    setParams(next);
    setOpen(false);
  };
  const goto = (p: number) => { const n = new URLSearchParams(params); n.set('page', String(p)); setParams(n); };
  const totalPages = search.data ? Math.max(1, Math.ceil(search.data.total / search.data.pageSize)) : 1;

  return (
    <div>
      <h1 className="mb-4 text-2xl font-bold">{t('explore.title')}</h1>
      <form
        key={params.toString()}
        onSubmit={(e) => { e.preventDefault(); apply(new FormData(e.currentTarget)); }}
        className="mb-8 space-y-3"
      >
        <div className="flex items-end gap-2">
          <div className="max-w-md flex-1"><Field label={t('explore.search')} name="q" type="search" defaultValue={params.get('q') ?? ''} /></div>
          <button type="submit" className="sr-only">{t('home.find')}</button>
          <button type="button" aria-expanded={open} aria-controls="filters" onClick={() => setOpen(!open)}
            className="flex items-center gap-2 rounded-lg border border-teal-900 bg-white px-4 py-2 text-sm font-semibold text-teal-900 hover:bg-teal-50">
            <Icon name="filter" />{t('explore.filters')}
            {active > 0 && <span className="rounded-full bg-lime-500 px-2 text-xs">{active}</span>}
          </button>
        </div>
        <div id="filters" hidden={!open} className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={t('explore.state')} name="state" defaultValue={params.get('state') ?? ''} />
        <Field label={t('trip.departure')} name="departureCity" defaultValue={params.get('departureCity') ?? ''} />
        <Field label={t('explore.dateFrom')} name="dateFrom" type="date" defaultValue={params.get('dateFrom') ?? ''} />
        <Field label={t('explore.dateTo')} name="dateTo" type="date" defaultValue={params.get('dateTo') ?? ''} />
        <SelectField label={t('trip.accommodation')} name="accommodation" defaultValue={params.get('accommodation') ?? ''}>
          <option value="">{t('explore.any')}</option>
          {ACCOMMODATIONS.map((a) => <option key={a} value={a}>{t(`accommodation.${a}`)}</option>)}
        </SelectField>
        <SelectField label={t('trip.membership')} name="tier" defaultValue={params.get('tier') ?? ''}>
          <option value="">{t('explore.any')}</option>
          {TIERS.map((x) => <option key={x} value={x}>{t(`tierBadge.${x}`)}</option>)}
        </SelectField>
        <SelectField label={t('trip.pace')} name="pace" defaultValue={params.get('pace') ?? ''}>
          <option value="">{t('explore.any')}</option>
          {PACES.map((p) => <option key={p} value={p}>{t(`pace.${p}`)}</option>)}
        </SelectField>
        <Field label={t('explore.maxBudget')} name="budgetMax" type="number" min={0} defaultValue={params.get('budgetMax') ? Number(params.get('budgetMax')) / 100 : ''} />
        <SelectField label={t('explore.sort')} name="sort" defaultValue={params.get('sort') ?? 'start_date'}>
          <option value="start_date">{t('explore.sortDate')}</option>
          <option value="price_asc">{t('explore.sortPriceAsc')}</option>
          <option value="price_desc">{t('explore.sortPriceDesc')}</option>
          <option value="newest">{t('explore.sortNewest')}</option>
        </SelectField>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            {me && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="saved" value="1" defaultChecked={params.get('saved') === '1'} />{t('explore.savedOnly')}
              </label>
            )}
            <Button type="submit">{t('explore.apply')}</Button>
            {(active > 0 || params.get('q')) && <Button type="button" variant="secondary" onClick={() => { setParams(new URLSearchParams()); setOpen(false); }}>{t('explore.clear')}</Button>}
          </div>
        </div>
      </form>

      <ErrorText error={search.error} />
      {search.isPending && <p>{t('common.loading')}</p>}
      {search.data && search.data.items.length === 0 && <p className="text-stone-600">{t('explore.empty')}</p>}
      <div className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {search.data?.items.map((trip) => <ExploreCard key={trip.id} trip={trip} />)}
      </div>
      {search.data && totalPages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-4 text-sm">
          <Button variant="secondary" disabled={page <= 1} onClick={() => goto(page - 1)}>‹</Button>
          <span>{page} / {totalPages}</span>
          <Button variant="secondary" disabled={page >= totalPages} onClick={() => goto(page + 1)}>›</Button>
        </div>
      )}
    </div>
  );
}
