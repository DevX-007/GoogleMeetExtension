# Meet Invisibility

A local-first Chrome extension (`v1.4.1`, Manifest V3) that adds a hand-gesture **invisibility effect** and **animated video reactions** to desktop Google Meet. Only the sender needs to install it—all computer vision inference, lighting correction, animation rendering, and sound synthesis run locally in the sender's browser tab.

## Features

- **Invisibility effect**: Capture an empty-room reference frame and fade smoothly into it with a one-handed ninja pose, a button click, or `Alt + Shift + I`.
- **Adaptive lighting matching**: Continuously measures brightness and RGB color shifts on clear background pixels so the captured room matches changes in ambient lighting while hiding local shadows and moved objects.
- **9 animated video reactions**: Trigger glass-bubble badges, hearts, balloons, confetti, rain, fireworks, and a laser show via hand gestures or manual buttons.
- **Person-aware compositing**: Separates you from the background using MediaPipe selfie segmentation so fireworks and laser beams render behind you (with a rim-light glow on lasers).
- **Procedural audio cues**: Synthesizes a short whoosh when vanishing and a pop when reappearing—played locally by default and routed through your unmuted Meet microphone to other participants.
- **Zero extra permissions**: Declares no `permissions` or `host_permissions` in `manifest.json`; operates exclusively on `https://meet.google.com/*` with bundled MediaPipe models and WebAssembly runtime.

---

## Requirements

- Desktop **Google Chrome 120+** (`minimum_chrome_version: "120"`)
- **Google Meet** (`https://meet.google.com/*`)
- Camera (and optionally microphone) permission granted to Meet

---

## Installation

1. Open `chrome://extensions` in desktop Chrome and enable **Developer mode**.
2. Click **Load unpacked** and select this repository folder (the directory containing `manifest.json`).
3. Open or reload your Google Meet tab and allow camera/microphone permissions.
4. Turn off Meet's built-in backgrounds, blur, framing, and other video effects so the extension sees an unmodified camera feed.

> **After updating**: Click **Reload** on the **Meet Invisibility** card in `chrome://extensions`, reload your Meet tab, and recapture the empty room.

---

## Usage

### Invisibility Effect

1. Keep your camera fixed. Click **Invisibility** in the top-left corner of Google Meet.
2. Click **Capture empty room**. First use may briefly load the bundled vision models before starting the **4-second countdown**.
3. Step fully out of frame before the countdown finishes and wait for **Room captured. Ready to go invisible.**
   - Capture is rejected if a person is still detected (`≥ 0.8%` of mask pixels above `0.65` foreground confidence).
   - The reference frame lives in tab memory only and clears when you reload the tab or switch camera geometry.

**Triggering hide & restore:**

- **Ninja pose**: Hold one hand (either side) near your chin with your **index and middle fingers upright and together**, and your **ring and little fingers curled**. Keep your wrist and fingertips visible for about **0.5 s**. Lower your hand for **~0.3 s** to rearm before toggling again.
- **Panel buttons**: Use **Go invisible** and **Restore camera** anytime. Disable **Ninja pose detection** to rely strictly on buttons.
- **Emergency restore shortcut**: Press **`Alt + Shift + I`** with the Meet tab focused to immediately restore the live camera (with the pop cue).

**Behavior while hidden:**

- Video smoothly fades (smoothstep) from the live camera to the captured room over **360 ms**. Restoring cuts straight back to the live camera.
- The room plate stays static while overall RGB gain and offset adjust gradually to match the live background (sampled roughly every **145 ms**). If too little background is visible, the last usable match is kept.
- Hand tracking continues reading the **original raw camera feed**, so you can gesture to reappear while invisible.
- Recapture if the camera moves, the room layout changes, or there is a major directional lighting change.

### Sound Cues

Audio cues are synthesized on the fly with Web Audio filtered noise—no audio files are bundled:

- **Hide ("whoosh")**: 0.34 s bandpass-filtered noise sweep (`2300 Hz → 280 Hz`).
- **Restore ("pop")**: 0.16 s lowpass-filtered noise sweep (`1200 Hz → 200 Hz`).

By default, cues play on your device (**Play sounds on this device**) and are mixed into your outgoing Meet microphone track only when Meet's microphone appears active and unmuted on a connected `RTCPeerConnection`. A 30 ms guard disconnects the cue immediately if you mute mid-sound.

