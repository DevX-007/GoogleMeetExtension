export const reactions = {
  wave: ['Raise hand', 'One open palm'],
  hearts: ['Hearts', 'Heart with both hands'],
  up: ['Thumbs-up', 'One thumb up'],
  fireworks: ['Fireworks', 'Two thumbs up'],
  down: ['Thumbs-down', 'One thumb down'],
  rain: ['Rain', 'Two thumbs down'],
  balloons: ['Balloons', 'One wide peace sign'],
  confetti: ['Confetti', 'Two wide peace signs'],
  lasers: ['Laser show', 'Two rock-on signs']
};

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const fingers = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];

function classifyHand(hand) {
  const palm = Math.max(distance(hand[0], hand[9]), distance(hand[5], hand[17]));
  if (palm < 10) return null;
  const open = fingers.map(([base, joint, end, tip]) => {
    const length = distance(hand[base], hand[tip]);
    const path = distance(hand[base], hand[joint]) + distance(hand[joint], hand[end]) + distance(hand[end], hand[tip]);
    return length > 0.55 * palm && length > path * 0.85 &&
      distance(hand[0], hand[tip]) > distance(hand[0], hand[base]) + palm * 0.28;
  });
  const [index, middle, ring, little] = open;
  const up = (base, tip) => hand[base].y - hand[tip].y > palm * 0.28;
  if (index && middle && ring && little && up(9, 12)) return 'wave';
  if (index && middle && !ring && !little && up(5, 8) && up(9, 12) &&
      distance(hand[8], hand[12]) > palm * 0.5 &&
      distance(hand[8], hand[12]) > distance(hand[5], hand[9]) + palm * 0.18) return 'peace';
  if (index && little && !middle && !ring && up(5, 8) && up(17, 20)) return 'rock';
  if (open.filter(Boolean).length > 1) return null;
  const thumbRise = hand[2].y - hand[4].y;
  if (Math.abs(thumbRise) < palm * 0.36 ||
      Math.abs(hand[4].x - hand[2].x) > Math.abs(thumbRise) * 0.83) return null;
  const thumbBeyondFist = thumbRise > 0
    ? Math.min(...fingers.map(finger => hand[finger[3]].y)) - hand[4].y
    : hand[4].y - Math.max(...fingers.map(finger => hand[finger[3]].y));
  return thumbBeyondFist > palm * 0.14 ? (thumbRise > 0 ? 'up' : 'down') : null;
}

function makesHeart(a, b) {
  const sizeA = distance(a[0], a[9]);
  const sizeB = distance(b[0], b[9]);
  const size = (sizeA + sizeB) / 2;
  if (size < 12 || Math.min(sizeA, sizeB) < Math.max(sizeA, sizeB) * 0.58) return false;
  const [left, right] = a[5].x < b[5].x ? [a, b] : [b, a];
  const center = (a[8].x + b[8].x) / 2;
  return distance(a[8], b[8]) < size * 0.46 && distance(a[4], b[4]) < size * 0.48 &&
    a[4].y - a[8].y > size * 0.25 && b[4].y - b[8].y > size * 0.25 &&
    left[5].x < center - size * 0.32 && right[5].x > center + size * 0.32 &&
    Math.abs((a[4].x + b[4].x) / 2 - center) < size * 0.45;
}

export function reactionFor(landmarks, width, height) {
  const hands = landmarks.filter(hand => hand.length === 21)
    .map(hand => hand.map(({ x, y }) => ({ x: x * width, y: y * height })));
  const [left, right] = hands;
  if (left && right && makesHeart(left, right)) return 'hearts';
  const kinds = hands.map(classifyHand).filter(Boolean);
  const [first, second] = kinds;
  if (first && first === second) {
    return ({ up: 'fireworks', down: 'rain', peace: 'confetti', rock: 'lasers', wave: 'wave' })[first];
  }
  if (kinds.length !== 1) return null;
  return ({ up: 'up', down: 'down', peace: 'balloons', wave: 'wave' })[first] ?? null;
}

export class ReactionHold {
  kind = null;
  started = 0;
  lastMatch = -Infinity;
  released = null;
  latched = false;
  samples = 0;

