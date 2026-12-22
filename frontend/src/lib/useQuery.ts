import { isCancel } from 'axios';
import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { toApiError, type ApiError } from '../api/errors';

interface Settled<T> {
  requestKey: string;
  data?: T;
  error?: ApiError;
}

export interface QueryResult<T> {
  /**
   * Data for `key`. While a request runs or after it fails: the last data for the same key
   * (for any key with keepPreviousData).
   */
  data: T | undefined;
  error: ApiError | undefined;
  /** The latest request for `key` has not settled yet. */
  isLoading: boolean;
  reload: () => void;
  /** Local update after a mutation (e.g. a cancelled booking), without a refetch. */
  setData: (update: (current: T) => T) => void;
}

/**
 * Minimal data fetching: one request per key, aborted when the key changes or the component unmounts,
 * so a slow old response can never overwrite a newer one.
 */
export function useQuery<T>(
  key: string,
  fetcher: (signal: AbortSignal) => Promise<T>,
  { keepPreviousData = false }: { keepPreviousData?: boolean } = {},
): QueryResult<T> {
  const [nonce, setNonce] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const [lastData, setLastData] = useState<{ key: string; data: T } | null>(null);
  const requestKey = `${nonce}|${key}`;

  const run = useEffectEvent((signal: AbortSignal) => fetcher(signal));

  useEffect(() => {
    const controller = new AbortController();
    run(controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        setSettled({ requestKey, data });
        setLastData({ key, data });
      },
      (error: unknown) => {
        if (controller.signal.aborted || isCancel(error)) return;
        setSettled({ requestKey, error: toApiError(error) });
      },
    );
    return () => controller.abort();
  }, [requestKey, key]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const setData = useCallback((update: (current: T) => T) => {
    setSettled((s) => (s && s.data !== undefined ? { ...s, data: update(s.data) } : s));
    setLastData((last) => (last ? { ...last, data: update(last.data) } : last));
  }, []);

  const current = settled?.requestKey === requestKey ? settled : undefined;
  const isLoading = current === undefined;
  const fallback =
    lastData && (keepPreviousData || lastData.key === key) ? lastData.data : undefined;

  return {
    // A failed reload keeps the last good data for the same key (pages decide whether to show it).
    data: current?.data ?? fallback,
    error: current?.error,
    isLoading,
    reload,
    setData,
  };
}
