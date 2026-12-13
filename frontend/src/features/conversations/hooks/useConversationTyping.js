import { useCallback, useEffect, useRef, useState } from 'react';

const REFRESH_INTERVAL = 1_200;
const IDLE_TIMEOUT = 2_500;
const RECEIVE_TIMEOUT = 6_000;

export default function useConversationTyping(socket, conversationId, myId) {
  const outgoing = useRef(null);
  const receivedTimers = useRef(new Map());
  const [received, setReceived] = useState({});

  const stopTyping = useCallback(() => {
    const previous = outgoing.current;
    if (!previous) return;
    clearTimeout(previous.timer);
    outgoing.current = null;
    if (previous.connection.ws.readyState === WebSocket.OPEN) {
      previous.connection.send('typing.update', { conversationId: previous.conversationId, isTyping: false });
    }
  }, []);

  useEffect(() => stopTyping, [conversationId, stopTyping]);
  useEffect(() => {
    const timers = receivedTimers.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  function updateTyping(value) {
    if (!value.trim()) {
      stopTyping();
      return;
    }
    const connection = socket.current;
    if (!conversationId || connection?.ws.readyState !== WebSocket.OPEN) return;
    if (outgoing.current?.conversationId !== conversationId || outgoing.current.connection !== connection) {
      stopTyping();
      outgoing.current = { conversationId, connection, sentAt: null };
    }
    const entry = outgoing.current;
    const now = performance.now();
    if (entry.sentAt === null || now - entry.sentAt >= REFRESH_INTERVAL) {
      connection.send('typing.update', { conversationId, isTyping: true });
      entry.sentAt = now;
    }
    clearTimeout(entry.timer);
    entry.timer = setTimeout(stopTyping, IDLE_TIMEOUT);
  }

  function receiveTyping({ conversationId: id, userId, isTyping }) {
    if (userId === myId) return;
    const key = `${id}:${userId}`;
    const timers = receivedTimers.current;
    clearTimeout(timers.get(key));
    function remove() {
      timers.delete(key);
      setReceived((current) => {
        if (!current[key]) return current;
        const next = { ...current };
        delete next[key];
        return next;
      });
    }
    if (!isTyping) {
      remove();
      return;
    }
    timers.set(key, setTimeout(remove, RECEIVE_TIMEOUT));
    setReceived((current) => current[key] ? current : { ...current, [key]: { id, userId } });
  }

  const typingUsers = Object.values(received).filter((entry) => entry.id === conversationId).map((entry) => entry.userId);
  return { receiveTyping, updateTyping, stopTyping, typingUsers };
}
