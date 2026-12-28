import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { ErrorText } from '../../components/ui';

export function ReportButton({ targetType, targetId }: { targetType: 'message' | 'review'; targetId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const report = useMutation({ mutationFn: () => api('/reports', { method: 'POST', body: { targetType, targetId, reason: reason.trim() } }) });
  if (report.isSuccess) return <span className="text-xs text-stone-600">{t('hub.reported')}</span>;
  if (!open) return <button className="text-xs text-stone-600 underline" onClick={() => setOpen(true)}>{t('hub.report')}</button>;
  return (
    <form className="flex flex-wrap items-center gap-2 text-xs" onSubmit={(e) => { e.preventDefault(); report.mutate(); }}>
      <input autoFocus aria-label={t('hub.reportReason')} placeholder={t('hub.reportReason')} value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} className="rounded border border-stone-300 px-2 py-1" />
      <button className="text-red-700 underline disabled:opacity-60" disabled={reason.trim().length < 3 || report.isPending}>{t('hub.sendReport')}</button>
      <ErrorText error={report.error} />
    </form>
  );
}
