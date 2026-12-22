import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { Button, ErrorText, StatusBadge, TextArea } from '../components/ui';
import { Field } from '../components/Field';
import { useMe } from '../features/auth/useAuth';

interface App { id: string; businessName: string; status: string; reviewNote: string | null; createdAt: string }

export function OrganizerApplyPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const list = useQuery({ queryKey: ['org-apps'], queryFn: () => api<{ applications: App[] }>('/organizers/applications/me') });
  const [f, setF] = useState({ businessName: '', description: '', contactPhone: '', websiteUrl: '' });
  const apply = useMutation({
    mutationFn: () => api('/organizers/applications', { method: 'POST', body: { ...f, websiteUrl: f.websiteUrl || undefined } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['org-apps'] }),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = (e: FormEvent) => { e.preventDefault(); apply.mutate(); };
  const hasPending = list.data?.applications.some((a) => a.status === 'pending');

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="text-2xl font-bold">{t('organizer.applyTitle')}</h1>
      {me?.roles.includes('organizer') && <p className="rounded bg-teal-50 p-3 text-teal-900">{t('organizer.alreadyApproved')}</p>}
      {!me?.emailVerified && <p className="rounded bg-amber-50 p-3 text-amber-900">{t('organizer.verifyFirst')}</p>}
      {list.data && list.data.applications.length > 0 && (
        <ul className="space-y-2">
          {list.data.applications.map((a) => (
            <li key={a.id} className="rounded border border-stone-200 bg-white p-3 text-sm">
              <div className="flex items-center justify-between"><span className="font-medium">{a.businessName}</span><StatusBadge status={a.status} /></div>
              {a.reviewNote && <p className="mt-1 text-stone-600">{a.reviewNote}</p>}
            </li>
          ))}
        </ul>
      )}
      {!hasPending && !me?.roles.includes('organizer') && (
        <form onSubmit={submit} className="space-y-4">
          <Field label={t('organizer.businessName')} required value={f.businessName} onChange={set('businessName')} />
          <TextArea label={t('organizer.description')} required minLength={20} value={f.description} onChange={set('description')} />
          <Field label={t('organizer.phone')} required value={f.contactPhone} onChange={set('contactPhone')} />
          <Field label={t('organizer.website')} type="url" value={f.websiteUrl} onChange={set('websiteUrl')} />
          <ErrorText error={apply.error} />
          <Button type="submit" disabled={apply.isPending || !me?.emailVerified}>{t('organizer.submit')}</Button>
        </form>
      )}
    </div>
  );
}
