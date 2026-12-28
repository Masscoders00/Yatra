import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { Button, ErrorText, SelectField, TextArea } from '../../components/ui';
import type { Hub } from '../../pages/TripHubPage';
import { ReportButton } from './ReportButton';

interface Review { id: string; revieweeId: string; rating: number; comment: string; createdAt: string; reviewer?: string }

export function ReviewsTab({ hub }: { hub: Hub }) {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ['reviews', hub.trip.id], queryFn: () => api<{ given: Review[]; received: Review[] }>(`/trips/${hub.trip.id}/reviews`) });
  if (q.isPending) return <p>{t('common.loading')}</p>;
  if (!q.data) return <ErrorText error={q.error} />;
  const given = new Map(q.data.given.map((r) => [r.revieweeId, r]));
  return (
    <div className="space-y-6">
      {!hub.reviewsOpen && <p className="text-stone-600">{t('hub.reviewsClosed')}</p>}
      <ul className="space-y-3">
        {hub.members.filter((m) => m.userId !== hub.me).map((m) => {
          const r = given.get(m.userId);
          if (!r && !hub.reviewsOpen) return null;
          return (
            <li key={m.userId} className="rounded-lg border border-stone-200 bg-white p-4">
              <h2 className="font-semibold">{m.name}{m.role === 'organizer' ? ` (${t('hub.organizer')})` : ''}</h2>
              {r ? <p className="mt-1 text-sm">{t('hub.stars', { count: r.rating })}{r.comment ? `: ${r.comment}` : ''}</p> : <ReviewForm tripId={hub.trip.id} revieweeId={m.userId} isPublic={m.role === 'organizer'} />}
            </li>
          );
        })}
      </ul>
      {q.data.received.length > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-semibold">{t('hub.aboutYou')}</h2>
          <ul className="space-y-2">{q.data.received.map((r) => <li key={r.id}>{r.reviewer}, {t('hub.stars', { count: r.rating })}{r.comment ? `: ${r.comment}` : ''} <ReportButton targetType="review" targetId={r.id} /></li>)}</ul>
        </section>
      )}
    </div>
  );
}

function ReviewForm({ tripId, revieweeId, isPublic }: { tripId: string; revieweeId: string; isPublic: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [rating, setRating] = useState('');
  const [comment, setComment] = useState('');
  const save = useMutation({
    mutationFn: () => api(`/trips/${tripId}/reviews`, { method: 'POST', body: { revieweeId, rating: Number(rating), comment } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['reviews', tripId] }),
  });
  return (
    <form className="mt-2 space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <SelectField label={t('hub.rating')} required value={rating} onChange={(e) => setRating(e.target.value)}>
        <option value="">{t('hub.chooseRating')}</option>
        {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{t('hub.stars', { count: n })}</option>)}
      </SelectField>
      <TextArea label={t('hub.comment')} maxLength={1500} value={comment} onChange={(e) => setComment(e.target.value)} />
      <p className="text-xs text-stone-600">{isPublic ? t('hub.publicReview') : t('hub.privateReview')}</p>
      <ErrorText error={save.error} />
      <Button type="submit" disabled={!rating || save.isPending}>{t('hub.submitReview')}</Button>
    </form>
  );
}
