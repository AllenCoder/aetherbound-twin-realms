import { randRange } from './math';
import { BeamEffect, BiomeId, FloatingText, ShockwaveRing, SlashArc } from './types';

export const MAX_PARTICLES = 2048;

const HEX_CACHE = new Map<string, [number, number, number]>();

export function parseHexRgb(hex: string): [number, number, number] {
  const cached = HEX_CACHE.get(hex);
  if (cached) return cached;
  let r = 1;
  let g = 1;
  let b = 1;
  if (hex.startsWith('#')) {
    const clean = hex.slice(1);
    if (clean.length === 3) {
      r = parseInt(clean[0] + clean[0], 16) / 255;
      g = parseInt(clean[1] + clean[1], 16) / 255;
      b = parseInt(clean[2] + clean[2], 16) / 255;
    } else if (clean.length >= 6) {
      r = parseInt(clean.slice(0, 2), 16) / 255;
      g = parseInt(clean.slice(2, 4), 16) / 255;
      b = parseInt(clean.slice(4, 6), 16) / 255;
    }
  }
  const rgb: [number, number, number] = [r, g, b];
  HEX_CACHE.set(hex, rgb);
  return rgb;
}

/**
 * Zero-GC Struct-of-Arrays (SoA) Particle & Combat VFX Engine.
 * Uses pre-allocated contiguous Float32Array / Uint8Array buffers with O(1) swap-remove
 * so intense 2-player co-op combat produces ZERO garbage collection pauses on Intel i5 Macs.
 */
export class VFXManager {
  public count = 0;
  public readonly px = new Float32Array(MAX_PARTICLES);
  public readonly py = new Float32Array(MAX_PARTICLES);
  public readonly pvx = new Float32Array(MAX_PARTICLES);
  public readonly pvy = new Float32Array(MAX_PARTICLES);
  public readonly pSize = new Float32Array(MAX_PARTICLES);
  public readonly pEndSize = new Float32Array(MAX_PARTICLES);
  public readonly pLife = new Float32Array(MAX_PARTICLES);
  public readonly pMaxLife = new Float32Array(MAX_PARTICLES);
  public readonly pR = new Float32Array(MAX_PARTICLES);
  public readonly pG = new Float32Array(MAX_PARTICLES);
  public readonly pB = new Float32Array(MAX_PARTICLES);
  public readonly pAlpha = new Float32Array(MAX_PARTICLES);
  public readonly pRot = new Float32Array(MAX_PARTICLES);
  public readonly pRotSpd = new Float32Array(MAX_PARTICLES);
  public readonly pGrav = new Float32Array(MAX_PARTICLES);
  public readonly pAdditive = new Uint8Array(MAX_PARTICLES);
  // 0=circle, 1=spark, 2=diamond, 3=leaf, 4=ring
  public readonly pShape = new Uint8Array(MAX_PARTICLES);

  public slashArcs: SlashArc[] = [];
  public beams: BeamEffect[] = [];
  public rings: ShockwaveRing[] = [];
  public floatingTexts: FloatingText[] = [];
  public ambientDensity = 1.0;
  private ambientAccum = 0;

  clear(): void {
    this.count = 0;
    this.slashArcs.length = 0;
    this.beams.length = 0;
    this.rings.length = 0;
    this.floatingTexts.length = 0;
  }

  spawnParticle(p: {
    x: number;
    y: number;
    color: string;
    vx?: number;
    vy?: number;
    size?: number;
    endSize?: number;
    alpha?: number;
    maxLife?: number;
    gravity?: number;
    additive?: boolean;
    shape?: 'circle' | 'spark' | 'diamond' | 'leaf' | 'ring';
    rotation?: number;
    rotSpeed?: number;
  }): void {
    const idx = this.count < MAX_PARTICLES ? this.count++ : Math.floor(Math.random() * MAX_PARTICLES);
    const maxLife = p.maxLife ?? randRange(0.25, 0.68);
    const [r, g, b] = parseHexRgb(p.color);
    this.px[idx] = p.x;
    this.py[idx] = p.y;
    this.pvx[idx] = p.vx ?? randRange(-60, 60);
    this.pvy[idx] = p.vy ?? randRange(-60, 60);
    this.pSize[idx] = p.size ?? randRange(3.2, 6.8);
    this.pEndSize[idx] = p.endSize ?? 0.5;
    this.pLife[idx] = maxLife;
    this.pMaxLife[idx] = maxLife;
    this.pR[idx] = r;
    this.pG[idx] = g;
    this.pB[idx] = b;
    this.pAlpha[idx] = p.alpha ?? 1;
    this.pRot[idx] = p.rotation ?? Math.random() * Math.PI * 2;
    this.pRotSpd[idx] = p.rotSpeed ?? randRange(-4, 4);
    this.pGrav[idx] = p.gravity ?? 0;
    this.pAdditive[idx] = (p.additive ?? true) ? 1 : 0;
    this.pShape[idx] =
      p.shape === 'spark' ? 1 : p.shape === 'diamond' ? 2 : p.shape === 'leaf' ? 3 : p.shape === 'ring' ? 4 : 0;
  }

