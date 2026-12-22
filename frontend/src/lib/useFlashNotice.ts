import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

/** Navigation state for a one-off message on the next page, e.g. navigate(to, { state: noticeState('Saved.') }). */
export const noticeState = (notice: string) => ({ notice });

function noticeFrom(state: unknown): string | null {
  if (typeof state !== 'object' || state === null || !('notice' in state)) return null;
  const { notice } = state as { notice: unknown };
  return typeof notice === 'string' ? notice : null;
}

/**
 * Reads a notice passed in the navigation state, then removes it from the history entry so a reload
 * or Back doesn't show "Changes saved." again. It stays on screen until the page's URL changes.
 */
export function useFlashNotice(): [string | null, () => void] {
  const location = useLocation();
  const navigate = useNavigate();
  const here = `${location.pathname}${location.search}`;
  const incoming = noticeFrom(location.state);
  const [notice, setNotice] = useState(incoming);
  const [shownAt, setShownAt] = useState(here);
  if (shownAt !== here) {
    setShownAt(here);
    setNotice(incoming);
  }

  useEffect(() => {
    if (incoming !== null) navigate(here, { replace: true, state: null });
  }, [incoming, here, navigate]);

  return [notice, () => setNotice(null)];
}
