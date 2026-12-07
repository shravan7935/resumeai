import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

export const ScrollToHash: React.FC = () => {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (!hash) {
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo(0, 0);
      }
      if (typeof document !== 'undefined') {
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
      }
      return;
    }

    const targetId = hash.slice(1);
    if (!targetId) return;

    let attempts = 0;
    let timerId: ReturnType<typeof setTimeout> | undefined;

    const tryScroll = () => {
      const element = document.getElementById(targetId);
      if (element) {
        if (typeof element.scrollIntoView === 'function') {
          element.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }
      if (attempts < 12) {
        attempts += 1;
        timerId = setTimeout(tryScroll, 50);
      }
    };

    const rafId =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(tryScroll)
        : setTimeout(tryScroll, 0);

    return () => {
      if (typeof cancelAnimationFrame === 'function' && typeof rafId === 'number') {
        cancelAnimationFrame(rafId);
      } else {
        clearTimeout(rafId as ReturnType<typeof setTimeout>);
      }
      if (timerId) clearTimeout(timerId);
    };
  }, [pathname, hash]);

  return null;
};

export default ScrollToHash;