  burst(
    x: number,
    y: number,
    count: number,
    color: string,
    opts?: {
      speedMin?: number;
      speedMax?: number;
      sizeMin?: number;
      sizeMax?: number;
      lifeMin?: number;
      lifeMax?: number;
      shape?: 'circle' | 'spark' | 'diamond' | 'leaf' | 'ring';
      additive?: boolean;
      angleCenter?: number;
      angleSpread?: number;
    }
  ): void {
    const sMin = opts?.speedMin ?? 45;
    const sMax = opts?.speedMax ?? 210;
    const spread = opts?.angleSpread ?? Math.PI * 2;
    const center = opts?.angleCenter ?? 0;
    const n = Math.max(1, Math.round(count * Math.max(0.5, this.ambientDensity)));

    for (let i = 0; i < n; i++) {
      const a = center + (Math.random() - 0.5) * spread;
      const spd = randRange(sMin, sMax);
      this.spawnParticle({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: randRange(opts?.sizeMin ?? 3.2, opts?.sizeMax ?? 7.2),
        endSize: 0.4,
        color,
        maxLife: randRange(opts?.lifeMin ?? 0.22, opts?.lifeMax ?? 0.58),
        shape: opts?.shape ?? 'spark',
        additive: opts?.additive ?? true,
      });
    }
  }

  addSlash(arc: Omit<SlashArc, 'life'>): void {
    this.slashArcs.push({ ...arc, life: arc.maxLife });
  }

  addBeam(beam: Omit<BeamEffect, 'life'>): void {
    this.beams.push({ ...beam, life: beam.maxLife });
  }

  addRing(x: number, y: number, maxRadius: number, color: string, duration = 0.38, lineWidth = 4): void {
    this.rings.push({
      x,
      y,
      radius: 8,
      maxRadius,
      color,
      lineWidth,
      life: duration,
      maxLife: duration,
    });
  }

  addText(x: number, y: number, text: string, color: string, scale = 1, bold = false): void {
    if (this.floatingTexts.length > 48) this.floatingTexts.shift();
    this.floatingTexts.push({
      x: x + randRange(-14, 14),
      y: y + randRange(-8, 4),
      vy: -56 - scale * 16,
      text,
      color,
      scale,
      life: 0.95,
      maxLife: 0.95,
      bold,
    });
  }

