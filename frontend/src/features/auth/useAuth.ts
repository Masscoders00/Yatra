import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, setCsrfToken } from '../../lib/api';

import type { Tier } from '../../lib/membership';

export interface Me {
  id: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  preferredLanguage: 'en' | 'hi';
  roles: string[];
  needsPolicy: boolean;
  twoStep: boolean;
  membership: { tier: Tier; expiresAt: string | null; requested: Tier | null };
}

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return (await api<{ user: Me }>('/auth/me')).user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    // First the email and password, then the emailed code for accounts with two-step sign-in.
    mutationFn: async (v: { email: string; password: string } | { code: string }) => {
      const res = await api<{ csrfToken: string; codeRequired?: boolean }>('code' in v ? '/auth/login/code' : '/auth/login', { method: 'POST', body: v });
      setCsrfToken(res.csrfToken);
      return res;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api('/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      setCsrfToken(null);
      qc.clear(); // trip chats and reports must not stay visible to the next person on this device
      qc.setQueryData(['me'], null);
    },
  });
}

export const useRegister = () =>
  useMutation({
    mutationFn: (v: { email: string; password: string; fullName: string; preferredLanguage: 'en' | 'hi'; acceptTerms: boolean }) =>
      api('/auth/register', { method: 'POST', body: v }),
  });
