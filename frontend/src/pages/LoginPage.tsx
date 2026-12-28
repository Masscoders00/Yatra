import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, ErrorText } from '../components/ui';
import { Field } from '../components/Field';
import { ApiError } from '../lib/api';
import { useLogin, useMe } from '../features/auth/useAuth';

export function LoginPage() {
  const { t } = useTranslation();
  // Set by our own links only, so it is always a page inside the app.
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
  const { data: me } = useMe();
  const login = useLogin();
  const codeStep = useLogin();
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  if (me) return <Navigate to={from} replace />;

  if (login.data?.codeRequired) {
    return (
      <form onSubmit={(e) => { e.preventDefault(); codeStep.mutate({ code }); }} className="mx-auto max-w-sm space-y-4">
        <h1 className="text-2xl font-bold">{t('twoStep.enterTitle')}</h1>
        <p>{t('twoStep.sent')}</p>
        <Field label={t('twoStep.code')} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
        <ErrorText error={codeStep.error} />
        <Button type="submit" className="w-full" disabled={codeStep.isPending}>{t('auth.submitLogin')}</Button>
        <button type="button" className="text-sm text-teal-700 underline" onClick={() => { login.reset(); codeStep.reset(); setCode(''); setPassword(''); }}>{t('twoStep.restart')}</button>
      </form>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate({ email, password });
  };
  const message = login.error
    ? login.error instanceof ApiError && login.error.status === 401
      ? t('auth.invalidCredentials')
      : login.error instanceof ApiError && login.error.status === 429
        ? login.error.message
        : t('errors.generic')
    : null;

  return (
    <form onSubmit={submit} className="mx-auto max-w-sm space-y-4">
      <h1 className="text-2xl font-bold">{t('auth.loginTitle')}</h1>
      <Field label={t('auth.email')} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field label={t('auth.password')} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
      <button disabled={login.isPending} className="w-full rounded bg-teal-700 py-2 font-medium text-white disabled:opacity-60">
        {t('auth.submitLogin')}
      </button>
      <Link to="/forgot-password" className="block text-sm text-teal-700 underline">{t('account.forgotLink')}</Link>
    </form>
  );
}
