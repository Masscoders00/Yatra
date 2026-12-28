import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { TIERS, YEARLY_FEE, covers, rupees, type Tier } from '../../lib/membership';
import { ErrorText } from '../../components/ui';
import { Icon } from '../../components/icons';
import { useMe } from '../auth/useAuth';

const STYLE: Record<Tier, { card: string; heading: string; price: string; text: string; tick: string; button: string }> = {
  free: { card: 'border border-stone-200 bg-white', heading: 'text-teal-900', price: 'text-teal-900', text: 'text-stone-700', tick: 'text-lime-700', button: 'border border-teal-800 text-teal-900' },
  explorer: { card: 'border-2 border-gold-500 bg-white', heading: 'text-teal-900', price: 'text-teal-900', text: 'text-stone-700', tick: 'text-lime-700', button: 'bg-gold-400 text-teal-900 hover:bg-gold-300' },
  voyager: { card: 'bg-teal-900 text-white', heading: 'text-white', price: 'text-gold-400', text: 'text-teal-50', tick: 'text-lime-400', button: 'bg-lime-500 text-teal-900 hover:bg-lime-400' },
};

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
  const button = 'mt-6 block w-full rounded-lg px-4 py-2.5 text-center text-sm font-semibold';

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
      return <p className={`mt-6 text-sm font-semibold ${STYLE[tier].text}`}>{t('plans.activeUntil', { date: new Date(mine.expiresAt).toLocaleDateString(hindi ? 'hi-IN' : 'en-IN', { dateStyle: 'medium' }) })}</p>;
    }
    if (covers(mine.tier, tier)) return <p className={`mt-6 text-sm font-semibold ${STYLE[tier].text}`}>{tier === mine.tier ? t('plans.current') : t('plans.included')}</p>;
    return <button className={`${style} disabled:opacity-60`} disabled={change.isPending || !!mine.requested} onClick={() => change.mutate(tier)}>{t('plans.upgrade', { plan: t(`tier.${tier}`) })}</button>;
  };

  return (
    <>
      <ErrorText error={change.error} />
      <div className="grid items-stretch gap-6 md:grid-cols-3">
        {TIERS.map((tier) => {
          const s = STYLE[tier];
          return (
            <section key={tier} className={`flex flex-col rounded-xl p-6 shadow-sm ${s.card}`}>
              <h3 className={`text-xl font-bold ${s.heading}`}>{t('plans.name', { plan: t(`tier.${tier}`) })}</h3>
              <p className="mt-2"><span className={`text-3xl font-extrabold ${s.price}`}>{rupees(YEARLY_FEE[tier], hindi)}</span>{tier !== 'free' && <span className={`text-sm ${s.text}`}> {t('plans.perYear')}</span>}</p>
              <ul className={`mt-5 flex-1 space-y-3 text-sm ${s.text}`}>
                {(t(`plans.${tier}`, { returnObjects: true }) as string[]).map((x) => <li key={x} className="flex gap-2"><Icon name="check" className={`mt-0.5 h-4 w-4 ${s.tick}`} />{x}</li>)}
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
