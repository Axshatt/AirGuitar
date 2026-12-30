import type { Particle, Point, StringData } from './types';

const MAX_PARTICLES = 600;

function pickSparkleColor() {
  return Math.random() > 0.24 ? `hsl(${Math.floor(Math.random() * 360)}, 100%, 76%)` : '#ffffff';
}

export function burst(particles: Particle[], point: Point, width: number, height: number, speed: number) {
  const count = Math.min(76, 36 + Math.floor(speed / 50));
  const scale = Math.max(width, height);
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const isStar = Math.random() < 0.3;
    const force = (isStar ? 40 + Math.random() * 210 : 55 + Math.random() * 290) / scale;
    const maxLife = isStar ? 0.65 + Math.random() * 0.75 : 0.45 + Math.random() * 0.65;
    particles.push({
      x: point.x,
      y: point.y,
      vx: Math.cos(angle) * force,
      vy: Math.sin(angle) * force - (isStar ? 0.06 : 0.04),
      life: maxLife,
      maxLife,
      size: isStar ? 2.8 + Math.random() * 3.4 : 0.8 + Math.random() * 2.1,
      color: pickSparkleColor(),
      kind: isStar ? 'star' : 'dot',
      twinkle: Math.random() * Math.PI * 2
    });
  }
  if (particles.length > MAX_PARTICLES) particles.splice(0, particles.length - MAX_PARTICLES);
}

// Shed subtle twinkling sparkles along vibrating strings while they ring out.
export function emitEmbers(particles: Particle[], string: StringData, now: number, dt: number) {
  const age = (now - string.pluckTime) / 1000;
  if (age < 0 || age >= 2.1) return;
  const intensity = Math.exp(-age * 1.9);
  const expected = intensity * dt * 28;
  const count = Math.floor(expected) + (Math.random() < expected % 1 ? 1 : 0);
  if (count <= 0) return;

  for (let i = 0; i < count; i++) {
    const u = Math.random();
    const isStar = Math.random() < 0.38;
    const hue = (now * 0.08 + string.id * 57 + u * 342) % 360;
    const maxLife = 0.55 + Math.random() * 0.65;
    particles.push({
      x: string.a.x + (string.b.x - string.a.x) * u + (Math.random() - 0.5) * 0.012,
      y: string.a.y + (string.b.y - string.a.y) * u + (Math.random() - 0.5) * 0.012,
      vx: (Math.random() - 0.5) * 0.05,
      vy: -(0.04 + Math.random() * 0.09),
      life: maxLife,
      maxLife,
      size: isStar ? 2.4 + Math.random() * 2.8 : 0.8 + Math.random() * 1.6,
      color: Math.random() > 0.2 ? `hsl(${hue}, 100%, 78%)` : '#ffffff',
      kind: isStar ? 'star' : 'ember',
      twinkle: Math.random() * Math.PI * 2
    });
  }
  if (particles.length > MAX_PARTICLES) particles.splice(0, particles.length - MAX_PARTICLES);
}

export function updateParticles(particles: Particle[], dt: number) {
  const drag = Math.exp(-2 * dt);
  let kept = 0;
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += (p.kind === 'ember' ? -0.05 : 0.22) * dt;
    p.vx *= drag;
    p.life -= dt;
    if (p.life > 0) particles[kept++] = p;
  }
  particles.length = kept;
}
