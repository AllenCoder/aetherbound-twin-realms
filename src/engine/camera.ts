import { clamp, lerp } from './math';
import { HeroState } from './types';

export class CoopCamera {
  x = 0;
  y = 0;
  zoom = 1;
  targetZoom = 1;
  trauma = 0;
  shakeOffsetX = 0;
  shakeOffsetY = 0;
  shakeAngle = 0;
  punchX = 0;
  punchY = 0;
  cinematicFocus: { x: number; y: number; zoom: number; timer: number } | null = null;

  snapTo(x: number, y: number, zoom = 1): void {
    this.x = x;
    this.y = y;
    this.zoom = zoom;
    this.targetZoom = zoom;
  }

  addTrauma(amount: number, dirX = 0, dirY = 0): void {
    this.trauma = clamp(this.trauma + amount, 0, 1);
    this.punchX += dirX * amount * 14;
    this.punchY += dirY * amount * 14;
  }

  setCinematic(x: number, y: number, zoom: number, duration: number): void {
    this.cinematicFocus = { x, y, zoom, timer: duration };
  }

  update(
    dt: number,
    heroes: HeroState[],
    viewW: number,
    viewH: number,
    worldW: number,
    worldH: number
  ): void {
    let targetX = this.x;
    let targetY = this.y;
    let desiredZoom = 1.04;

    if (this.cinematicFocus) {
      this.cinematicFocus.timer -= dt;
      targetX = this.cinematicFocus.x;
      targetY = this.cinematicFocus.y;
      desiredZoom = this.cinematicFocus.zoom;
      if (this.cinematicFocus.timer <= 0) {
        this.cinematicFocus = null;
      }
    } else {
      const alive = heroes.filter((h) => !h.downed);
      const tracked = alive.length > 0 ? alive : heroes;
      let sumX = 0;
      let sumY = 0;
      let lookX = 0;
      let lookY = 0;

      for (const h of tracked) {
        sumX += h.x;
        sumY += h.y;
        lookX += Math.cos(h.facing) * 28;
        lookY += Math.sin(h.facing) * 28;
      }
      targetX = sumX / tracked.length + lookX / tracked.length;
      targetY = sumY / tracked.length + lookY / tracked.length;

      if (heroes.length >= 2) {
        const dx = Math.abs(heroes[0].x - heroes[1].x);
        const dy = Math.abs(heroes[0].y - heroes[1].y);
        const spreadX = (dx + 380) / Math.max(640, viewW);
        const spreadY = (dy + 300) / Math.max(400, viewH);
        const neededZoom = 1 / Math.max(spreadX, spreadY, 0.92);
        desiredZoom = clamp(neededZoom, 0.68, 1.08);
      }
    }

    const followSpeed = 1 - Math.exp(-7.5 * dt);
    const zoomSpeed = 1 - Math.exp(-4.5 * dt);

    this.x = lerp(this.x, targetX, followSpeed);
    this.y = lerp(this.y, targetY, followSpeed);
    this.targetZoom = desiredZoom;
    this.zoom = lerp(this.zoom, this.targetZoom, zoomSpeed);

    // Clamp to world bounds cleanly
    const halfW = viewW / (2 * this.zoom);
    const halfH = viewH / (2 * this.zoom);
    if (worldW > halfW * 2) {
      this.x = clamp(this.x, halfW, worldW - halfW);
    } else {
      this.x = worldW * 0.5;
    }
    if (worldH > halfH * 2) {
      this.y = clamp(this.y, halfH, worldH - halfH);
    } else {
      this.y = worldH * 0.5;
    }

    // Trauma-squared shake + directional punch decay
    this.trauma = Math.max(0, this.trauma - dt * 2.1);
    const shake = this.trauma * this.trauma;
    const t = performance.now() * 0.045;
    this.shakeOffsetX = (Math.sin(t * 2.3) + Math.cos(t * 5.7) * 0.5) * shake * 16 + this.punchX;
    this.shakeOffsetY = (Math.cos(t * 2.9) + Math.sin(t * 6.1) * 0.5) * shake * 16 + this.punchY;
    this.shakeAngle = Math.sin(t * 3.1) * shake * 0.015;
    this.punchX *= Math.exp(-18 * dt);
    this.punchY *= Math.exp(-18 * dt);
  }

  screenToWorld(sx: number, sy: number, viewW: number, viewH: number): { x: number; y: number } {
    return {
      x: (sx - viewW * 0.5) / this.zoom + this.x,
      y: (sy - viewH * 0.5) / this.zoom + this.y,
    };
  }
}
