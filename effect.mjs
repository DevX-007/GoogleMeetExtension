import { RoomLighting } from './lighting.mjs';
import { reactionFor } from './reactions.mjs';

const asset = name => chrome.runtime.getURL(`vendor/${name}`);
const FADE_DURATION_MS = 360;

export function roomOpacity(elapsedMs) {
  const progress = Math.max(0, Math.min(1, elapsedMs / FADE_DURATION_MS));
  return progress * progress * (3 - 2 * progress);
}

export async function loadVision() {
  const [vision, loader] = await Promise.all([
    import(asset('vision_bundle.mjs')),
    import(asset('vision_wasm_internal.mjs'))
  ]);
  // The upstream browser loader inserts a page-world script. Supply its factory
  // directly so both inference graphs run under the isolated-world CSP.
  const wasm = { wasmBinaryPath: asset('vision_wasm_internal.wasm') };
  async function create(Task, model, options) {
    const response = await fetch(asset(model));
    if (!response.ok) throw new Error(`Cannot read local model ${model}`);
    const modelAssetBuffer = new Uint8Array(await response.arrayBuffer());
    self.ModuleFactory = loader.default;
    try {
      return await Task.createFromOptions(wasm, {
        baseOptions: { modelAssetBuffer, delegate: 'CPU' },
        runningMode: 'VIDEO',
        ...options
      });
    } finally {
      delete self.ModuleFactory;
    }
  }

  const segmenter = await create(vision.ImageSegmenter, 'selfie_segmenter_landscape.tflite', {
    outputConfidenceMasks: true,
    outputCategoryMask: false
  });
  try {
    const hands = await create(vision.HandLandmarker, 'hand_landmarker.task', {
      numHands: 2,
      minHandDetectionConfidence: 0.32,
      minHandPresenceConfidence: 0.36,
      minTrackingConfidence: 0.45
    });
    return { segmenter, hands };
  } catch (error) {
    segmenter.close();
    throw error;
  }
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function matchesPose(hand) {
  const wrist = hand[0];
  const palm = distance(wrist, hand[9]);
  if (palm < 12) return false;
  const upright = (base, joint, tip) => {
    const rise = hand[base].y - hand[tip].y;
    const sideways = Math.abs(hand[tip].x - hand[base].x);
    return rise > palm * 0.53 && sideways < rise * 0.74 &&
      hand[joint].y - hand[tip].y > palm * 0.18;
  };
  const folded = (base, joint, tip) => {
    const rise = hand[base].y - hand[tip].y;
    if (rise > palm * 0.22 || hand[joint].y - hand[tip].y > palm * 0.18) return false;
    const length = distance(hand[base], hand[tip]);
    if (length < palm * 0.78) return true;
    // A hand viewed edge-on can show the curled fingers crossing the palm.
    const crossesPalm = (hand[tip].x - hand[base].x) * (hand[5].x - hand[base].x) > 0;
    return crossesPalm && rise < palm * 0.06 && length < palm * 1.22;
  };
  return upright(5, 6, 8) && upright(9, 10, 12) &&
    folded(13, 14, 16) && folded(17, 18, 20) &&
    distance(hand[8], hand[12]) < palm * 0.42 &&
    distance(hand[7], hand[11]) < palm * 0.46;
}

export function ninjaPose(landmarks, width, height) {
  return landmarks.some(hand => hand.length === 21 &&
    matchesPose(hand.map(({ x, y }) => ({ x: x * width, y: y * height }))));
}

export class PoseDetector {
  crop = document.createElement('canvas');
  context = this.crop.getContext('2d');
  view = 0;

  detect(hands, frame, now) {
    return this.read(hands, frame, now).ninja;
  }

  read(hands, frame, now, readReactions = false) {
    const width = frame.videoWidth ?? frame.width;
    const height = frame.videoHeight ?? frame.height;
    const cropped = this.view !== 0;
    let input = frame;
    if (cropped) {
      // When the wide view loses the hand, give the center of the camera
      // more of the model's input pixels on the next sample.
      const cropWidth = Math.round(width * 0.66);
      const cropHeight = Math.round(height * 0.88);
      const cropX = Math.round((width - cropWidth) / 2);
      const cropY = Math.round((height - cropHeight) / 2);
      if (this.crop.width !== cropWidth || this.crop.height !== cropHeight) {
        this.crop.width = cropWidth;
        this.crop.height = cropHeight;
      }
      this.context.filter = this.view === 2 ? 'brightness(1.25)' : 'none';
      this.context.drawImage(frame, cropX, cropY, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
      input = this.crop;
    }
    const landmarks = hands.detectForVideo(input, now).landmarks;
    const inputWidth = cropped ? this.crop.width : width;
    const inputHeight = cropped ? this.crop.height : height;
    const ninja = ninjaPose(landmarks, inputWidth, inputHeight);
    const reaction = readReactions && !ninja ? reactionFor(landmarks, inputWidth, inputHeight) : null;
    if (!ninja && (cropped || landmarks.length === 0)) this.view = (this.view + 1) % 3;
    return { ninja, reaction };
  }
}

export class PoseHold {
  start = null;
  releasedAt = null;
  last = null;
  lastMatch = null;
  matches = 0;
  armed = true;

  resetCandidate() {
    this.start = this.lastMatch = null;
    this.matches = 0;
  }

  requireRelease() {
    this.armed = false;
    this.resetCandidate();
    this.releasedAt = this.last = null;
  }

  update(matched, now) {
    if (this.last !== null && now - this.last > 375) {
      this.resetCandidate();
      this.releasedAt = null;
    }
    this.last = now;
    if (!matched) {
      if (this.lastMatch !== null && now - this.lastMatch > 250) this.resetCandidate();
      this.releasedAt ??= now;
      if (now - this.releasedAt >= 280) this.armed = true;
      return false;
    }
    this.releasedAt = null;
    if (!this.armed) return false;
    if (this.lastMatch !== null && now - this.lastMatch > 250) this.resetCandidate();
    this.start ??= now;
    this.lastMatch = now;
    this.matches++;
    if (now - this.start < 500 || this.matches < 4) return false;
    this.requireRelease();
    return true;
  }
}

const makeCanvas = () => document.createElement('canvas');

export class RoomEffect {
  input = makeCanvas();
  inputContext = this.input.getContext('2d');
  lighting = new RoomLighting();
  lastTimestamp = -Infinity;

  inspect(segmenter, video, now, inspectMask) {
    const sourceWidth = video.videoWidth ?? video.width;
    const sourceHeight = video.videoHeight ?? video.height;
    const width = Math.min(sourceWidth, 384);
    const height = Math.max(1, Math.round(width * sourceHeight / sourceWidth));
    if (this.input.width !== width || this.input.height !== height) {
      this.input.width = width;
      this.input.height = height;
    }
    this.inputContext.drawImage(video, 0, 0, width, height);
    let producedMask = false;
    this.lastTimestamp = Math.max(now, this.lastTimestamp + 1);
    segmenter.segmentForVideo(this.input, this.lastTimestamp, result => {
      const foreground = result.confidenceMasks?.[0];
      if (!foreground) return;
      producedMask = true;
      inspectMask(foreground.getAsFloat32Array(), foreground.width, foreground.height);
    });
    if (!producedMask) throw new Error('Segmentation did not produce a foreground mask');
  }

  capture(segmenter, video, output, now) {
    let empty = true;
    this.inspect(segmenter, video, now, confidence => {
      let foregroundPixels = 0;
      for (const value of confidence) if (value > 0.65) foregroundPixels++;
      empty = foregroundPixels < confidence.length * 0.008;
    });
    if (!empty) return null;
    const plate = makeCanvas();
    plate.width = output.width;
    plate.height = output.height;
    plate.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, plate.width, plate.height);
    return plate;
  }

  updateLighting(segmenter, video, plate, now, immediate = false) {
    if (this.lighting.plate !== plate) this.lighting.usePlate(plate);
    this.inspect(segmenter, video, now, (confidence, width, height) => {
      this.lighting.update(video, confidence, width, height, now, immediate);
    });
  }

  draw(video, output, opacity = 1) {
    const context = output.getContext('2d');
    if (opacity < 1) context.drawImage(video, 0, 0, output.width, output.height);
    if (opacity === 0) return;
    context.save();
    try {
      context.globalAlpha = opacity;
      this.lighting.draw(output);
    } finally {
      context.restore();
    }
  }
}

export class ForegroundLayer {
  mask = makeCanvas();
  layer = makeCanvas();
  maskContext = this.mask.getContext('2d');
  layerContext = this.layer.getContext('2d');
  updatedAt = -Infinity;

  draw(room, segmenter, video, output, now, rimLight = false) {
    if (now - this.updatedAt >= 140) {
      room.inspect(segmenter, video, now, (confidence, width, height) => {
        if (this.mask.width !== width || this.mask.height !== height || !this.alpha) {
          this.mask.width = width;
          this.mask.height = height;
          this.alpha = this.maskContext.createImageData(width, height);
        }
        for (let i = 0; i < confidence.length; i++) {
          this.alpha.data[i * 4 + 3] = Math.max(0, Math.min(255, (confidence[i] - 0.27) * 510));
        }
        this.maskContext.putImageData(this.alpha, 0, 0);
      });
      this.updatedAt = now;
    }
    const { width, height } = output;
    if (this.layer.width !== width || this.layer.height !== height) {
      this.layer.width = width;
      this.layer.height = height;
    }
    this.layerContext.globalCompositeOperation = 'copy';
    this.layerContext.drawImage(video, 0, 0, width, height);
    this.layerContext.globalCompositeOperation = 'destination-in';
    this.layerContext.drawImage(this.mask, 0, 0, width, height);
    const context = output.getContext('2d');
    context.save();
    if (rimLight) {
      context.shadowColor = '#b4ff7a80';
      context.shadowBlur = Math.min(width, height) * 0.027;
    }
    context.drawImage(this.layer, 0, 0);
    context.restore();
  }
}
