'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { HandLandmarker } from '@mediapipe/tasks-vision';
import type { Hand, Point } from './types';
import { distance } from './math';

class OneEuro {
  private value?: number;
  private derivative = 0;
  private lastTime?: number;
  filter(input: number, time: number) {
    if (this.value === undefined || this.lastTime === undefined || time - this.lastTime > 0.5) {
      this.value = input; this.lastTime = time; this.derivative = 0; return input;
    }
    const dt = Math.max(0.001, time - this.lastTime);
    const alpha = (cutoff: number) => { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); };
    const d = (input - this.value) / dt;
    this.derivative += alpha(1) * (d - this.derivative);
    this.value += alpha(1.25 + 0.035 * Math.abs(this.derivative)) * (input - this.value);
    this.lastTime = time;
    return this.value;
  }
}

type Slots = [Point[] | null, Point[] | null];
const makeFilters = (): [OneEuro[][], OneEuro[][]] => [
  Array.from({ length: 21 }, () => [new OneEuro(), new OneEuro()]),
  Array.from({ length: 21 }, () => [new OneEuro(), new OneEuro()])
];

export function useHandTracking() {
  const landmarker = useRef<HandLandmarker | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const lastVideoTime = useRef(-1);
  const lastInferenceTime = useRef(0);
  const previousWrists = useRef<[Point | null, Point | null]>([null, null]);
  const labelSlots = useRef(new Map<string, 0 | 1>());
  const filters = useRef(makeFilters());

  const stop = useCallback((video?: HTMLVideoElement | null) => {
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    landmarker.current?.close();
    landmarker.current = null;
    if (video) video.srcObject = null;
    lastVideoTime.current = -1;
    lastInferenceTime.current = 0;
    previousWrists.current = [null, null];
    labelSlots.current.clear();
    filters.current = makeFilters();
  }, []);

  useEffect(() => () => stop(), [stop]);

  const start = useCallback(async (video: HTMLVideoElement, onCameraReady?: () => void) => {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera access requires localhost or HTTPS.');
    }
    stop(video);
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let expired = false;
    const cameraRequest = navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 540 } }
    });
    cameraRequest.then(camera => {
      if (expired) camera.getTracks().forEach(track => track.stop());
    }).catch(() => {});
    const camera = await Promise.race([
      cameraRequest,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          expired = true;
          reject(new Error('Camera did not respond. Check the browser camera prompt or site permission, then try again.'));
        }, 20000);
      })
    ]).finally(() => clearTimeout(timeout));
    stream.current = camera;
    video.srcObject = camera;
    try {
      await video.play();
      onCameraReady?.();
      const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
      const files = await FilesetResolver.forVisionTasks('/wasm');
      const options = {
        baseOptions: { modelAssetPath: '/hand_landmarker.task', delegate: 'GPU' as const },
        runningMode: 'VIDEO' as const,
        numHands: 2,
        minHandDetectionConfidence: 0.58,
        minHandPresenceConfidence: 0.58,
        minTrackingConfidence: 0.52
      };
      try {
        landmarker.current = await HandLandmarker.createFromOptions(files, options);
      } catch {
        landmarker.current = await HandLandmarker.createFromOptions(files, {
          ...options, baseOptions: { ...options.baseOptions, delegate: 'CPU' }
        });
      }
    } catch (error) {
      stop(video);
      throw error;
    }
  }, [stop]);

  const detect = useCallback((video: HTMLVideoElement, viewWidth: number, viewHeight: number): [Hand | null, Hand | null] | null => {
    const now = performance.now();
    if (!landmarker.current || video.readyState < 2 || video.currentTime === lastVideoTime.current || now - lastInferenceTime.current < 30) return null;
    lastVideoTime.current = video.currentTime;
    lastInferenceTime.current = now;
    const result = landmarker.current.detectForVideo(video, now);
    const scale = Math.max(viewWidth / video.videoWidth, viewHeight / video.videoHeight);
    const renderedWidth = video.videoWidth * scale, renderedHeight = video.videoHeight * scale;
    const project = (p: Point): Point => ({
      x: (viewWidth / 2 + (0.5 - p.x) * renderedWidth) / viewWidth,
      y: (viewHeight / 2 + (p.y - 0.5) * renderedHeight) / viewHeight
    });
    const found = result.landmarks.map(hand => hand.map(project));
    const labels = result.handedness.map(categories => categories[0]?.categoryName ?? '');
    const slots: Slots = [null, null];
    const previous = previousWrists.current;
    if (found.length === 2) {
      if (labels[0] && labels[1] && labels[0] !== labels[1] && labelSlots.current.has(labels[0]) && labelSlots.current.has(labels[1])) {
        if (labelSlots.current.get(labels[0]) === 1) { found.reverse(); labels.reverse(); }
      } else if (previous[0] && previous[1]) {
        const direct = distance(found[0][0], previous[0]) + distance(found[1][0], previous[1]);
        const swapped = distance(found[1][0], previous[0]) + distance(found[0][0], previous[1]);
        if (swapped < direct) { found.reverse(); labels.reverse(); }
      } else if (found[0][0].x > found[1][0].x) { found.reverse(); labels.reverse(); }
      slots[0] = found[0]; slots[1] = found[1];
      if (labels[0] && labels[1] && labels[0] !== labels[1]) {
        labelSlots.current.set(labels[0], 0);
        labelSlots.current.set(labels[1], 1);
      }
    } else if (found.length === 1) {
      const wrist = found[0][0];
      const slot = labels[0] && labelSlots.current.has(labels[0]) ? labelSlots.current.get(labels[0])!
        : previous[0] && previous[1]
        ? (distance(wrist, previous[0]) <= distance(wrist, previous[1]) ? 0 : 1)
        : previous[0] ? 0 : previous[1] ? 1 : wrist.x < 0.5 ? 0 : 1;
      slots[slot] = found[0];
    }
    const time = performance.now() / 1000;
    const hands: [Hand | null, Hand | null] = [null, null];
    for (const id of [0, 1] as const) {
      const landmarks = slots[id];
      if (!landmarks) continue;
      const smooth = landmarks.map((point, index) => ({
        x: filters.current[id][index][0].filter(point.x, time),
        y: filters.current[id][index][1].filter(point.y, time)
      }));
      previousWrists.current[id] = smooth[0];
      hands[id] = { id, landmarks: smooth, pinchPoint: smooth[8], pinching: false };
    }
    return hands;
  }, []);

  return { start, stop, detect };
}
