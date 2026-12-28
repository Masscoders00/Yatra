import type { ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes, ButtonHTMLAttributes } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../lib/api';
import { useMe } from '../features/auth/useAuth';

const input = 'w-full rounded border border-stone-300 bg-white px-3 py-2 focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600';

export function SelectField({ label, children, ...p }: { label: string; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-stone-700">{label}</span>
      <select {...p} className={input}>{children}</select>
    </label>
  );
}

export function TextArea({ label, ...p }: { label: string } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-stone-700">{label}</span>
      <textarea rows={4} {...p} className={input} />
    </label>
  );
}

export function Button({ variant = 'primary', className = '', ...p }: { variant?: 'primary' | 'secondary' | 'danger' } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const styles = {
    primary: 'bg-teal-700 text-white hover:bg-teal-800',
    secondary: 'border border-stone-300 bg-white text-stone-800 hover:bg-stone-100',
    danger: 'bg-red-700 text-white hover:bg-red-800',
  }[variant];
  return <button {...p} className={`rounded px-4 py-2 text-sm font-medium disabled:opacity-60 ${styles} ${className}`} />;
}

export function ErrorText({ error }: { error: unknown }) {
  const { t } = useTranslation();
  if (!error) return null;
  let msg = t('errors.generic');
  const lines: string[] = [];
  if (error instanceof ApiError && error.code !== 'internal_error') {
    msg = error.message;
    if (error.details && typeof error.details === 'object') {
      for (const [k, v] of Object.entries(error.details as Record<string, string[]>)) lines.push(`${k}: ${v.join(', ')}`);
    }
  }
  return (
    <div role="alert" className="text-sm text-red-700">
      <p>{msg}</p>
      {lines.map((l) => <p key={l}>{l}</p>)}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  return <span className="rounded-full bg-gold-300 px-2.5 py-0.5 text-xs font-medium text-teal-900">{t(`status.${status}`, status)}</span>;
}

/** Client-side route guard for UX only; the API enforces the real access rules. */
export function RequireRole({ role, children }: { role?: string | string[]; children: ReactNode }) {
  const { data: me, isLoading } = useMe();
  const here = useLocation();
  if (isLoading) return null;
  if (!me) return <Navigate to="/login" replace state={{ from: here.pathname + here.search }} />;
  if (role && ![role].flat().some((r) => me.roles.includes(r))) return <Navigate to="/" replace />;
  return <>{children}</>;
}
