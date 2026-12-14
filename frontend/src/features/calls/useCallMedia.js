import { useEffect, useEffectEvent, useRef, useState } from 'react';

function release(capture) {
  capture?.stream?.getTracks().forEach((track) => track.stop());
}

export default function useCallMedia(active, autoCamera, mediaWindow) {
  const requests = useRef({});
  const [streams, setStreams] = useState({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => () => {
    Object.values(requests.current).forEach(release);
    requests.current = {};
  }, [active]);

  function stop(kind) {
    const capture = requests.current[kind];
    delete requests.current[kind];
    release(capture);
    setStreams((current) => ({ ...current, [kind]: null }));
  }

  async function toggle(kind, event) {
    const existing = requests.current[kind];
    setError('');
    if (existing?.stream) { stop(kind); return; }
    if (!active || Object.values(requests.current).some((capture) => !capture.stream)) return;

    // The popup owns the click and the user activation for the screen picker.
    const ownerWindow = event?.currentTarget.ownerDocument.defaultView ?? mediaWindow;
    const devices = ownerWindow.navigator.mediaDevices;
    const camera = kind === 'camera';
    const method = camera ? 'getUserMedia' : 'getDisplayMedia';
    if (!devices?.[method]) {
      setError(ownerWindow.isSecureContext
        ? (camera ? 'Trình duyệt không hỗ trợ camera.' : 'Trình duyệt không hỗ trợ chia sẻ màn hình.')
        : 'Hãy mở S-Call qua HTTPS hoặc localhost để dùng camera và chia sẻ màn hình.');
      return;
    }

    const capture = {};
    requests.current[kind] = capture;
    setPending(true);
    try {
      capture.stream = await devices[method]({ video: true, audio: false });
      if (requests.current[kind] !== capture) { release(capture); return; }
      const [track] = capture.stream.getVideoTracks();
      if (!track || track.readyState === 'ended') throw new Error('Capture has no live video track.');
      track.addEventListener('ended', () => {
        if (requests.current[kind] === capture) stop(kind);
      }, { once: true });
      setStreams((current) => ({ ...current, [kind]: capture.stream }));
      setPending(false);
    } catch (cause) {
      if (requests.current[kind] !== capture) return;
      delete requests.current[kind];
      release(capture);
      setPending(false);
      if (camera || cause.name !== 'NotAllowedError') {
        setError(camera ? 'Không mở được camera. Hãy kiểm tra thiết bị và quyền truy cập.' : 'Không thể chia sẻ màn hình. Vui lòng thử lại.');
      }
    }
  }

  const startPreview = useEffectEvent(() => { toggle('camera'); });
  useEffect(() => { if (autoCamera) startPreview(); }, [autoCamera]);

  return { camera: streams.camera, screen: streams.screen, pending, error, toggle };
}
