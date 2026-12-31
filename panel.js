(() => {
  'use strict';

  const host = document.createElement('div');
  host.id = 'meet-invisibility-panel';
  const shadow = host.attachShadow({ mode: 'open' });
  const stylesheet = new CSSStyleSheet();
  stylesheet.replaceSync(`
    :host { position: fixed; inset: 14px auto auto 14px; z-index: 2147483647;
      font: 14px/1.45 system-ui, sans-serif; color: #f3f8f6; color-scheme: dark; }
    button, input { font: inherit; }
    button { cursor: pointer; background: #263931; color: #f3f8f6; border: 1px solid #5c7569;
      border-radius: 8px; padding: 7px 11px; }
    button:disabled { opacity: .5; cursor: default; }
    button:focus-visible, input:focus-visible { outline: 2px solid #aef5cc; outline-offset: 2px; }
    #launcher { border-radius: 20px; background: #172620; box-shadow: 0 3px 14px #0006; }
    #launcher[data-hidden] { background: #aef5cc; color: #10351f; font-weight: 700; }
    #panel { width: min(305px, calc(100vw - 64px)); margin-top: 8px; padding: 14px;
      background: #14221d; border: 1px solid #4b6558; border-radius: 12px; box-shadow: 0 10px 30px #0008;
      max-height: calc(100vh - 96px); overflow-y: auto; }
    h2 { font-size: 16px; margin: 0 0 6px; }
    p { margin: 0 0 10px; }
    #status { color: #aef5cc; }
    .controls { display: flex; flex-wrap: wrap; gap: 7px; margin-bottom: 9px; }
    #toggle { background: #aef5cc; color: #10351f; font-weight: 700; }
    label { display: flex; align-items: center; gap: 7px; margin-bottom: 9px; }
    .help { font-size: 12px; color: #c7dbd0; }
    .help:last-child { margin-bottom: 0; }
    details { margin: 10px 0; }
    summary { cursor: pointer; margin-bottom: 7px; font-weight: 650; }
    .reactions { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; }
    .reactions button { font-size: 12px; padding: 6px 3px; }
    kbd { font: inherit; font-weight: 650; }
  `);
  shadow.adoptedStyleSheets = [stylesheet];

  function element(tag, text, parent) {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  }

  const launcher = element('button', 'Invisibility', shadow);
  launcher.id = 'launcher';
  launcher.setAttribute('aria-controls', 'panel');
  launcher.setAttribute('aria-expanded', 'false');
  const panel = element('section', '', shadow);
  panel.id = 'panel';
  panel.hidden = true;
  const title = element('h2', 'Meet Invisibility', panel);
  title.id = 'invisibility-title';
  panel.setAttribute('aria-labelledby', title.id);
  const status = element('p', 'Turn on your Meet camera.', panel);
  status.id = 'status';
  status.setAttribute('role', 'status');
  const controls = element('div', '', panel);
  controls.className = 'controls';
  const capture = element('button', 'Capture empty room', controls);
  capture.disabled = true;
  const toggle = element('button', 'Go invisible', controls);
  toggle.id = 'toggle';
  toggle.disabled = true;
  const label = element('label', '', panel);
  const gestures = element('input', '', label);
  gestures.type = 'checkbox';
  gestures.checked = true;
  element('span', 'Ninja pose detection', label);
  const reactionLabel = element('label', '', panel);
  const reactionGestures = element('input', '', reactionLabel);
  reactionGestures.type = 'checkbox';
  reactionGestures.checked = true;
  element('span', 'Reaction gestures', reactionLabel);
  const soundLabel = element('label', '', panel);
  const localSound = element('input', '', soundLabel);
  localSound.type = 'checkbox';
  localSound.checked = true;
  element('span', 'Play sounds on this device', soundLabel);
  const picker = element('details', '', panel);
  element('summary', 'Video reactions', picker);
  element('p', 'Click a reaction or hold its gesture. Lower your hands before repeating.', picker).className = 'help';
  const reactionButtons = element('div', '', picker);
  reactionButtons.className = 'reactions';
  element('p', 'With one hand near your chin, hold your index and middle fingers together and upright. Curl the other fingers. Hold for half a second, then lower your hand before repeating.', panel).className = 'help';
  element('p', 'Press Alt + Shift + I to restore your camera. Other participants hear the cues through your unmuted Meet microphone.', panel).className = 'help';

  launcher.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    launcher.setAttribute('aria-expanded', String(!panel.hidden));
  });
  document.documentElement.append(host);

  let camera, video, output, frameHandle;
  let tools, engine, loading, loadFailed, roomEffect, poseDetector, hold;
  let reactionTools, reactionHold, foreground, animation;
  let plate, plateKey, geometry, countdown, notice = '';
  let hidden = false;
  let fadeStartedAt = null;
  let lightingAt = -Infinity;
  let poseAt = -Infinity;
  let lastOutputAt = -Infinity;

  function keyForCamera() {
    const device = camera.dataset.device || camera.dataset.meetInvisibilityCamera;
    return `${device}|${camera.dataset.geometry}|${output.width}x${output.height}`;
  }

  function ready() {
    return video?.readyState >= 2 && video.videoWidth > 0 &&
      camera?.hasAttribute('data-active') && !!camera.dataset.geometry;
  }

  function send(name, detail) {
    camera.dispatchEvent(new CustomEvent(`meet-invisibility-${name}`, { detail }));
  }

  function refresh() {
    const current = !!ready();
    const calibrated = current && plate && plateKey === keyForCamera();
    capture.disabled = !current || hidden || !!countdown || !!loading;
    toggle.disabled = !calibrated || !!countdown || !engine;
    gestures.disabled = !!loading;
    for (const button of reactionButtons.children) button.disabled = !current || !!countdown || !engine;
    toggle.textContent = hidden ? 'Restore camera' : 'Go invisible';
    launcher.textContent = hidden ? 'Invisible · restore in panel' : 'Invisibility';
    launcher.toggleAttribute('data-hidden', hidden);
    const message = notice || (
      hidden ? 'Showing the captured room with matched lighting.' :
      loading ? 'Loading local vision models…' :
      !current ? 'Turn on your Meet camera.' :
      calibrated ? 'Room captured. Ready to go invisible.' :
      'Keep the camera fixed and capture the empty room.'
    );
    if (status.textContent !== message) status.textContent = message;
  }

  function cue(which, message) {
    camera.removeAttribute('data-last-cue');
    send('cue', which);
    const result = camera.dataset.lastCue;
    notice = result === 'sent' ? message :
      result === 'local' ? `${message} Sound played on this device.` : `${message} Sound skipped.`;
  }

  function restore(withCue = false) {
    if (!hidden) return;
    hidden = false;
    fadeStartedAt = null;
    if (camera) {
      send('restore');
      camera.removeAttribute('data-hidden');
      if (withCue) cue('restore', 'Camera restored.');
    }
    hold?.requireRelease();
    refresh();
  }

  function fail(error) {
    console.warn('[Meet Invisibility] Processing failed:', error);
    countdown = undefined;
    restore();
    stopReaction();
    notice = 'Processing stopped. Camera visible. Capture the room again to retry.';
    engine?.segmenter.close();
    engine?.hands.close();
    engine = undefined;
    loadFailed = true;
    plate = undefined;
    refresh();
  }

  function stopReaction() {
    animation = undefined;
    camera?.removeAttribute('data-reaction');
    if (notice.endsWith(' playing.')) notice = '';
  }

  function showReaction(kind, now) {
    if (!ready() || !engine || countdown) return;
    animation = new reactionTools.ReactionAnimation(kind, now);
    if (animation.behindPerson) foreground.updatedAt = -Infinity;
    camera.dataset.reaction = kind;
    send('frame');
    notice = `${reactionTools.reactions[kind][0]} playing.`;
    refresh();
  }

  function ensureEngine() {
    if (engine) return Promise.resolve(true);
    if (loading) return loading;
    loading = (async () => {
      try {
        [tools, reactionTools] = await Promise.all([
          import(chrome.runtime.getURL('effect.mjs')),
          import(chrome.runtime.getURL('reactions.mjs'))
        ]);
        engine = await tools.loadVision();
        roomEffect = new tools.RoomEffect();
        poseDetector = new tools.PoseDetector();
        foreground = new tools.ForegroundLayer();
        hold = new tools.PoseHold();
        reactionHold = new reactionTools.ReactionHold();
        if (!reactionButtons.children.length) {
          for (const [kind, [name, gesture]] of Object.entries(reactionTools.reactions)) {
            const button = element('button', name, reactionButtons);
            button.dataset.effect = kind;
            button.title = gesture;
            button.setAttribute('aria-label', `${name} — ${gesture}`);
            button.addEventListener('click', () => showReaction(kind, performance.now()));
          }
        }
        loadFailed = false;
        return true;
      } catch (error) {
        fail(error);
        return false;
      } finally {
        loading = undefined;
        refresh();
      }
    })();
    refresh();
    return loading;
  }

  function changeVisibility(now) {
    if (hidden) {
      restore(true);
      return;
    }
    if (!ready() || !engine || !plate || plateKey !== keyForCamera()) return;
    try {
      roomEffect.updateLighting(engine.segmenter, video, plate, now, true);
      roomEffect.draw(video, output, 0);
      fadeStartedAt = performance.now();
      hidden = true;
      camera.setAttribute('data-hidden', '');
      send('frame');
      lastOutputAt = lightingAt = fadeStartedAt;
      hold.requireRelease();
      cue('hide', 'Showing the captured room with matched lighting.');
      refresh();
    } catch (error) {
      fail(error);
    }
  }

  async function beginCapture() {
    if (!ready() || hidden || countdown || loading) return;
    send('prepare-audio');
    const originalCamera = camera;
    const originalKey = keyForCamera();
    notice = '';
    stopReaction();
    if (await ensureEngine() && ready() && camera === originalCamera && keyForCamera() === originalKey) {
      countdown = { end: performance.now() + 4000, key: originalKey };
    }
    refresh();
  }

  function updateCapture(now) {
    const remaining = Math.ceil((countdown.end - now) / 1000);
    if (!ready() || keyForCamera() !== countdown.key) {
      countdown = undefined;
      notice = 'Camera changed. Capture the empty room again.';
    } else if (remaining > 0) {
      notice = `Step out of frame. Capturing in ${remaining}…`;
    } else {
      const captured = roomEffect.capture(engine.segmenter, video, output, now);
      if (captured) {
        plate = captured;
        plateKey = countdown.key;
        hold = new tools.PoseHold();
        notice = '';
      } else {
        notice = 'A person was detected. Step fully out of frame and try again.';
      }
      countdown = undefined;
    }
    refresh();
  }

  function onFrame(now) {
    frameHandle = video.requestVideoFrameCallback(onFrame);
    if (!ready()) return;
    if (hidden && !camera.hasAttribute('data-hidden')) {
      notice = 'Camera restored.';
      restore();
    }
    const key = keyForCamera();
    if (geometry !== key) {
      geometry = key;
      refresh();
    }
    try {
      if (countdown) {
        updateCapture(now);
        return;
      }
      if (!engine) return;
      const calibrated = plate && plateKey === key;
      if (animation && (!animation.active(now) || !camera.hasAttribute('data-reaction'))) {
        stopReaction();
        refresh();
      }
      let drewFrame = false;
      if (hidden && calibrated && fadeStartedAt !== null) {
        const opacity = tools.roomOpacity(now - fadeStartedAt);
        roomEffect.draw(video, output, opacity);
        if (opacity === 1) fadeStartedAt = null;
        drewFrame = true;
      } else if (hidden && calibrated && (animation || now - lightingAt >= 145)) {
        if (now - lightingAt >= 145) {
          roomEffect.updateLighting(engine.segmenter, video, plate, now);
          lightingAt = now;
        }
        roomEffect.draw(video, output);
        drewFrame = true;
      }
      if (animation) {
        const context = output.getContext('2d');
        if (!drewFrame) context.drawImage(video, 0, 0, output.width, output.height);
        animation.draw(context, output.width, output.height, now);
        if (animation.behindPerson && !hidden) {
          foreground.draw(roomEffect, engine.segmenter, video, output, now, animation.kind === 'lasers');
        }
        drewFrame = true;
      }
      if (drewFrame) {
        send('frame');
        lastOutputAt = now;
      }
      const ninjaEnabled = gestures.checked && calibrated;
      if ((!ninjaEnabled && !reactionGestures.checked) || now - poseAt < 95) return;
      poseAt = now;
      const pose = poseDetector.read(engine.hands, video, now, reactionGestures.checked);
      if (ninjaEnabled && hold.update(pose.ninja, now)) {
        stopReaction();
        changeVisibility(now);
      }
      if (reactionGestures.checked) {
        const kind = reactionHold.update(pose.reaction, now);
        if (kind) showReaction(kind, now);
      }
    } catch (error) {
      fail(error);
    }
  }

  function monitor() {
    const activeCamera = document.querySelector('[data-meet-invisibility-camera][data-active]');
    if (activeCamera !== camera) {
      restore();
      stopReaction();
      if (video && frameHandle !== undefined) video.cancelVideoFrameCallback(frameHandle);
      countdown = undefined;
      notice = '';
      camera = activeCamera;
      video = camera?.querySelector('video');
      output = camera?.querySelector('canvas');
      camera?.toggleAttribute('data-quiet-cues', !localSound.checked);
      if (video) frameHandle = video.requestVideoFrameCallback(onFrame);
      hold?.requireRelease();
      if (reactionTools) reactionHold = new reactionTools.ReactionHold();
    }
    if (hidden && (!camera.hasAttribute('data-hidden') || performance.now() - lastOutputAt > 1500)) {
      notice = camera.hasAttribute('data-hidden')
        ? 'Camera restored. The processed feed was interrupted.'
        : 'Camera restored.';
      restore();
    }
    if (animation && !animation.active(performance.now())) stopReaction();
    if (ready() && reactionGestures.checked && !engine && !loading && !loadFailed) void ensureEngine();
    refresh();
  }

  capture.addEventListener('click', beginCapture);
  toggle.addEventListener('click', () => changeVisibility(performance.now()));
  gestures.addEventListener('change', () => hold?.requireRelease());
  reactionGestures.addEventListener('change', () => {
    if (reactionTools) reactionHold = new reactionTools.ReactionHold();
    if (reactionGestures.checked && ready() && !engine) void ensureEngine();
  });
  localSound.addEventListener('change', () => camera?.toggleAttribute('data-quiet-cues', !localSound.checked));
  setInterval(monitor, 200);
  monitor();
})();
