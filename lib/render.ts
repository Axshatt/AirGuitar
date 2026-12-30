import type { Hand, Particle, Preview, StringData, Point } from './types';
import { distance } from './math';
import { chordForLength, GUITAR_CHORDS } from './chords';
import type { Grab } from './gestures';

const LINKS = [
  [0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],
  [5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],
  [13,17],[17,18],[18,19],[19,20],[0,17]
];
const TIPS = [4,8];
const CURVE_STEPS = 44;
const CURVE_X = new Float32Array(CURVE_STEPS + 1);
const CURVE_Y = new Float32Array(CURVE_STEPS + 1);
const CURVE_BEND_X = new Float32Array(CURVE_STEPS + 1);
const CURVE_BEND_Y = new Float32Array(CURVE_STEPS + 1);
const TWO_PI = Math.PI * 2;

const ctxCache = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
const toPixels = (p: Point, width: number, height: number) => ({ x: p.x * width, y: p.y * height });

export function resizeCanvas(canvas: HTMLCanvasElement, knownWidth?: number, knownHeight?: number) {
  let width = knownWidth ?? 0;
  let height = knownHeight ?? 0;
  if (width <= 0 || height <= 0) {
    const rect = canvas.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
  }
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  const pixelWidth = Math.round(width * dpr);
  const pixelHeight = Math.round(height * dpr);
  let ctx = ctxCache.get(canvas);
  if (!ctx) {
    ctx = canvas.getContext('2d')!;
    ctxCache.set(canvas, ctx);
  }
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  return { ctx, width, height };
}

// Fast layered additive star (no expensive shadowBlur).
function star(ctx: CanvasRenderingContext2D, p: Point, width: number, height: number, color = '#fff') {
  const x = p.x * width, y = p.y * height;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(x - 10, y); ctx.lineTo(x + 10, y);
  ctx.moveTo(x, y - 10); ctx.lineTo(x, y + 10);
  ctx.stroke();

  ctx.globalAlpha = 0.95;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x - 8, y); ctx.lineTo(x + 8, y);
  ctx.moveTo(x, y - 8); ctx.lineTo(x, y + 8);
  ctx.stroke();

  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(x, y, 1.8, 0, TWO_PI);
  ctx.fill();
  ctx.restore();
}

function chordLabel(ctx: CanvasRenderingContext2D, a: Point, b: Point, name: string, prominent: boolean) {
  const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2 - 24;
  const labelWidth = prominent ? 64 : 42, labelHeight = prominent ? 34 : 25;
  ctx.save();
  ctx.globalAlpha = prominent ? 1 : 0.72;
  ctx.fillStyle = 'rgba(8, 11, 19, 0.78)';
  ctx.strokeStyle = prominent ? 'rgba(255,255,255,0.82)' : 'rgba(255,255,255,0.34)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x - labelWidth / 2, y - labelHeight / 2, labelWidth, labelHeight, 9);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `600 ${prominent ? 17 : 12}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, x, y + 1);
  ctx.restore();
}

function rainbowHue(now: number, seed: number, offset = 0) {
  return (now * 0.08 + seed * 57 + offset * 360) % 360;
}

function rainbowGradient(
  ctx: CanvasRenderingContext2D,
  a: Point,
  b: Point,
  now: number,
  seed: number,
  saturation = 98,
  lightness = 64
) {
  const gradient = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
  const stops = 4;
  for (let i = 0; i <= stops; i++) {
    const t = i / stops;
    gradient.addColorStop(t, `hsl(${rainbowHue(now, seed, t * 0.95)}, ${saturation}%, ${lightness}%)`);
  }
  return gradient;
}

function traceCurve(ctx: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number, active: boolean, scale = 1) {
  ctx.beginPath();
  if (!active) {
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    return;
  }
  ctx.moveTo(CURVE_X[0] + CURVE_BEND_X[0] * scale, CURVE_Y[0] + CURVE_BEND_Y[0] * scale);
  for (let i = 1; i <= CURVE_STEPS; i++) {
    ctx.lineTo(CURVE_X[i] + CURVE_BEND_X[i] * scale, CURVE_Y[i] + CURVE_BEND_Y[i] * scale);
  }
}

