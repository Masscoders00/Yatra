import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { Button, ErrorText, StatusBadge } from '../components/ui';

interface MyApplication {
  id: string; status: string; createdAt: string;
  tripId: string; tripTitle: string; destination: string; startDate: string; tripStatus: string;
}

export function MyApplicationsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['my-applications'], queryFn: () => api<{ applications: MyApplication[] }>('/applications/me') });
  const withdraw = useMutation({
    mutationFn: (id: string) => api(`/applications/${id}/withdraw`, { method: 'POST', body: {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-applications'] }),
  });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t('myApps.title')}</h1>
      <ErrorText error={q.error ?? withdraw.error} />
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
            {['submitted', 'shortlisted', 'waitlisted'].includes(a.status) && (
              <div className="mt-3"><Button variant="secondary" onClick={() => withdraw.mutate(a.id)}>{t('myApps.withdraw')}</Button></div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
