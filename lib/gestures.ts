import type { Hand, Point, Preview, StringData } from './types';
import { distance } from './math';
import { addString } from './strings';
import { chordIndexForLength } from './chords';

type Pinch = { on: boolean; closeFrames: number; openFrames: number };
export type Grab = { stringId: number; end: 'a' | 'b'; offset: Point };
export type GestureState = {
  pinches: [Pinch, Pinch];
  grabs: [Grab | null, Grab | null];
  preview: Preview;
  armed: boolean;
  missingSince: number | null;
};

export const createGestureState = (): GestureState => ({
  pinches: [
    { on: false, closeFrames: 0, openFrames: 0 },
    { on: false, closeFrames: 0, openFrames: 0 }
  ],
  grabs: [null, null],
  preview: null,
  armed: true,
  missingSince: null
});

const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const pixelDistance = (a: Point, b: Point, width: number, height: number) =>
  Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);

export function updateGestures(
  hands: [Hand | null, Hand | null],
  state: GestureState,
  strings: StringData[],
  width: number,
  height: number,
  now: number
): Preview {
  const justPinched: [boolean, boolean] = [false, false];
  for (const id of [0, 1] as const) {
    const hand = hands[id], pinch = state.pinches[id];
    if (!hand) {
      pinch.on = false; pinch.closeFrames = 0; pinch.openFrames = 0;
      continue;
    }
    const lm = hand.landmarks;
    const palm = Math.max(12, pixelDistance(lm[0], lm[9], width, height));
    const ratio = pixelDistance(lm[4], lm[8], width, height) / palm;
    if (!pinch.on) {
      pinch.closeFrames = ratio < 0.48 ? pinch.closeFrames + 1 : 0;
      if (pinch.closeFrames >= 2) { pinch.on = true; pinch.openFrames = 0; justPinched[id] = true; }
    } else {
      pinch.openFrames = ratio > 0.7 ? pinch.openFrames + 1 : 0;
      if (pinch.openFrames >= 2) { pinch.on = false; pinch.closeFrames = 0; }
    }
    hand.pinching = pinch.on;
    hand.pinchPoint = midpoint(lm[4], lm[8]);
  }

  // A new pinch near a star grabs that endpoint before it can start a new string.
  if (!state.preview) for (const id of [0, 1] as const) {
    const hand = hands[id];
    if (!hand || !justPinched[id] || state.grabs[id]) continue;
    const palm = pixelDistance(hand.landmarks[0], hand.landmarks[9], width, height);
    const reach = Math.min(72, Math.max(30, palm * 0.8));
    let nearest: { stringId: number; end: 'a' | 'b'; point: Point; distance: number } | null = null;
    for (const string of strings) for (const end of ['a', 'b'] as const) {
      if (state.grabs.some(grab => grab?.stringId === string.id && grab.end === end)) continue;
      const point = string[end];
      const distance = pixelDistance(hand.pinchPoint, point, width, height);
      if (distance <= reach && (!nearest || distance < nearest.distance)) nearest = { stringId: string.id, end, point, distance };
    }
    if (nearest) state.grabs[id] = {
      stringId: nearest.stringId,
      end: nearest.end,
      offset: { x: nearest.point.x - hand.pinchPoint.x, y: nearest.point.y - hand.pinchPoint.y }
    };
  }

  for (const id of [0, 1] as const) {
    const grab = state.grabs[id], hand = hands[id];
    if (!grab) continue;
    if (!hand?.pinching) { state.grabs[id] = null; continue; }
    // Hold the last stable position during the release hysteresis frames.
    if (state.pinches[id].openFrames > 0) continue;
    const string = strings.find(item => item.id === grab.stringId);
    if (!string) { state.grabs[id] = null; continue; }
    const target = {
      x: Math.max(0, Math.min(1, hand.pinchPoint.x + grab.offset.x)),
      y: Math.max(0, Math.min(1, hand.pinchPoint.y + grab.offset.y))
    };
    if (pixelDistance(target, string[grab.end === 'a' ? 'b' : 'a'], width, height) < 35) continue;
    const end = string[grab.end];
    end.x += (target.x - end.x) * 0.8;
    end.y += (target.y - end.y) * 0.8;
    string.chordIndex = chordIndexForLength(pixelDistance(string.a, string.b, width, height), width);
  }

  const bothPresent = Boolean(hands[0] && hands[1]);
  const bothPinching = Boolean(hands[0]?.pinching && hands[1]?.pinching);
  const bothStable = bothPinching && state.pinches[0].openFrames === 0 && state.pinches[1].openFrames === 0;
  const anyGrab = state.grabs[0] !== null || state.grabs[1] !== null;
  if (!bothPresent && state.preview) {
    state.missingSince ??= now;
  } else state.missingSince = null;

  if (!state.preview && state.armed && bothStable && !anyGrab) {
    state.preview = { a: { ...hands[0]!.pinchPoint }, b: { ...hands[1]!.pinchPoint } };
  } else if (state.preview && bothStable) {
    state.preview = { a: { ...hands[0]!.pinchPoint }, b: { ...hands[1]!.pinchPoint } };
  } else if (state.preview && (bothPresent || (state.missingSince !== null && now - state.missingSince > 300))) {
    const preview = state.preview;
    if (pixelDistance(preview.a, preview.b, width, height) >= 75) addString(strings, preview.a, preview.b, now, width, height);
    state.preview = null;
    state.armed = false;
  }
  if (!hands[0]?.pinching && !hands[1]?.pinching && !state.preview) state.armed = true;
  return state.preview;
}
