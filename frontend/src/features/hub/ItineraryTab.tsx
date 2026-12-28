import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { Button, ErrorText, TextArea } from '../../components/ui';
import { Field } from '../../components/Field';
import type { Hub } from '../../pages/TripHubPage';

interface Day { title: string; details: string }
interface Version { version: number; days: Day[]; changeNote: string; important: boolean; createdAt: string }

export function ItineraryTab({ hub }: { hub: Hub }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const tripId = hub.trip.id;
  const key = ['itinerary', tripId];
  const q = useQuery({ queryKey: key, queryFn: () => api<{ current: Version | null; history: Version[] }>(`/trips/${tripId}/itinerary`) });
  const [draft, setDraft] = useState<{ base: number; days: Day[]; note: string; important: boolean } | null>(null);
  const [viewing, setViewing] = useState<number | null>(null);
  const save = useMutation({
    mutationFn: (d: NonNullable<typeof draft>) => api(`/trips/${tripId}/itinerary`, { method: 'PUT', body: { baseVersion: d.base, days: d.days, changeNote: d.note, important: d.important } }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: key }); setDraft(null); setViewing(null); },
  });
  if (q.isPending) return <p>{t('common.loading')}</p>;
  if (!q.data) return <ErrorText error={q.error} />;
  const { current, history } = q.data;
  const shown = history.find((v) => v.version === viewing) ?? current;

  if (draft) {
    const setDay = (i: number, d: Partial<Day>) => setDraft({ ...draft, days: draft.days.map((x, j) => (j === i ? { ...x, ...d } : x)) });
    return (
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(draft); }}>
        {draft.days.map((d, i) => (
          <fieldset key={i} className="space-y-2 rounded-lg border border-stone-200 bg-white p-4">
            <legend className="px-1 font-semibold">{t('hub.day', { n: i + 1 })}</legend>
            <Field label={t('hub.dayTitle')} required maxLength={150} value={d.title} onChange={(e) => setDay(i, { title: e.target.value })} />
            <TextArea label={t('hub.dayDetails')} maxLength={3000} value={d.details} onChange={(e) => setDay(i, { details: e.target.value })} />
            {draft.days.length > 1 && <Button type="button" variant="secondary" onClick={() => setDraft({ ...draft, days: draft.days.filter((_, j) => j !== i) })}>{t('hub.removeDay')}</Button>}
          </fieldset>
        ))}
        <Button type="button" variant="secondary" disabled={draft.days.length >= 60} onClick={() => setDraft({ ...draft, days: [...draft.days, { title: '', details: '' }] })}>{t('hub.addDay')}</Button>
        <Field label={t('hub.changeNote')} maxLength={500} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={draft.important} onChange={(e) => setDraft({ ...draft, important: e.target.checked })} />{t('hub.important')}
        </label>
        <ErrorText error={save.error} />
        <div className="flex gap-2">
          <Button type="submit" disabled={save.isPending}>{t('common.save')}</Button>
          <Button type="button" variant="secondary" onClick={() => { save.reset(); setDraft(null); void q.refetch(); }}>{t('hub.cancel')}</Button>
        </div>
      </form>
    );
  }
  return (
    <div className="space-y-4">
      {!shown && <p className="text-stone-600">{t('hub.noItinerary')}</p>}
      {shown && shown.version !== current?.version && (
        <p className="text-sm text-amber-800">{t('hub.oldVersion')} <button className="underline" onClick={() => setViewing(null)}>{t('hub.showLatest')}</button></p>
      )}
      <ol className="space-y-3">
        {shown?.days.map((d, i) => (
          <li key={i} className="rounded-lg border border-stone-200 bg-white p-4">
            <h2 className="font-semibold">{t('hub.day', { n: i + 1 })}: {d.title}</h2>
            {d.details && <p className="mt-1 whitespace-pre-line text-stone-700">{d.details}</p>}
          </li>
        ))}
      </ol>
      {hub.role === 'organizer' && !['cancelled', 'completed'].includes(hub.trip.status) && (
        <Button onClick={() => setDraft({ base: current?.version ?? 0, days: current?.days ?? [{ title: '', details: '' }], note: '', important: false })}>{current ? t('hub.editItinerary') : t('hub.createItinerary')}</Button>
      )}
      {history.length > 1 && (
        <details>
          <summary className="cursor-pointer font-medium">{t('hub.history')}</summary>
          <ul className="mt-2 space-y-1 text-sm">
            {history.map((v) => (
              <li key={v.version}><button className="text-teal-700 underline" onClick={() => setViewing(v.version)}>{new Date(v.createdAt).toLocaleString()}</button>{v.changeNote ? `: ${v.changeNote}` : ''}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