  spawnBiomeAmbience(dt: number, biome: BiomeId, camX: number, camY: number, viewW: number, viewH: number): void {
    this.ambientAccum += dt * 22 * this.ambientDensity;
    while (this.ambientAccum >= 1) {
      this.ambientAccum -= 1;
      const x = camX + randRange(-viewW * 0.65, viewW * 0.65);
      const y = camY + randRange(-viewH * 0.65, viewH * 0.65);

      if (biome === 'sanctum') {
        this.spawnParticle({
          x,
          y,
          vx: randRange(-10, 12),
          vy: randRange(-26, -8),
          size: randRange(2.8, 5.4),
          endSize: 0.5,
          color: Math.random() < 0.5 ? '#ffe39b' : '#93e5ff',
          alpha: 0.8,
          maxLife: randRange(2.0, 3.8),
          shape: 'diamond',
          additive: true,
        });
      } else if (biome === 'glade') {
        const isLeaf = Math.random() < 0.3;
        this.spawnParticle({
          x,
          y,
          vx: randRange(-18, 26),
          vy: isLeaf ? randRange(12, 28) : randRange(-18, 12),
          size: isLeaf ? randRange(5, 8) : randRange(3, 5.8),
          endSize: isLeaf ? 3.5 : 0.8,
          color: isLeaf ? '#68d391' : Math.random() < 0.6 ? '#7efce0' : '#f7e07c',
          alpha: isLeaf ? 0.72 : 0.9,
          maxLife: randRange(2.2, 4.4),
          shape: isLeaf ? 'leaf' : 'circle',
          additive: !isLeaf,
        });
      } else if (biome === 'sunken') {
        this.spawnParticle({
          x,
          y,
          vx: randRange(-8, 8),
          vy: randRange(-36, -14),
          size: randRange(3, 6.2),
          endSize: 1.5,
          color: Math.random() < 0.5 ? '#66e7ff' : '#a7f3ff',
          alpha: 0.65,
          maxLife: randRange(1.8, 3.4),
          shape: Math.random() < 0.45 ? 'ring' : 'circle',
          additive: true,
        });
      } else if (biome === 'ember') {
        this.spawnParticle({
          x,
          y,
          vx: randRange(-18, 30),
          vy: randRange(-85, -30),
          size: randRange(2.8, 5.8),
          endSize: 0.3,
          color: Math.random() < 0.65 ? '#ff7c38' : '#ffd166',
          alpha: 0.92,
          maxLife: randRange(1.2, 2.5),
          shape: 'spark',
          additive: true,
        });
      } else {
        this.spawnParticle({
          x,
          y,
          vx: randRange(-14, 14),
          vy: randRange(-14, 14),
          size: randRange(2.5, 5.5),
          endSize: 0.2,
          color: Math.random() < 0.5 ? '#d8b4fe' : '#7dd3fc',
          alpha: 0.9,
          maxLife: randRange(1.8, 3.6),
          shape: 'diamond',
          additive: true,
        });
      }
    }
  }

  update(dt: number): void {
    const drag = Math.pow(0.22, dt);
    let i = 0;
    while (i < this.count) {
      const life = this.pLife[i] - dt;
      if (life <= 0) {
        // O(1) swap-remove with last live particle
        const last = --this.count;
        if (i !== last) {
          this.px[i] = this.px[last];
          this.py[i] = this.py[last];
          this.pvx[i] = this.pvx[last];
          this.pvy[i] = this.pvy[last];
          this.pSize[i] = this.pSize[last];
          this.pEndSize[i] = this.pEndSize[last];
          this.pLife[i] = this.pLife[last];
          this.pMaxLife[i] = this.pMaxLife[last];
          this.pR[i] = this.pR[last];
          this.pG[i] = this.pG[last];
          this.pB[i] = this.pB[last];
          this.pAlpha[i] = this.pAlpha[last];
          this.pRot[i] = this.pRot[last];
          this.pRotSpd[i] = this.pRotSpd[last];
          this.pGrav[i] = this.pGrav[last];
          this.pAdditive[i] = this.pAdditive[last];
          this.pShape[i] = this.pShape[last];
        }
        continue;
      }
      this.pLife[i] = life;
      this.px[i] += this.pvx[i] * dt;
      this.py[i] += this.pvy[i] * dt;
      this.pvy[i] += this.pGrav[i] * dt;
      this.pvx[i] *= drag;
      this.pvy[i] *= drag;
      this.pRot[i] += this.pRotSpd[i] * dt;
      i++;
    }

    for (let k = this.slashArcs.length - 1; k >= 0; k--) {
      this.slashArcs[k].life -= dt;
      if (this.slashArcs[k].life <= 0) this.slashArcs.splice(k, 1);
    }
    for (let k = this.beams.length - 1; k >= 0; k--) {
      this.beams[k].life -= dt;
      if (this.beams[k].life <= 0) this.beams.splice(k, 1);
    }
    for (let k = this.rings.length - 1; k >= 0; k--) {
      const r = this.rings[k];
      r.life -= dt;
      if (r.life <= 0) {
        this.rings.splice(k, 1);
        continue;
      }
      const prog = 1 - r.life / r.maxLife;
      r.radius = r.maxRadius * (1 - Math.pow(1 - prog, 3));
    }
    for (let k = this.floatingTexts.length - 1; k >= 0; k--) {
      const ft = this.floatingTexts[k];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(k, 1);
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= Math.pow(0.08, dt);
    }
  }
}
