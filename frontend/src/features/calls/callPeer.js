import { api } from '../../lib/api.js';

export default function createCallPeer({ outgoing, signal, onStreams, onFailure }) {
  let closed = false;
  let audio;
  let video;
  const pendingIce = [];
  const remote = {};
  const ready = api('/calls/ice-servers').then(({ iceServers }) => {
    if (closed) return null;
    const peer = new RTCPeerConnection({ iceServers });
    if (outgoing) {
      audio = peer.addTransceiver('audio', { direction: 'sendrecv' }).sender;
      video = peer.addTransceiver('video', { direction: 'sendrecv' }).sender;
    }
    peer.onicecandidate = ({ candidate }) => signal('call.ice_candidate', { candidate: candidate?.toJSON() ?? null });
    peer.ontrack = ({ track }) => {
      remote[track.kind] = new MediaStream([track]);
      onStreams({ ...remote });
    };
    peer.onconnectionstatechange = () => { if (peer.connectionState === 'failed') onFailure(); };
    return peer;
  });
  // A callee may not receive an offer until after ICE configuration is loaded.
  ready.catch(() => { if (!closed) onFailure(); });

  let queue = Promise.resolve();
  function serialize(work) {
    const result = queue.then(async () => {
      const peer = await ready;
      if (peer && !closed) await work(peer);
    });
    queue = result.catch(() => { if (!closed) onFailure(); });
    return queue;
  }

  function description(type, sdp) {
    return serialize(async (peer) => {
      await peer.setRemoteDescription({ type, sdp });
      if (!outgoing) {
        for (const transceiver of peer.getTransceivers()) {
          transceiver.direction = 'sendrecv';
          if (transceiver.receiver.track.kind === 'audio') audio = transceiver.sender;
          else if (transceiver.receiver.track.kind === 'video') video = transceiver.sender;
        }
      }
      for (const candidate of pendingIce.splice(0)) await peer.addIceCandidate(candidate);
      if (type === 'offer') {
        await peer.setLocalDescription(await peer.createAnswer());
        signal('call.answer', { sdp: peer.localDescription.sdp });
      }
    });
  }

  return {
    offer: () => serialize(async (peer) => {
      await peer.setLocalDescription(await peer.createOffer());
      signal('call.offer', { sdp: peer.localDescription.sdp });
    }),
    description,
    ice: (candidate) => serialize(async (peer) => {
      if (peer.remoteDescription) await peer.addIceCandidate(candidate);
      else pendingIce.push(candidate);
    }),
    tracks: (audioTrack, videoTrack) => serialize(async () => {
      await Promise.all([audio?.replaceTrack(audioTrack ?? null), video?.replaceTrack(videoTrack ?? null)]);
    }),
    close() {
      closed = true;
      ready.then((peer) => peer?.close(), () => {});
    },
  };
}
