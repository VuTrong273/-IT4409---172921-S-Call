import { useEffect, useEffectEvent, useState } from 'react';

export default function useLiveSearch(scope, keyword, search, revision) {
  const [result, setResult] = useState(null);
  const run = useEffectEvent((value, signal) => search(value, signal));
  const enabled = Boolean(scope && keyword);
  const current = enabled && result?.scope === scope && result.keyword === keyword && result.revision === revision ? result : null;

  useEffect(() => {
    setResult(null);
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const items = await run(keyword, signal);
        if (!signal.aborted) setResult({ scope, keyword, revision, items });
      } catch (failure) {
        if (!signal.aborted) setResult({ scope, keyword, revision, error: failure.message });
      }
    }, 220);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [enabled, scope, keyword, revision]);

  return { items: current?.items ?? [], error: current?.error, pending: enabled && !current };
}
