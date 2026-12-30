import type { Hand, Point, StringData } from './types';
import { distance, segmentIntersection } from './math';
import { chordIndexForLength } from './chords';

const COLORS = ['#5cecff', '#ff75d4', '#b5ff65', '#ffe66b'];
let nextId = 1;

export function addString(strings: StringData[], a: Point, b: Point, now: number, width: number, height: number) {
  const length = Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  strings.push({ id: nextId++, a: { ...a }, b: { ...b }, color: COLORS[(nextId - 2) % COLORS.length], chordIndex: chordIndexForLength(length, width), createdAt: now, pluckTime: -10000, amplitude: 0, pluckAt: 0.5 });
  if (strings.length > 12) strings.shift();
}

export type Pluck = { string: StringData; point: Point; along: number; speed: number };
export type PluckState = { previous: Map<string, { point: Point; time: number }>; cooldown: Map<string, number> };
export const createPluckState = (): PluckState => ({ previous: new Map(), cooldown: new Map() });
const TIP_IDS = [4, 8, 12, 16, 20];

export function findPlucks(hands: [Hand | null, Hand | null], strings: StringData[], state: PluckState, width: number, height: number, now: number): Pluck[] {
  const plucks: Pluck[] = [];
  for (const hand of hands) {
    if (!hand) continue;
    for (const tip of TIP_IDS) {
      const key = `${hand.id}-${tip}`;
      const point = hand.landmarks[tip];
      const old = state.previous.get(key);
      state.previous.set(key, { point: { ...point }, time: now });
      if (!old || hand.pinching) continue;
      const speed = Math.hypot((point.x - old.point.x) * width, (point.y - old.point.y) * height) / Math.max(0.008, (now - old.time) / 1000);
      if (speed < 100) continue;
      for (const string of strings) {
        if (now - string.createdAt < 120) continue;
        if (distance(string.a, string.b) < 0.02) continue;
        const hit = segmentIntersection(old.point, point, string.a, string.b);
        if (!hit) continue;
        const coolKey = `${key}-${string.id}`;
        if (now - (state.cooldown.get(coolKey) ?? -10000) < 130) continue;
        state.cooldown.set(coolKey, now);
        plucks.push({ string, point: hit.point, along: hit.alongString, speed });
      }
    }
  }
  if (state.cooldown.size > 500) for (const [key, time] of state.cooldown) if (now - time > 1000) state.cooldown.delete(key);
  return plucks;
}
