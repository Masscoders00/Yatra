import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, assetUrl } from '../lib/api';
import type { Trip } from '../lib/types';
import { useMe } from '../features/auth/useAuth';
import { Button, ErrorText } from './ui';

/** Shrinks a chosen picture to a JPEG of at most 1200 px, so uploads stay small. */
async function shrink(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('photo'))), 'image/jpeg', 0.8));
}

/** The trip's photo, with upload for its organizer and removal for the organizer or an admin. */
export function TripPhoto({ trip }: { trip: Trip }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const change = useMutation({
    mutationFn: async (file: File | null) => (file
      ? api(`/trips/${trip.id}/photo`, { method: 'PUT', body: await shrink(file) })
      : api(`/trips/${trip.id}/photo`, { method: 'DELETE' })),
    onSuccess: () => Promise.all([['trip', trip.id], ['trips'], ['my-trips']].map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });
  const canRemove = !!trip.photoUrl && (trip.isOwner || me?.roles.includes('admin'));
  if (!trip.photoUrl && !trip.isOwner) return null;
  return (
    <div className="space-y-2">
      {trip.photoUrl && <img src={assetUrl(trip.photoUrl)} alt={trip.title} className="aspect-[2/1] w-full rounded-2xl object-cover" />}
      {(trip.isOwner || canRemove) && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {trip.isOwner && (
            <label className="font-semibold text-teal-900">
              {trip.photoUrl ? t('photo.change') : t('photo.add')}
              <input type="file" accept="image/*" disabled={change.isPending} className="ml-2 font-normal"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) change.mutate(f); e.target.value = ''; }} />
            </label>
          )}
          {canRemove && <Button type="button" variant="secondary" disabled={change.isPending} onClick={() => change.mutate(null)}>{t('photo.remove')}</Button>}
          {change.isPending && <span>{t('common.loading')}</span>}
        </div>
      )}
      <ErrorText error={change.error} />
    </div>
  );
}
