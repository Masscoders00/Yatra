import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import type { Tier } from '../lib/membership';
import { Button, ErrorText, StatusBadge } from '../components/ui';

interface Applicant {
  id: string; status: string; tier: Tier; createdAt: string; expectations: string;
  answers: { questionId: string; label: string; answer: string | boolean | null }[];
  compatibility: { factors: { factor: string; result: 'match' | 'partial' | 'mismatch' | 'unknown'; reason: string }[] };
  profile: { fullName?: string; preferences?: { experience?: string; pace?: string; interests?: string[] } };
}

const RESULT_STYLE = {
  match: 'bg-green-100 text-green-800', partial: 'bg-amber-100 text-amber-800',
  mismatch: 'bg-red-100 text-red-800', unknown: 'bg-stone-100 text-stone-600',
} as const;

export function TripApplicantsPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['applicants', id], queryFn: () => api<{ applications: Applicant[]; seats: { max: number; confirmed: number; held: number } }>(`/trips/${id}/applications`) });
  const decide = useMutation({
    mutationFn: (v: { appId: string; decision: string; reason?: string }) =>
      api(`/applications/${v.appId}/decision`, { method: 'POST', body: { decision: v.decision, reason: v.reason } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['applicants', id] }),
  });
  const select = useMutation({
    mutationFn: (appId: string) => api(`/applications/${appId}/select`, { method: 'POST', body: {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['applicants', id] }),
  });
  const [declining, setDeclining] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  return (
    <div className="space-y-4">
      <Link to="/organizer/trips" className="text-sm text-teal-700 underline">{t('applicants.back')}</Link>
      <h1 className="text-2xl font-bold">{t('applicants.title')}</h1>
      <ErrorText error={q.error ?? decide.error ?? select.error} />
      {q.data && <p className="text-sm text-stone-600">{t('applicants.seats')}: {t('applicants.seatsLine', q.data.seats)}</p>}
      {q.data?.applications.length === 0 && <p className="text-stone-600">{t('applicants.empty')}</p>}
      <ul className="space-y-3">
        {q.data?.applications.map((a) => {
          const prefs = a.profile.preferences;
          const open = ['submitted', 'shortlisted', 'waitlisted'].includes(a.status);
          return (
            <li key={a.id} className="space-y-2 rounded-lg border border-stone-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{a.profile.fullName ?? '—'}{a.tier !== 'free' && <span className="ml-2 rounded-full bg-teal-100 px-2 py-0.5 text-xs text-teal-900">{t('plans.member', { plan: t(`tier.${a.tier}`) })}</span>}</span>
                <StatusBadge status={a.status} />
              </div>
              {prefs && (
                <p className="text-sm text-stone-600">
                  {prefs.experience && <>{t('applicants.experience')}: {prefs.experience} · </>}
                  {prefs.pace && <>{t('applicants.pace')}: {prefs.pace} · </>}
                  {prefs.interests?.length ? <>{t('applicants.interests')}: {prefs.interests.join(', ')}</> : null}
                </p>
              )}
              <dl className="space-y-1 text-sm">
                {a.answers.map((x) => (
                  <div key={x.questionId}>
                    <dt className="font-medium">{x.label}</dt>
                    <dd className="text-stone-700">{x.answer === null ? '—' : typeof x.answer === 'boolean' ? (x.answer ? '✓' : '✗') : x.answer}</dd>
                  </div>
                ))}
                {a.expectations && (
                  <div><dt className="font-medium">{t('applicants.expectations')}</dt><dd className="text-stone-700">{a.expectations}</dd></div>
                )}
              </dl>
              <details className="text-sm">
                <summary className="cursor-pointer font-medium">{t('applicants.compat')}</summary>
                <ul className="mt-1 space-y-0.5">
                  {a.compatibility.factors.map((f) => (
                    <li key={f.factor}>
                      <span className={`mr-2 rounded px-1.5 py-0.5 text-xs font-medium ${RESULT_STYLE[f.result]}`}>{f.result}</span>
                      <span className="capitalize">{f.factor}</span>: <span className="text-stone-600">{f.reason}</span>
                    </li>
                  ))}
                </ul>
              </details>
              {a.status === 'selected' && <p className="text-sm text-teal-800">{t('applicants.held')}</p>}
              {open && (
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => select.mutate(a.id)} disabled={select.isPending}>{t('applicants.select')}</Button>
                  {a.status !== 'shortlisted' && <Button variant="secondary" onClick={() => decide.mutate({ appId: a.id, decision: 'shortlist' })}>{t('applicants.shortlist')}</Button>}
                  {a.status !== 'waitlisted' && <Button variant="secondary" onClick={() => decide.mutate({ appId: a.id, decision: 'waitlist' })}>{t('applicants.waitlist')}</Button>}
                  <Button variant="danger" onClick={() => { setDeclining(a.id); setReason(''); }}>{t('applicants.decline')}</Button>
                </div>
              )}
              {declining === a.id && (
                <div className="flex gap-2">
                  <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('applicants.declineReason')} className="flex-1 rounded border border-stone-300 px-3 py-2 text-sm" />
                  <Button variant="danger" disabled={reason.trim().length < 3}
                    onClick={() => decide.mutate({ appId: a.id, decision: 'decline', reason: reason.trim() }, { onSuccess: () => setDeclining(null) })}>
                    {t('common.confirm')}
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