  update(kind, now) {
    if (!kind) {
      this.released ??= now;
      if (now - this.released >= 300) {
        this.latched = false;
        this.kind = null;
      }
      return null;
    }
    this.released = null;
    if (this.latched) return null;
    if (kind !== this.kind || now - this.lastMatch > 255) {
      this.kind = kind;
      this.started = now;
      this.samples = 0;
    }
    this.lastMatch = now;
    this.samples++;
    const hold = ['hearts', 'fireworks', 'rain', 'confetti', 'lasers'].includes(kind) ? 540 : 740;
    if (this.samples < 4 || now - this.started < hold) return null;
    this.latched = true;
    return kind;
  }
}

const palette = ['#ff6cac', '#ffcb66', '#75e9ee', '#a392ff', '#fa835d', '#8bf2a2'];
const clamp = value => Math.min(1, Math.max(0, value));
const ease = value => 1 - (1 - clamp(value)) ** 3;
const duration = { wave: 2, up: 2, down: 2, hearts: 3.4, fireworks: 4.2,
  balloons: 3.8, rain: 4, confetti: 3.6, lasers: 3.6 };

function fillCircle(ctx, x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function heart(ctx, x, y, size, angle) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(size, size);
  const shine = ctx.createLinearGradient(-0.75, -0.8, 0.8, 0.85);
  shine.addColorStop(0, '#ffb0a3');
  shine.addColorStop(0.28, '#ff5149');
  shine.addColorStop(0.68, '#ee253b');
  shine.addColorStop(1, '#a80d36');
  ctx.fillStyle = shine;
  ctx.shadowColor = '#ff3f4a8a';
  ctx.shadowBlur = size * 0.37;
  ctx.beginPath();
  ctx.moveTo(0, 0.95);
  ctx.bezierCurveTo(-1.6, -0.05, -0.75, -1.1, 0, -0.46);
  ctx.bezierCurveTo(0.75, -1.1, 1.6, -0.05, 0, 0.95);
  ctx.fill();
  ctx.restore();
}

let bubblePath, thumbPath, handPath;

