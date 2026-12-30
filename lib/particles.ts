import type { Particle, Point } from './types';

export function burst(particles: Particle[], point: Point, width: number, height: number, speed: number) {
  const count = Math.min(44, 20 + Math.floor(speed / 75));
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const force = (55 + Math.random() * 240) / Math.max(width, height);
    const maxLife = 0.55 + Math.random() * 0.6;
    particles.push({
      x: point.x, y: point.y,
      vx: Math.cos(angle) * force,
      vy: Math.sin(angle) * force - 0.04,
      life: maxLife,
      maxLife,
      size: 0.9 + Math.random() * 2.2,
      color: Math.random() > 0.25 ? `hsl(${Math.floor(Math.random() * 360)}, 100%, 74%)` : '#ffffff'
    });
  }
  if (particles.length > 360) particles.splice(0, particles.length - 360);
}

export function updateParticles(particles: Particle[], dt: number) {
  let kept = 0;
  for (const p of particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 0.25 * dt;
    p.vx *= Math.exp(-2 * dt);
    p.life -= dt;
    if (p.life > 0) particles[kept++] = p;
  }
  particles.length = kept;
}
