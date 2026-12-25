import { useCallback } from 'react';
import { useAuth } from '@clerk/react';

/**
 * Runs an API call with the current Clerk session token. Asks Clerk on every call, since
 * session tokens are short-lived and Clerk handles the refresh.
 */
export function useWithToken() {
  const { getToken } = useAuth();

  return useCallback(
    async <T>(call: (token: string) => Promise<T>): Promise<T> => {
      const token = await getToken();
      if (!token) throw new Error('Not authenticated');
      return call(token);
    },
    [getToken],
  );
}
