import { useEffect, useState } from 'react';

const RING_TIMEOUT = 30_000;
const OUTGOING_CONNECT_DELAY = 1800;
const initial = { current: null, history: [] };

export default function usePreviewCalls() {
  const [state, setState] = useState(initial);
  const { current, history } = state;

  function start(person, type, direction = 'outgoing') {
    if (!person || person.type === 'group') return;
    const createdAt = Date.now();
    setState((previous) => {
      if (previous.current && previous.current.phase !== 'ended') return previous;
      return { ...previous, current: {
        id: 'call-' + createdAt + '-' + Math.random().toString(36).slice(2),
        person, type, direction, createdAt, phase: 'ringing',
        mic: true,
      } };
    });
  }

  function accept(expectedId = current?.id) {
    const connectedAt = Date.now();
    setState((previous) => previous.current?.phase === 'ringing' && previous.current.id === expectedId
      ? { ...previous, current: { ...previous.current, phase: 'active', connectedAt } }
      : previous);
  }

  function finish(result, expectedId = current?.id) {
    const endedAt = Date.now();
    setState((previous) => {
      const call = previous.current;
      if (!call || call.id !== expectedId || call.phase === 'ended') return previous;
      if (result === 'missed' && call.phase !== 'ringing') return previous;
      const duration = call.connectedAt ? Math.floor((endedAt - call.connectedAt) / 1000) : 0;
      const ended = { ...call, phase: 'ended', result, duration, endedAt };
      return { current: ended, history: [ended, ...previous.history] };
    });
  }

  useEffect(() => {
    if (current?.phase !== 'ringing') return;
    if (current.direction === 'outgoing') {
      const timer = setTimeout(() => accept(current.id), Math.max(0, current.createdAt + OUTGOING_CONNECT_DELAY - Date.now()));
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => finish('missed', current.id), Math.max(0, current.createdAt + RING_TIMEOUT - Date.now()));
    return () => clearTimeout(timer);
  }, [current?.id, current?.phase, current?.createdAt, current?.direction]);

  function toggle(control) {
    setState((previous) => previous.current?.phase === 'active'
      ? { ...previous, current: { ...previous.current, [control]: !previous.current[control] } }
      : previous);
  }

  function dismiss() {
    setState((previous) => previous.current?.phase === 'ended' ? { ...previous, current: null } : previous);
  }

  return { current, history, start, accept, finish, toggle, dismiss };
}
