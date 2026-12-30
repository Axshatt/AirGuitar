'use client';

import { useEffect, useRef } from 'react';

export interface ASCIITextProps {
  /** Text rendered into the waving ASCII field. */
  text: string;
  /** Character cell size in CSS pixels. */
  asciiFontSize?: number;
  /** Source text font size ratio relative to the container height. */
  textScale?: number;
  /** Toggle smooth sine wave distortion across the text field. */
  enableWaves?: boolean;
  /** Wave animation speed multiplier. */
  waveSpeed?: number;
  /** Spatial frequency of the wave distortion. */
  waveFrequency?: number;
  /** Amplitude of wave displacement in CSS pixels. */
  waveAmplitude?: number;
  /** Enable pointer tilt and local ripple interaction. */
  enableHover?: boolean;
  /** Radius of pointer influence in CSS pixels. */
  mouseRadius?: number;
  /** ASCII ramp from dark (sparse) to bright (dense). */
  charset?: string;
  /** Optional class name on the root wrapper. */
  className?: string;
  /** Gradient color for highlights (crests) and midtones. */
  accentColor?: string;
}

const DEFAULT_CHARSET = " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";

export default function ASCIIText({
  text,
  asciiFontSize = 7,
  textScale = 0.72,
  enableWaves = true,
  waveSpeed = 1.6,
  waveFrequency = 0.085,
  waveAmplitude = 4.5,
  enableHover = true,
  mouseRadius = 120,
  charset = DEFAULT_CHARSET,
  accentColor = '#d8ceff',
  className = ''
}: ASCIITextProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sampleCanvas = document.createElement('canvas');
    const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!sampleCtx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const safeCharset = charset.length >= 2 ? charset : DEFAULT_CHARSET;

    let width = 0;
    let height = 0;
    let cols = 0;
    let rows = 0;
    // Sparse list of visible glyph cells (skips ~80% empty background cells every frame).
    let activeCols: Uint16Array = new Uint16Array(0);
    let activeRows: Uint16Array = new Uint16Array(0);
    let activeLuma: Float32Array = new Float32Array(0);
    let activeCount = 0;
    let rafId = 0;

    // Smooth pointer state
    const pointer = { x: -9999, y: -9999, active: false, tx: 0, ty: 0, sx: 0, sy: 0 };

    const rasterizeText = () => {
      if (width < 4 || height < 4) return;
      const cellW = Math.max(4.5, asciiFontSize * 0.68);
      const cellH = Math.max(6, asciiFontSize * 1.08);
      cols = Math.max(12, Math.floor(width / cellW));
      rows = Math.max(8, Math.floor(height / cellH));

      sampleCanvas.width = cols;
      sampleCanvas.height = rows;
      sampleCtx.clearRect(0, 0, cols, rows);

      // Fit text cleanly inside the sampling grid with breathing room.
      const baseFontSize = Math.max(8, rows * textScale);
      sampleCtx.textAlign = 'center';
      sampleCtx.textBaseline = 'middle';
      sampleCtx.fillStyle = '#ffffff';
      sampleCtx.font = `700 ${baseFontSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;

      const measured = sampleCtx.measureText(text).width;
      const maxWidth = cols * 0.9;
      const fittedSize = measured > 0 ? Math.min(baseFontSize, baseFontSize * (maxWidth / measured)) : baseFontSize;
      sampleCtx.font = `700 ${fittedSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
      sampleCtx.fillText(text, cols / 2, rows / 2 + fittedSize * 0.04);

      const image = sampleCtx.getImageData(0, 0, cols, rows).data;
      const tmpCols: number[] = [];
      const tmpRows: number[] = [];
      const tmpLuma: number[] = [];
      for (let r = 0; r < rows; r++) {
        const rowBase = r * cols;
        for (let c = 0; c < cols; c++) {
          const idx = (rowBase + c) * 4;
          const alpha = image[idx + 3] / 255;
          if (alpha < 0.06) continue;
          const luma = (0.299 * image[idx] + 0.587 * image[idx + 1] + 0.114 * image[idx + 2]) / 255;
          const brightness = Math.min(1, alpha * luma * 1.15);
          if (brightness < 0.08) continue;
          tmpCols.push(c);
          tmpRows.push(r);
          tmpLuma.push(brightness);
        }
      }
      activeCount = tmpCols.length;
      activeCols = Uint16Array.from(tmpCols);
      activeRows = Uint16Array.from(tmpRows);
      activeLuma = Float32Array.from(tmpLuma);
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      rasterizeText();
    };

    const draw = (timeSec: number) => {
      ctx.clearRect(0, 0, width, height);
      if (activeCount === 0 || cols === 0 || rows === 0) return;

      // Ease pointer tilt gently
      pointer.sx += (pointer.tx - pointer.sx) * 0.08;
      pointer.sy += (pointer.ty - pointer.sy) * 0.08;

      const cellW = width / cols;
      const cellH = height / rows;
      const maxCharIdx = safeCharset.length - 1;
      const animate = enableWaves && !reducedMotion;
      const hoverOn = enableHover && pointer.active && !reducedMotion;
      const mouseRadiusSq = mouseRadius * mouseRadius;

      ctx.font = `600 ${Math.max(6, asciiFontSize)}px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let i = 0; i < activeCount; i++) {
        const c = activeCols[i];
        const r = activeRows[i];
        let brightness = activeLuma[i];
        const u = c / cols;
        const v = r / rows;

        const waveX = animate
          ? Math.sin(r * waveFrequency * 3.2 + timeSec * waveSpeed) * (waveAmplitude * 0.35)
          : 0;
        const sheen = animate
          ? 0.5 + 0.5 * Math.sin(u * 5.2 - timeSec * waveSpeed * 0.9 + v * 1.8)
          : 0.65;

        const drawX = (c + 0.5) * cellW + waveX + (v - 0.5) * pointer.sx * 10;
        let drawY = (r + 0.5) * cellH + (u - 0.5) * pointer.sy * 8;

        if (animate) {
          drawY += Math.sin(c * waveFrequency * 2.4 + r * waveFrequency * 1.1 + timeSec * waveSpeed) * waveAmplitude;
        }

        let hoverEnergy = 0;
        if (hoverOn) {
          const dx = drawX - pointer.x;
          const dy = drawY - pointer.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < mouseRadiusSq) {
            const t = 1 - Math.sqrt(distSq) / mouseRadius;
            hoverEnergy = t * t;
            drawY -= hoverEnergy * 7;
            brightness = Math.min(1, brightness + hoverEnergy * 0.24);
          }
        }

        const shimmer = animate ? Math.sin(c * 0.45 + r * 0.7 + timeSec * 2.6) * 0.06 : 0;
        const jitter = hoverEnergy > 0.08 ? Math.sin(timeSec * 18 + c * 3.1 + r * 5.7) * hoverEnergy * 0.35 : 0;
        const normalized = Math.max(0, Math.min(1, brightness * (0.78 + sheen * 0.22) + shimmer + jitter));
        const charIdx = Math.max(1, Math.min(maxCharIdx, Math.round(normalized * maxCharIdx)));

        if (brightness > 0.68 && (sheen > 0.6 || hoverEnergy > 0.15)) {
          ctx.fillStyle = '#ffffff';
        } else if (brightness > 0.38) {
          ctx.fillStyle = accentColor;
        } else {
          ctx.fillStyle = '#8b72ff';
        }

        ctx.globalAlpha = Math.min(1, 0.28 + brightness * 0.72 + hoverEnergy * 0.25);
        ctx.fillText(safeCharset[charIdx], drawX, drawY);
      }

      ctx.globalAlpha = 1;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!enableHover) return;
      const rect = container.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.active = true;
      pointer.tx = (pointer.x / Math.max(1, rect.width) - 0.5) * 2;
      pointer.ty = (pointer.y / Math.max(1, rect.height) - 0.5) * 2;
    };

    const onPointerLeave = () => {
      pointer.active = false;
      pointer.tx = 0;
      pointer.ty = 0;
    };

    resize();
    // Re-rasterize once web fonts finish loading so glyph proportions stay crisp.
    let disposed = false;
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!disposed) {
          rasterizeText();
          if (reducedMotion) draw(0);
        }
      });
    }

    const start = performance.now();
    draw(0);

    const observer = new ResizeObserver(() => {
      resize();
      if (reducedMotion) draw(0);
    });
    observer.observe(container);

    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerleave', onPointerLeave);

    const onVisibility = () => {
      if (reducedMotion || (!enableWaves && !enableHover)) return;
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

    if (!reducedMotion && (enableWaves || enableHover)) {
      document.addEventListener('visibilitychange', onVisibility);
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      observer.disconnect();
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [text, asciiFontSize, textScale, enableWaves, waveSpeed, waveFrequency, waveAmplitude, enableHover, mouseRadius, charset, accentColor]);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={text}
      className={`relative select-none ${className}`}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
