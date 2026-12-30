'use client';

import { useEffect, useRef } from 'react';

export type DottedWavesPattern = 'noise' | 'wave' | 'rings' | 'spiral';

export interface DottedWavesProps {
  /** Back (trough) and front (crest) colors blended smoothly in OKLab space. */
  colors?: [string, string];
  /** Background color behind the transparent canvas. */
  backgroundColor?: string;
  /** Wave layout structure. */
  pattern?: DottedWavesPattern;
  /** Distance between dots in CSS pixels. */
  spacing?: number;
  /** Dot radius at the wave crest in CSS pixels. */
  size?: number;
  /** Vertical rise/fall distance measured in grid rows. */
  jump?: number;
  /** Wave cycles per second (negative values reverse motion). */
  speed?: number;
  /** Spatial tightness of the waves. */
  frequency?: number;
  /** Fine organic noise mixed into wave shapes (0 to 2). */
  turbulence?: number;
  /** Speed at which the noise field slides along `direction`. */
  drift?: number;
  /** Direction of travel in degrees. */
  direction?: number;
  /** Number of arms when `pattern` is `"spiral"`. */
  arms?: number;
  /** Amount dots shrink at the trough (0 keeps full size, 1 vanishes). */
  shrink?: number;
  /** Optional class name for the wrapper element. */
  className?: string;
}

type Rgb = [number, number, number];
type Lab = [number, number, number];

function parseHexColor(hex: string): Rgb {
  const clean = hex.trim().replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map(ch => ch + ch).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const value = Number.parseInt(full, 16);
  if (Number.isNaN(value)) return [0.5, 0.5, 0.5];
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  return clamped <= 0.0031308
    ? 12.92 * clamped
    : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

function rgbToOklab([r, g, b]: Rgb): Lab {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
}

function oklabToRgbString([L, a, b]: Lab): string {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const r = Math.round(linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) * 255);
  const g = Math.round(linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) * 255);
  const bl = Math.round(linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s) * 255);
  return `rgb(${r}, ${g}, ${bl})`;
}

function hash2D(ix: number, iy: number): number {
  let h = (ix * 374761393 + iy * 668265263) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function valueNoise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);
  const ab = a + (b - a) * fx;
  const cd = c + (d - c) * fx;
  return ab + (cd - ab) * fy;
}

function fbm(x: number, y: number): number {
  let sum = 0;
  let amp = 0.58;
  let freq = 1;
  for (let i = 0; i < 3; i++) {
    sum += valueNoise2D(x * freq, y * freq) * amp;
    freq *= 2.02;
    amp *= 0.48;
  }
  return sum;
}

const COLOR_STEPS = 24;
const ALPHA_LEVELS = 6;
const TWO_PI = Math.PI * 2;

