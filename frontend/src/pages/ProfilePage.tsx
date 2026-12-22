import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { ACCOMMODATIONS, EXPERIENCES, PACES, type Preferences } from '../lib/types';
import { Button, ErrorText, SelectField } from '../components/ui';
import { Field } from '../components/Field';

const csv = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

export function ProfilePage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['profile'], queryFn: () => api<{ preferences: Preferences | null }>('/profiles/me') });
  const [f, setF] = useState({
    homeCity: '', homeState: '', budgetMin: '', budgetMax: '', pace: '', accommodation: '', experience: '', interests: '', languages: '',
  });

  useEffect(() => {
    const p = q.data?.preferences;
    if (!p) return;
    setF({
      homeCity: p.homeCity ?? '', homeState: p.homeState ?? '',
      budgetMin: p.budgetMinInr?.toString() ?? '', budgetMax: p.budgetMaxInr?.toString() ?? '',
      pace: p.pace ?? '', accommodation: p.accommodation ?? '', experience: p.experience ?? '',
      interests: p.interests.join(', '), languages: p.languages.join(', '),
    });
  }, [q.data]);

  const save = useMutation({
    mutationFn: () =>
      api('/profiles/me/preferences', {
        method: 'PUT',
        body: {
          homeCity: f.homeCity || null, homeState: f.homeState || null,
          budgetMinInr: f.budgetMin ? Number(f.budgetMin) : null, budgetMaxInr: f.budgetMax ? Number(f.budgetMax) : null,
          pace: f.pace || null, accommodation: f.accommodation || null, experience: f.experience || null,
          interests: csv(f.interests), languages: csv(f.languages),
        },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile'] }),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };

  return (
    <form onSubmit={submit} className="mx-auto max-w-xl space-y-4">
      <h1 className="text-2xl font-bold">{t('profile.title')}</h1>
      <p className="text-sm text-stone-600">{t('profile.help')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('profile.homeCity')} value={f.homeCity} onChange={set('homeCity')} />
        <Field label={t('profile.homeState')} value={f.homeState} onChange={set('homeState')} />
        <Field label={t('profile.budgetMin')} type="number" min={0} value={f.budgetMin} onChange={set('budgetMin')} />
        <Field label={t('profile.budgetMax')} type="number" min={0} value={f.budgetMax} onChange={set('budgetMax')} />
        <SelectField label={t('trip.pace')} value={f.pace} onChange={set('pace')}>
          <option value="">—</option>{PACES.map((p) => <option key={p} value={p}>{t(`pace.${p}`)}</option>)}
        </SelectField>
        <SelectField label={t('trip.accommodation')} value={f.accommodation} onChange={set('accommodation')}>
          <option value="">—</option>{ACCOMMODATIONS.map((a) => <option key={a} value={a}>{t(`accommodation.${a}`)}</option>)}
        </SelectField>
        <SelectField label={t('profile.experience')} value={f.experience} onChange={set('experience')}>
          <option value="">—</option>{EXPERIENCES.map((x) => <option key={x} value={x}>{t(`experience.${x}`)}</option>)}
        </SelectField>
      </div>
      <Field label={t('profile.interests')} hint={t('profile.commaHint')} value={f.interests} onChange={set('interests')} />
      <Field label={t('profile.languages')} hint={t('profile.commaHint')} value={f.languages} onChange={set('languages')} />
      <ErrorText error={save.error} />
      {save.isSuccess && <p role="status" className="text-sm text-teal-800">{t('common.saved')}</p>}
      <Button type="submit" disabled={save.isPending}>{t('common.save')}</Button>
    </form>
  );
}
