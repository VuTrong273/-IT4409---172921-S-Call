import { useEffect, useRef } from 'react';
import messageSound from '../sounds/message-notification.mp3';

const minimumInterval = 0.8;

export default function useMessageNotificationTone() {
  const context = useRef(null);
  const clip = useRef(null);
  const lastPlayedAt = useRef(-Infinity);

  useEffect(() => {
    if (!window.AudioContext) return;
    const controller = new AbortController();
    let loading = false;

    function enableAudio() {
      try {
        const audio = context.current ??= new AudioContext();
        if (audio.state !== 'running') audio.resume().catch(() => {});
        if (clip.current || loading) return;
        loading = true;
        fetch(messageSound, { signal: controller.signal }).then((response) => {
          if (!response.ok) throw new Error('Could not load message notification sound.');
          return response.arrayBuffer();
        }).then((bytes) => audio.decodeAudioData(bytes)).then((buffer) => {
          if (!controller.signal.aborted) clip.current = buffer;
        }).catch(() => {
          loading = false;
        });
      } catch { /* Audio may be unavailable until the user interacts with the page. */ }
    }

    window.addEventListener('pointerdown', enableAudio);
    window.addEventListener('keydown', enableAudio);
    return () => {
      controller.abort();
      window.removeEventListener('pointerdown', enableAudio);
      window.removeEventListener('keydown', enableAudio);
      context.current?.close().catch(() => {});
      context.current = null;
      clip.current = null;
      lastPlayedAt.current = -Infinity;
    };
  }, []);

  return function playMessageTone() {
    const audio = context.current;
    const buffer = clip.current;
    if (audio?.state !== 'running' || !buffer) return false;
    const now = audio.currentTime;
    if (now - lastPlayedAt.current < Math.max(minimumInterval, buffer.duration)) return true;

    try {
      const tone = audio.createBufferSource();
      tone.buffer = buffer;
      tone.connect(audio.destination);
      tone.onended = () => tone.disconnect();
      tone.start(now);
      lastPlayedAt.current = now;
      return true;
    } catch {
      return false;
    }
  };
}
