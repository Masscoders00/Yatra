import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Field } from '../components/Field';
import { ApiError } from '../lib/api';
import { useRegister } from '../features/auth/useAuth';

export function RegisterPage() {
  const { t, i18n } = useTranslation();
  const register = useRegister();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);

  if (register.isSuccess) {
    return <p role="status" className="mx-auto max-w-sm rounded bg-teal-50 p-4 text-teal-900">{t('auth.registered')}</p>;
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    register.mutate({ email, password, fullName, preferredLanguage: i18n.resolvedLanguage === 'hi' ? 'hi' : 'en', acceptTerms });
  };
  const err = register.error;
  const message = err ? (err instanceof ApiError && err.code !== 'internal_error' ? err.message : t('errors.generic')) : null;

  return (
    <form onSubmit={submit} className="mx-auto max-w-sm space-y-4">
      <h1 className="text-2xl font-bold">{t('auth.registerTitle')}</h1>
      <Field label={t('auth.fullName')} autoComplete="name" required value={fullName} onChange={(e) => setFullName(e.target.value)} />
      <Field label={t('auth.email')} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field label={t('auth.password')} hint={t('auth.passwordHint')} type="password" autoComplete="new-password" minLength={10} required value={password} onChange={(e) => setPassword(e.target.value)} />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" required className="mt-1" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} />
        <span>{t('account.agree')} <Link to="/terms" target="_blank" className="text-teal-700 underline">{t('legal.termsTitle')}</Link>, <Link to="/privacy" target="_blank" className="text-teal-700 underline">{t('legal.privacyTitle')}</Link></span>
      </label>
      {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
      <button disabled={register.isPending} className="w-full rounded bg-teal-700 py-2 font-medium text-white disabled:opacity-60">
        {t('auth.submitRegister')}
      </button>
    </form>
  );
}
