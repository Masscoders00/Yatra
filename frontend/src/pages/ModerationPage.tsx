import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { Button, ErrorText, SelectField, StatusBadge, TextArea } from '../components/ui';
import { useMe } from '../features/auth/useAuth';

interface Case { id: string; category: string; severity: string; status: string; assignedTo: string | null; createdAt: string; tripTitle: string }
interface Detail {
  incident: Case & { description: string };
  reporter?: { name: string; email: string };
  events: { id: string; fromStatus: string | null; toStatus: string | null; note: string; internal: boolean; createdAt: string; actor: string }[];
}
interface Report { id: string; targetType: 'message' | 'review'; reason: string; text: string; author: string; createdAt: string }
const NEXT: Record<string, string[]> = {
  open: ['in_review', 'escalated', 'resolved', 'closed'], in_review: ['escalated', 'resolved', 'closed'],
  escalated: ['in_review', 'resolved', 'closed'], resolved: ['in_review', 'closed'], closed: [],
};

export function ModerationPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const cases = useQuery({ queryKey: ['mod-incidents'], queryFn: () => api<{ incidents: Case[] }>('/moderation/incidents') });
  const reports = useQuery({ queryKey: ['mod-reports'], queryFn: () => api<{ reports: Report[] }>('/moderation/reports') });
  const resolve = useMutation({
    mutationFn: (v: { id: string; decision: 'upheld' | 'dismissed' }) => api(`/moderation/reports/${v.id}/resolve`, { method: 'POST', body: { decision: v.decision } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['mod-reports'] }),
  });
  return (
    <div className="space-y-10">
      <ErrorText error={cases.error ?? reports.error ?? resolve.error} />
      <section>
        <h1 className="mb-3 text-xl font-bold">{t('moderation.incidents')}</h1>
        {cases.data?.incidents.length === 0 && <p className="text-stone-600">{t('moderation.noIncidents')}</p>}
        <ul className="space-y-3">
          {cases.data?.incidents.map((c) => (
            <li key={c.id} className="rounded-lg border border-stone-200 bg-white p-4">
              <button className="flex w-full flex-wrap items-center justify-between gap-2 text-left" aria-expanded={openId === c.id} onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                <span className="font-semibold">{t(`incident.${c.category}`)}, {t(`incident.${c.severity}`)}</span><StatusBadge status={c.status} />
              </button>
              <p className="text-sm text-stone-600">{c.tripTitle}, {new Date(c.createdAt).toLocaleString()}</p>
              {openId === c.id && <CaseDetail id={c.id} />}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h1 className="mb-3 text-xl font-bold">{t('moderation.reports')}</h1>
        {reports.data?.reports.length === 0 && <p className="text-stone-600">{t('moderation.noReports')}</p>}
        <ul className="space-y-3">
          {reports.data?.reports.map((r) => (
            <li key={r.id} className="space-y-2 rounded-lg border border-stone-200 bg-white p-4">
              <p className="text-sm text-stone-600">{t(`moderation.${r.targetType}`)}, {r.author}</p>
              <p className="whitespace-pre-line break-words">{r.text || '—'}</p>
              <p className="text-sm">{t('moderation.reason')}: {r.reason}</p>
              <div className="flex gap-2">
                <Button variant="danger" onClick={() => resolve.mutate({ id: r.id, decision: 'upheld' })}>{t('moderation.hide')}</Button>
                <Button variant="secondary" onClick={() => resolve.mutate({ id: r.id, decision: 'dismissed' })}>{t('moderation.dismiss')}</Button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function CaseDetail({ id }: { id: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const q = useQuery({ queryKey: ['mod-incident', id], queryFn: () => api<Detail>(`/moderation/incidents/${id}`) });
  const staff = useQuery({ queryKey: ['mod-staff'], queryFn: () => api<{ staff: { id: string; name: string }[] }>('/moderation/staff') });
  const [status, setStatus] = useState('');
  const [note, setNote] = useState('');
  const [share, setShare] = useState(false);
  const update = useMutation({
    mutationFn: (body: object) => api(`/moderation/incidents/${id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      setStatus(''); setNote(''); setShare(false);
      void qc.invalidateQueries({ queryKey: ['mod-incident', id] });
      void qc.invalidateQueries({ queryKey: ['mod-incidents'] });
    },
  });
  if (q.isPending) return <p>{t('common.loading')}</p>;
  if (!q.data) return <ErrorText error={q.error} />;
  const { incident, reporter, events } = q.data;
  return (
    <div className="mt-3 space-y-4 border-t border-stone-200 pt-3">
      <p className="whitespace-pre-line">{incident.description}</p>
      {reporter && <p className="text-sm text-stone-600">{t('moderation.reporter')}: {reporter.name}, {reporter.email}</p>}
      <ul className="space-y-1 text-sm">
        {events.map((e) => (
          <li key={e.id}>{new Date(e.createdAt).toLocaleString()}, {e.actor}{e.toStatus ? `: ${t(`status.${e.toStatus}`)}` : ''}{e.note ? `: ${e.note}` : ''}{e.note && !e.internal ? ` (${t('moderation.shared')})` : ''}</li>
        ))}
      </ul>
      {me?.roles.includes('admin') && (
        <SelectField label={t('moderation.assignee')} value={incident.assignedTo ?? ''} onChange={(e) => update.mutate({ assignedTo: e.target.value || null })}>
          <option value="">{t('moderation.unassigned')}</option>
          {staff.data?.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </SelectField>
      )}
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); update.mutate({ ...(status ? { status } : {}), note, shareWithReporter: share }); }}>
        {NEXT[incident.status]!.length > 0 && (
          <SelectField label={t('moderation.newStatus')} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{t('moderation.noChange')}</option>
            {NEXT[incident.status]!.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
          </SelectField>
        )}
        <TextArea label={t('moderation.noteLabel')} maxLength={3000} value={note} onChange={(e) => setNote(e.target.value)} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />{t('moderation.share')}</label>
        <ErrorText error={update.error} />
        <Button type="submit" disabled={update.isPending || (!status && !note.trim())}>{t('common.save')}</Button>
      </form>
    </div>
  );
}