function badge(ctx, w, h, kind, t, backdrop) {
  const r = Math.min(w, h) * 0.125 * (0.78 + ease(t * 5.2) * 0.22);
  const x = w * 0.242 + r * 0.07 * Math.sin(2.8 * t);
  const y = h * (0.374 - 0.108 * t / duration[kind]) + r * 0.035 * Math.sin(t * 4.2);
  if (!bubblePath) {
    bubblePath = new Path2D();
    bubblePath.ellipse(0, 0, 1, 1.015, -0.03, 0, Math.PI * 2);
  }
  thumbPath ??= new Path2D(
    'M -0.35 -0.09 C -0.67 -0.04 -0.66 0.47 -0.34 0.49 ' +
    'C -0.41 0.31 -0.43 0.09 -0.35 -0.09 Z ' +
    'M -0.23 -0.06 C -0.18 -0.22 0.00 -0.35 0.10 -0.57 ' +
    'C 0.14 -0.67 0.29 -0.66 0.29 -0.50 C 0.29 -0.34 0.21 -0.20 0.19 -0.11 ' +
    'L 0.42 -0.11 C 0.56 -0.11 0.59 0.00 0.57 0.11 L 0.50 0.38 ' +
    'C 0.47 0.49 0.40 0.52 0.28 0.52 L -0.02 0.51 C -0.15 0.50 -0.23 0.44 -0.25 0.34 ' +
    'C -0.29 0.18 -0.29 0.04 -0.23 -0.06 Z'
  );
  handPath ??= new Path2D(
    'M -0.36 0.48 L -0.58 0.11 Q -0.66 -0.03 -0.54 -0.10 Q -0.47 -0.12 -0.33 0.07 ' +
    'L -0.35 -0.42 Q -0.34 -0.57 -0.25 -0.56 Q -0.17 -0.55 -0.16 -0.44 L -0.13 -0.18 ' +
    'L -0.11 -0.55 Q -0.10 -0.68 -0.01 -0.67 Q 0.08 -0.67 0.08 -0.54 L 0.09 -0.17 ' +
    'L 0.14 -0.48 Q 0.15 -0.59 0.24 -0.57 Q 0.32 -0.54 0.30 -0.44 L 0.27 -0.12 ' +
    'L 0.34 -0.31 Q 0.38 -0.41 0.45 -0.37 Q 0.51 -0.33 0.48 -0.22 L 0.43 0.20 ' +
    'Q 0.41 0.58 0.15 0.64 L -0.13 0.63 Q -0.29 0.60 -0.36 0.48 Z'
  );
  const sample = backdrop.getContext('2d');
  sample.drawImage(ctx.canvas, x - r * 1.05, y - r * 1.02, r * 2.14, r * 2.14,
    0, 0, backdrop.width, backdrop.height);

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(r, r);
  for (const [cx, cy, dot] of [[0.67, 0.84, 0.27], [1.14, 1.22, 0.13]]) {
    const glow = ctx.createRadialGradient(cx - dot * 0.4, cy - dot * 0.35, 0, cx, cy, dot);
    glow.addColorStop(0, '#d9e9ff5f');
    glow.addColorStop(0.6, '#99a8c13b');
    glow.addColorStop(1, '#5266816e');
    fillCircle(ctx, cx, cy, dot, glow);
    ctx.strokeStyle = '#4b5b7868';
    ctx.lineWidth = 0.032;
    ctx.stroke();
  }
  ctx.save();
  ctx.clip(bubblePath);
  const opacity = ctx.globalAlpha;
  ctx.globalAlpha *= 0.82;
  ctx.drawImage(backdrop, -1.2, -1.2, 2.4, 2.4);
  ctx.globalAlpha = opacity;
  const smoke = ctx.createLinearGradient(-0.63, -0.78, 0.67, 0.84);
  smoke.addColorStop(0, '#b5c9e45c');
  smoke.addColorStop(0.43, '#75839b43');
  smoke.addColorStop(0.76, '#46577364');
  smoke.addColorStop(1, '#526686a0');
  ctx.fillStyle = smoke;
  ctx.fillRect(-1.2, -1.2, 2.4, 2.4);
  const reflection = ctx.createRadialGradient(-0.55, -0.65, 0.02, -0.52, -0.62, 0.75);
  reflection.addColorStop(0, '#f0f8ff47');
  reflection.addColorStop(1, '#d9e8ff00');
  ctx.fillStyle = reflection;
  ctx.fillRect(-1.2, -1.2, 2.4, 2.4);
  ctx.restore();
  const rim = ctx.createLinearGradient(-0.76, -0.85, 0.78, 0.88);
  rim.addColorStop(0, '#d5e7ff9c');
  rim.addColorStop(0.44, '#8fa2bd89');
  rim.addColorStop(0.7, '#2e3d5a97');
  rim.addColorStop(1, '#98b1cf75');
  ctx.strokeStyle = rim;
  ctx.lineWidth = 0.043;
  ctx.stroke(bubblePath);
  ctx.beginPath();
  ctx.arc(0, 0, 0.93, Math.PI * 1.14, Math.PI * 1.54);
  ctx.strokeStyle = '#e5f1ff37';
  ctx.lineWidth = 0.027;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.shadowBlur = r * 0.13;
  ctx.shadowColor = '#e9f5ff99';
  if (kind === 'down') ctx.rotate(Math.PI);
  ctx.fill(kind === 'wave' ? handPath : thumbPath);
  ctx.restore();
}

function balloon(ctx, x, y, r, hue, angle) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(r, r);
  ctx.beginPath();
  ctx.moveTo(0, 1);
  ctx.bezierCurveTo(-0.35, 1.25, 0.48, 1.59, -0.03, 2.24);
  ctx.strokeStyle = '#fffaff82';
  ctx.lineWidth = 0.022;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, -0.02, 0.82, 1.02, 0, 0, 2 * Math.PI);
  const glass = ctx.createRadialGradient(-0.29, -0.39, 0.03, 0, 0.03, 1.09);
  glass.addColorStop(0, `hsl(${hue} 100% 84% / 0.78)`);
  glass.addColorStop(0.38, `hsl(${hue} 98% 61% / 0.39)`);
  glass.addColorStop(0.73, `hsl(${hue} 100% 53% / 0.63)`);
  glass.addColorStop(0.92, `hsl(${hue} 100% 49% / 0.84)`);
  glass.addColorStop(1, `hsl(${hue} 100% 72% / 0.74)`);
  ctx.fillStyle = glass;
  ctx.fill();
  ctx.strokeStyle = `hsl(${hue} 100% 78% / 0.78)`;
  ctx.lineWidth = 0.055;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(-0.31, -0.41, 0.17, 0.29, 0.58, 0, 2 * Math.PI);
  ctx.fillStyle = '#ffffff80';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, 0.95);
  ctx.lineTo(-0.12, 1.09);
  ctx.lineTo(0.11, 1.10);
  ctx.closePath();
  ctx.fillStyle = `hsl(${hue} 90% 56% / 0.86)`;
  ctx.fill();
  ctx.restore();
}

