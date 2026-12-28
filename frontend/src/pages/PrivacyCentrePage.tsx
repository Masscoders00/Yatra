import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, setCsrfToken } from '../lib/api';
import { Button, ErrorText } from '../components/ui';
import { TwoStepSection } from '../features/auth/TwoStepSection';
import { Field } from '../components/Field';

interface Privacy {
  policyVersion: string; accepted: boolean; reminderEmails: boolean;
  history: { kind: string; version: string; granted: boolean; createdAt: string }[];
  exports: { id: string; status: 'pending' | 'ready' | 'expired'; createdAt: string; expiresAt: string | null }[];
  deletionBlockers: { code: string; trip?: string }[];
}

export function PrivacyCentrePage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['privacy'], queryFn: () => api<Privacy>('/privacy'),
    refetchInterval: (x) => (x.state.data?.exports.some((e) => e.status === 'pending') ? 15_000 : false),
  });
  // Returned so buttons stay busy until the new state is on screen.
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['privacy'] }), qc.invalidateQueries({ queryKey: ['me'] })]);
  const accept = useMutation({ mutationFn: (version: string) => api('/privacy/accept', { method: 'POST', body: { version } }), onSettled: refresh });
  const reminders = useMutation({ mutationFn: (granted: boolean) => api('/privacy/reminder-emails', { method: 'PUT', body: { granted } }), onSettled: refresh });
  const request = useMutation({ mutationFn: () => api('/privacy/exports', { method: 'POST', body: {} }), onSuccess: refresh });
  const download = useMutation({
    mutationFn: async (id: string) => {
      const data = await api(`/privacy/exports/${id}`);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = 'yatra-my-data.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState('');
  const [deleted, setDeleted] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: () => api<{ scheduledFor: string }>('/privacy/deletion', { method: 'POST', body: { password } }),
    onSuccess: (r) => { setDeleted(r.scheduledFor); setCsrfToken(null); },
  });

  if (deleted) {
    return (
      <div className="mx-auto max-w-xl space-y-4" role="status">
        <h1 className="text-2xl font-bold">{t('privacy.scheduledTitle')}</h1>
        <p>{t('privacy.scheduledText', { date: new Date(deleted).toLocaleDateString() })}</p>
        <Button onClick={() => { qc.clear(); window.location.assign('/'); }}>{t('common.confirm')}</Button>
      </div>
    );
  }
  if (q.isPending) return <p>{t('common.loading')}</p>;
  if (!q.data) return <ErrorText error={q.error} />;
  const p = q.data;
  return (
    <div className="mx-auto max-w-xl space-y-10">
      <h1 className="text-2xl font-bold">{t('privacy.title')}</h1>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t('privacy.policies')}</h2>
        <p><Link className="text-teal-700 underline" to="/terms">{t('legal.termsTitle')}</Link>, <Link className="text-teal-700 underline" to="/privacy">{t('legal.privacyTitle')}</Link></p>
        {p.accepted ? <p>{t('privacy.accepted', { version: p.policyVersion })}</p> : <Button disabled={accept.isPending} onClick={() => accept.mutate(p.policyVersion)}>{t('privacy.accept')}</Button>}
        <ErrorText error={accept.error} />
        <details>
          <summary className="cursor-pointer text-sm">{t('privacy.history')}</summary>
          <ul className="mt-2 space-y-1 text-sm">{p.history.map((h, i) => <li key={i}>{new Date(h.createdAt).toLocaleString()}: {t(`privacy.kind_${h.kind}`)}, {h.granted ? t('privacy.yes') : t('privacy.no')} ({h.version})</li>)}</ul>
        </details>
      </section>
      <TwoStepSection />
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t('privacy.emails')}</h2>
        <label className="flex items-center gap-2"><input type="checkbox" checked={reminders.isPending ? reminders.variables : p.reminderEmails} disabled={reminders.isPending} onChange={(e) => reminders.mutate(e.target.checked)} />{t('privacy.reminders')}</label>
        <p className="text-sm text-stone-600">{t('privacy.emailsNote')}</p>
        <ErrorText error={reminders.error} />
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t('privacy.export')}</h2>
        <p>{t('privacy.exportText')}</p>
        <ul className="space-y-1">
          {p.exports.map((e) => (
            <li key={e.id}>{new Date(e.createdAt).toLocaleDateString()}: {e.status === 'ready'
              ? <button className="text-teal-700 underline" onClick={() => download.mutate(e.id)}>{t('privacy.download')}</button> : t(`privacy.export_${e.status}`)}</li>
          ))}
        </ul>
        <ErrorText error={request.error ?? download.error} />
        <Button variant="secondary" disabled={request.isPending || p.exports.some((e) => e.status === 'pending')} onClick={() => request.mutate()}>{t('privacy.requestExport')}</Button>
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('privacy.delete')}</h2>
        <p>{t('privacy.deleteText')}</p>
        {p.deletionBlockers.length > 0 ? (
          <div className="rounded bg-amber-50 p-3 text-amber-900">
            <p>{t('privacy.blocked')}</p>
            <ul className="list-disc pl-5">{p.deletionBlockers.map((b, i) => <li key={i}>{t(`privacy.block_${b.code}`, { trip: b.trip })}</li>)}</ul>
          </div>
        ) : confirming ? (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); remove.mutate(); }}>
            <Field label={t('privacy.passwordToDelete')} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <ErrorText error={remove.error} />
            <div className="flex gap-2"><Button variant="danger" type="submit" disabled={remove.isPending}>{t('privacy.deleteConfirm')}</Button><Button type="button" variant="secondary" onClick={() => { setConfirming(false); setPassword(''); }}>{t('hub.cancel')}</Button></div>
          </form>
        ) : <Button variant="danger" onClick={() => setConfirming(true)}>{t('privacy.delete')}</Button>}
      </section>
    </div>
  );
}
