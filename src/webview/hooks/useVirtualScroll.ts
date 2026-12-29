import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/** Tracks the scroll position and size of a container. */
export function useVirtualScroll() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState({ scrollTop: 0, viewportHeight: 0, viewportWidth: 0 });

  const update = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const { scrollTop, clientHeight, clientWidth } = el;
    setState((prev) =>
      prev.scrollTop === scrollTop && prev.viewportHeight === clientHeight && prev.viewportWidth === clientWidth
        ? prev
        : { scrollTop, viewportHeight: clientHeight, viewportWidth: clientWidth }
    );
  }, []);

  useLayoutEffect(() => {
    update();
    const observer = new ResizeObserver(update);
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [update]);

  return { containerRef, ...state, update };
}
