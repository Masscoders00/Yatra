import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import type { Trip } from '../lib/types';
import { Button, ErrorText, StatusBadge } from '../components/ui';

export function OrganizerTripsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['my-trips'], queryFn: () => api<{ trips: Trip[] }>('/trips/mine') });
  const act = useMutation({
    mutationFn: ({ id, action, note }: { id: string; action: string; note?: string }) =>
      api(`/trips/${id}/${action}`, { method: 'POST', body: note ? { note } : {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-trips'] }),
  });
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t('organizer.myTrips')}</h1>
        <Link to="/organizer/trips/new"><Button>{t('organizer.newTrip')}</Button></Link>
      </div>
      <ErrorText error={q.error ?? act.error} />
      {q.data?.trips.length === 0 && <p className="text-stone-600">{t('organizer.noTrips')}</p>}
      <ul className="space-y-3">
        {q.data?.trips.map((trip) => {
          const s = trip.status;
          return (
            <li key={trip.id} className="rounded-lg border border-stone-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link to={`/trips/${trip.id}`} className="font-semibold text-teal-800 hover:underline">{trip.title}</Link>
                <StatusBadge status={s} />
              </div>
              <p className="text-sm text-stone-600">{trip.destination.name} · {trip.startDate}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {['published', 'applications_closed', 'selection'].includes(s) && <Link to={`/organizer/trips/${trip.id}/applicants`}><Button variant="secondary">{t('applicants.manage')}</Button></Link>}
                {['published', 'applications_closed', 'selection', 'confirmed', 'in_progress', 'completed'].includes(s) && <Link to={`/trips/${trip.id}/hub`}><Button variant="secondary">{t('hub.open')}</Button></Link>}
                {['applications_closed', 'selection'].includes(s) && <Button onClick={() => act.mutate({ id: trip.id, action: 'confirm-trip' })}>{t('organizer.confirmTrip')}</Button>}
                {s === 'draft' && <Link to={`/organizer/trips/${trip.id}/edit`}><Button variant="secondary">{t('common.edit')}</Button></Link>}
                {s === 'draft' && <Button onClick={() => act.mutate({ id: trip.id, action: 'submit' })}>{t('organizer.submitForApproval')}</Button>}
                {s === 'pending_approval' && <Button variant="secondary" onClick={() => act.mutate({ id: trip.id, action: 'withdraw' })}>{t('organizer.withdraw')}</Button>}
                {s === 'published' && <Button variant="secondary" onClick={() => act.mutate({ id: trip.id, action: 'close-applications' })}>{t('organizer.closeApplications')}</Button>}
                {['draft', 'published', 'applications_closed', 'selection', 'confirmed', 'in_progress'].includes(s) && (
                  <Button variant="danger" onClick={() => { setCancelling(trip.id); setReason(''); }}>{t('organizer.cancelTrip')}</Button>
                )}
              </div>
              {cancelling === trip.id && (
                <div className="mt-3 flex gap-2">
                  <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('organizer.cancelReason')} className="flex-1 rounded border border-stone-300 px-3 py-2 text-sm" />
                  <Button variant="danger" disabled={reason.trim().length < 3}
                    onClick={() => act.mutate({ id: trip.id, action: 'cancel', note: reason.trim() }, { onSuccess: () => setCancelling(null) })}>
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