export default function DottedWaves({
  colors = ['#5227FF', '#B19EEF'],
  backgroundColor = '#0a0a0a',
  pattern = 'noise',
  spacing = 22,
  size = 3.8,
  jump = 2.8,
  speed = 0.24,
  frequency = 0.075,
  turbulence = 0.28,
  drift = 0.06,
  direction = 18,
  arms = 2,
  shrink = 0.95,
  className = ''
}: DottedWavesProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const colorA = colors[0];
  const colorB = colors[1];

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const labA = rgbToOklab(parseHexColor(colorA));
    const labB = rgbToOklab(parseHexColor(colorB));
    const palette: string[] = [];
    for (let i = 0; i <= COLOR_STEPS; i++) {
      const t = i / COLOR_STEPS;
      palette.push(
        oklabToRgbString([
          labA[0] + (labB[0] - labA[0]) * t,
          labA[1] + (labB[1] - labA[1]) * t,
          labA[2] + (labB[2] - labA[2]) * t
        ])
      );
    }

    const rad = (direction * Math.PI) / 180;
    const dirX = Math.cos(rad);
    const dirY = Math.sin(rad);
    const safeSpacing = Math.max(8, spacing);
    const safeArms = Math.max(1, Math.min(12, Math.round(arms)));
    const safeTurbulence = Math.max(0, Math.min(2, turbulence));
    const safeShrink = Math.max(0, Math.min(1, shrink));
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let rafId = 0;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    // Bucket dots by (color, alpha) so we issue ~144 fills max instead of thousands.
    const bucketCount = (COLOR_STEPS + 1) * ALPHA_LEVELS;
    const bucketsX: number[][] = Array.from({ length: bucketCount }, () => []);
    const bucketsY: number[][] = Array.from({ length: bucketCount }, () => []);
    const bucketsR: number[][] = Array.from({ length: bucketCount }, () => []);

    const draw = (timeSec: number) => {
      ctx.clearRect(0, 0, width, height);
      if (width < 2 || height < 2) return;

      for (let i = 0; i < bucketCount; i++) {
        bucketsX[i].length = 0;
        bucketsY[i].length = 0;
        bucketsR[i].length = 0;
      }

      const cols = Math.ceil(width / safeSpacing) + 2;
      const marginRows = Math.ceil(Math.abs(jump)) + 2;
      const rows = Math.ceil(height / safeSpacing) + marginRows * 2;
      const offsetX = (width - (cols - 1) * safeSpacing) * 0.5;
      const offsetY = (height - (rows - 1) * safeSpacing) * 0.5;
      const centerCol = (cols - 1) * 0.5;
      const centerRow = (rows - 1) * 0.5;
      const phase = timeSec * speed * Math.PI * 2;
      const driftX = dirX * timeSec * drift;
      const driftY = dirY * timeSec * drift;

      for (let r = 0; r < rows; r++) {
        const baseY = offsetY + r * safeSpacing;
        for (let c = 0; c < cols; c++) {
          const baseX = offsetX + c * safeSpacing;
          const nx = c * frequency;
          const ny = r * frequency;

          let wave = 0;
          if (pattern === 'wave') {
            const proj = (c - centerCol) * dirX + (r - centerRow) * dirY;
            const n = safeTurbulence > 0 ? (fbm(nx * 0.9 + driftX, ny * 0.9 + driftY) - 0.5) * safeTurbulence : 0;
            wave = 0.5 + 0.5 * Math.sin(proj * frequency * 2.2 - phase + n * 4);
          } else if (pattern === 'rings') {
            const dx = c - centerCol;
            const dy = r - centerRow;
            const dist = Math.hypot(dx, dy);
            const n = safeTurbulence > 0 ? (fbm(nx * 0.8 + driftX, ny * 0.8 + driftY) - 0.5) * safeTurbulence : 0;
            wave = 0.5 + 0.5 * Math.sin(dist * frequency * 2.4 - phase + n * 3.5);
          } else if (pattern === 'spiral') {
            const dx = c - centerCol;
            const dy = r - centerRow;
            const dist = Math.hypot(dx, dy);
            const angle = Math.atan2(dy, dx);
            const n = safeTurbulence > 0 ? (fbm(nx * 0.7 + driftX, ny * 0.7 + driftY) - 0.5) * safeTurbulence : 0;
            wave = 0.5 + 0.5 * Math.sin(angle * safeArms + dist * frequency * 1.9 - phase + n * 3);
          } else {
            const base = fbm(nx * 0.55 + driftX * 1.8, ny * 0.55 + driftY * 1.8);
            const ripple = Math.sin((base * 5.2 + (c * dirX + r * dirY) * frequency * 0.6) - phase * 0.7);
            const detail = safeTurbulence > 0
              ? (valueNoise2D(nx * 1.4 - driftY, ny * 1.4 + driftX) - 0.5) * safeTurbulence
              : 0;
            wave = 0.5 + 0.5 * Math.sin(ripple * 1.35 + detail * 2.2);
          }

          const depth = Math.max(0, Math.min(1, wave));
          const radius = size * (1 - safeShrink + safeShrink * depth);
          if (radius <= 0.18) continue;

          const y = baseY - (depth - 0.5) * 2 * jump * safeSpacing;
          if (y + radius < 0 || y - radius > height) continue;

          const colorIdx = Math.round(depth * COLOR_STEPS);
          const alphaIdx = Math.min(ALPHA_LEVELS - 1, Math.floor(Math.pow(depth, 1.35) * ALPHA_LEVELS));
          const bucket = colorIdx * ALPHA_LEVELS + alphaIdx;
          bucketsX[bucket].push(baseX);
          bucketsY[bucket].push(y);
          bucketsR[bucket].push(radius);
        }
      }

      for (let colorIdx = 0; colorIdx <= COLOR_STEPS; colorIdx++) {
        ctx.fillStyle = palette[colorIdx];
        for (let alphaIdx = 0; alphaIdx < ALPHA_LEVELS; alphaIdx++) {
          const bucket = colorIdx * ALPHA_LEVELS + alphaIdx;
          const xs = bucketsX[bucket];
          if (xs.length === 0) continue;
          const ys = bucketsY[bucket];
          const rs = bucketsR[bucket];
          ctx.globalAlpha = 0.18 + 0.82 * ((alphaIdx + 0.5) / ALPHA_LEVELS);
          ctx.beginPath();
          for (let i = 0; i < xs.length; i++) {
            const r = rs[i];
            ctx.moveTo(xs[i] + r, ys[i]);
            ctx.arc(xs[i], ys[i], r, 0, TWO_PI);
          }
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };

    resize();
    const start = performance.now();
    draw(0);

    const observer = new ResizeObserver(() => {
      resize();
      if (reducedMotion) draw(0);
    });
    observer.observe(container);

    const onVisibility = () => {
      if (reducedMotion) return;
      if (document.hidden) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      } else if (!rafId) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const tick = (now: number) => {
      if (document.hidden) { rafId = 0; return; }
      draw((now - start) / 1000);
      rafId = requestAnimationFrame(tick);
    };

    if (!reducedMotion) {
      document.addEventListener('visibilitychange', onVisibility);
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      observer.disconnect();
    };
  }, [colorA, colorB, pattern, spacing, size, jump, speed, frequency, turbulence, drift, direction, arms, shrink]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none select-none overflow-hidden ${className}`}
      style={{ backgroundColor }}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
