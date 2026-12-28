import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import type { Tier } from '../lib/membership';
import { formatMoney, type Trip } from '../lib/types';
import { Button, ErrorText } from '../components/ui';

interface OrgApp {
  application: { id: string; businessName: string; description: string; contactPhone: string; websiteUrl: string | null };
  applicantName: string;
  applicantEmail: string;
}

export function AdminPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const apps = useQuery({ queryKey: ['admin-orgs'], queryFn: () => api<{ applications: OrgApp[] }>('/admin/organizer-applications') });
  const trips = useQuery({ queryKey: ['admin-trips'], queryFn: () => api<{ trips: Trip[] }>('/admin/trips') });
  const upgrades = useQuery({ queryKey: ['admin-upgrades'], queryFn: () => api<{ requests: { id: string; tier: Tier; priceMinor: number; createdAt: string; name: string; email: string }[] }>('/admin/membership-requests') });
  const decideUpgrade = useMutation({
    mutationFn: (v: { id: string; decision: 'approve' | 'reject' }) => api(`/admin/membership-requests/${v.id}/decision`, { method: 'POST', body: { decision: v.decision } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['admin-upgrades'] }),
  });
  const [notes, setNotes] = useState<Record<string, string>>({});

  const refresh = () => { void qc.invalidateQueries({ queryKey: ['admin-orgs'] }); void qc.invalidateQueries({ queryKey: ['admin-trips'] }); };
  const decideOrg = useMutation({
    mutationFn: (v: { id: string; decision: 'approve' | 'reject' }) =>
      api(`/admin/organizer-applications/${v.id}/decision`, { method: 'POST', body: { decision: v.decision, note: notes[v.id] || undefined } }),
    onSuccess: refresh,
  });
  const decideTrip = useMutation({
    mutationFn: (v: { id: string; action: 'approve' | 'reject' }) =>
      api(`/admin/trips/${v.id}/${v.action}`, { method: 'POST', body: notes[v.id] ? { note: notes[v.id] } : {} }),
    onSuccess: refresh,
  });
  const noteInput = (id: string) => (
    <input value={notes[id] ?? ''} onChange={(e) => setNotes({ ...notes, [id]: e.target.value })} placeholder={t('admin.note')}
      className="mt-2 w-full rounded border border-stone-300 px-3 py-2 text-sm" />
  );

  return (
    <div className="space-y-10">
      <Link to="/admin/system" className="text-teal-700 underline">{t('system.title')}</Link>
      <ErrorText error={decideUpgrade.error ?? upgrades.error ?? decideOrg.error ?? decideTrip.error ?? apps.error ?? trips.error} />
      <section>
        <h1 className="mb-3 text-xl font-bold">{t('admin.upgradeQueue')}</h1>
        {upgrades.data?.requests.length === 0 && <p className="text-stone-600">{t('admin.empty')}</p>}
        <ul className="space-y-3">
          {upgrades.data?.requests.map((u) => (
            <li key={u.id} className="rounded-lg border border-stone-200 bg-white p-4">
              <p className="font-semibold">{u.name}: {t(`tier.${u.tier}`)}, {formatMoney(u.priceMinor, 'INR')}</p>
              <p className="text-sm text-stone-600">{u.email}, {new Date(u.createdAt).toLocaleDateString()}</p>
              <div className="mt-2 flex gap-2">
                <Button disabled={decideUpgrade.isPending} onClick={() => decideUpgrade.mutate({ id: u.id, decision: 'approve' })}>{t('admin.activate')}</Button>
                <Button variant="danger" disabled={decideUpgrade.isPending} onClick={() => decideUpgrade.mutate({ id: u.id, decision: 'reject' })}>{t('admin.reject')}</Button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h1 className="mb-3 text-xl font-bold">{t('admin.organizerQueue')}</h1>
        {apps.data?.applications.length === 0 && <p className="text-stone-600">{t('admin.empty')}</p>}
        <ul className="space-y-3">
          {apps.data?.applications.map(({ application: a, applicantName, applicantEmail }) => (
            <li key={a.id} className="rounded-lg border border-stone-200 bg-white p-4">
              <p className="font-semibold">{a.businessName}</p>
              <p className="text-sm text-stone-600">{applicantName} · {applicantEmail} · {a.contactPhone}{a.websiteUrl ? ` · ${a.websiteUrl}` : ''}</p>
              <p className="mt-2 whitespace-pre-line text-sm">{a.description}</p>
              {noteInput(a.id)}
              <div className="mt-2 flex gap-2">
                <Button onClick={() => decideOrg.mutate({ id: a.id, decision: 'approve' })}>{t('admin.approve')}</Button>
                <Button variant="danger" disabled={!(notes[a.id] ?? '').trim()} onClick={() => decideOrg.mutate({ id: a.id, decision: 'reject' })}>{t('admin.reject')}</Button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h1 className="mb-3 text-xl font-bold">{t('admin.tripQueue')}</h1>
        {trips.data?.trips.length === 0 && <p className="text-stone-600">{t('admin.empty')}</p>}
        <ul className="space-y-3">
          {trips.data?.trips.map((trip) => (
            <li key={trip.id} className="rounded-lg border border-stone-200 bg-white p-4">
              <Link to={`/trips/${trip.id}`} className="font-semibold text-teal-800 hover:underline">{trip.title}</Link>
              <p className="text-sm text-stone-600">{trip.destination.name} · {trip.startDate}</p>
              {noteInput(trip.id)}
              <div className="mt-2 flex gap-2">
                <Button onClick={() => decideTrip.mutate({ id: trip.id, action: 'approve' })}>{t('admin.approve')}</Button>
                <Button variant="danger" disabled={(notes[trip.id] ?? '').trim().length < 3} onClick={() => decideTrip.mutate({ id: trip.id, action: 'reject' })}>{t('admin.reject')}</Button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
