import type { Point } from './types';

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
export const subtract = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export function segmentIntersection(a: Point, b: Point, c: Point, d: Point) {
  const r = subtract(b, a), s = subtract(d, c), den = cross(r, s);
  if (Math.abs(den) < 1e-8) return null;
  const q = subtract(c, a), t = cross(q, s) / den, u = cross(q, r) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { point: { x: a.x + t * r.x, y: a.y + t * r.y }, alongString: u };
}
