import { useCallback, useEffect, useRef, useState } from 'react';
import { cacheGet, cacheSet } from './cache';

export interface FetchState<T> {
  data: T | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  /** True when showing cached data because the network call failed. */
  fromCache: boolean;
  lastUpdated: string | null;
  reload: () => void;
  refresh: () => void;
}

/**
 * Fetch with loading/error/retry plus optional offline cache fallback.
 * `cacheKey` (when set) stores the last successful payload in AsyncStorage
 * and serves it, labelled, when a later fetch fails.
 */
export function useFetch<T>(
  fetcher: () => Promise<T>,
  deps: unknown[],
  cacheKey?: string,
): FetchState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const seq = useRef(0);

  const run = useCallback(async (isRefresh: boolean) => {
    const my = ++seq.current;
    if (isRefresh) setRefreshing(true); else setLoading(true);
    try {
      const result = await fetcherRef.current();
      if (seq.current !== my) return;
      setData(result);
      setError(null);
      setFromCache(false);
      setLastUpdated(new Date().toISOString());
      if (cacheKey) void cacheSet(cacheKey, result);
    } catch (e) {
      if (seq.current !== my) return;
      const message = e instanceof Error ? e.message : 'Something went wrong.';
      if (cacheKey) {
        const cached = await cacheGet<T>(cacheKey);
        if (cached && seq.current === my) {
          setData(cached.data);
          setFromCache(true);
          setLastUpdated(cached.savedAt);
          setError(null);
          return;
        }
      }
      setError(message);
    } finally {
      if (seq.current === my) { setLoading(false); setRefreshing(false); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey, ...deps]);

  useEffect(() => { void run(false); }, [run]);

  return {
    data, loading, refreshing, error, fromCache, lastUpdated,
    reload: useCallback(() => { void run(false); }, [run]),
    refresh: useCallback(() => { void run(true); }, [run]),
  };
}
