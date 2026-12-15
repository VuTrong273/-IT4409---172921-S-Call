import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { getSession } from '../../../lib/session.js';

const undoDuration = 8000;
const retryDelay = 3000;

function readPending(prefix) {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(prefix)).flatMap((key) => {
      const entry = JSON.parse(localStorage.getItem(key));
      return entry?.conversationId && Number.isFinite(entry.expiresAt) ? [entry] : [];
    });
  } catch {
    return [];
  }
}

export default function usePendingMessageDeletions(userId, commit) {
  const prefix = `scall-delete:${userId}:`;
  const [pending, setPending] = useState(() => readPending(prefix));
  const [now, setNow] = useState(Date.now);
  const inFlight = useRef(new Set());
  const run = useEffectEvent(commit);

  function remove(entry) {
    try { localStorage.removeItem(prefix + entry.id); } catch { /* Browser storage unavailable. */ }
    setPending((current) => current.filter((item) => item.id !== entry.id));
  }

  const syncOtherTabs = useEffectEvent((event) => {
    if (event.key === null) {
      setPending(readPending(prefix));
      return;
    }
    if (!event.key.startsWith(prefix)) return;
    setPending((current) => {
      const rest = current.filter((item) => prefix + item.id !== event.key);
      try {
        const entry = JSON.parse(event.newValue);
        return entry ? [...rest, entry] : rest;
      } catch { return rest; }
    });
  });

  useEffect(() => {
    const onStorage = (event) => syncOtherTabs(event);
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!pending.length || !userId) return;
    let timer;
    function schedule(delay) { timer = setTimeout(flush, delay); }
    function flush() {
      if (getSession()?.user?.id !== userId) return;
      const time = Date.now();
      setNow(time);
      for (const entry of pending) {
        if (entry.expiresAt > time || inFlight.current.has(entry.id)) continue;
        inFlight.current.add(entry.id);
        run(entry).then((finished) => {
          if (finished) remove(entry);
        }).finally(() => inFlight.current.delete(entry.id));
      }
      const nextDeadline = Math.min(...pending.filter((entry) => entry.expiresAt > time).map((entry) => entry.expiresAt));
      schedule(Math.min(retryDelay, nextDeadline - time));
    }
    schedule(Math.max(0, Math.min(...pending.map((entry) => entry.expiresAt)) - Date.now()));
    return () => clearTimeout(timer);
  }, [pending, userId]);

  return {
    pending,
    undoable: pending.filter((entry) => entry.expiresAt > now),
    enqueue(operation) {
      const time = Date.now();
      const entry = { ...operation, id: crypto.getRandomValues(new Uint32Array(4)).join('-'), expiresAt: time + undoDuration };
      try { localStorage.setItem(prefix + entry.id, JSON.stringify(entry)); } catch { /* Keep the operation in memory. */ }
      setNow(time);
      setPending((current) => [...current, entry]);
    },
    undo(id) {
      const entry = pending.find((item) => item.id === id);
      if (entry?.expiresAt > Date.now() && !inFlight.current.has(id)) remove(entry);
    },
  };
}
