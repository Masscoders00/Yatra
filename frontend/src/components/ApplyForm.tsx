import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import type { Trip } from '../lib/types';
import { covers } from '../lib/membership';
import { Button, ErrorText, SelectField, StatusBadge, TextArea } from './ui';
import { useMe } from '../features/auth/useAuth';
import { useMyApplications } from '../features/auth/useMyApplications';

export function ApplyForm({ trip }: { trip: Trip }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const [answers, setAnswers] = useState<Record<string, string | boolean>>({});
  const [expectations, setExpectations] = useState('');
  const [accept, setAccept] = useState(false);
  const mine = useMyApplications();
  const existing = mine.data?.applications.find((a) => a.tripId === trip.id && a.status !== 'withdrawn');
  const apply = useMutation({
    mutationFn: () =>
      api(`/trips/${trip.id}/applications`, { method: 'POST', body: { answers, expectations, acceptTerms: accept } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-applications'] }),
  });

  if (existing && !apply.isSuccess) {
    return <p className="rounded bg-stone-100 p-3">{t('apply.already')} <StatusBadge status={existing.status} /> <Link to="/applications" className="text-teal-700 underline">{t('apply.viewMine')}</Link></p>;
  }
  if (!trip.applicationsOpen) return <p className="rounded bg-stone-100 p-3 text-stone-700">{t('apply.closed')}</p>;
  if (!me) return <p className="rounded bg-stone-100 p-3"><Link to="/login" state={{ from: `/trips/${trip.id}` }} className="font-medium text-teal-700 underline">{t('apply.signIn')}</Link></p>;
  if (apply.isSuccess) {
    return <p role="status" className="rounded bg-teal-50 p-3 text-teal-900">{t('apply.done')} <Link to="/applications" className="underline">{t('apply.viewMine')}</Link></p>;
  }
  if (mine.isPending) return <p>{t('common.loading')}</p>;
  if (!covers(me.membership.tier, trip.minTier)) {
    return <p className="rounded bg-gold-300 p-3 text-teal-900">{t('apply.locked', { plan: t(`tier.${trip.minTier}`) })} <Link to="/memberships" className="font-semibold underline">{t('apply.seePlans')}</Link></p>;
  }
  if (!me.emailVerified) return <p className="rounded bg-amber-50 p-3 text-amber-900">{t('organizer.verifyFirst')}</p>;

  const submit = (e: FormEvent) => { e.preventDefault(); apply.mutate(); };
  return (
    <form onSubmit={submit} className="space-y-4 rounded-lg border border-stone-200 bg-white p-4">
      <h2 className="text-lg font-semibold">{t('apply.title')}</h2>
      <p className="text-sm text-stone-600">{t('apply.selectionNote')}</p>
      {trip.questions?.map((q) => {
        const label = q.required ? `${q.label} *` : q.label;
        if (q.type === 'text') return <TextArea key={q.id} label={label} required={q.required} maxLength={1000} value={String(answers[q.id] ?? '')} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} />;
        if (q.type === 'choice') {
          return (
            <SelectField key={q.id} label={label} required={q.required} value={String(answers[q.id] ?? '')} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}>
              <option value="">—</option>
              {q.options?.map((o) => <option key={o} value={o}>{o}</option>)}
            </SelectField>
          );
        }
        return (
          <SelectField key={q.id} label={label} required={q.required} value={answers[q.id] === undefined ? '' : String(answers[q.id])}
            onChange={(e) => {
              const { [q.id]: _, ...rest } = answers;
              setAnswers(e.target.value ? { ...rest, [q.id]: e.target.value === 'true' } : rest);
            }}>
            <option value="">—</option>
            <option value="true">{t('common.yes')}</option>
            <option value="false">{t('common.no')}</option>
          </SelectField>
        );
      })}
      <TextArea label={t('apply.expectations')} maxLength={1000} value={expectations} onChange={(e) => setExpectations(e.target.value)} />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
        <span>{t('apply.terms')}</span>
      </label>
      <ErrorText error={apply.error} />
      <Button type="submit" disabled={!accept || apply.isPending}>{t('apply.submit')}</Button>
    </form>
  );
}

