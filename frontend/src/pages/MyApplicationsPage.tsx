import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { Button, ErrorText, StatusBadge } from '../components/ui';

interface MyApplication {
  id: string; status: string; createdAt: string;
  tripId: string; tripTitle: string; destination: string; startDate: string; tripStatus: string;
  seatStatus: 'held' | 'confirmed' | null; holdExpiresAt: string | null;
}

const SEAT_OPEN = ['published', 'applications_closed', 'selection', 'confirmed'];

export function MyApplicationsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['my-applications'], queryFn: () => api<{ applications: MyApplication[] }>('/applications/me') });
  const withdraw = useMutation({
    mutationFn: (id: string) => api(`/applications/${id}/withdraw`, { method: 'POST', body: {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-applications'] }),
  });
  const seatAction = (path: 'confirm' | 'cancel-seat') => ({
    mutationFn: (id: string) => api(`/applications/${id}/${path}`, { method: 'POST', body: {} }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['my-applications'] }),
  });
  const confirm = useMutation(seatAction('confirm'));
  const cancelSeat = useMutation(seatAction('cancel-seat'));
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t('myApps.title')}</h1>
      <ErrorText error={q.error ?? withdraw.error ?? confirm.error ?? cancelSeat.error} />
      {q.data?.applications.length === 0 && <p className="text-stone-600">{t('myApps.empty')}</p>}
      <ul className="space-y-3">
        {q.data?.applications.map((a) => (
          <li key={a.id} className="rounded-lg border border-stone-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link to={`/trips/${a.tripId}`} className="font-semibold text-teal-800 hover:underline">{a.tripTitle}</Link>
              <StatusBadge status={a.status} />
            </div>
            <p className="text-sm text-stone-600">{a.destination} · {a.startDate}</p>
            <p className="text-xs text-stone-500">{t('myApps.submitted')} {new Date(a.createdAt).toLocaleDateString()}</p>
            {a.seatStatus === 'confirmed' && (
              <div className="mt-3 space-y-2">
                <p className="text-sm font-medium text-green-800">{a.tripStatus === 'cancelled' ? t('myApps.tripCancelled') : t('myApps.confirmedSeat')}</p>
                <div className="flex gap-2">
                  <Link to={`/trips/${a.tripId}/hub`}><Button>{t('hub.open')}</Button></Link>
                  {SEAT_OPEN.includes(a.tripStatus) && <Button variant="secondary" onClick={() => cancelSeat.mutate(a.id)}>{t('myApps.cancelSeat')}</Button>}
                </div>
              </div>
            )}
            {a.seatStatus === 'held' && SEAT_OPEN.includes(a.tripStatus) && a.holdExpiresAt && (
              new Date(a.holdExpiresAt) > new Date() ? (
                <div className="mt-3 space-y-2">
                  <p className="text-sm font-medium text-amber-800">{t('myApps.holdUntil')} {new Date(a.holdExpiresAt).toLocaleTimeString()}</p>
                  <div className="flex gap-2">
                    <Button onClick={() => confirm.mutate(a.id)} disabled={confirm.isPending}>{t('myApps.confirm')}</Button>
                    <Button variant="secondary" onClick={() => cancelSeat.mutate(a.id)}>{t('myApps.cancelSeat')}</Button>
                  </div>
                </div>
              ) : <p className="mt-3 text-sm text-red-700">{t('myApps.holdExpired')}</p>
            )}
            {['submitted', 'shortlisted', 'waitlisted'].includes(a.status) && (
              <div className="mt-3"><Button variant="secondary" onClick={() => withdraw.mutate(a.id)}>{t('myApps.withdraw')}</Button></div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