function drawString(ctx: CanvasRenderingContext2D, string: StringData, width: number, height: number, now: number, grabbedA: boolean, grabbedB: boolean) {
  const a = toPixels(string.a, width, height), b = toPixels(string.b, width, height);
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
  if (length < 2) return;
  const nx = -dy / length, ny = dx / length;
  const age = (now - string.pluckTime) / 1000;
  const active = age >= 0 && age < 2.1;
  const energy = active ? string.amplitude * Math.exp(-age * 2.15) : 0;

  // Compute bent wave geometry once into reusable typed arrays.
  if (active) {
    const invSigma = 1 / 0.42;
    const t20 = 20 * age, t30 = 30 * age, t42 = 42 * age, t58 = 58 * age;
    for (let i = 0; i <= CURVE_STEPS; i++) {
      const u = i / CURVE_STEPS;
      const d = (u - string.pluckAt) * invSigma;
      const center = Math.exp(-d * d);
      const standing = Math.sin(Math.PI * u) * (
        Math.sin(t20 + 5 * Math.PI * u) +
        0.5 * Math.sin(t30 + 9 * Math.PI * u) +
        0.22 * Math.sin(t42 + 13 * Math.PI * u)
      );
      const bend = energy * (0.38 + 0.72 * center) * (standing + 0.2 * Math.sin(t58 + u * 47));
      CURVE_X[i] = a.x + dx * u;
      CURVE_Y[i] = a.y + dy * u;
      CURVE_BEND_X[i] = nx * bend;
      CURVE_BEND_Y[i] = ny * bend;
    }
  }

  const startColor = `hsl(${rainbowHue(now, string.id, 0)}, 100%, 76%)`;
  const endColor = `hsl(${rainbowHue(now, string.id, 0.95)}, 100%, 76%)`;
  const beamGradient = rainbowGradient(ctx, a, b, now, string.id, 100, active ? 66 : 64);
  const coreGradient = rainbowGradient(ctx, a, b, now, string.id, 96, active ? 86 : 78);

  // Layered additive neon glow (no expensive Canvas shadowBlur passes).
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = beamGradient;
  if (active) {
    const glowGain = Math.min(1, 0.45 + energy / 34);
    ctx.lineWidth = 28; ctx.globalAlpha = 0.14 * glowGain; traceCurve(ctx, a.x, a.y, b.x, b.y, true); ctx.stroke();
    ctx.lineWidth = 14; ctx.globalAlpha = 0.28 * glowGain; traceCurve(ctx, a.x, a.y, b.x, b.y, true); ctx.stroke();
    ctx.lineWidth = 6.5; ctx.globalAlpha = 0.62 * glowGain; traceCurve(ctx, a.x, a.y, b.x, b.y, true); ctx.stroke();
    ctx.lineWidth = 1.6; ctx.globalAlpha = 0.3;
    traceCurve(ctx, a.x, a.y, b.x, b.y, true, -0.85); ctx.stroke();
    traceCurve(ctx, a.x, a.y, b.x, b.y, true, 0.85); ctx.stroke();
  } else {
    ctx.lineWidth = 18; ctx.globalAlpha = 0.1; traceCurve(ctx, a.x, a.y, b.x, b.y, false); ctx.stroke();
    ctx.lineWidth = 8; ctx.globalAlpha = 0.24; traceCurve(ctx, a.x, a.y, b.x, b.y, false); ctx.stroke();
    ctx.lineWidth = 3.8; ctx.globalAlpha = 0.46; traceCurve(ctx, a.x, a.y, b.x, b.y, false); ctx.stroke();
  }

  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = coreGradient;
  ctx.globalAlpha = 1;
  ctx.lineWidth = active ? 2.8 : 2;
  traceCurve(ctx, a.x, a.y, b.x, b.y, active);
  ctx.stroke();

  // Single-pass fret ticks.
  ctx.strokeStyle = coreGradient;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  for (let i = 1; i < 12; i++) {
    const u = i / 12, x = a.x + dx * u, y = a.y + dy * u;
    ctx.moveTo(x - nx * 3, y - ny * 3);
    ctx.lineTo(x + nx * 3, y + ny * 3);
  }
  ctx.stroke();
  ctx.restore();

  star(ctx, string.a, width, height, grabbedA ? '#ffac4d' : startColor);
  star(ctx, string.b, width, height, grabbedB ? '#ffac4d' : endColor);
  chordLabel(ctx, a, b, GUITAR_CHORDS[string.chordIndex].name, active || grabbedA || grabbedB);
}

