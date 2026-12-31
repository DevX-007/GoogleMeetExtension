const neutral = () => ({ gain: 1, offset: 0 });
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function median(values) {
  values.sort((a, b) => a - b);
  const middle = values.length >> 1;
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

function isClear(mask, width, height, x, y) {
  const dx = Math.max(1, Math.round(width * 0.025));
  const dy = Math.max(1, Math.round(height * 0.025));
  // Exclude the foreground and a margin around it to keep skin, clothes,
  // and downsampling around the edge out of the lighting measurements.
  for (let row = -1; row <= 1; row++) {
    const offset = clamp(y + row * dy, 0, height - 1) * width;
    for (let col = -1; col <= 1; col++) {
      if (mask[offset + clamp(x + col * dx, 0, width - 1)] > 0.23) return false;
    }
  }
  return true;
}

export function estimateLighting(saved, live, width, height, foreground, maskWidth, maskHeight) {
  const indexes = [];
  const channelOffsets = [[], [], []];
  const channelCount = channelOffsets.length;
  const minimumSamples = Math.ceil(width * height * 0.12);
  for (let y = 0; y < height; y++) {
    const maskY = Math.min(maskHeight - 1, Math.floor((y + 0.5) * maskHeight / height));
    for (let x = 0; x < width; x++) {
      const maskX = Math.min(maskWidth - 1, Math.floor((x + 0.5) * maskWidth / width));
      if (!isClear(foreground, maskWidth, maskHeight, maskX, maskY)) continue;
      const index = (y * width + x) * 4;
      indexes.push(index);
      for (let channel = 0; channel < channelCount; channel++) {
        channelOffsets[channel].push(live[index + channel] - saved[index + channel]);
      }
    }
  }
  if (indexes.length < minimumSamples) return null;

  // Find the dominant change across pixels. A moved object or a local shadow
  // typically disagrees with the rest of the room and is dropped before fitting.
  const offsets = channelOffsets.map(median);
  const residuals = indexes.map(index => (
    Math.abs(live[index] - saved[index] - offsets[0]) +
    Math.abs(live[index + 1] - saved[index + 1] - offsets[1]) +
    Math.abs(live[index + 2] - saved[index + 2] - offsets[2])
  ) / channelCount);
  const tolerance = clamp(median([...residuals]) * 2.8, 12, 42);
  const inliers = indexes.filter((_, i) => residuals[i] <= tolerance);
  if (inliers.length < minimumSamples || inliers.length < indexes.length * 0.5) return null;

  return offsets.map((offset, channel) => {
    let count = 0, sumX = 0, sumY = 0, sumXX = 0, sumXY = 0;
    for (const index of inliers) {
      const x = saved[index + channel];
      const y = live[index + channel];
      if (x <= 5 || x >= 250 || y <= 5 || y >= 250) continue;
      count++;
      sumX += x;
      sumY += y;
      sumXX += x * x;
      sumXY += x * y;
    }
    const variance = count ? sumXX / count - (sumX / count) ** 2 : 0;
    if (count < minimumSamples / 2 || variance < 350) {
      return { gain: 1, offset: clamp(offset, -85, 85) };
    }
    const covariance = sumXY / count - (sumX * sumY) / (count * count);
    const gain = clamp(covariance / variance, 0.6, 1.65);
    const intercept = median(inliers.map(index => live[index + channel] - gain * saved[index + channel]));
    return { gain, offset: clamp(intercept, -85, 85) };
  });
}

export class RoomLighting {
  sample = document.createElement('canvas');
  corrected = document.createElement('canvas');
  sampleContext = this.sample.getContext('2d', { willReadFrequently: true });
  correctedContext = this.corrected.getContext('2d', { alpha: false });
  curves = Array.from({ length: 3 }, () => new Uint8ClampedArray(256));
  current = Array.from({ length: 3 }, neutral);
  previous = -Infinity;
  dirty = true;

  usePlate(plate) {
    this.plate = plate;
    this.sample.width = Math.min(plate.width, 96);
    this.sample.height = Math.max(1, Math.round(this.sample.width * plate.height / plate.width));
    this.sampleContext.drawImage(plate, 0, 0, this.sample.width, this.sample.height);
    this.reference = this.sampleContext.getImageData(0, 0, this.sample.width, this.sample.height).data;
    this.original = plate.getContext('2d').getImageData(0, 0, plate.width, plate.height).data;
    this.corrected.width = plate.width;
    this.corrected.height = plate.height;
    this.image = this.correctedContext.createImageData(plate.width, plate.height);
    this.current = Array.from({ length: 3 }, neutral);
    this.previous = -Infinity;
    this.dirty = true;
  }

  update(video, foreground, maskWidth, maskHeight, now, immediate) {
    const { width, height } = this.sample;
    this.sampleContext.drawImage(video, 0, 0, width, height);
    const current = this.sampleContext.getImageData(0, 0, width, height).data;
    const match = estimateLighting(this.reference, current, width, height, foreground, maskWidth, maskHeight);
    if (!match) return;
    const step = immediate ? 1 : 1 - Math.exp(-Math.min(now - this.previous, 300) / 440);
    this.previous = now;

    for (let channel = 0; channel < this.curves.length; channel++) {
      const correction = this.current[channel];
      const target = match[channel];
      correction.gain += (target.gain - correction.gain) * step;
      correction.offset += (target.offset - correction.offset) * step;
      const curve = this.curves[channel];
      for (let value = 0; value < curve.length; value++) {
        const mapped = Math.round(clamp(value * correction.gain + correction.offset, 0, 255));
        if (curve[value] === mapped) continue;
        curve[value] = mapped;
        this.dirty = true;
      }
    }
  }

  draw(output) {
    if (this.previous === -Infinity) {
      output.getContext('2d').drawImage(this.plate, 0, 0, output.width, output.height);
      return;
    }
    if (this.dirty) {
      const [red, green, blue] = this.curves;
      const pixels = this.image.data;
      for (let i = 0; i < pixels.length; i += 4) {
        pixels[i] = red[this.original[i]];
        pixels[i + 1] = green[this.original[i + 1]];
        pixels[i + 2] = blue[this.original[i + 2]];
        pixels[i + 3] = 255;
      }
      this.correctedContext.putImageData(this.image, 0, 0);
      this.dirty = false;
    }
    output.getContext('2d').drawImage(this.corrected, 0, 0, output.width, output.height);
  }
}