function laserFan(ctx, w, h, size, t) {
  const hue = 116 - 55 * ease(t / 3.6);
  const originY = h * 0.61;
  const glow = ctx.createRadialGradient(w * 0.5, originY, 0, w * 0.5, originY, w * 0.68);
  glow.addColorStop(0, `hsl(${hue} 100% 55% / 0.68)`);
  glow.addColorStop(0.38, `hsl(${hue} 95% 48% / 0.48)`);
  glow.addColorStop(1, `hsl(${hue + 11} 78% 29% / 0.1)`);
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 10; i++) {
    const angle = Math.PI + (i + 0.5) * Math.PI / 10 + 0.16 * Math.sin(t * 2.3 + i * 0.73);
    const x = w * (0.48 + (i % 3 - 1) * 0.08);
    const y = originY + h * (i % 2) * 0.12;
    const reach = Math.hypot(w, h);
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const beamHue = hue + (i % 5 - 2) * 11;
    const beam = ctx.createLinearGradient(x, y, x + dx * reach, y + dy * reach);
    beam.addColorStop(0, `hsl(${beamHue} 100% 73% / 0.78)`);
    beam.addColorStop(1, `hsl(${beamHue} 100% 56% / 0.18)`);
    ctx.beginPath();
    ctx.moveTo(x - dy * 2, y + dx * 2);
    ctx.lineTo(x + dx * reach - dy * size * 0.14, y + dy * reach + dx * size * 0.14);
    ctx.lineTo(x + dx * reach + dy * size * 0.068, y + dy * reach - dx * size * 0.068);
    ctx.closePath();
    ctx.fillStyle = beam;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx * reach, y + dy * reach);
    ctx.strokeStyle = `hsl(${beamHue} 100% 80% / 0.82)`;
    ctx.lineWidth = Math.max(1, size * 0.004);
    ctx.stroke();
  }
}

export class ReactionAnimation {
  constructor(kind, started, random = Math.random) {
    this.kind = kind;
    this.started = started;
    this.particles = Array.from({ length: 110 }, () => [random(), random(), random(), random(), random()]);
  }

  active(now) {
    return now - this.started < duration[this.kind] * 1000;
  }

  get behindPerson() {
    return this.kind === 'fireworks' || this.kind === 'lasers';
  }

