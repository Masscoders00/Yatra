import { useMutation } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { useLogout, useMe } from '../features/auth/useAuth';
import { useMyApplications } from '../features/auth/useMyApplications';

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase();
const navLink = ({ isActive }: { isActive: boolean }) =>
  `border-b-2 py-1 hover:text-gold-300 ${isActive ? 'border-gold-400 text-gold-300' : 'border-transparent'}`;

export function Layout() {
  const { t, i18n } = useTranslation();
  const { data: me } = useMe();
  const logout = useLogout();
  const openApplications = useMyApplications().data?.applications.filter((a) => !['withdrawn', 'declined'].includes(a.status) && !['completed', 'cancelled'].includes(a.tripStatus)).length ?? 0;
  const { pathname } = useLocation();
  const home = pathname === '/';
  // The Explore grid is wider; the top bar and footer line up with it.
  const width = pathname === '/trips' ? 'max-w-7xl' : 'max-w-5xl';
  const resend = useMutation({ mutationFn: () => api('/auth/resend-verification', { method: 'POST' }) });
  const toggleLang = () => void i18n.changeLanguage(i18n.resolvedLanguage === 'hi' ? 'en' : 'hi');

  return (
    <div className="flex min-h-screen flex-col">
      <header className="bg-teal-900 text-white">
        <nav className={`mx-auto flex ${width} flex-wrap items-center justify-between gap-2 px-4 py-3`}>
          <Link to="/" className="text-xl font-bold tracking-wide text-gold-400">{t('app.name')}</Link>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <NavLink to="/trips" className={navLink}>{t('nav.explore')}</NavLink>
            <NavLink to="/memberships" className={navLink}>{t('nav.memberships')}</NavLink>
            {me?.roles.includes('organizer') && <NavLink to="/organizer/trips" className={navLink}>{t('nav.myTrips')}</NavLink>}
            {me && !me.roles.includes('organizer') && <NavLink to="/organizer/apply" className={navLink}>{t('nav.becomeOrganizer')}</NavLink>}
            {me?.roles.includes('admin') && <NavLink to="/admin" end className={navLink}>{t('nav.admin')}</NavLink>}
            {me?.roles.some((r) => r === 'admin' || r === 'moderator') && <NavLink to="/moderation" className={navLink}>{t('nav.moderation')}</NavLink>}
            {me && <NavLink to="/applications" className={navLink}>{t('nav.myApplications')}{openApplications > 0 && <span className="ml-1.5 rounded-full bg-lime-500 px-1.5 text-xs font-bold text-teal-900">{openApplications}</span>}</NavLink>}
            <button onClick={toggleLang} className="hover:text-gold-300">{t('nav.language')}</button>
            {me ? (
              <>
                <Link to="/profile" className="flex items-center gap-2 rounded-full border border-teal-600 bg-teal-800 py-1 pl-1 pr-3 hover:bg-teal-700">
                  <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full bg-gold-400 text-xs font-bold text-teal-900">{initials(me.fullName)}</span>
                  <span className="leading-tight"><span className="block text-xs font-semibold">{me.fullName}</span><span className="block text-xs text-gold-300">{t('plans.member', { plan: t(`tier.${me.membership.tier}`) })}</span></span>
                </Link>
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
      <main className={home ? 'flex-1' : `mx-auto w-full flex-1 px-4 py-10 ${width}`}>
        <Outlet />
      </main>
      <footer className="bg-teal-900">
        <div className={`mx-auto flex ${width} flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-teal-50`}>
        <div>
          <p className="text-lg font-bold text-gold-400">{t('app.name')}</p>
          <p>{t('app.tagline')}</p>
        </div>
        <nav className="flex flex-wrap gap-x-5 gap-y-2">
          <Link to="/trips">{t('nav.explore')}</Link>
          <Link to="/memberships">{t('nav.memberships')}</Link>
          {me && <Link to="/profile">{t('nav.profile')}</Link>}
          <Link to="/terms">{t('legal.termsTitle')}</Link>
          <Link to="/privacy">{t('legal.privacyTitle')}</Link>
          {me && <Link to="/privacy-centre">{t('privacy.title')}</Link>}
          <span>© {new Date().getFullYear()} YATRA</span>
        </nav>
        </div>
      </footer>
    </div>
  );
}
