import { useEffect, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';

export function VerifyEmailPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const qc = useQueryClient();
  const token = params.get('token');
  const started = useRef(false);
  const verify = useMutation({
    mutationFn: (tk: string) => api('/auth/verify-email', { method: 'POST', body: { token: tk } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }),
  });

  // Guard against StrictMode's double effect: the token is single-use.
  useEffect(() => {
    if (token && !started.current) {
      started.current = true;
      verify.mutate(token);
    }
  }, [token, verify]);

  return (
    <div className="mx-auto max-w-sm text-center">
      {(!token || verify.isError) && <p role="alert" className="text-red-700">{t('auth.verifyFailed')}</p>}
      {token && verify.isPending && <p>{t('auth.verifying')}</p>}
      {verify.isSuccess && (
        <>
          <p role="status" className="text-teal-800">{t('auth.verified')}</p>
          <Link to="/login" className="mt-4 inline-block font-medium text-teal-700 underline">{t('nav.login')}</Link>
        </>
      )}
    </div>
  );
}
