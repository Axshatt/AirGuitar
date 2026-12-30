export type Point = { x: number; y: number };
export type Hand = {
  id: 0 | 1;
  landmarks: Point[];
  pinchPoint: Point;
  pinching: boolean;
};
export type StringData = {
  id: number;
  a: Point;
  b: Point;
  color: string;
  chordIndex: number;
  createdAt: number;
  pluckTime: number;
  amplitude: number;
  pluckAt: number;
};
export type Particle = {
  x: number; y: number; vx: number; vy: number;
  life: number; maxLife: number; size: number; color: string;
  kind?: 'dot' | 'star' | 'ember';
  twinkle?: number;
};
export type Preview = { a: Point; b: Point } | null;
