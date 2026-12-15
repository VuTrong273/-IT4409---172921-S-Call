import { useEffect, useEffectEvent, useState } from 'react';

export default function useLiveSearch(scope, keyword, search, revision) {
  const [result, setResult] = useState(null);
  const [pageRequest, setPageRequest] = useState(null);
  const run = useEffectEvent((value, signal, before) => search(value, signal, before));
  const enabled = Boolean(scope && keyword);
  const current = enabled && result?.scope === scope && result.keyword === keyword && result.revision === revision ? result : null;

  useEffect(() => {
    setResult(null);
    setPageRequest(null);
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const page = await run(keyword, signal);
        if (!signal.aborted) setResult({ scope, keyword, revision, ...(Array.isArray(page) ? { items: page } : page) });
      } catch (failure) {
        if (!signal.aborted) setResult({ scope, keyword, revision, error: failure.message });
      }
    }, 220);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [enabled, scope, keyword, revision]);

  useEffect(() => {
    if (!enabled || !pageRequest || pageRequest.scope !== scope || pageRequest.keyword !== keyword || pageRequest.revision !== revision) return;
    const controller = new AbortController();
    async function loadPage() {
      try {
        const page = await run(keyword, controller.signal, pageRequest.before);
        if (controller.signal.aborted) return;
        setResult((previous) => ({
          ...previous, items: [...previous.items, ...page.items],
          nextBefore: page.nextBefore === pageRequest.before ? null : page.nextBefore,
          pageError: undefined,
        }));
      } catch (failure) {
        if (!controller.signal.aborted) setResult((previous) => ({ ...previous, pageError: failure.message }));
      } finally {
        if (!controller.signal.aborted) setPageRequest(null);
      }
    }
    loadPage();
    return () => controller.abort();
  }, [enabled, pageRequest, scope, keyword, revision]);

  return {
    items: current?.items ?? [], error: current?.error, pending: enabled && !current,
    hasMore: current?.nextBefore != null, loadingMore: Boolean(current && pageRequest), pageError: current?.pageError,
    loadMore() {
      if (current?.nextBefore != null) {
        setPageRequest((request) => request ?? { scope, keyword, revision, before: current.nextBefore });
      }
    },
  };
}
