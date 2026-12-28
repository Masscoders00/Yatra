import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { Button, ErrorText } from '../components/ui';
import { Field } from '../components/Field';

interface System { worker: { ok: boolean; lastRun: string | null }; email: { waiting: number; failed: number; oldestDue: string | null }; overdueHolds: number; jobErrors: { job: string; error: string; at: string }[] }
interface Mail { id: string; category: string; to: string; subject: string; lastError: string | null }

export function SystemPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const sys = useQuery({ queryKey: ['system'], queryFn: () => api<System>('/admin/system'), refetchInterval: 30_000 });
  const dead = useQuery({ queryKey: ['dead-mail'], queryFn: () => api<{ emails: Mail[] }>('/admin/email-outbox?status=dead') });
  const mods = useQuery({ queryKey: ['moderators'], queryFn: () => api<{ moderators: { id: string; name: string; email: string }[] }>('/admin/moderators') });
  const [email, setEmail] = useState('');
  const resend = useMutation({ mutationFn: (id: string) => api(`/admin/email-outbox/${id}/resend`, { method: 'POST', body: {} }), onSettled: () => { void qc.invalidateQueries({ queryKey: ['dead-mail'] }); void sys.refetch(); } });
  const add = useMutation({ mutationFn: () => api('/admin/moderators', { method: 'POST', body: { email } }), onSuccess: () => { setEmail(''); void mods.refetch(); } });
  const remove = useMutation({ mutationFn: (id: string) => api(`/admin/moderators/${id}`, { method: 'DELETE' }), onSettled: () => void mods.refetch() });
  const d = sys.data;
  return (
    <div className="mx-auto max-w-2xl space-y-10">
      <section className="space-y-2">
        <h1 className="text-2xl font-bold">{t('system.title')}</h1>
        <ErrorText error={sys.error} />
        {d && (
          <ul className="space-y-1">
            <li className={d.worker.ok ? '' : 'font-semibold text-red-700'}>{d.worker.ok ? t('system.workerOk') : t('system.workerStopped')}{d.worker.lastRun ? ` (${new Date(d.worker.lastRun).toLocaleString()})` : ''}</li>
            <li>{t('system.waiting', { n: d.email.waiting })}</li>
            <li className={d.email.failed ? 'font-semibold text-red-700' : ''}>{t('system.failed', { n: d.email.failed })}</li>
            {d.overdueHolds > 0 && <li className="font-semibold text-red-700">{t('system.overdue', { n: d.overdueHolds })}</li>}
            {d.jobErrors.map((e) => <li key={e.at + e.job} className="text-sm text-red-700">{new Date(e.at).toLocaleString()} {e.job}: {e.error}</li>)}
          </ul>
        )}
      </section>
      {!!dead.data?.emails.length && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">{t('system.failedEmails')}</h2>
          <ErrorText error={resend.error} />
          <ul className="space-y-3">{dead.data.emails.map((m) => (
            <li key={m.id} className="rounded-lg border border-stone-200 bg-white p-4"><p>{m.subject}</p><p className="text-sm text-stone-600">{m.to}</p><p className="text-sm text-red-700">{m.lastError}</p>
              <Button className="mt-2" variant="secondary" onClick={() => resend.mutate(m.id)}>{t('system.resend')}</Button></li>
          ))}</ul>
        </section>
      )}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('system.moderators')}</h2>
        <p className="text-sm text-stone-600">{t('system.moderatorsNote')}</p>
        <ul className="space-y-1">{mods.data?.moderators.map((m) => <li key={m.id}>{m.name}, {m.email} <button className="text-red-700 underline" onClick={() => remove.mutate(m.id)}>{t('hub.remove')}</button></li>)}</ul>
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <Field label={t('system.moderatorEmail')} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <ErrorText error={mods.error ?? add.error ?? remove.error} />
          <Button type="submit" disabled={add.isPending}>{t('system.addModerator')}</Button>
        </form>
      </section>
    </div>
  );
}
