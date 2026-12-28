import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useMe } from './useAuth';

export interface MyApplication {
  id: string; status: string; createdAt: string;
  tripId: string; tripTitle: string; destination: string; startDate: string; tripStatus: string;
  seatStatus: 'held' | 'confirmed' | null; holdExpiresAt: string | null;
}

/** The signed-in user's applications; every screen shares this one request. */
export function useMyApplications() {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ['my-applications'], enabled: !!me, staleTime: 30_000,
    queryFn: () => api<{ applications: MyApplication[] }>('/applications/me'),
  });
}
