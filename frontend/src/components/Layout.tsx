import { useMutation } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { useLogout, useMe } from '../features/auth/useAuth';

const navLink = ({ isActive }: { isActive: boolean }) =>
  `border-b-2 py-1 hover:text-gold-300 ${isActive ? 'border-gold-400 text-gold-300' : 'border-transparent'}`;

export function Layout() {
  const { t, i18n } = useTranslation();
  const { data: me } = useMe();
  const logout = useLogout();
  const home = useLocation().pathname === '/';
  const resend = useMutation({ mutationFn: () => api('/auth/resend-verification', { method: 'POST' }) });
  const toggleLang = () => void i18n.changeLanguage(i18n.resolvedLanguage === 'hi' ? 'en' : 'hi');

  return (
    <div className="flex min-h-screen flex-col">
      <header className="bg-teal-900 text-white">
        <nav className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Link to="/" className="text-xl font-bold tracking-wide text-gold-400">{t('app.name')}</Link>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <NavLink to="/trips" className={navLink}>{t('nav.explore')}</NavLink>
            {me?.roles.includes('organizer') && <NavLink to="/organizer/trips" className={navLink}>{t('nav.myTrips')}</NavLink>}
            {me && !me.roles.includes('organizer') && <NavLink to="/organizer/apply" className={navLink}>{t('nav.becomeOrganizer')}</NavLink>}
            {me?.roles.includes('admin') && <NavLink to="/admin" end className={navLink}>{t('nav.admin')}</NavLink>}
            {me?.roles.some((r) => r === 'admin' || r === 'moderator') && <NavLink to="/moderation" className={navLink}>{t('nav.moderation')}</NavLink>}
            {me && <NavLink to="/applications" className={navLink}>{t('nav.myApplications')}</NavLink>}
            {me && <NavLink to="/profile" className={navLink}>{t('nav.profile')}</NavLink>}
            <button onClick={toggleLang} className="hover:text-gold-300">{t('nav.language')}</button>
            {me ? (
              <>
                <span className="text-teal-100">{me.fullName}</span>
                <button onClick={() => logout.mutate()} className="font-medium text-gold-300 hover:underline">{t('nav.logout')}</button>
              </>
            ) : (
              <>
                <NavLink to="/login" className={navLink}>{t('nav.login')}</NavLink>
                <Link to="/register" className="rounded-full bg-lime-500 px-4 py-1.5 font-semibold text-teal-900 hover:bg-lime-400">{t('nav.register')}</Link>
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
      <main className={home ? 'flex-1' : 'mx-auto w-full max-w-5xl flex-1 px-4 py-10'}>
        <Outlet />
      </main>
      <footer className="bg-teal-900">
        <nav className="mx-auto flex max-w-5xl flex-wrap gap-4 px-4 py-6 text-sm text-teal-50">
          <Link to="/terms">{t('legal.termsTitle')}</Link>
          <Link to="/privacy">{t('legal.privacyTitle')}</Link>
          {me && <Link to="/privacy-centre">{t('privacy.title')}</Link>}
        </nav>
      </footer>
    </div>
  );
}
