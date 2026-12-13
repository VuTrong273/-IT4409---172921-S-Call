import { useEffect, useRef } from 'react';
import incomingSound from './sounds/incoming.wav';
import ringingSound from './sounds/ringing.wav';
import waitingSound from './sounds/waiting.wav';

const tones = { waiting: waitingSound, ringing: ringingSound, incoming: incomingSound };
const RING_CYCLE_SECONDS = 3.2;

function loadTone(audio, cache, key) {
  if (!cache.has(key)) {
    const clip = fetch(tones[key]).then((response) => {
      if (!response.ok) throw new Error('Could not load call sound.');
      return response.arrayBuffer();
    }).then(async (bytes) => {
      const decoded = await audio.decodeAudioData(bytes);
      if (key === 'waiting') return decoded;
      const loop = audio.createBuffer(decoded.numberOfChannels, Math.round(RING_CYCLE_SECONDS * decoded.sampleRate), decoded.sampleRate);
      for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
        loop.copyToChannel(decoded.getChannelData(channel), channel);
      }
      return loop;
    }).catch((error) => {
      cache.delete(key);
      throw error;
    });
    cache.set(key, clip);
  }
  return cache.get(key);
}

export default function useCallTone(call, enabled, socket) {
  const context = useRef(null);
  const buffers = useRef(new Map());
  const tone = enabled && (call?.phase === 'waiting' ? 'waiting' : call?.phase === 'ringing'
    ? (call.direction === 'incoming' ? 'incoming' : 'ringing') : null);
  const ringAudioAt = tone !== 'waiting' ? call?.ringAudioAt : undefined;

  function enableAudio() {
    if (!window.AudioContext) return;
    try {
      context.current ??= new AudioContext();
      context.current.resume().catch(() => {});
    } catch { /* The browser can prevent playback before user interaction. */ }
  }

  useEffect(() => {
    if (!enabled) return;
    window.addEventListener('pointerdown', enableAudio, { once: true });
    window.addEventListener('keydown', enableAudio, { once: true });
    return () => {
      window.removeEventListener('pointerdown', enableAudio);
      window.removeEventListener('keydown', enableAudio);
      context.current?.close().catch(() => {});
      context.current = null;
      buffers.current = new Map();
    };
  }, [enabled]);

  useEffect(() => {
    if (!tone) return;
    enableAudio();
    const audio = context.current;
    if (!audio) return;
    const cache = buffers.current;
    let canceled = false;
    let clip;
    let source;
    function stop() {
      if (!source) return;
      source.stop();
      source.disconnect();
      source = undefined;
    }
    function play() {
      if (canceled || !clip) return;
      if (audio.state !== 'running') { stop(); return; }
      if (source) return;
      const now = socket?.current?.serverNow?.() ?? Date.now();
      const elapsed = Number.isFinite(ringAudioAt) ? (now - ringAudioAt) / 1000 : 0;
      source = audio.createBufferSource();
      source.buffer = clip;
      source.loop = true;
      source.connect(audio.destination);
      source.start(audio.currentTime + Math.max(0, -elapsed), Math.max(0, elapsed) % clip.duration);
    }
    audio.addEventListener('statechange', play);
    if (tone === 'waiting') loadTone(audio, cache, 'ringing').catch(() => {});
    loadTone(audio, cache, tone).then((buffer) => {
      clip = buffer;
      play();
    }).catch(() => {});
    return () => {
      canceled = true;
      audio.removeEventListener('statechange', play);
      stop();
    };
  }, [tone, ringAudioAt, socket]);
  return enableAudio;
}
