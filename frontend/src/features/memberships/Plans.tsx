import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { TIERS, YEARLY_FEE, covers, rupees, type Tier } from '../../lib/membership';
import { ErrorText } from '../../components/ui';
import { Icon } from '../../components/icons';
import { useMe } from '../auth/useAuth';

const STYLE: Record<Tier, { card: string; pill: string; heading: string; price: string; text: string; muted: string; tick: string; button: string }> = {
  free: { card: 'border-2 border-stone-200 bg-white', pill: 'bg-stone-100 text-stone-600', heading: 'text-teal-900', price: 'text-teal-900', text: 'text-stone-700', muted: 'text-stone-500', tick: 'text-lime-500', button: 'border-2 border-teal-900 bg-stone-100 text-teal-900' },
  explorer: { card: 'border-2 border-gold-500 bg-white', pill: 'bg-gold-300/40 text-amber-900', heading: 'text-teal-900', price: 'text-teal-900', text: 'text-stone-700', muted: 'text-stone-500', tick: 'text-lime-500', button: 'bg-gold-500 text-teal-900 shadow-md hover:bg-gold-400' },
  voyager: { card: 'border-2 border-teal-900 bg-teal-900 text-white', pill: 'bg-lime-500 text-teal-900', heading: 'text-white', price: 'text-gold-500', text: 'text-teal-50', muted: 'text-teal-100', tick: 'text-lime-400', button: 'bg-lime-500 text-teal-900 shadow-md hover:bg-lime-400' },
};

/** Text with **bold** parts. */
const rich = (text: string) => text.split('**').map((part, i) => (i % 2 ? <strong key={i} className="font-semibold">{part}</strong> : part));

export function Plans() {
  const { t, i18n } = useTranslation();
  const hindi = i18n.resolvedLanguage === 'hi';
  const qc = useQueryClient();
  const { data: me } = useMe();
  const change = useMutation({
    mutationFn: (tier: Tier | null) => (tier
      ? api('/memberships/requests', { method: 'POST', body: { tier } })
      : api('/memberships/requests/cancel', { method: 'POST', body: {} })),
    onSettled: () => qc.invalidateQueries({ queryKey: ['me'] }),
  });
  const mine = me?.membership;
  const button = 'mt-8 block w-full rounded-2xl px-2 py-3.5 text-center text-sm font-semibold';

  const action = (tier: Tier) => {
    const style = `${button} ${STYLE[tier].button}`;
    if (!mine) {
      return <Link to={tier === 'free' ? '/register' : '/login'} state={{ from: '/memberships' }} className={style}>{tier === 'free' ? t('nav.register') : t('plans.signInToUpgrade')}</Link>;
    }
    if (mine.requested === tier) {
      return (
        <div role="status" className={`mt-6 text-sm ${STYLE[tier].text}`}>
          <p>{t('plans.requested')}</p>
          <button className="mt-2 underline" disabled={change.isPending} onClick={() => change.mutate(null)}>{t('plans.cancelRequest')}</button>
        </div>
      );
    }
    if (tier === mine.tier && mine.expiresAt) {
      return <p className={style}>{t('plans.activeUntil', { date: new Date(mine.expiresAt).toLocaleDateString(hindi ? 'hi-IN' : 'en-IN', { dateStyle: 'medium' }) })}</p>;
    }
    if (covers(mine.tier, tier)) return <p className={style}>{tier === mine.tier ? t('plans.active') : t('plans.included')}</p>;
    return <button className={`${style} disabled:opacity-60`} disabled={change.isPending || !!mine.requested} onClick={() => change.mutate(tier)}>{t('plans.upgrade', { plan: t(`tier.${tier}`), price: rupees(YEARLY_FEE[tier], hindi) })}</button>;
  };

  return (
    <>
      <ErrorText error={change.error} />
      <div className="grid items-stretch gap-6 md:grid-cols-3">
        {TIERS.map((tier) => {
          const s = STYLE[tier];
          return (
            <section key={tier} className={`relative flex flex-col rounded-3xl p-6 shadow-lg lg:p-8 ${s.card}`}>
              {tier === 'explorer' && <p className="absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-gold-500 px-5 py-1 text-sm font-bold uppercase tracking-wide text-teal-900">{t('plans.recommended')}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
                <span className={`rounded-full px-3.5 py-1 uppercase tracking-wide ${s.pill}`}>{t(`plans.pill.${tier}`)}</span>
                {mine?.tier === tier && <span className="rounded-full bg-lime-400/30 px-3 py-1 text-current">{t('plans.current')}</span>}
              </div>
              <h3 className={`mt-4 text-2xl font-bold ${s.heading}`}>{t('plans.name', { plan: t(`tier.${tier}`) })}</h3>
              <p className="mt-3"><span className={`font-heading text-4xl font-extrabold lg:text-5xl ${s.price}`}>{rupees(YEARLY_FEE[tier], hindi)}</span> <span className={s.muted}>{t(tier === 'free' ? 'plans.forever' : 'plans.perYear')}</span></p>
              {tier === 'free'
                ? <p className="mt-4 flex gap-2 rounded-2xl border border-gold-300 bg-gold-300/15 p-4 text-sm text-amber-900"><Icon name="info" className="mt-0.5 h-5 w-5 text-gold-500" /><span>{rich(t('plans.limited'))}</span></p>
                : <p className={`mt-2 text-sm ${s.muted}`}>{t(`plans.about.${tier}`)}</p>}
              <ul className={`mt-6 flex-1 space-y-4 ${s.text}`}>
                {(t(`plans.${tier}`, { returnObjects: true }) as string[]).map((x) => <li key={x} className="flex gap-3"><Icon name="tick" className={`mt-0.5 h-5 w-5 ${s.tick}`} /><span>{rich(x)}</span></li>)}
                {tier === 'free' && <li className="flex gap-3 text-stone-500"><Icon name="lock" className="mt-0.5 h-5 w-5" />{t('plans.lockedTrips')}</li>}
              </ul>
              {action(tier)}
            </section>
          );
        })}
      </div>
      <p className="mt-4 text-center text-sm text-stone-600">{t('plans.feeNote')}</p>
    </>
  );
}
