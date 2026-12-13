import { useEffect, useRef } from 'react';
import { openSocket } from '../../../lib/socket.js';
import { invalidateSession } from '../../../lib/api.js';

export default function useWorkspaceSocket(enabled, receive, socketRef) {
  const callback = useRef(receive);
  const localConnection = useRef(null);
  const connection = socketRef ?? localConnection;
  useEffect(() => { callback.current = receive; }, [receive]);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let connecting = false;
    let timer;
    let delay = 1000;
    function terminate() {
      stopped = true;
      clearTimeout(timer);
      connection.current?.ws.close();
      connection.current = null;
      invalidateSession();
    }
    function reconnect() {
      if (stopped || !navigator.onLine || timer || connection.current) return;
      timer = setTimeout(() => {
        timer = null;
        connect();
      }, delay);
      delay = Math.min(delay * 2, 15000);
    }
    function disconnect() {
      const current = connection.current;
      if (!current) return;
      connection.current = null;
      callback.current?.({ type: 'workspace.disconnected' });
      current.ws.close();
    }
    async function connect() {
      if (stopped || connecting || !navigator.onLine || connection.current) return;
      connecting = true;
      try {
        const next = await openSocket((event) => {
          if (stopped || connection.current !== next) return;
          if (event.type === 'session.terminated') terminate();
          else {
            if (event.type === 'connection.ready') {
              delay = 1000;
              callback.current?.({ type: 'workspace.connected' });
            }
            callback.current?.(event);
          }
        });
        if (stopped || !navigator.onLine) { next.ws.close(); return; }
        connection.current = next;
        next.ws.addEventListener('close', (event) => {
          if (stopped || connection.current !== next) return;
          if (event.code === 4002) terminate();
          else {
            disconnect();
            reconnect();
          }
        });
      } catch {
        reconnect();
      } finally {
        connecting = false;
      }
    }
    function onOffline() {
      clearTimeout(timer);
      timer = null;
      disconnect();
    }
    function onOnline() {
      clearTimeout(timer);
      timer = null;
      connect();
    }
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      connection.current?.ws.close();
      connection.current = null;
    };
  }, [enabled, connection]);
  return connection;
}
