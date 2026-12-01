import { useEffect, useState } from 'react';

const WEEK_VIEW_QUERY = '(min-width: 1024px), (orientation: landscape)';
const MOBILE_LANDSCAPE_QUERY = '(orientation: landscape) and (max-height: 560px)';

function useMediaMatch(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia(query);
    const update = () => setMatches(mql.matches);
    update();

    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', update);
      return () => {
        mql.removeEventListener('change', update);
        window.removeEventListener('resize', update);
        window.removeEventListener('orientationchange', update);
      };
    }
    mql.addListener(update);
    return () => {
      mql.removeListener(update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, [query]);

  return matches;
}

/**
 * Returns true on desktop viewports (>= 1024px) or mobile devices in landscape orientation.
 */
export function useCanUseWeekView(): boolean {
  return useMediaMatch(WEEK_VIEW_QUERY);
}

/**
 * Returns true on mobile devices in landscape orientation (compact height).
 */
export function useIsMobileLandscape(): boolean {
  return useMediaMatch(MOBILE_LANDSCAPE_QUERY);
}
