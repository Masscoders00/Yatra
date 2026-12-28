import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { Button, ErrorText, SelectField, StatusBadge, TextArea } from '../../components/ui';
import { Field } from '../../components/Field';
import type { Hub } from '../../pages/TripHubPage';

export const CATEGORIES = ['safety', 'harassment', 'medical', 'fraud', 'property', 'other'];
export const SEVERITIES = ['low', 'medium', 'high', 'critical'];
interface Emergency { contactName: string; contactPhone: string; localNumbers: string; instructions: string }
interface MyIncident { id: string; category: string; severity: string; status: string; description: string; createdAt: string; updates: { id: string; toStatus: string | null; note: string; createdAt: string }[] }

export function SafetyTab({ hub }: { hub: Hub }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const base = `/trips/${hub.trip.id}`;
  const info = useQuery({ queryKey: ['emergency', hub.trip.id], queryFn: () => api<{ emergency: Emergency | null }>(`${base}/emergency`) });
  const mine = useQuery({ queryKey: ['my-incidents', hub.trip.id], queryFn: () => api<{ incidents: MyIncident[] }>(`${base}/incidents/mine`) });
  const [edit, setEdit] = useState<Emergency | null>(null);
  const [form, setForm] = useState({ category: 'safety', severity: 'medium', description: '' });
  const save = useMutation({
    mutationFn: (e: Emergency) => api(`${base}/emergency`, { method: 'PUT', body: { contactName: e.contactName, contactPhone: e.contactPhone, localNumbers: e.localNumbers, instructions: e.instructions } }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['emergency', hub.trip.id] }); setEdit(null); },
  });
  const report = useMutation({
    mutationFn: () => api(`${base}/incidents`, { method: 'POST', body: form }),
    onSuccess: () => { setForm({ ...form, description: '' }); void qc.invalidateQueries({ queryKey: ['my-incidents', hub.trip.id] }); },
  });
  const e = info.data?.emergency;

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('hub.emergencyTitle')}</h2>
        <p className="rounded bg-red-50 p-3 text-red-900">{t('hub.call112')} <a className="font-semibold underline" href="tel:112">112</a></p>
        <ErrorText error={info.error} />
        {edit ? (
          <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); save.mutate(edit); }}>
            <Field label={t('hub.contactName')} required minLength={2} maxLength={120} value={edit.contactName} onChange={(x) => setEdit({ ...edit, contactName: x.target.value })} />
            <Field label={t('hub.contactPhone')} required type="tel" value={edit.contactPhone} onChange={(x) => setEdit({ ...edit, contactPhone: x.target.value })} />
            <TextArea label={t('hub.localNumbers')} maxLength={1000} value={edit.localNumbers} onChange={(x) => setEdit({ ...edit, localNumbers: x.target.value })} />
            <TextArea label={t('hub.instructions')} maxLength={3000} value={edit.instructions} onChange={(x) => setEdit({ ...edit, instructions: x.target.value })} />
            <ErrorText error={save.error} />
            <div className="flex gap-2"><Button type="submit" disabled={save.isPending}>{t('common.save')}</Button><Button type="button" variant="secondary" onClick={() => setEdit(null)}>{t('hub.cancel')}</Button></div>
          </form>
        ) : (
          <>
            {info.isSuccess && !e && <p className="text-stone-600">{t('hub.noEmergency')}</p>}
            {e && (
              <dl className="space-y-2">
                <div><dt className="text-sm text-stone-600">{t('hub.contactName')}</dt><dd>{e.contactName}, <a className="text-teal-700 underline" href={`tel:${e.contactPhone.replace(/[^+\d]/g, '')}`}>{e.contactPhone}</a></dd></div>
                {e.localNumbers && <div><dt className="text-sm text-stone-600">{t('hub.localNumbers')}</dt><dd className="whitespace-pre-line">{e.localNumbers}</dd></div>}
                {e.instructions && <div><dt className="text-sm text-stone-600">{t('hub.instructions')}</dt><dd className="whitespace-pre-line">{e.instructions}</dd></div>}
              </dl>
            )}
            {hub.role === 'organizer' && info.isSuccess && <Button variant="secondary" onClick={() => setEdit(e ?? { contactName: '', contactPhone: '', localNumbers: '', instructions: '' })}>{t('hub.editEmergency')}</Button>}
          </>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('hub.reportIncident')}</h2>
        <p className="text-sm text-stone-600">{t('hub.incidentNote')}</p>
        <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); report.mutate(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label={t('hub.category')} value={form.category} onChange={(x) => setForm({ ...form, category: x.target.value })}>{CATEGORIES.map((c) => <option key={c} value={c}>{t(`incident.${c}`)}</option>)}</SelectField>
            <SelectField label={t('hub.severity')} value={form.severity} onChange={(x) => setForm({ ...form, severity: x.target.value })}>{SEVERITIES.map((c) => <option key={c} value={c}>{t(`incident.${c}`)}</option>)}</SelectField>
          </div>
          <TextArea label={t('hub.whatHappened')} required minLength={20} maxLength={5000} value={form.description} onChange={(x) => setForm({ ...form, description: x.target.value })} />
          <ErrorText error={report.error} />
          {report.isSuccess && <p role="status" className="text-sm text-green-800">{t('hub.incidentSent')}</p>}
          <Button type="submit" disabled={report.isPending}>{t('hub.sendReport')}</Button>
        </form>
      </section>
      {!!mine.data?.incidents.length && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">{t('hub.myReports')}</h2>
          <ul className="space-y-3">
            {mine.data.incidents.map((i) => (
              <li key={i.id} className="rounded-lg border border-stone-200 bg-white p-4">
                <div className="flex items-center justify-between gap-2"><span className="font-medium">{t(`incident.${i.category}`)}, {new Date(i.createdAt).toLocaleDateString()}</span><StatusBadge status={i.status} /></div>
                <p className="mt-1 whitespace-pre-line text-sm">{i.description}</p>
                <ul className="mt-2 space-y-1 text-sm text-stone-700">{i.updates.filter((u) => u.note).map((u) => <li key={u.id}>{new Date(u.createdAt).toLocaleString()}: {u.note}</li>)}</ul>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
