import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { Button, ErrorText } from '../../components/ui';
import { Field } from '../../components/Field';
import { useMe } from './useAuth';

export function TwoStepSection() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const [value, setValue] = useState('');
  const [turningOff, setTurningOff] = useState(false);
  const send = useMutation({ mutationFn: () => api('/auth/two-step/code', { method: 'POST', body: {} }), onSuccess: () => setValue('') });
  const change = useMutation({
    mutationFn: (on: boolean) => api(`/auth/two-step/${on ? 'enable' : 'disable'}`, { method: 'POST', body: on ? { code: value } : { password: value } }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['me'] }); setValue(''); setTurningOff(false); send.reset(); },
  });
  if (!me) return null;
  const on = me.twoStep;
  const open = on ? turningOff : send.isSuccess;
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{t('twoStep.title')}</h2>
      <p>{on ? t('twoStep.isOn') : t('twoStep.explain')}</p>
      {open ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); change.mutate(!on); }}>
          {!on && <p>{t('twoStep.sent')}</p>}
          {on
            ? <Field label={t('privacy.passwordToDelete')} type="password" autoComplete="current-password" required value={value} onChange={(e) => setValue(e.target.value)} />
            : <Field label={t('twoStep.code')} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={value} onChange={(e) => setValue(e.target.value)} />}
          <ErrorText error={change.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={change.isPending}>{on ? t('twoStep.turnOff') : t('twoStep.turnOn')}</Button>
            <Button type="button" variant="secondary" onClick={() => { setTurningOff(false); send.reset(); change.reset(); setValue(''); }}>{t('hub.cancel')}</Button>
          </div>
        </form>
      ) : (
        <>
          <ErrorText error={send.error} />
          <Button variant="secondary" disabled={send.isPending} onClick={() => (on ? setTurningOff(true) : send.mutate())}>{on ? t('twoStep.turnOff') : t('twoStep.turnOn')}</Button>
        </>
      )}
    </section>
  );
}
