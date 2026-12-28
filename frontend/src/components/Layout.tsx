import { useMutation } from '@tanstack/react-query';
import { Link, Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { useLogout, useMe } from '../features/auth/useAuth';

export function Layout() {
  const { t, i18n } = useTranslation();
  const { data: me } = useMe();
  const logout = useLogout();
  const resend = useMutation({ mutationFn: () => api('/auth/resend-verification', { method: 'POST' }) });
  const toggleLang = () => void i18n.changeLanguage(i18n.resolvedLanguage === 'hi' ? 'en' : 'hi');

  return (
    <div className="min-h-screen">
      <header className="border-b border-stone-200 bg-white">
        <nav className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Link to="/" className="text-xl font-bold tracking-wide text-teal-700">{t('app.name')}</Link>
          <div className="flex items-center gap-4 text-sm">
            <Link to="/trips" className="text-stone-700">{t('nav.explore')}</Link>
            {me?.roles.includes('organizer') && <Link to="/organizer/trips" className="text-stone-700">{t('nav.myTrips')}</Link>}
            {me && !me.roles.includes('organizer') && <Link to="/organizer/apply" className="text-stone-700">{t('nav.becomeOrganizer')}</Link>}
            {me?.roles.includes('admin') && <Link to="/admin" className="text-stone-700">{t('nav.admin')}</Link>}
            {me?.roles.some((r) => r === 'admin' || r === 'moderator') && <Link to="/moderation" className="text-stone-700">{t('nav.moderation')}</Link>}
            {me && <Link to="/applications" className="text-stone-700">{t('nav.myApplications')}</Link>}
            {me && <Link to="/profile" className="text-stone-700">{t('nav.profile')}</Link>}
            <button onClick={toggleLang} className="text-stone-600 hover:text-stone-900">{t('nav.language')}</button>
            {me ? (
              <>
                <span className="text-stone-600">{me.fullName}</span>
                <button onClick={() => logout.mutate()} className="font-medium text-teal-700">{t('nav.logout')}</button>
              </>
            ) : (
              <>
                <Link to="/login" className="text-stone-700">{t('nav.login')}</Link>
                <Link to="/register" className="rounded bg-teal-700 px-3 py-1.5 font-medium text-white">{t('nav.register')}</Link>
              </>
            )}
          </div>
        </nav>
        {me && !me.emailVerified && (
          <div className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
            {t('auth.unverifiedBanner')}{' '}
            <button className="font-medium underline" onClick={() => resend.mutate()} disabled={resend.isPending}>
              {resend.isSuccess ? t('auth.resent') : t('auth.resend')}
            </button>
          </div>
        )}
        {me && !me.twoStep && me.roles.some((r) => r === 'admin' || r === 'moderator') && (
          <p className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
            {t('twoStep.staffBanner')} <Link to="/privacy-centre" className="font-medium underline">{t('twoStep.turnOn')}</Link>
          </p>
        )}
        {me?.needsPolicy && (
          <p className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
            {t('account.policyBanner')} <Link to="/privacy-centre" className="font-medium underline">{t('account.policyReview')}</Link>
          </p>
        )}
      </header>
      <main className="mx-auto max-w-5xl px-4 py-10">
        <Outlet />
      </main>
      <footer className="border-t border-stone-200">
        <nav className="mx-auto flex max-w-5xl flex-wrap gap-4 px-4 py-6 text-sm text-stone-600">
          <Link to="/terms">{t('legal.termsTitle')}</Link>
          <Link to="/privacy">{t('legal.privacyTitle')}</Link>
          {me && <Link to="/privacy-centre">{t('privacy.title')}</Link>}
        </nav>
      </footer>
    </div>
  );
}