> Chrome may require a click or keypress in the Meet tab before Web Audio transitions to `running`.

### Video Reactions

Reactions work as soon as the local vision models finish loading—even before capturing an empty room. Open **Video reactions** inside the panel to trigger them manually, or uncheck **Reaction gestures** to disable gesture detection.

Hold single-hand gestures for **~0.74 s** and two-hand gestures for **~0.54 s**, then lower your hands (~0.3 s) before repeating.

| Gesture | Button | Animation | Duration | Layer |
| --- | --- | --- | --- | --- |
| One upright open palm *(or two)* | Raise hand | Frosted blue-gray glass badge with hand icon | 2.0 s | Front |
| Heart shape with both hands | Hearts | 13 gradient hearts drifting upward | 3.4 s | Front |
| One thumb up | Thumbs-up | Frosted blue-gray glass badge with thumb icon | 2.0 s | Front |
| Two thumbs up | Fireworks | 5 radial bursts with trailing sparks over a dark tint | 4.2 s | Behind you* |
| One thumb down | Thumbs-down | Frosted blue-gray glass badge with inverted thumb icon | 2.0 s | Front |
| Two thumbs down | Rain | Atmospheric haze, 12 drifting clouds, and falling rain | 4.0 s | Front |
| One wide peace sign | Balloons | 11 translucent balloons rising with strings | 3.8 s | Front |
| Two wide peace signs | Confetti | 110 spinning multi-color ellipses and rectangles | 3.6 s | Front |
| Two rock-on signs *(index & pinky up)* | Laser show | 10 sweeping screen-blended beams + green rim light | 3.6 s | Behind you* |

\* When invisibility is active, `Fireworks` and `Laser show` render directly over the captured room without compositing the live person.

**Gesture tips:**

- Keep index and middle fingers **together** for the ninja pose, and spread them into a clear **V** for peace signs.
- The **Raise hand** badge only draws on your video tile; use Meet's native **Raise hand** button to join the meeting queue.

---

## How It Works

The extension splits media interception and UI/vision processing across Chrome's two content-script worlds, communicating strictly via a hidden DOM bridge element and `CustomEvent`s (no `postMessage` or external messaging):

```text
Meet page (MAIN world: media.js, document_start)
  ├── Wraps getUserMedia(), MediaStream.clone(), RTCPeerConnection.{addTrack, addTransceiver}
  ├── Video: raw <video> → 2D <canvas> (≤ 1280×720, ≤ 30 fps) → canvas.captureStream()
  ├── Audio: raw mic + Web Audio cue gain node → mono MediaStreamDestination
  └── Hidden bridge <div> (data-* state attributes + CustomEvents)
            ▲
            │  CustomEvents & data-* attributes
            ▼
Extension (Isolated world: panel.js, document_idle)
  ├── Open Shadow DOM control panel (top-left)
  ├── Watchdog (200 ms): tracks active camera & auto-restores if frame loop stalls (> 1.5 s)
  ├── effect.mjs    — MediaPipe loader, ninja pose & hold detector, room capture, foreground mask
  ├── lighting.mjs  — Outlier-resistant RGB gain/offset estimation & 256-entry LUT correction
  └── reactions.mjs — Gesture classifier, hold debouncer, and 9 Canvas 2D animations
```

Key implementation details:

- **CSP-safe MediaPipe loading** ([`effect.mjs`](effect.mjs)): Temporarily assigns `self.ModuleFactory` using the bundled `vendor/vision_wasm_internal.mjs` default export so `ImageSegmenter` and `HandLandmarker` run on CPU inside the isolated world without injecting a page-world `<script>`.
- **Multi-view hand search** ([`effect.mjs`](effect.mjs)): When the full camera frame misses a hand or ninja pose, `PoseDetector` cycles through a `66% × 88%` center crop and a brightened (`1.25×`) center crop on subsequent samples (~95 ms interval).
- **Outlier-resistant lighting match** ([`lighting.mjs`](lighting.mjs)): Samples downscaled (`≤ 96 px` wide) live and reference frames, excludes foreground pixels plus a 2.5% margin around them, drops residual outliers (moved objects, localized shadows), fits per-channel affine gain (`[0.6, 1.65]`) and offset (`[-85, 85]`), and smooths transitions exponentially via cached 256-entry lookup tables.
- **Fail-safe camera restoration** ([`panel.js`](panel.js), [`media.js`](media.js)): Automatically restores the raw camera feed on errors, geometry changes, track mute events, camera switches, or if no processed frame is pushed for `1500 ms`.

