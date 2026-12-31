(() => {
  'use strict';

  const tracks = new WeakMap();
  const peerRefs = new Set();
  const nativeStop = MediaStreamTrack.prototype.stop;
  const nativeClone = MediaStreamTrack.prototype.clone;
  const nativeStreamClone = MediaStream.prototype.clone;
  const nativeGetUserMedia = MediaDevices.prototype.getUserMedia;
  let audioContext;

  function registerTrack(track, session) {
    tracks.set(track, session);
    session.outputs.add(track);
    Object.defineProperties(track, {
      label: { get: () => session.source.label },
      getSettings: { value: () => ({ ...session.source.getSettings(), ...session.settings?.() }) },
      getConstraints: { value: () => session.source.getConstraints() },
      getCapabilities: { value: () => session.source.getCapabilities() },
      applyConstraints: { value: constraints => session.source.applyConstraints(constraints) },
      stop: { value: () => {
        nativeStop.call(track);
        session.outputs.delete(track);
        if (!session.outputs.size) finish(session);
      } },
      clone: { value: () => {
        const copy = nativeClone.call(track);
        return copy.readyState === 'live' ? registerTrack(copy, session) : copy;
      } }
    });
    return track;
  }

  function finish(session) {
    if (session.closed) return;
    session.closed = true;
    nativeStop.call(session.source);
    for (const track of session.outputs) {
      nativeStop.call(track);
      track.dispatchEvent(new Event('ended'));
    }
    session.outputs.clear();
    session.dispose();
  }

  MediaStream.prototype.clone = function () {
    const originals = this.getTracks();
    if (!originals.some(track => tracks.has(track))) return nativeStreamClone.call(this);
    return new MediaStream(originals.map(track => track.clone()));
  };

  const seenPeers = new WeakSet();
  for (const name of ['addTrack', 'addTransceiver']) {
    const nativeMethod = RTCPeerConnection.prototype[name];
    RTCPeerConnection.prototype[name] = function (...args) {
      const result = nativeMethod.apply(this, args);
      if (!seenPeers.has(this)) {
        seenPeers.add(this);
        peerRefs.add(new WeakRef(this));
      }
      return result;
    };
  }

  function sending(kind, connectedOnly) {
    const sessions = new Set();
    for (const ref of peerRefs) {
      const peer = ref.deref();
      if (!peer || peer.connectionState === 'closed') {
        peerRefs.delete(ref);
        continue;
      }
      if (connectedOnly && peer.connectionState !== 'connected') continue;
      for (const { sender, currentDirection } of peer.getTransceivers()) {
        const track = sender.track;
        if (track?.kind !== kind || track.readyState !== 'live' || !track.enabled) continue;
        const session = tracks.get(track);
        if (!session || session.source.muted || session.closed) continue;
        if (connectedOnly && !['sendonly', 'sendrecv'].includes(currentDirection)) continue;
        const encodings = sender.getParameters().encodings;
        if (encodings?.length && encodings.every(encoding => encoding.active === false)) continue;
        sessions.add(session);
      }
    }
    return sessions;
  }

  function resumeAudio() {
    if (audioContext?.state === 'suspended') audioContext.resume().catch(() => {});
  }
  document.addEventListener('pointerdown', resumeAudio, true);
  document.addEventListener('keydown', resumeAudio, true);

  function prepareAudio() {
    audioContext ??= new AudioContext({ latencyHint: 'interactive' });
    resumeAudio();
  }

  function makeAudioSession(source) {
    prepareAudio();
    const mic = audioContext.createMediaStreamSource(new MediaStream([source]));
    const out = audioContext.createMediaStreamDestination();
    const cues = audioContext.createGain();
    out.channelCount = 1;
    mic.connect(out);
    cues.connect(out);
    return {
      source, outputs: new Set(), output: out.stream.getAudioTracks()[0], cues,
      dispose() {
        mic.disconnect();
        cues.disconnect();
      }
    };
  }

  function meetMicrophoneIsOn() {
    const controls = document.querySelectorAll('button[aria-label], [role="button"][aria-label]');
    let on = false;
    for (const control of controls) {
      if (!control.getClientRects().length) continue;
      const label = control.getAttribute('aria-label').trim();
      if (/^(?:turn on|unmute)(?: your)? microphon[eé]\b/i.test(label)) return false;
      if (/^(?:turn off|mute)(?: your)? microphon[eé]\b/i.test(label)) on = true;
    }
    return on;
  }

  function playCue(hiding, playLocally) {
    if (audioContext?.state !== 'running') return 'skipped';
    const destinations = meetMicrophoneIsOn() ? sending('audio', true) : new Set();
    const sent = destinations.size > 0;
    if (!sent && !playLocally) return 'skipped';

    const context = audioContext;
    const duration = hiding ? 0.34 : 0.16;
    const noise = context.createBufferSource();
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    noise.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = hiding ? 'bandpass' : 'lowpass';
    const envelope = context.createGain();
    noise.connect(filter).connect(envelope);
    for (const session of destinations) envelope.connect(session.cues);
    const speaker = playLocally ? context.createGain() : null;
    if (speaker) {
      speaker.gain.value = 0.34;
      envelope.connect(speaker).connect(context.destination);
    }

    const now = context.currentTime;
    filter.frequency.setValueAtTime(hiding ? 2300 : 1200, now);
    filter.frequency.exponentialRampToValueAtTime(hiding ? 280 : 200, now + duration);
    filter.Q.value = hiding ? 0.8 : 0.5;
    envelope.gain.setValueAtTime(0.001, now);
    envelope.gain.exponentialRampToValueAtTime(hiding ? 0.32 : 0.46, now + (hiding ? 0.045 : 0.008));
    envelope.gain.exponentialRampToValueAtTime(0.001, now + duration);
    const guard = sent ? setInterval(() => {
      const active = meetMicrophoneIsOn() ? sending('audio', true) : new Set();
      for (const session of destinations) {
        if (active.has(session)) continue;
        try { envelope.disconnect(session.cues); } catch {}
        destinations.delete(session);
      }
      if (!destinations.size) clearInterval(guard);
    }, 30) : undefined;
    noise.onended = () => {
      clearInterval(guard);
      noise.disconnect();
      filter.disconnect();
      envelope.disconnect();
      speaker?.disconnect();
    };
    noise.start(now);
    noise.stop(now + duration);
    return sent ? 'sent' : 'local';
  }

  let cameraNumber = 0;
  const cameras = new Set();

  function updateCameraStatus() {
    if (!cameras.size) return;
    const active = sending('video', false);
    const available = [...cameras].filter(camera =>
      !camera.source.muted && [...camera.outputs].some(track => track.enabled));
    const selected = available.findLast(camera => active.has(camera)) ?? available.at(-1);
    for (const camera of cameras) {
      camera.bridge.toggleAttribute('data-active', camera === selected);
      if (camera !== selected) {
        camera.bridge.removeAttribute('data-reaction');
        camera.restore();
      }
    }
  }

  let cameraMonitor;
  function makeVideoSession(source) {
    const bridge = document.createElement('div');
    bridge.dataset.meetInvisibilityCamera = String(++cameraNumber);
    bridge.dataset.device = source.getSettings().deviceId ?? '';
    bridge.hidden = true;
    bridge.style.setProperty('display', 'none', 'important');

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = new MediaStream([source]);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Canvas 2D is unavailable');
    bridge.append(video, canvas);
    const settings = source.getSettings();
    function setSize(width, height) {
      const scale = Math.min(1, 1280 / width, 720 / height);
      canvas.width = Math.max(2, Math.round(width * scale));
      canvas.height = Math.max(2, Math.round(height * scale));
    }
    setSize(settings.width || 640, settings.height || 480);
    const frameRate = Math.min(settings.frameRate || 30, 30);
    const output = canvas.captureStream(frameRate).getVideoTracks()[0];
    const paintRaw = () => {
      if (video.readyState >= 2 && !source.muted) {
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
      } else {
        context.fillStyle = '#000';
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      output.requestFrame();
    };
    const restore = () => {
      if (!bridge.hasAttribute('data-hidden')) return;
      bridge.removeAttribute('data-hidden');
      paintRaw();
    };

    let callback;
    let lastFrame = 0;
    let inputWidth = 0;
    let inputHeight = 0;
    let reactionFrameAt = -Infinity;
    function frame(now) {
      callback = video.requestVideoFrameCallback(frame);
      if (video.videoWidth !== inputWidth || video.videoHeight !== inputHeight) {
        inputWidth = video.videoWidth;
        inputHeight = video.videoHeight;
        bridge.removeAttribute('data-reaction');
        restore();
        setSize(inputWidth || 640, inputHeight || 480);
        bridge.dataset.geometry = `${inputWidth}x${inputHeight}`;
      }
      if (now - lastFrame < 1000 / frameRate - 2) return;
      lastFrame = now;
      if (now - reactionFrameAt > 1500) bridge.removeAttribute('data-reaction');
      if (!bridge.hasAttribute('data-hidden') && !bridge.hasAttribute('data-reaction')) paintRaw();
    }

    const session = {
      bridge, source, output, outputs: new Set(), restore,
      settings: () => ({
        width: canvas.width, height: canvas.height,
        aspectRatio: canvas.width / canvas.height, frameRate
      }),
      dispose() {
        video.cancelVideoFrameCallback(callback);
        video.pause();
        video.srcObject = null;
        bridge.remove();
        cameras.delete(session);
        if (!cameras.size) {
          clearInterval(cameraMonitor);
          cameraMonitor = undefined;
        }
      }
    };
    bridge.addEventListener('meet-invisibility-frame', () => {
      if (!bridge.hasAttribute('data-active')) return;
      if (bridge.hasAttribute('data-reaction')) reactionFrameAt = performance.now();
      if (bridge.hasAttribute('data-hidden') || bridge.hasAttribute('data-reaction')) output.requestFrame();
    });
    bridge.addEventListener('meet-invisibility-restore', restore);
    bridge.addEventListener('meet-invisibility-prepare-audio', () => {
      if (navigator.userActivation.isActive) prepareAudio();
    });
    bridge.addEventListener('meet-invisibility-cue', event => {
      if (!bridge.hasAttribute('data-active')) return;
      const hiding = event.detail === 'hide';
      if (!hiding && event.detail !== 'restore') return;
      bridge.dataset.lastCue = playCue(hiding, !bridge.hasAttribute('data-quiet-cues'));
    });
    source.addEventListener('mute', () => { restore(); paintRaw(); updateCameraStatus(); });
    source.addEventListener('unmute', updateCameraStatus);
    cameras.add(session);
    cameraMonitor ??= setInterval(updateCameraStatus, 250);
    document.documentElement.append(bridge);
    video.play().catch(() => {});
    callback = video.requestVideoFrameCallback(frame);
    paintRaw();
    return session;
  }

  MediaDevices.prototype.getUserMedia = async function (...args) {
    const stream = await nativeGetUserMedia.apply(this, args);
    for (const source of stream.getTracks()) {
      try {
        const session = source.kind === 'video' ? makeVideoSession(source) : makeAudioSession(source);
        source.addEventListener('ended', () => finish(session), { once: true });
        const replacement = registerTrack(session.output, session);
        stream.removeTrack(source);
        stream.addTrack(replacement);
      } catch (error) {
        console.warn('[Meet Invisibility] Using the original track:', error);
      }
    }
    updateCameraStatus();
    return stream;
  };

  document.addEventListener('keydown', event => {
    if (!event.isTrusted || !event.altKey || !event.shiftKey || event.code !== 'KeyI' || event.repeat) return;
    const hidden = [...cameras].filter(camera => camera.bridge.hasAttribute('data-hidden'));
    if (!hidden.length) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    for (const camera of hidden) {
      camera.restore();
      camera.bridge.dispatchEvent(new CustomEvent('meet-invisibility-cue', { detail: 'restore' }));
    }
  }, true);
})();
