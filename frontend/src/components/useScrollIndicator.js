import { useEffect, useRef } from 'react';

export default function useScrollIndicator() {
  const scrollTimers = useRef(new Map());

  useEffect(() => {
    const timers = scrollTimers.current;
    return () => {
      for (const [element, timer] of timers) {
        clearTimeout(timer);
        element.classList.remove('is-scrolling');
      }
      timers.clear();
    };
  }, []);

  return function showScrollbar(event) {
    const element = event.target;
    if (!(element instanceof HTMLElement)) return;
    const timers = scrollTimers.current;
    clearTimeout(timers.get(element));
    element.classList.add('is-scrolling');
    timers.set(element, setTimeout(() => {
      element.classList.remove('is-scrolling');
      timers.delete(element);
    }, 550));
  };
}