  draw(ctx, w, h, now) {
    const t = Math.max(0, (now - this.started) / 1000);
    const end = duration[this.kind];
    const size = Math.min(w, h);
    ctx.save();
    ctx.globalAlpha = Math.min(clamp(t * 7), clamp((end - t) * 2.6));
    switch (this.kind) {
      case 'wave': case 'up': case 'down':
        this.backdrop ??= Object.assign(document.createElement('canvas'), { width: 30, height: 21 });
        badge(ctx, w, h, this.kind, t, this.backdrop);
        break;
      case 'hearts': case 'balloons': {
        const isHeart = this.kind === 'hearts';
        const count = isHeart ? 13 : 11;
        const lanes = [0.48, 0.76, 0.17, 0.29, 0.85, 0.62, 0.10, 0.88, 0.35, 0.57, 0.74];
        this.particles.slice(0, count).forEach(([a, b, c, d], i) => {
          const age = t - i * (isHeart ? 0.13 : 0.15);
          if (age < 0) return;
          const lane = isHeart ? (i % 2 ? 0.15 + a * 0.2 : 0.66 + a * 0.2) : lanes[i];
          const x = w * (lane + 0.048 * Math.sin(age * 1.9 + b * 8));
          const y = h * ((isHeart ? 0.79 : 1.14) - age * (0.39 + c * 0.17));
          const r = size * ((isHeart ? 0.040 : 0.081) + d * (isHeart ? 0.032 : 0.061));
          if (isHeart) {
            heart(ctx, x, y, r * (0.28 + 0.72 * ease(age * 4.7)), 0.3 * Math.sin(b * 9 + age * 3.9));
          } else {
            const hues = [2, 218, 45, 94, 277, 324];
            balloon(ctx, x, y, r, hues[i % hues.length], 0.24 * Math.sin(age * 2.2 + a * 6));
          }
        });
        break;
      }
      case 'confetti':
        this.particles.forEach(([a, b, c, d, drift], i) => {
          const y = h * ((t - b * 0.8) * (0.42 + c * 0.3) - 0.15);
          const x = w * a + size * 0.06 * Math.sin(t * 5 + drift * 12);
          const width = size * (0.01 + 0.034 * d * d);
          if (y < -width || y > h + width) return;
          ctx.save();
          ctx.globalAlpha *= 0.54 + d * 0.37;
          ctx.translate(x, y);
          ctx.rotate(t * (3 + c * 4) + a * 10);
          ctx.fillStyle = palette[i % palette.length];
          const depth = 0.25 + 0.55 * Math.abs(Math.sin(t * 6 + b));
          if (i % 3 === 0) {
            ctx.beginPath();
            ctx.ellipse(0, 0, width * 0.50, width * depth * 0.5, 0, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillRect(-width / 2, -width / 3, width, width * depth);
          }
          ctx.restore();
        });
        break;
      case 'rain': {
        const haze = ctx.createLinearGradient(0, 0, 0, h);
        haze.addColorStop(0, '#3b5374a6');
        haze.addColorStop(1, '#17243c23');
        ctx.fillStyle = haze;
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 12; i++) {
          const x = w * (i - 0.1) / 10 + size * 0.045 * Math.sin(i + t);
          const y = h * (0.02 + (i % 3) * 0.045);
          const r = size * (0.12 + i % 4 * 0.026);
          const cloud = ctx.createRadialGradient(x, y, 0, x, y, r);
          cloud.addColorStop(0, '#293448b0');
          cloud.addColorStop(0.48, '#52657e6f');
          cloud.addColorStop(1, '#687c9b00');
          fillCircle(ctx, x, y, r, cloud);
        }
        ctx.strokeStyle = '#e2f3ffd5';
        ctx.lineWidth = Math.max(1, size * 0.0024);
        ctx.beginPath();
        this.particles.forEach(([a, b, c], i) => {
          const y = h * ((t * (1.0 + c * 0.7) + b) % 1.1);
          const x = a * w - (y - h / 2) * 0.11;
          ctx.moveTo(x, y);
          ctx.lineTo(x - size * 0.010, y + size * (0.018 + (i % 4) * 0.012));
        });
        ctx.stroke();
        break;
      }
      case 'fireworks':
        ctx.fillStyle = '#070f28a4';
        ctx.fillRect(0, 0, w, h);
        for (let burst = 0; burst < 5; burst++) {
          const age = t - 0.18 - burst * 0.55;
          if (age < 0 || age > 1.42) continue;
          const x = w * [0.19, 0.75, 0.39, 0.84, 0.56][burst];
          const y = h * [0.32, 0.26, 0.23, 0.50, 0.40][burst];
          ctx.save();
          ctx.globalAlpha *= clamp((1.42 - age) * 1.1);
          ctx.globalCompositeOperation = 'screen';
          ctx.strokeStyle = palette[burst];
          ctx.lineWidth = Math.max(1, size * 0.0036);
          ctx.shadowColor = palette[burst];
          ctx.shadowBlur = size * 0.018;
          for (let i = 0; i < 26; i++) {
            const [a, b, c] = this.particles[(burst * 23 + i) % this.particles.length];
            const angle = i * Math.PI * 2 / 26 + a * 0.17;
            const radius = size * ease(age / 1.42) * (0.11 + b * 0.13);
            const tail = radius * (0.65 + c * 0.22);
            const fall = age * age * size * 0.052;
            ctx.beginPath();
            ctx.moveTo(x + Math.cos(angle) * tail, y + Math.sin(angle) * tail + fall);
            const tipX = x + Math.cos(angle) * radius;
            const tipY = y + Math.sin(angle) * radius + fall;
            ctx.lineTo(tipX, tipY);
            ctx.stroke();
            fillCircle(ctx, tipX, tipY, Math.max(0.6, size * (0.0015 + a * 0.0024)), '#fff4df');
          }
          ctx.restore();
        }
        break;
      case 'lasers':
        laserFan(ctx, w, h, size, t);
        break;
    }
    ctx.restore();
  }
}
