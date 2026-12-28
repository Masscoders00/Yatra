import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { ACCOMMODATIONS, PACES, type Question, type Trip } from '../lib/types';
import { Button, ErrorText, SelectField, TextArea } from '../components/ui';
import { TIERS } from '../lib/membership';
import { Field } from '../components/Field';

// Options are edited as comma-separated text.
type DraftQuestion = Omit<Question, 'options'> & { options: string };

const empty = {
  minTier: 'free',
  title: '', summary: '', description: '', category: '', interests: '', pace: 'moderate', accommodation: 'budget_hotel',
  destinationName: '', destinationState: '', lat: '', lng: '', departureCity: '', startDate: '', endDate: '',
  applicationDeadline: '', priceRupees: '', inclusions: '', exclusions: '', minGroupSize: '6', maxGroupSize: '12',
};

// datetime-local needs "YYYY-MM-DDTHH:mm" in local time.
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export function TripFormPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [f, setF] = useState(empty);
  const [questions, setQuestions] = useState<DraftQuestion[]>([]);

  const existing = useQuery({ queryKey: ['trip', id], enabled: !!id, queryFn: () => api<{ trip: Trip }>(`/trips/${id}`) });
  useEffect(() => {
    const tr = existing.data?.trip;
    if (!tr) return;
    setF({
      minTier: tr.minTier, title: tr.title, summary: tr.summary, description: tr.description ?? '', category: tr.category,
      interests: tr.interests.join(', '), pace: tr.pace, accommodation: tr.accommodation,
      destinationName: tr.destination.name, destinationState: tr.destination.state,
      lat: String(tr.destination.lat), lng: String(tr.destination.lng), departureCity: tr.departureCity,
      startDate: tr.startDate, endDate: tr.endDate, applicationDeadline: toLocalInput(tr.applicationDeadline),
      priceRupees: String(tr.price.amountMinor / 100), inclusions: tr.inclusions ?? '', exclusions: tr.exclusions ?? '',
      minGroupSize: String(tr.groupSize.min), maxGroupSize: String(tr.groupSize.max),
    });
    setQuestions((tr.questions ?? []).map((q) => ({ ...q, options: q.options?.join(', ') ?? '' })));
  }, [existing.data]);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        minTier: f.minTier,
        title: f.title, summary: f.summary, description: f.description, category: f.category,
        interests: f.interests.split(',').map((s) => s.trim()).filter(Boolean),
        pace: f.pace, accommodation: f.accommodation,
        destinationName: f.destinationName, destinationState: f.destinationState,
        lat: Number(f.lat), lng: Number(f.lng), departureCity: f.departureCity,
        startDate: f.startDate, endDate: f.endDate,
        applicationDeadline: new Date(f.applicationDeadline).toISOString(),
        priceMinor: Math.round(Number(f.priceRupees) * 100),
        inclusions: f.inclusions, exclusions: f.exclusions,
        minGroupSize: Number(f.minGroupSize), maxGroupSize: Number(f.maxGroupSize),
        questions: questions.map(({ options, ...q }) => (
          q.type === 'choice' ? { ...q, options: [...new Set(options.split(',').map((o) => o.trim()).filter(Boolean))] } : q
        )),
      };
      return id ? api(`/trips/${id}`, { method: 'PATCH', body }) : api('/trips', { method: 'POST', body });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['my-trips'] }); void qc.invalidateQueries({ queryKey: ['trip', id] }); navigate('/organizer/trips'); },
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const setQuestion = (i: number, q: Partial<DraftQuestion>) => setQuestions(questions.map((x, j) => (j === i ? { ...x, ...q } : x)));
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-bold">{id ? t('organizer.editTrip') : t('organizer.newTrip')}</h1>
      <Field label={t('tripForm.title')} required value={f.title} onChange={set('title')} />
      <Field label={t('tripForm.summary')} required value={f.summary} onChange={set('summary')} />
      <TextArea label={t('tripForm.description')} required value={f.description} onChange={set('description')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('tripForm.category')} required value={f.category} onChange={set('category')} />
        <Field label={t('profile.interests')} hint={t('profile.commaHint')} value={f.interests} onChange={set('interests')} />
        <SelectField label={t('tripForm.minTier')} value={f.minTier} onChange={set('minTier')}>
          {TIERS.map((x) => <option key={x} value={x}>{t(`tierBadge.${x}`)}</option>)}
        </SelectField>
        <SelectField label={t('trip.pace')} value={f.pace} onChange={set('pace')}>
          {PACES.map((p) => <option key={p} value={p}>{t(`pace.${p}`)}</option>)}
        </SelectField>
        <SelectField label={t('trip.accommodation')} value={f.accommodation} onChange={set('accommodation')}>
          {ACCOMMODATIONS.map((a) => <option key={a} value={a}>{t(`accommodation.${a}`)}</option>)}
        </SelectField>
        <Field label={t('tripForm.destination')} required value={f.destinationName} onChange={set('destinationName')} />
        <Field label={t('explore.state')} required value={f.destinationState} onChange={set('destinationState')} />
        <Field label={t('tripForm.lat')} hint={t('tripForm.latHint')} required type="number" step="any" min={-90} max={90} value={f.lat} onChange={set('lat')} />
        <Field label={t('tripForm.lng')} required type="number" step="any" min={-180} max={180} value={f.lng} onChange={set('lng')} />
        <Field label={t('trip.departure')} required value={f.departureCity} onChange={set('departureCity')} />
        <Field label={t('tripForm.price')} required type="number" min={0} value={f.priceRupees} onChange={set('priceRupees')} />
        <Field label={t('tripForm.startDate')} required type="date" value={f.startDate} onChange={set('startDate')} />
        <Field label={t('tripForm.endDate')} required type="date" value={f.endDate} onChange={set('endDate')} />
        <Field label={t('trip.deadline')} required type="datetime-local" value={f.applicationDeadline} onChange={set('applicationDeadline')} />
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('tripForm.minGroup')} required type="number" min={1} max={50} value={f.minGroupSize} onChange={set('minGroupSize')} />
          <Field label={t('tripForm.maxGroup')} required type="number" min={1} max={50} value={f.maxGroupSize} onChange={set('maxGroupSize')} />
        </div>
      </div>
      <TextArea label={t('trip.included')} required value={f.inclusions} onChange={set('inclusions')} />
      <TextArea label={t('trip.excluded')} required value={f.exclusions} onChange={set('exclusions')} />
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t('tripForm.questions')}</h2>
        {questions.map((q, i) => (
          <div key={q.id} className="space-y-3 rounded-lg border border-stone-200 bg-white p-4">
            <Field label={t('tripForm.question', { n: i + 1 })} required minLength={3} maxLength={200} value={q.label} onChange={(e) => setQuestion(i, { label: e.target.value })} />
            <SelectField label={t('tripForm.answerType')} value={q.type} onChange={(e) => setQuestion(i, { type: e.target.value as Question['type'] })}>
              {(['text', 'choice', 'boolean'] as const).map((x) => <option key={x} value={x}>{t(`tripForm.type_${x}`)}</option>)}
            </SelectField>
            {q.type === 'choice' && <Field label={t('tripForm.options')} hint={t('tripForm.optionsHint')} required value={q.options} onChange={(e) => setQuestion(i, { options: e.target.value })} />}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={q.required} onChange={(e) => setQuestion(i, { required: e.target.checked })} />{t('tripForm.answerRequired')}
            </label>
            <Button type="button" variant="secondary" onClick={() => setQuestions(questions.filter((_, j) => j !== i))}>{t('tripForm.removeQuestion')}</Button>
          </div>
        ))}
        {questions.length < 10 && (
          <Button type="button" variant="secondary" onClick={() => setQuestions([...questions, { id: `q${Date.now().toString(36)}`, label: '', type: 'text', required: false, options: '' }])}>{t('tripForm.addQuestion')}</Button>
        )}
      </section>
      <ErrorText error={save.error ?? existing.error} />
      <Button type="submit" disabled={save.isPending}>{t('common.save')}</Button>
    </form>
  );
}