---

## Project Structure

```text
.
├── manifest.json       # MV3 configuration (Chrome 120+, Meet-only content scripts)
├── media.js            # MAIN-world getUserMedia/WebRTC wrapper, canvas stream, audio cues, Alt+Shift+I
├── panel.js            # Isolated-world Shadow DOM UI, capture countdown, frame loop, watchdog
├── effect.mjs          # MediaPipe loader, ninja pose detector, hold timer, room & foreground layers
├── lighting.mjs        # Background-only affine RGB lighting matcher and LUT renderer
├── reactions.mjs       # 9 reaction gesture classifiers, hold debouncer, and Canvas 2D animations
└── vendor/
    ├── DEPENDENCIES.md                 # Exact upstream versions and download links
    ├── MEDIAPIPE-LICENSE.txt           # Apache 2.0 license for bundled MediaPipe assets
    ├── vision_bundle.mjs               # MediaPipe Tasks Vision 0.10.32 bundle
    ├── vision_wasm_internal.mjs        # Adapted WASM loader with default export
    ├── vision_wasm_internal.wasm       # MediaPipe Vision WASM runtime
    ├── selfie_segmenter_landscape.tflite
    └── hand_landmarker.task
```

---

## Privacy & Security

- **Local-only processing**: All models and WebAssembly binaries are bundled in `vendor/`. No external requests, uploads, telemetry, or recordings are performed by the extension.
- **Minimal scope**: Restricted to `https://meet.google.com/*` with zero extra extension permissions.
- **Ephemeral memory**: Captured empty-room frames live solely in JavaScript memory inside the Meet tab and are discarded on reload.
- **Not a privacy boundary**: Treat invisibility as a visual effect, not a security guarantee. Model errors, slow hardware, background-tab throttling, or Meet pipeline changes can reveal the live camera. Use Meet's native camera toggle for true privacy, and mute your microphone when you don't want to be heard.

---

## Manual Verification Checklist

When testing changes or verifying on a new setup, join a test call from a second device (muted, with headphones) and pin the sender's tile:

1. Capture the empty room, return to frame, and trigger **Go invisible**—confirm a smooth 360 ms fade into the static room plate and listen for the whoosh while unmuted.
2. Restore with the **ninja pose**—confirm the pop plays and keeping the hand up does not re-trigger. Lower your hand, repeat to hide, then verify **`Alt + Shift + I`** restores immediately.
3. Mute the sender in Meet and repeat hide/restore—confirm cues play locally (when enabled) while remaining silent on the second device. Unmute and verify normal speech still transmits cleanly.
4. Toggle Meet's camera off and back on—confirm the live feed resumes cleanly and prompts to recapture if geometry changed.
5. Test all nine reaction buttons and gestures—confirm animations render cleanly on the receiving tile (with fireworks and lasers behind you) and clear when finished.

---

## Known Limits & Troubleshooting

| Topic | Details |
| --- | --- |
| **Resolution & FPS** | Outgoing video is capped at `1280 × 720` and `30 fps`. |
| **Lighting & motion** | Global exposure and color shifts are matched, but moving objects, camera shake, new shadows, or localized lighting changes can reveal the switch. |
| **Mic mute detection** | Detects mute state by inspecting visible Meet button `aria-label` text matching English/accented labels (`mute`/`unmute`/`turn on`/`turn off microphone`). On other UI languages, cues may only play locally. |
| **Noise suppression** | Meet or the receiving device's noise cancellation may attenuate short synthesized whoosh/pop cues. |
| **Performance** | Runs MediaPipe segmentation and hand tracking on CPU; background tabs, slow hardware, or competing video extensions can throttle or interrupt processing (triggering auto-restore). |
| **Compatibility** | Built on standard WebRTC/`getUserMedia`/Canvas APIs for desktop Chrome. Meet UI/pipeline updates or managed browser policies can affect behavior. |

---

## Third-Party Assets & Licensing

Bundled vision runtime and models are provided under the Apache License 2.0 by MediaPipe / Google. See [`vendor/DEPENDENCIES.md`](vendor/DEPENDENCIES.md) for exact versions and sources, and [`vendor/MEDIAPIPE-LICENSE.txt`](vendor/MEDIAPIPE-LICENSE.txt) for the full license text.
