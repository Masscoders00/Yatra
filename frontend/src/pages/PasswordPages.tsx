import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { Button, ErrorText } from '../components/ui';
import { Field } from '../components/Field';

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const send = useMutation({ mutationFn: () => api('/auth/forgot-password', { method: 'POST', body: { email } }) });
  return (
    <form className="mx-auto max-w-sm space-y-4" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      <h1 className="text-2xl font-bold">{t('account.forgotTitle')}</h1>
      {send.isSuccess ? <p role="status">{t('account.forgotSent')}</p> : (
        <>
          <Field label={t('auth.email')} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <ErrorText error={send.error} />
          <Button type="submit" className="w-full" disabled={send.isPending}>{t('account.forgotSubmit')}</Button>
        </>
      )}
    </form>
  );
}

export function ResetPasswordPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const save = useMutation({ mutationFn: () => api('/auth/reset-password', { method: 'POST', body: { token: params.get('token') ?? '', password } }) });
  return (
    <form className="mx-auto max-w-sm space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <h1 className="text-2xl font-bold">{t('account.resetTitle')}</h1>
      {save.isSuccess ? <p role="status">{t('account.resetDone')} <Link to="/login" className="text-teal-700 underline">{t('nav.login')}</Link></p> : (
        <>
          <Field label={t('account.newPassword')} hint={t('auth.passwordHint')} type="password" autoComplete="new-password" minLength={10} maxLength={128} required value={password} onChange={(e) => setPassword(e.target.value)} />
          <ErrorText error={save.error} />
          {save.isError && <Link to="/forgot-password" className="text-sm text-teal-700 underline">{t('account.newLink')}</Link>}
          <Button type="submit" className="w-full" disabled={save.isPending}>{t('account.resetSubmit')}</Button>
        </>
      )}
    </form>
  );
}

/** A button, not an automatic call: email scanners open links and must not undo a deletion. */
export function CancelDeletionPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const keep = useMutation({ mutationFn: () => api('/privacy/deletion/cancel', { method: 'POST', body: { token: params.get('token') ?? '' } }) });
  return (
    <div className="mx-auto max-w-sm space-y-4">
      <h1 className="text-2xl font-bold">{t('account.keepTitle')}</h1>
      {keep.isSuccess ? <p role="status">{t('account.kept')} <Link to="/login" className="text-teal-700 underline">{t('nav.login')}</Link></p> : (
        <>
          <p>{t('account.keepText')}</p>
          <ErrorText error={keep.error} />
          <Button disabled={keep.isPending} onClick={() => keep.mutate()}>{t('account.keepSubmit')}</Button>
        </>
      )}
    </div>
  );
}