function drawHands(ctx: CanvasRenderingContext2D, hands: [Hand | null, Hand | null], width: number, height: number) {
  ctx.save();
  for (const hand of hands) {
    if (!hand) continue;
    const lm = hand.landmarks;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#36ea65';
    ctx.beginPath();
    for (let i = 0; i < LINKS.length; i++) {
      const a = lm[LINKS[i][0]], b = lm[LINKS[i][1]];
      ctx.moveTo(a.x * width, a.y * height);
      ctx.lineTo(b.x * width, b.y * height);
    }
    ctx.stroke();

    ctx.fillStyle = '#f92e2e';
    ctx.beginPath();
    for (let i = 0; i < lm.length; i++) {
      const x = lm[i].x * width, y = lm[i].y * height;
      ctx.moveTo(x + 3.4, y);
      ctx.arc(x, y, 3.4, 0, TWO_PI);
    }
    ctx.fill();

    const tipColor = hand.pinching ? '#ffae43' : '#fff';
    const tipRadius = hand.pinching ? 9 : 7;
    ctx.strokeStyle = tipColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < TIPS.length; i++) {
      const p = lm[TIPS[i]], x = p.x * width, y = p.y * height;
      ctx.moveTo(x + tipRadius, y);
      ctx.arc(x, y, tipRadius, 0, TWO_PI);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// Fast additive sparkles: soft halo dots + twinkling 4-point star flares (no shadowBlur).
function drawParticles(ctx: CanvasRenderingContext2D, particles: Particle[], width: number, height: number, now: number) {
  if (particles.length === 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    const ratio = Math.max(0, p.life / p.maxLife);
    const x = p.x * width;
    const y = p.y * height;

    if (p.kind === 'star') {
      const twinkle = 0.65 + 0.35 * Math.sin(now * 0.02 + (p.twinkle ?? 0));
      const arm = p.size * (0.55 + ratio * 0.7) * twinkle;
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = Math.min(1, ratio * 0.45 * twinkle);
      ctx.lineWidth = Math.max(1.8, arm * 0.45);
      ctx.beginPath();
      ctx.moveTo(x - arm * 1.15, y); ctx.lineTo(x + arm * 1.15, y);
      ctx.moveTo(x, y - arm * 1.15); ctx.lineTo(x, y + arm * 1.15);
      ctx.stroke();

      ctx.strokeStyle = '#fff';
      ctx.globalAlpha = Math.min(1, ratio * 1.1 * twinkle);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x - arm, y); ctx.lineTo(x + arm, y);
      ctx.moveTo(x, y - arm); ctx.lineTo(x, y + arm);
      ctx.stroke();
    } else {
      const r = p.size * (0.55 + ratio * 0.55);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = ratio * 0.32;
      ctx.beginPath();
      ctx.arc(x, y, r * 2.5, 0, TWO_PI);
      ctx.fill();

      ctx.globalAlpha = Math.min(1, ratio * 1.15);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TWO_PI);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function renderFrame(
  canvas: HTMLCanvasElement,
  hands: [Hand | null, Hand | null],
  preview: Preview,
  strings: StringData[],
  particles: Particle[],
  showSkeleton: boolean,
  now: number,
  grabs: [Grab | null, Grab | null],
  knownWidth?: number,
  knownHeight?: number
) {
  const { ctx, width, height } = resizeCanvas(canvas, knownWidth, knownHeight);
  ctx.clearRect(0, 0, width, height);
  for (let i = 0; i < strings.length; i++) {
    const string = strings[i];
    let grabbedA = false;
    let grabbedB = false;
    for (let g = 0; g < grabs.length; g++) {
      const grab = grabs[g];
      if (grab && grab.stringId === string.id) {
        if (grab.end === 'a') grabbedA = true;
        else grabbedB = true;
      }
    }
    drawString(ctx, string, width, height, now, grabbedA, grabbedB);
  }
  if (preview) {
    const a = toPixels(preview.a, width, height), b = toPixels(preview.b, width, height);
    if (distance(a, b) > 1) {
      const previewGrad = rainbowGradient(ctx, a, b, now, strings.length, 100, 72);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.setLineDash([5, 6]);
      ctx.strokeStyle = previewGrad;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.globalAlpha = 0.98;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.restore();
    }
    star(ctx, preview.a, width, height, '#ffaf50');
    star(ctx, preview.b, width, height, '#ffaf50');
    chordLabel(ctx, a, b, chordForLength(distance(a, b), width).name, true);
  }
  drawParticles(ctx, particles, width, height, now);
  if (showSkeleton) drawHands(ctx, hands, width, height);
}
