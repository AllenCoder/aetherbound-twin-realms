import { CoopCamera } from './camera';
import { clamp, mulberry32 } from './math';
import {
  BiomeId,
  BiomeZone,
  Chest,
  EnemyState,
  HealingShrine,
  HeroState,
  LightSource,
  NPC,
  Projectile,
  PuzzleObject,
  WarpPortal,
  WorldProp,
} from './types';
import { VFXManager } from './vfx';

interface BiomePalette {
  baseA: string;
  baseB: string;
  accent: string;
  stoneA: string;
  stoneB: string;
  wallTop: string;
  wallSide: string;
  wallEdge: string;
  runeColor: string;
  godRayColor: string;
  tint: string;
  tintAlpha: number;
}

const PALETTES: Record<BiomeId, BiomePalette> = {
  sanctum: {
    baseA: '#162436',
    baseB: '#1f334a',
    accent: '#2c4a64',
    stoneA: '#2a3e54',
    stoneB: '#364f69',
    wallTop: '#243448',
    wallSide: '#121c29',
    wallEdge: '#68b4d8',
    runeColor: '#ffd479',
    godRayColor: 'rgba(255, 224, 150, 0.08)',
    tint: '#0c1628',
    tintAlpha: 0.24,
  },
  glade: {
    baseA: '#122922',
    baseB: '#1a3c2f',
    accent: '#245440',
    stoneA: '#2a453b',
    stoneB: '#345548',
    wallTop: '#163026',
    wallSide: '#0c1d17',
    wallEdge: '#4fd1a5',
    runeColor: '#76ffd4',
    godRayColor: 'rgba(130, 255, 200, 0.08)',
    tint: '#061a14',
    tintAlpha: 0.28,
  },
  sunken: {
    baseA: '#102234',
    baseB: '#16314a',
    accent: '#1f4463',
    stoneA: '#24435c',
    stoneB: '#2d5370',
    wallTop: '#1a354d',
    wallSide: '#0c1a29',
    wallEdge: '#5ad8ff',
    runeColor: '#6beeff',
    godRayColor: 'rgba(110, 232, 255, 0.09)',
    tint: '#041224',
    tintAlpha: 0.32,
  },
  ember: {
    baseA: '#221417',
    baseB: '#311b1e',
    accent: '#472524',
    stoneA: '#3a2626',
    stoneB: '#4a302e',
    wallTop: '#2b1b1c',
    wallSide: '#140c0d',
    wallEdge: '#ff7d47',
    runeColor: '#ff9b42',
    godRayColor: 'rgba(255, 148, 72, 0.08)',
    tint: '#1c0806',
    tintAlpha: 0.3,
  },
  astral: {
    baseA: '#14122b',
    baseB: '#1d1940',
    accent: '#2c2559',
    stoneA: '#282352',
    stoneB: '#352f69',
    wallTop: '#221c47',
    wallSide: '#0e0b22',
    wallEdge: '#c084fc',
    runeColor: '#d8b4fe',
    godRayColor: 'rgba(196, 152, 255, 0.09)',
    tint: '#09061d',
    tintAlpha: 0.32,
  },
};

export interface RenderContextState {
  zone: BiomeZone;
  heroes: HeroState[];
  enemies: EnemyState[];
  projectiles: Projectile[];
  vfx: VFXManager;
  camera: CoopCamera;
  time: number;
  resonance: number;
  ultimateFlash: number;
  interactHint: { x: number; y: number; text: string; color: string } | null;
}

export class GameRenderer {
  private ctx: CanvasRenderingContext2D;
  private bakedBiomeId: BiomeId | null = null;
  private bakedCanvas: HTMLCanvasElement;
  private lightCanvas: HTMLCanvasElement;
  private lightCtx: CanvasRenderingContext2D;
  private lightMaskSprite: HTMLCanvasElement;
  private glowSpriteCache: Map<string, HTMLCanvasElement> = new Map();
  private vignetteCanvas: HTMLCanvasElement;
  public viewW = 1280;
  public viewH = 720;
  public dpr = 1;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.bakedCanvas = document.createElement('canvas');
    this.lightCanvas = document.createElement('canvas');
    this.vignetteCanvas = document.createElement('canvas');
    const lctx = this.lightCanvas.getContext('2d');
    if (!lctx) throw new Error('Light canvas unavailable');
    this.lightCtx = lctx;
    this.lightMaskSprite = this.createRadialSprite('rgba(0,0,0,0.95)', 'rgba(0,0,0,0.4)');
    this.resize();
  }

  private createRadialSprite(innerColor: string, midColor?: string): HTMLCanvasElement {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d')!;
    const half = size * 0.5;
    const grad = g.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, innerColor);
    if (midColor) grad.addColorStop(0.55, midColor);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  private getGlowSprite(color: string): HTMLCanvasElement {
    let spr = this.glowSpriteCache.get(color);
    if (!spr) {
      spr = this.createRadialSprite(color);
      this.glowSpriteCache.set(color, spr);
    }
    return spr;
  }

  resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);
    this.canvas.style.width = `${this.viewW}px`;
    this.canvas.style.height = `${this.viewH}px`;

    // Quarter-res light buffer + pre-baked vignette for locked 60fps on Intel Mac GPUs
    this.lightCanvas.width = Math.max(240, Math.floor(this.viewW * 0.35));
    this.lightCanvas.height = Math.max(135, Math.floor(this.viewH * 0.35));

    this.vignetteCanvas.width = Math.max(320, Math.floor(this.viewW * 0.5));
    this.vignetteCanvas.height = Math.max(180, Math.floor(this.viewH * 0.5));
    const vctx = this.vignetteCanvas.getContext('2d')!;
    const vw = this.vignetteCanvas.width;
    const vh = this.vignetteCanvas.height;
    const grad = vctx.createRadialGradient(vw * 0.5, vh * 0.5, Math.min(vw, vh) * 0.35, vw * 0.5, vh * 0.5, Math.max(vw, vh) * 0.72);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(3, 6, 14, 0.56)');
    vctx.clearRect(0, 0, vw, vh);
    vctx.fillStyle = grad;
    vctx.fillRect(0, 0, vw, vh);
  }

  invalidateBiomeCache(): void {
    this.bakedBiomeId = null;
  }

  private bakeBiomeGround(zone: BiomeZone): void {
    this.bakedBiomeId = zone.id;
    this.bakedCanvas.width = zone.width;
    this.bakedCanvas.height = zone.height;
    const g = this.bakedCanvas.getContext('2d');
    if (!g) return;

    const pal = PALETTES[zone.id];
    const rng = mulberry32(zone.id.charCodeAt(0) * 9973 + zone.width);

    // Rich radial atmospheric base gradient
    const bgGrad = g.createRadialGradient(
      zone.width * 0.5,
      zone.height * 0.45,
      80,
      zone.width * 0.5,
      zone.height * 0.5,
      Math.max(zone.width, zone.height) * 0.72
    );
    bgGrad.addColorStop(0, pal.baseB);
    bgGrad.addColorStop(0.65, pal.baseA);
    bgGrad.addColorStop(1, '#090c14');
    g.fillStyle = bgGrad;
    g.fillRect(0, 0, zone.width, zone.height);

    // Painterly organic terrain patches
    for (let i = 0; i < 190; i++) {
      const px = rng() * zone.width;
      const py = rng() * zone.height;
      const rx = 50 + rng() * 140;
      const ry = 35 + rng() * 95;
      const rot = rng() * Math.PI;
      g.save();
      g.translate(px, py);
      g.rotate(rot);
      g.fillStyle = i % 3 === 0 ? pal.accent : pal.baseB;
      g.globalAlpha = 0.14 + rng() * 0.14;
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }

    // Hand-crafted stone tile grid with weathered variations & cracks
    const tile = 64;
    for (let y = 64; y < zone.height - 64; y += tile) {
      for (let x = 64; x < zone.width - 64; x += tile) {
        if (rng() > 0.56) continue;
        const jitterX = (rng() - 0.5) * 4;
        const jitterY = (rng() - 0.5) * 4;
        const w = tile - 7 - rng() * 4;
        const h = tile - 7 - rng() * 4;
        g.fillStyle = rng() > 0.5 ? pal.stoneA : pal.stoneB;
        g.globalAlpha = 0.24 + rng() * 0.18;
        this.roundRect(g, x + jitterX, y + jitterY, w, h, 8);
        g.fill();

        // Highlight rim
        g.strokeStyle = pal.wallEdge;
        g.globalAlpha = 0.08;
        g.lineWidth = 1;
        g.stroke();
      }
    }
    g.globalAlpha = 1;

    // Sacred pathways connecting spawn to portals & boss arena
    const drawPath = (x1: number, y1: number, x2: number, y2: number, width: number) => {
      g.save();
      g.strokeStyle = pal.stoneB;
      g.globalAlpha = 0.42;
      g.lineWidth = width;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();

      g.strokeStyle = pal.runeColor;
      g.globalAlpha = 0.12;
      g.lineWidth = 3;
      g.setLineDash([16, 18]);
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
      g.restore();
    };

    for (const portal of zone.portals) {
      drawPath(zone.spawnP1.x, zone.spawnP1.y, portal.x, portal.y, 68);
    }

    // Sanctum central ornate mosaic mandala
    if (zone.id === 'sanctum') {
      this.drawOrnateMandala(g, zone.width * 0.5, zone.height * 0.5, 220, pal.runeColor, '#64d2ff');
    }

    // Boss arena ceremonial rune circle
    if (zone.bossSpawn) {
      const { arenaCenter, arenaRadius } = zone.bossSpawn;
      this.drawOrnateMandala(g, arenaCenter.x, arenaCenter.y, arenaRadius * 0.88, pal.runeColor, pal.wallEdge);
    }

    // Subtle painterly foliage tufts / pebbles
    for (let i = 0; i < 320; i++) {
      const x = 60 + rng() * (zone.width - 120);
      const y = 60 + rng() * (zone.height - 120);
      g.fillStyle = rng() > 0.5 ? pal.wallEdge : pal.runeColor;
      g.globalAlpha = 0.12 + rng() * 0.15;
      g.beginPath();
      g.arc(x, y, 1.5 + rng() * 3.5, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;

    // Baked architectural walls with 2.5D bevel height & soft ambient occlusion
    for (const w of zone.walls) {
      // Soft AO shadow beneath wall
      g.save();
      g.fillStyle = 'rgba(0, 0, 0, 0.42)';
      this.roundRect(g, w.x + 6, w.y + 12, w.w, w.h + 10, 10);
      g.fill();

      // Front cliff / masonry vertical face
      const faceGrad = g.createLinearGradient(w.x, w.y, w.x, w.y + w.h);
      faceGrad.addColorStop(0, pal.wallTop);
      faceGrad.addColorStop(1, pal.wallSide);
      g.fillStyle = faceGrad;
      this.roundRect(g, w.x, w.y, w.w, w.h, 8);
      g.fill();

      // Top cap slightly lifted for 2.5D depth
      const capH = Math.max(10, w.h - 14);
      g.fillStyle = pal.wallTop;
      this.roundRect(g, w.x + 2, w.y + 2, w.w - 4, capH, 6);
      g.fill();

      // Luminous rim trim
      g.strokeStyle = pal.wallEdge;
      g.globalAlpha = 0.34;
      g.lineWidth = 2;
      this.roundRect(g, w.x + 2, w.y + 2, w.w - 4, capH, 6);
      g.stroke();

      // Subtle masonry notches
      g.globalAlpha = 0.14;
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1;
      for (let bx = w.x + 36; bx < w.x + w.w - 20; bx += 42) {
        g.beginPath();
        g.moveTo(bx, w.y + 4);
        g.lineTo(bx, w.y + capH - 2);
        g.stroke();
      }
      g.restore();
    }
  }

  private drawOrnateMandala(
    g: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    colorA: string,
    colorB: string
  ): void {
    g.save();
    g.translate(cx, cy);
    const grad = g.createRadialGradient(0, 0, r * 0.08, 0, 0, r);
    grad.addColorStop(0, 'rgba(255, 226, 150, 0.14)');
    grad.addColorStop(0.55, 'rgba(92, 198, 255, 0.08)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fill();

    g.strokeStyle = colorA;
    g.globalAlpha = 0.28;
    g.lineWidth = 3;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();

    g.strokeStyle = colorB;
    g.globalAlpha = 0.22;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(0, 0, r * 0.78, 0, Math.PI * 2);
    g.stroke();

    // 12 zodiac spokes
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.beginPath();
      g.moveTo(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3);
      g.lineTo(Math.cos(a) * r * 0.96, Math.sin(a) * r * 0.96);
      g.stroke();
    }

    // Center twin sun & moon crest
    g.strokeStyle = colorA;
    g.globalAlpha = 0.32;
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(-14, 0, 26, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = colorB;
    g.beginPath();
    g.arc(14, 0, 26, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }

  public render(state: RenderContextState): void {
    const { zone, heroes, enemies, projectiles, vfx, camera, time, resonance, ultimateFlash, interactHint } = state;

    if (this.bakedBiomeId !== zone.id) {
      this.bakeBiomeGround(zone);
    }

    const ctx = this.ctx;
    const pal = PALETTES[zone.id];

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Deep backdrop
    ctx.fillStyle = '#060911';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // World Camera Transform
    ctx.save();
    ctx.translate(this.viewW * 0.5 + camera.shakeOffsetX, this.viewH * 0.5 + camera.shakeOffsetY);
    if (camera.shakeAngle !== 0) ctx.rotate(camera.shakeAngle);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    // 1. Baked Biome Terrain
    ctx.drawImage(this.bakedCanvas, 0, 0);

    // 2. Animated Liquids / Hazards (Water, Lava, Void)
    this.drawHazards(ctx, zone, time);

    // 3. Floor-level Puzzles (Plates, Bridges) & Portals
    this.drawFloorPuzzlesAndPortals(ctx, zone, time);

    // 4. Enemy Ground Telegraphs (crisp readability underneath actors)
    this.drawTelegraphs(ctx, enemies, time);

    // 5. Co-op Resonance Filament between Solaris & Lunara
    this.drawResonanceLink(ctx, heroes, resonance, time);

    // 6. Depth-sorted actors, props, chests, shrines, NPCs, enemies, heroes
    type DrawItem = { y: number; draw: () => void };
    const drawList: DrawItem[] = [];

    for (const prop of zone.props) {
      if (prop.destroyed) continue;
      drawList.push({ y: prop.y, draw: () => this.drawProp(ctx, prop, zone.id, time) });
    }
    for (const puz of zone.puzzles) {
      if (puz.kind === 'gate' || puz.kind === 'prism' || puz.kind === 'brazier' || puz.kind === 'crystal_switch') {
        drawList.push({ y: puz.y + puz.h * 0.5, draw: () => this.drawStandingPuzzle(ctx, puz, time) });
      }
    }
    for (const chest of zone.chests) {
      drawList.push({ y: chest.y, draw: () => this.drawChest(ctx, chest, time) });
    }
    for (const shrine of zone.shrines) {
      drawList.push({ y: shrine.y, draw: () => this.drawShrine(ctx, shrine, time) });
    }
    for (const npc of zone.npcs) {
      drawList.push({ y: npc.y, draw: () => this.drawNPC(ctx, npc, time) });
    }
    for (const enemy of enemies) {
      if (enemy.dead) continue;
      drawList.push({ y: enemy.y, draw: () => this.drawEnemy(ctx, enemy, time) });
    }
    for (const hero of heroes) {
      drawList.push({ y: hero.y, draw: () => this.drawHero(ctx, hero, time) });
    }

    drawList.sort((a, b) => a.y - b.y);
    for (const item of drawList) {
      item.draw();
    }

    // 7. Combat Slash Arcs, Beams, Projectiles, Shockwave Rings & Particles
    this.drawSlashArcs(ctx, vfx);
    this.drawBeams(ctx, vfx);
    this.drawProjectiles(ctx, projectiles, time);
    this.drawRings(ctx, vfx);
    this.drawParticles(ctx, vfx);

    // 8. World-space Interaction Prompt
    if (interactHint) {
      this.drawInteractPrompt(ctx, interactHint.x, interactHint.y, interactHint.text, interactHint.color, time);
    }

    // 9. Floating Combat Numbers
    this.drawFloatingTexts(ctx, vfx);

    ctx.restore(); // End world space

    // 10. Real-Time Dynamic Lighting & Volumetric God Rays Pass (Screen Space)
    const lights = this.collectLights(zone, heroes, enemies, projectiles, time);
    this.renderDynamicLighting(ctx, pal, lights, camera, time);
    this.renderGodRays(ctx, pal, time);

    // 11. Cinematic Vignette & Twin Eclipse Flash
    this.renderVignette(ctx, ultimateFlash);

    // 12. Live Ornate Minimap (Right-side above Quest Tracker)
    this.drawMinimap(ctx, zone, heroes, enemies);

    ctx.restore();
  }

  private drawHazards(ctx: CanvasRenderingContext2D, zone: BiomeZone, time: number): void {
    for (const hz of zone.hazards) {
      ctx.save();
      this.roundRect(ctx, hz.x, hz.y, hz.w, hz.h, 14);
      ctx.clip();

      if (hz.kind === 'water') {
        const grad = ctx.createLinearGradient(hz.x, hz.y, hz.x, hz.y + hz.h);
        grad.addColorStop(0, '#0a334e');
        grad.addColorStop(0.5, '#0f4c6e');
        grad.addColorStop(1, '#08253a');
        ctx.fillStyle = grad;
        ctx.fillRect(hz.x, hz.y, hz.w, hz.h);

        // Animated water caustic shimmer ribbons
        ctx.strokeStyle = 'rgba(130, 236, 255, 0.28)';
        ctx.lineWidth = 2;
        for (let wy = hz.y + 18; wy < hz.y + hz.h; wy += 28) {
          ctx.beginPath();
          for (let wx = hz.x; wx <= hz.x + hz.w; wx += 24) {
            const off = Math.sin(wx * 0.03 + time * 2.2 + wy * 0.04) * 5;
            if (wx === hz.x) ctx.moveTo(wx, wy + off);
            else ctx.lineTo(wx, wy + off);
          }
          ctx.stroke();
        }
      } else if (hz.kind === 'lava') {
        const cooled = (hz.cooledTimer || 0) > 0;
        if (cooled) {
          ctx.fillStyle = '#243a4d';
          ctx.fillRect(hz.x, hz.y, hz.w, hz.h);
          ctx.strokeStyle = '#7ce8ff';
          ctx.lineWidth = 2;
          ctx.globalAlpha = 0.65;
          for (let x = hz.x + 20; x < hz.x + hz.w; x += 48) {
            ctx.beginPath();
            ctx.moveTo(x, hz.y);
            ctx.lineTo(x + 18, hz.y + hz.h);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        } else {
          const grad = ctx.createLinearGradient(hz.x, hz.y, hz.x + hz.w, hz.y + hz.h);
          grad.addColorStop(0, '#7c1808');
          grad.addColorStop(0.5, '#d94511');
          grad.addColorStop(1, '#8c1d0a');
          ctx.fillStyle = grad;
          ctx.fillRect(hz.x, hz.y, hz.w, hz.h);

          // Glowing magma fissures
          ctx.strokeStyle = '#ffd166';
          ctx.lineWidth = 3;
          ctx.globalAlpha = 0.55 + Math.sin(time * 3.5) * 0.2;
          for (let ly = hz.y + 22; ly < hz.y + hz.h; ly += 36) {
            ctx.beginPath();
            for (let lx = hz.x; lx <= hz.x + hz.w; lx += 28) {
              const off = Math.sin(lx * 0.025 - time * 1.8 + ly) * 7;
              if (lx === hz.x) ctx.moveTo(lx, ly + off);
              else ctx.lineTo(lx, ly + off);
            }
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
      } else {
        // Astral starlight abyss
        ctx.fillStyle = '#060414';
        ctx.fillRect(hz.x, hz.y, hz.w, hz.h);
        for (let i = 0; i < 18; i++) {
          const sx = hz.x + ((i * 97 + time * 12) % hz.w);
          const sy = hz.y + ((i * 61) % hz.h);
          ctx.fillStyle = i % 2 === 0 ? '#a78bfa' : '#7dd3fc';
          ctx.globalAlpha = 0.4 + Math.sin(time * 3 + i) * 0.3;
          ctx.beginPath();
          ctx.arc(sx, sy, 1.5 + (i % 3), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // Rim bevel border
      ctx.strokeStyle = hz.kind === 'lava' ? ((hz.cooledTimer || 0) > 0 ? '#7ce8ff' : '#ff8c42') : '#56ccf2';
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 3;
      this.roundRect(ctx, hz.x + 1, hz.y + 1, hz.w - 2, hz.h - 2, 14);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawFloorPuzzlesAndPortals(ctx: CanvasRenderingContext2D, zone: BiomeZone, time: number): void {
    // Bridges first (walkable over water/lava/void when activated)
    for (const puz of zone.puzzles) {
      if (puz.kind === 'bridge') {
        ctx.save();
        if (puz.activated) {
          const grad = ctx.createLinearGradient(puz.x, puz.y, puz.x + puz.w, puz.y + puz.h);
          grad.addColorStop(0, 'rgba(255, 210, 115, 0.72)');
          grad.addColorStop(0.5, 'rgba(130, 224, 255, 0.78)');
          grad.addColorStop(1, 'rgba(196, 150, 255, 0.72)');
          ctx.fillStyle = grad;
          this.roundRect(ctx, puz.x, puz.y, puz.w, puz.h, 8);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.stroke();
        } else {
          ctx.strokeStyle = 'rgba(140, 210, 255, 0.25)';
          ctx.setLineDash([8, 8]);
          ctx.lineWidth = 2;
          this.roundRect(ctx, puz.x, puz.y, puz.w, puz.h, 8);
          ctx.stroke();
        }
        ctx.restore();
      } else if (puz.kind === 'plate') {
        ctx.save();
        const color =
          puz.requiredElement === 'solar'
            ? '#ffb74d'
            : puz.requiredElement === 'lunar'
            ? '#64d8ff'
            : '#a78bfa';
        ctx.fillStyle = puz.activated ? color : 'rgba(20, 30, 46, 0.85)';
        ctx.globalAlpha = puz.activated ? 0.82 : 0.9;
        ctx.beginPath();
        ctx.arc(puz.x, puz.y, puz.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = color;
        ctx.globalAlpha = puz.activated ? 1 : 0.65;
        ctx.lineWidth = 3;
        ctx.stroke();

        // Inner pulsing rune ring
        ctx.beginPath();
        ctx.arc(puz.x, puz.y, puz.radius * (0.58 + Math.sin(time * 4) * 0.06), 0, Math.PI * 2);
        ctx.stroke();

        // Sun / Moon emblem inside plate
        ctx.fillStyle = puz.activated ? '#ffffff' : color;
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const glyph = puz.requiredElement === 'solar' ? '☀' : puz.requiredElement === 'lunar' ? '☽' : '✦';
        ctx.fillText(glyph, puz.x, puz.y + 1);
        ctx.restore();
      }
    }

    // Portals
    for (const portal of zone.portals) {
      ctx.save();
      ctx.translate(portal.x, portal.y);
      const pulse = 1 + Math.sin(time * 3.5) * 0.06;

      // Outer rune ring
      ctx.save();
      ctx.rotate(time * 0.8);
      ctx.strokeStyle = portal.unlocked ? portal.color : '#64748b';
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, 44 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Swirling core
      const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, 38);
      if (portal.unlocked) {
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.35, portal.color);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      } else {
        grad.addColorStop(0, '#475569');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, 38 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Label above portal
      ctx.font = '600 13px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(7, 11, 22, 0.78)';
      const w = ctx.measureText(portal.label).width + 20;
      this.roundRect(ctx, -w * 0.5, -66, w, 24, 12);
      ctx.fill();
      ctx.strokeStyle = portal.unlocked ? portal.color : '#64748b';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = portal.unlocked ? '#f8fafc' : '#94a3b8';
      ctx.fillText(portal.unlocked ? portal.label : `🔒 ${portal.label}`, 0, -50);
      ctx.restore();
    }
  }

  private drawStandingPuzzle(ctx: CanvasRenderingContext2D, puz: PuzzleObject, time: number): void {
    ctx.save();
    if (puz.kind === 'gate') {
      if (puz.activated) {
        // Open rune archway shimmer
        ctx.strokeStyle = 'rgba(130, 255, 220, 0.4)';
        ctx.lineWidth = 2;
        this.roundRect(ctx, puz.x, puz.y, puz.w, puz.h, 6);
        ctx.stroke();
      } else {
        // Sealed energy barrier
        const grad = ctx.createLinearGradient(puz.x, puz.y, puz.x + puz.w, puz.y + puz.h);
        grad.addColorStop(0, '#312e81');
        grad.addColorStop(0.5, '#6366f1');
        grad.addColorStop(1, '#312e81');
        ctx.fillStyle = grad;
        ctx.globalAlpha = 0.88;
        this.roundRect(ctx, puz.x, puz.y, puz.w, puz.h, 6);
        ctx.fill();

        ctx.strokeStyle = '#c4b5fd';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Seal glyph
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(puz.label || '双人封印门', puz.x + puz.w * 0.5, puz.y + puz.h * 0.5);
      }
    } else if (puz.kind === 'brazier' || puz.kind === 'crystal_switch' || puz.kind === 'prism') {
      ctx.translate(puz.x, puz.y);
      // Shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
      ctx.beginPath();
      ctx.ellipse(0, 12, 20, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      // Pedestal
      ctx.fillStyle = '#2d3748';
      ctx.beginPath();
      ctx.arc(0, 2, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = puz.activated ? '#ffd166' : '#64748b';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      const col =
        puz.kind === 'brazier'
          ? '#ff8c42'
          : puz.kind === 'prism'
          ? '#6beeff'
          : '#c084fc';

      // Floating crystal / flame
      const bob = Math.sin(time * 4 + puz.x) * 4;
      ctx.fillStyle = puz.activated ? col : '#475569';
      ctx.beginPath();
      ctx.moveTo(0, -24 + bob);
      ctx.lineTo(12, -4 + bob);
      ctx.lineTo(0, 10 + bob);
      ctx.lineTo(-12, -4 + bob);
      ctx.closePath();
      ctx.fill();

      if (puz.activated) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      if (puz.label && !puz.activated) {
        ctx.font = '600 11px sans-serif';
        ctx.fillStyle = '#e2e8f0';
        ctx.textAlign = 'center';
        ctx.fillText(puz.label, 0, -32 + bob);
      }
    }
    ctx.restore();
  }

  private drawProp(ctx: CanvasRenderingContext2D, prop: WorldProp, biome: BiomeId, time: number): void {
    ctx.save();
    ctx.translate(prop.x, prop.y);
    const s = prop.scale;

    // Ground contact shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(0, 6 * s, prop.radius * 1.15, prop.radius * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();

    if (prop.kind === 'tree') {
      const sway = Math.sin(time * 1.6 + prop.x * 0.02) * 3.5;
      // Trunk
      ctx.fillStyle = '#3b271c';
      this.roundRect(ctx, -7 * s, -22 * s, 14 * s, 28 * s, 5);
      ctx.fill();
      // Multi-layered painterly foliage canopy
      const c1 = biome === 'glade' ? '#134e3e' : '#1b3b4b';
      const c2 = biome === 'glade' ? '#1f7a5c' : '#2b5e73';
      const c3 = biome === 'glade' ? '#4de2a8' : '#74d6ff';
      ctx.fillStyle = c1;
      ctx.beginPath();
      ctx.arc(-14 * s + sway * 0.6, -28 * s, 24 * s, 0, Math.PI * 2);
      ctx.arc(15 * s + sway * 0.6, -26 * s, 22 * s, 0, Math.PI * 2);
      ctx.arc(sway, -42 * s, 28 * s, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = c2;
      ctx.beginPath();
      ctx.arc(-8 * s + sway, -36 * s, 20 * s, 0, Math.PI * 2);
      ctx.arc(10 * s + sway, -34 * s, 18 * s, 0, Math.PI * 2);
      ctx.fill();

      // Bioluminescent canopy highlights
      ctx.fillStyle = c3;
      ctx.globalAlpha = 0.45 + Math.sin(time * 2.4 + prop.y) * 0.15;
      ctx.beginPath();
      ctx.arc(-10 * s + sway, -44 * s, 5 * s, 0, Math.PI * 2);
      ctx.arc(12 * s + sway, -36 * s, 4 * s, 0, Math.PI * 2);
      ctx.arc(2 * s + sway, -28 * s, 3.5 * s, 0, Math.PI * 2);
      ctx.fill();
    } else if (prop.kind === 'crystal' || prop.kind === 'star_obelisk') {
      const col =
        biome === 'ember' ? '#ff7b3b' : biome === 'sunken' ? '#38bdf8' : biome === 'glade' ? '#34d399' : '#c084fc';
      const glow =
        biome === 'ember' ? '#fde047' : biome === 'sunken' ? '#bae6fd' : biome === 'glade' ? '#a7f3d0' : '#f3e8ff';
      const pulse = Math.sin(time * 3 + prop.x) * 2;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(0, (-42 - pulse) * s);
      ctx.lineTo(14 * s, -8 * s);
      ctx.lineTo(6 * s, 8 * s);
      ctx.lineTo(-9 * s, 8 * s);
      ctx.lineTo(-15 * s, -12 * s);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = glow;
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.moveTo(0, (-40 - pulse) * s);
      ctx.lineTo(5 * s, -10 * s);
      ctx.lineTo(0, 4 * s);
      ctx.lineTo(-6 * s, -12 * s);
      ctx.closePath();
      ctx.fill();
    } else if (prop.kind === 'pillar' || prop.kind === 'ruin_arch') {
      const pal = PALETTES[biome];
      ctx.fillStyle = pal.wallSide;
      this.roundRect(ctx, -16 * s, -48 * s, 32 * s, 56 * s, 5);
      ctx.fill();
      ctx.fillStyle = pal.stoneB;
      this.roundRect(ctx, -19 * s, -52 * s, 38 * s, 12 * s, 4);
      ctx.fill();
      ctx.strokeStyle = pal.wallEdge;
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else if (prop.kind === 'torch') {
      ctx.fillStyle = '#3e2e26';
      this.roundRect(ctx, -4, -26, 8, 30, 3);
      ctx.fill();
      const flick = Math.sin(time * 14 + prop.x) * 2.5;
      const fGrad = ctx.createRadialGradient(0, -30, 2, 0, -30, 18);
      fGrad.addColorStop(0, '#fff7cc');
      fGrad.addColorStop(0.5, '#ff9838');
      fGrad.addColorStop(1, 'rgba(255, 80, 0, 0)');
      ctx.fillStyle = fGrad;
      ctx.beginPath();
      ctx.arc(flick * 0.4, -30 - Math.abs(flick * 0.4), 16, 0, Math.PI * 2);
      ctx.fill();
    } else if (prop.kind === 'mushroom') {
      ctx.fillStyle = '#cbd5e1';
      this.roundRect(ctx, -4 * s, -12 * s, 8 * s, 16 * s, 3);
      ctx.fill();
      ctx.fillStyle = '#2dd4bf';
      ctx.beginPath();
      ctx.ellipse(0, -14 * s, 16 * s, 9 * s, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ccfbf1';
      ctx.beginPath();
      ctx.arc(-5 * s, -17 * s, 2.5 * s, 0, Math.PI * 2);
      ctx.arc(6 * s, -16 * s, 2 * s, 0, Math.PI * 2);
      ctx.fill();
    } else if (prop.kind === 'crate') {
      ctx.fillStyle = '#7c4a26';
      this.roundRect(ctx, -14 * s, -18 * s, 28 * s, 24 * s, 4);
      ctx.fill();
      ctx.strokeStyle = '#d49a59';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-12 * s, -16 * s);
      ctx.lineTo(12 * s, 4 * s);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawChest(ctx: CanvasRenderingContext2D, chest: Chest, time: number): void {
    ctx.save();
    ctx.translate(chest.x, chest.y);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.ellipse(0, 8, 22, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ornate treasure chest body
    ctx.fillStyle = chest.opened ? '#4b3b2c' : '#854d0e';
    this.roundRect(ctx, -18, -14, 36, 24, 5);
    ctx.fill();
    ctx.strokeStyle = chest.opened ? '#94a3b8' : '#fcd34d';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    if (!chest.opened) {
      // Glowing lock jewel
      const glow = 0.7 + Math.sin(time * 5) * 0.3;
      ctx.fillStyle = `rgba(255, 228, 115, ${glow})`;
      ctx.beginPath();
      ctx.arc(0, -2, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawShrine(ctx: CanvasRenderingContext2D, shrine: HealingShrine, time: number): void {
    ctx.save();
    ctx.translate(shrine.x, shrine.y);
    const active = shrine.cooldown <= 0;
    const pulse = Math.sin(time * 3.5) * 3;

    // Aura ring on floor
    ctx.strokeStyle = active ? 'rgba(74, 222, 128, 0.5)' : 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 2, 34 + pulse * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    // Stone lotus basin
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.ellipse(0, 4, 22, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = active ? '#86efac' : '#64748b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Floating heart crystal
    if (active) {
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.moveTo(0, -28 + pulse);
      ctx.lineTo(10, -14 + pulse);
      ctx.lineTo(0, -2 + pulse);
      ctx.lineTo(-10, -14 + pulse);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, -15 + pulse, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawNPC(ctx: CanvasRenderingContext2D, npc: NPC, time: number): void {
    ctx.save();
    ctx.translate(npc.x, npc.y);
    const bob = Math.sin(time * 2.8 + npc.x) * 2.5;

    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(0, 12, 18, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ceremonial robe
    ctx.fillStyle = npc.color;
    ctx.beginPath();
    ctx.moveTo(-14, 10);
    ctx.quadraticCurveTo(0, -16, 14, 10);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = npc.accent;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Head & halo
    ctx.fillStyle = '#fde6c8';
    ctx.beginPath();
    ctx.arc(0, -16 + bob, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = npc.accent;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, -16 + bob, 14, 0, Math.PI * 2);
    ctx.stroke();

    // Floating lantern
    const lx = 18;
    const ly = -16 + Math.sin(time * 4) * 4;
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(lx, ly, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Nameplate
    ctx.font = '600 12px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fef08a';
    ctx.fillText(npc.name, 0, -36 + bob);
    ctx.restore();
  }

  private drawResonanceLink(
    ctx: CanvasRenderingContext2D,
    heroes: HeroState[],
    resonance: number,
    time: number
  ): void {
    if (heroes.length < 2) return;
    const a = heroes[0];
    const b = heroes[1];
    if (a.downed || b.downed) return;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > 420 && a.skill2ActiveTimer <= 0 && b.skill2ActiveTimer <= 0) return;

    const strength = clamp(1 - d / 440, 0.12, 0.9) * (0.4 + (resonance / 100) * 0.6);
    ctx.save();
    const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    grad.addColorStop(0, '#ffb74d');
    grad.addColorStop(0.5, '#ffffff');
    grad.addColorStop(1, '#64d8ff');
    ctx.strokeStyle = grad;
    ctx.globalAlpha = strength * (resonance >= 100 ? 0.85 : 0.45);
    ctx.lineWidth = resonance >= 100 ? 3.5 : 2;
    ctx.beginPath();
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = a.x + (b.x - a.x) * t;
      const py = a.y + (b.y - a.y) * t + Math.sin(t * Math.PI * 3 + time * 7) * Math.sin(t * Math.PI) * 10;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawHero(ctx: CanvasRenderingContext2D, h: HeroState, time: number): void {
    // Dash afterimages first
    for (const img of h.afterimages) {
      ctx.save();
      ctx.globalAlpha = img.alpha * 0.45;
      ctx.fillStyle = img.color;
      ctx.beginPath();
      ctx.arc(img.x, img.y - 8, h.radius * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();

    // Flowing physics cape ribbon behind hero
    if (h.capeNodes.length >= 2 && !h.downed) {
      ctx.save();
      ctx.strokeStyle = h.id === 'solaris' ? '#b91c1c' : '#312e81';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < h.capeNodes.length - 1; i++) {
        const n1 = h.capeNodes[i];
        const n2 = h.capeNodes[i + 1];
        ctx.lineWidth = Math.max(4, 15 - i * 2.5);
        ctx.beginPath();
        ctx.moveTo(n1.x, n1.y);
        ctx.lineTo(n2.x, n2.y);
        ctx.stroke();
      }
      // Gold/silver trim stripe
      ctx.strokeStyle = h.colorAccent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(h.capeNodes[0].x, h.capeNodes[0].y);
      for (let i = 1; i < h.capeNodes.length; i++) {
        ctx.lineTo(h.capeNodes[i].x, h.capeNodes[i].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.translate(h.x, h.y);

    // P1 / P2 readable ring indicator on ground
    ctx.strokeStyle = h.colorPrimary;
    ctx.globalAlpha = h.downed ? 0.9 : 0.55;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, 10, h.radius * 1.15, h.radius * 0.58, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 10, h.radius * 0.9, h.radius * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();

    // Downed Crystal Spirit State + Revive Progress Ring
    if (h.downed) {
      const bob = Math.sin(time * 4) * 5;
      ctx.strokeStyle = 'rgba(255, 228, 130, 0.35)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 56, 0, Math.PI * 2);
      ctx.stroke();

      if (h.reviveProgress > 0) {
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 56, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * h.reviveProgress);
        ctx.stroke();
      }

      ctx.fillStyle = h.colorGlow;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(0, -24 + bob);
      ctx.lineTo(13, -4 + bob);
      ctx.lineTo(0, 12 + bob);
      ctx.lineTo(-13, -4 + bob);
      ctx.closePath();
      ctx.fill();

      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fef08a';
      ctx.fillText('靠近救援!', 0, -34 + bob);
      ctx.restore();
      return;
    }

    const bob = Math.abs(Math.sin(h.walkPhase)) * -4;
    const stride = Math.sin(h.walkPhase) * 4.5;
    const isHit = h.hitFlash > 0;
    const lookX = Math.cos(h.facing) * 2.5;

    // Animated stepping boots
    ctx.fillStyle = h.id === 'solaris' ? '#78350f' : '#1e1b4b';
    ctx.beginPath();
    ctx.ellipse(-5, 7 + stride * 0.5, 4.5, 3.2, 0, 0, Math.PI * 2);
    ctx.ellipse(5, 7 - stride * 0.5, 4.5, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Sculpted armor / starlight tunic
    if (h.id === 'solaris') {
      // Golden breastplate & crimson waist sash
      ctx.fillStyle = isHit ? '#ffffff' : '#b45309';
      this.roundRect(ctx, -12, -16 + bob, 24, 23, 7);
      ctx.fill();
      ctx.fillStyle = isHit ? '#ffffff' : '#f59e0b';
      this.roundRect(ctx, -10, -15 + bob, 20, 14, 5);
      ctx.fill();
      // Glowing Sun Crest on chest
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(0, -8 + bob, 3.5, 0, Math.PI * 2);
      ctx.fill();
      // Crimson belt
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(-11, -2 + bob, 22, 4);
      // Ornate gold pauldrons
      ctx.fillStyle = isHit ? '#ffffff' : '#fbbf24';
      ctx.beginPath();
      ctx.arc(-12, -10 + bob, 6.2, 0, Math.PI * 2);
      ctx.arc(12, -10 + bob, 6.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      // Lunara constellation halo behind shoulders
      ctx.save();
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, -12 + bob, 19, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Starry indigo mage robe with silver hem
      ctx.fillStyle = isHit ? '#ffffff' : '#312e81';
      ctx.beginPath();
      ctx.moveTo(-11, -14 + bob);
      ctx.lineTo(11, -14 + bob);
      ctx.lineTo(14, 8 + bob);
      ctx.lineTo(-14, 8 + bob);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Silver celestial mantle
      ctx.fillStyle = isHit ? '#ffffff' : '#6366f1';
      ctx.beginPath();
      ctx.ellipse(0, -11 + bob, 13, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      // Twinkling stars on cloak
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(-5, -2 + bob, 2, 2);
      ctx.fillRect(4, 1 + bob, 2, 2);
    }

    // Head & expressive glowing eyes
    ctx.fillStyle = isHit ? '#ffffff' : '#fde2c4';
    ctx.beginPath();
    ctx.arc(0, -22 + bob, 8.8, 0, Math.PI * 2);
    ctx.fill();

    // Eyes facing look direction
    ctx.fillStyle = h.id === 'solaris' ? '#92400e' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(-3 + lookX * 0.6, -21 + bob, 1.7, 0, Math.PI * 2);
    ctx.arc(3 + lookX * 0.6, -21 + bob, 1.7, 0, Math.PI * 2);
    ctx.fill();

    // Sculpted hair tufts
    if (h.id === 'solaris') {
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(0, -25 + bob, 9.5, Math.PI * 0.9, Math.PI * 2.1);
      ctx.moveTo(-8, -28 + bob);
      ctx.lineTo(-12, -33 + bob);
      ctx.lineTo(-3, -31 + bob);
      ctx.lineTo(1, -36 + bob);
      ctx.lineTo(5, -31 + bob);
      ctx.lineTo(12, -33 + bob);
      ctx.lineTo(8, -26 + bob);
      ctx.fill();
    } else {
      ctx.fillStyle = '#1e1b4b';
      ctx.beginPath();
      ctx.arc(0, -24 + bob, 9.8, Math.PI * 0.8, Math.PI * 2.2);
      ctx.fill();
      // Silver crescent circlet
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, -26 + bob, 5.2, Math.PI * 0.12, Math.PI * 0.88);
      ctx.stroke();
    }

    // Weapon rendered in facing direction
    ctx.save();
    ctx.translate(0, -8 + bob);
    const swingOffset =
      h.attackAnimTimer > 0
        ? Math.sin((1 - h.attackAnimTimer / Math.max(0.01, h.attackAnimDuration)) * Math.PI) *
          (h.comboStep % 2 === 0 ? 1.35 : -1.35)
        : 0;
    ctx.rotate(h.facing + swingOffset);

    if (h.id === 'solaris') {
      // Glowing Sunblade Greatsword
      ctx.fillStyle = '#fef08a';
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(10, -3.5);
      ctx.lineTo(36, 0);
      ctx.lineTo(10, 3.5);
      ctx.closePath();
      ctx.fill();
      // Crossguard
      ctx.fillStyle = '#b45309';
      ctx.fillRect(7, -8, 4, 16);
      ctx.shadowBlur = 0;
    } else {
      // Lunara Crescent Astral Staff
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(4, 0);
      ctx.lineTo(28, 0);
      ctx.stroke();
      // Crescent tip
      ctx.strokeStyle = '#67e8f9';
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 12;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(29, 0, 7, -Math.PI * 0.7, Math.PI * 0.7);
      ctx.stroke();
      // Orbiting star mote
      const ox = 29 + Math.cos(time * 5) * 6;
      const oy = Math.sin(time * 5) * 6;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ox, oy, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.restore();

    // Solaris Aegis Shield Dome (Skill 2)
    if (h.id === 'solaris' && h.skill2ActiveTimer > 0) {
      ctx.save();
      ctx.rotate(h.facing);
      ctx.strokeStyle = '#fde047';
      ctx.fillStyle = 'rgba(253, 224, 71, 0.24)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, -6, 36, -Math.PI * 0.48, Math.PI * 0.48);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -6, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Absorb Shield Bubble
    if (h.status.shield > 0) {
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -8, h.radius + 9, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle P1/P2 tag overhead
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = h.colorPrimary;
    const tag = h.id === 'solaris' ? 'P1' : h.aiControlled ? 'AI' : 'P2';
    ctx.fillText(tag, 0, -35 + bob);

    ctx.restore();
  }

  private drawTelegraphs(ctx: CanvasRenderingContext2D, enemies: EnemyState[], time: number): void {
    for (const e of enemies) {
      if (e.dead || !e.telegraphType || !e.telegraphRadius) continue;
      const prog = clamp(e.telegraphProgress ?? 0.5, 0, 1);
      const tx = e.telegraphX ?? e.x;
      const ty = e.telegraphY ?? e.y;
      ctx.save();

      if (e.telegraphType === 'circle') {
        ctx.fillStyle = `rgba(239, 68, 68, ${0.14 + prog * 0.22})`;
        ctx.beginPath();
        ctx.arc(tx, ty, e.telegraphRadius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Expanding fill ring showing exact impact moment
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tx, ty, e.telegraphRadius * prog, 0, Math.PI * 2);
        ctx.stroke();
      } else if (e.telegraphType === 'cone') {
        const angle = e.telegraphAngle ?? e.facing;
        ctx.fillStyle = `rgba(249, 115, 22, ${0.18 + prog * 0.24})`;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.arc(tx, ty, e.telegraphRadius, angle - 0.55, angle + 0.55);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#fdba74';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (e.telegraphType === 'line') {
        const angle = e.telegraphAngle ?? e.facing;
        ctx.translate(tx, ty);
        ctx.rotate(angle);
        ctx.fillStyle = `rgba(239, 68, 68, ${0.16 + prog * 0.26})`;
        ctx.fillRect(0, -18, e.telegraphRadius, 36);
        ctx.strokeStyle = '#fda4af';
        ctx.lineWidth = 2;
        ctx.strokeRect(0, -18, e.telegraphRadius, 36);
      } else if (e.telegraphType === 'ring') {
        const inner = e.telegraphRadius * 0.45;
        ctx.strokeStyle = `rgba(244, 63, 94, ${0.35 + Math.sin(time * 20) * 0.15})`;
        ctx.lineWidth = e.telegraphRadius - inner;
        ctx.beginPath();
        ctx.arc(tx, ty, (e.telegraphRadius + inner) * 0.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawEnemy(ctx: CanvasRenderingContext2D, e: EnemyState, time: number): void {
    ctx.save();
    ctx.translate(e.x, e.y);
    const pulse = Math.sin(time * 4 + e.animPhase) * 2.5;
    const isHit = e.hitFlash > 0;

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(0, e.radius * 0.55, e.radius * 1.05, e.radius * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();

    // Status aura indicators (Frost / Burn)
    if (e.status.frost > 0) {
      ctx.strokeStyle = '#67e8f9';
      ctx.fillStyle = 'rgba(103, 232, 249, 0.22)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, -4, e.radius + 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (e.status.burn > 0) {
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -4, e.radius + 10 + Math.sin(time * 15) * 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (e.isBoss) {
      this.drawBossBody(ctx, e, time, isHit);
    } else {
      // Stylized regular enemy silhouette
      ctx.fillStyle = isHit ? '#ffffff' : e.colorPrimary;
      ctx.beginPath();
      ctx.arc(0, -6 + pulse * 0.5, e.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = e.colorAccent;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Spikes / Horns / Crown detail
      for (let i = 0; i < 4; i++) {
        const a = e.facing + (i - 1.5) * 0.7;
        ctx.fillStyle = isHit ? '#ffffff' : e.colorAccent;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * e.radius * 0.85, -6 + Math.sin(a) * e.radius * 0.85, e.radius * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }

      // Glowing eyes in facing direction
      const ex = Math.cos(e.facing) * (e.radius * 0.35);
      const ey = -8 + Math.sin(e.facing) * (e.radius * 0.25);
      ctx.fillStyle = e.colorGlow;
      ctx.beginPath();
      ctx.arc(ex - 4, ey, 3.2, 0, Math.PI * 2);
      ctx.arc(ex + 4, ey, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Compact HP bar above damaged enemy
      if (e.hp < e.maxHp) {
        const bw = Math.max(34, e.radius * 2);
        const pct = clamp(e.hp / e.maxHp, 0, 1);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        this.roundRect(ctx, -bw * 0.5, -e.radius - 18, bw, 6, 3);
        ctx.fill();
        ctx.fillStyle = e.status.frost > 0 ? '#38bdf8' : '#f43f5e';
        this.roundRect(ctx, -bw * 0.5 + 1, -e.radius - 17, (bw - 2) * pct, 4, 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private drawBossBody(ctx: CanvasRenderingContext2D, e: EnemyState, time: number, isHit: boolean): void {
    const r = e.radius;
    const hover = Math.sin(time * 2.8) * 5;

    // Rotating runic phase halo behind boss
    ctx.save();
    ctx.rotate(time * (0.7 + e.phase * 0.4));
    ctx.strokeStyle = e.colorGlow;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 3;
    ctx.setLineDash([16, 10]);
    ctx.beginPath();
    ctx.arc(0, -10 + hover, r + 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    if (e.kind === 'boss_sylvanos') {
      // Gnarled ancient tree-lord with writhing thorn tendrils & glowing antlers
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.sin(time * 2 + i) * 0.15;
        ctx.strokeStyle = isHit ? '#ffffff' : '#166534';
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (r * 0.5), -8 + hover + Math.sin(a) * (r * 0.5));
        ctx.quadraticCurveTo(
          Math.cos(a + 0.35) * (r + 18),
          -8 + hover + Math.sin(a + 0.35) * (r + 18),
          Math.cos(a) * (r + 24),
          -8 + hover + Math.sin(a) * (r + 20)
        );
        ctx.stroke();
      }
      // Antler crown branches
      ctx.strokeStyle = isHit ? '#ffffff' : '#4ade80';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(-18, -r * 0.7 + hover);
      ctx.lineTo(-34, -r * 1.25 + hover);
      ctx.lineTo(-22, -r * 1.45 + hover);
      ctx.moveTo(18, -r * 0.7 + hover);
      ctx.lineTo(34, -r * 1.25 + hover);
      ctx.lineTo(22, -r * 1.45 + hover);
      ctx.stroke();
    } else if (e.kind === 'boss_thalassa') {
      // Serpentine aquatic prism leviathan with glowing translucent fan fins
      for (const side of [-1, 1]) {
        const flap = Math.sin(time * 4) * 8;
        ctx.fillStyle = isHit ? '#ffffff' : 'rgba(56, 189, 248, 0.45)';
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(side * r * 0.6, -12 + hover);
        ctx.quadraticCurveTo(side * (r + 34), -36 + hover + flap, side * (r + 26), 14 + hover - flap);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else if (e.kind === 'boss_vulcan') {
      // Obsidian titan shoulder pauldrons & horned molten helm
      ctx.fillStyle = isHit ? '#ffffff' : '#431407';
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(-r * 0.85, -16 + hover, 22, 0, Math.PI * 2);
      ctx.arc(r * 0.85, -16 + hover, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Giant glowing forge horns
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(-22, -r * 0.75 + hover);
      ctx.quadraticCurveTo(-44, -r * 1.2 + hover, -26, -r * 1.45 + hover);
      ctx.moveTo(22, -r * 0.75 + hover);
      ctx.quadraticCurveTo(44, -r * 1.2 + hover, 26, -r * 1.45 + hover);
      ctx.stroke();
    } else {
      // Aetherion: 4 luminous eclipse wings & astrolabe outer rings
      for (const side of [-1, 1]) {
        for (const wingIdx of [0, 1]) {
          const flap = Math.sin(time * 3.5 + wingIdx) * 10;
          ctx.fillStyle = wingIdx === 0 ? 'rgba(192, 132, 252, 0.36)' : 'rgba(253, 224, 71, 0.28)';
          ctx.strokeStyle = wingIdx === 0 ? '#e879f9' : '#fde047';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(side * r * 0.45, -14 + hover + wingIdx * 12);
          ctx.quadraticCurveTo(
            side * (r + 58),
            -46 + wingIdx * 24 + hover + flap,
            side * (r + 36),
            24 + wingIdx * 18 + hover
          );
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    // Sculpted boss armored torso / eclipse core
    ctx.fillStyle = isHit ? '#ffffff' : e.colorPrimary;
    ctx.beginPath();
    ctx.arc(0, -10 + hover, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = e.colorGlow;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Inner elemental heart core
    ctx.fillStyle = isHit ? '#ffffff' : e.colorAccent;
    ctx.globalAlpha = 0.72 + Math.sin(time * 5) * 0.18;
    ctx.beginPath();
    ctx.arc(0, -6 + hover, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Orbiting elemental shards
    const limbs = e.kind === 'boss_aetherion' ? 6 : 4;
    for (let i = 0; i < limbs; i++) {
      const a = time * 1.4 + (i / limbs) * Math.PI * 2;
      const lx = Math.cos(a) * (r + 12);
      const ly = -10 + hover + Math.sin(a) * (r * 0.75);
      ctx.fillStyle = isHit ? '#ffffff' : e.colorAccent;
      ctx.beginPath();
      ctx.moveTo(lx, ly - 10);
      ctx.lineTo(lx + 8, ly);
      ctx.lineTo(lx, ly + 10);
      ctx.lineTo(lx - 8, ly);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = e.colorGlow;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Fierce glowing boss eyes
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(-13, -18 + hover, 7, 4.5, -0.2, 0, Math.PI * 2);
    ctx.ellipse(13, -18 + hover, 7, 4.5, 0.2, 0, Math.PI * 2);
    ctx.fill();

    // Armor shield arc if boss has active armor
    if (e.armor > 0) {
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(0, -10 + hover, r + 7, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * (e.armor / Math.max(1, e.maxArmor)));
      ctx.stroke();
    }
  }

  private drawSlashArcs(ctx: CanvasRenderingContext2D, vfx: VFXManager): void {
    for (const s of vfx.slashArcs) {
      const t = s.life / s.maxLife;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.globalCompositeOperation = 'lighter';

      // Outer luminous sweep
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = t * 0.85;
      ctx.lineWidth = 16 * t + 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, s.radius, -s.arcWidth * 0.5, s.arcWidth * 0.5);
      ctx.stroke();

      // White hot inner edge
      ctx.strokeStyle = s.coreColor;
      ctx.globalAlpha = t;
      ctx.lineWidth = 5 * t + 1;
      ctx.beginPath();
      ctx.arc(0, 0, s.radius + 3, -s.arcWidth * 0.45, s.arcWidth * 0.45);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawBeams(ctx: CanvasRenderingContext2D, vfx: VFXManager): void {
    for (const b of vfx.beams) {
      const t = b.life / b.maxLife;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';

      ctx.strokeStyle = b.color;
      ctx.globalAlpha = t * 0.7;
      ctx.lineWidth = b.width * (0.6 + t * 0.5);
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      ctx.strokeStyle = b.coreColor;
      ctx.globalAlpha = t;
      ctx.lineWidth = b.width * 0.35;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D, projectiles: Projectile[], time: number): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of projectiles) {
      // Glowing tail ribbon
      if (p.trail.length > 1) {
        ctx.strokeStyle = p.color;
        ctx.lineCap = 'round';
        for (let i = 1; i < p.trail.length; i++) {
          const frac = i / p.trail.length;
          ctx.globalAlpha = frac * 0.55;
          ctx.lineWidth = p.radius * 1.4 * frac;
          ctx.beginPath();
          ctx.moveTo(p.trail[i - 1].x, p.trail[i - 1].y);
          ctx.lineTo(p.trail[i].x, p.trail[i].y);
          ctx.stroke();
        }
      }

      // Outer halo
      const grad = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.radius * 2.2);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.35, p.color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * (2.1 + Math.sin(time * 18) * 0.15), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawRings(ctx: CanvasRenderingContext2D, vfx: VFXManager): void {
    for (const r of vfx.rings) {
      const t = r.life / r.maxLife;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = t * 0.85;
      ctx.lineWidth = r.lineWidth * t + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D, vfx: VFXManager): void {
    const count = vfx.count;
    for (let i = 0; i < count; i++) {
      const frac = clamp(vfx.pLife[i] / vfx.pMaxLife[i], 0, 1);
      const sz = vfx.pEndSize[i] + (vfx.pSize[i] - vfx.pEndSize[i]) * frac;
      const r = Math.round(vfx.pR[i] * 255);
      const g = Math.round(vfx.pG[i] * 255);
      const b = Math.round(vfx.pB[i] * 255);
      const shape = vfx.pShape[i];
      ctx.save();
      ctx.globalCompositeOperation = vfx.pAdditive[i] ? 'lighter' : 'source-over';
      ctx.globalAlpha = vfx.pAlpha[i] * frac;
      ctx.translate(vfx.px[i], vfx.py[i]);
      ctx.rotate(vfx.pRot[i]);
      ctx.fillStyle = `rgb(${r},${g},${b})`;

      if (shape === 0) {
        ctx.beginPath();
        ctx.arc(0, 0, sz, 0, Math.PI * 2);
        ctx.fill();
      } else if (shape === 2) {
        ctx.beginPath();
        ctx.moveTo(0, -sz * 1.4);
        ctx.lineTo(sz * 0.9, 0);
        ctx.lineTo(0, sz * 1.4);
        ctx.lineTo(-sz * 0.9, 0);
        ctx.closePath();
        ctx.fill();
      } else if (shape === 1) {
        ctx.fillRect(-sz * 1.6, -sz * 0.35, sz * 3.2, sz * 0.7);
      } else if (shape === 3) {
        ctx.beginPath();
        ctx.ellipse(0, 0, sz * 1.2, sz * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = `rgb(${r},${g},${b})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, sz, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawInteractPrompt(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    text: string,
    color: string,
    time: number
  ): void {
    const bob = Math.sin(time * 5) * 3;
    ctx.save();
    ctx.font = 'bold 13px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    const w = ctx.measureText(text).width + 24;
    ctx.fillStyle = 'rgba(8, 12, 24, 0.88)';
    this.roundRect(ctx, x - w * 0.5, y - 54 + bob, w, 28, 14);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, x, y - 35 + bob);
    ctx.restore();
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, vfx: VFXManager): void {
    for (const ft of vfx.floatingTexts) {
      const frac = clamp(ft.life / ft.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = Math.min(1, frac * 1.6);
      const size = Math.round(16 * ft.scale);
      ctx.font = `${ft.bold ? '900' : '700'} ${size}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(6, 10, 18, 0.9)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  private collectLights(
    zone: BiomeZone,
    heroes: HeroState[],
    enemies: EnemyState[],
    projectiles: Projectile[],
    time: number
  ): LightSource[] {
    const lights: LightSource[] = [];
    for (const h of heroes) {
      lights.push({
        x: h.x,
        y: h.y - 8,
        radius: h.id === 'solaris' ? 230 : 220,
        color: h.id === 'solaris' ? 'rgba(255, 198, 92, 0.5)' : 'rgba(110, 215, 255, 0.5)',
        intensity: 1,
      });
    }
    for (const p of zone.props) {
      if (p.destroyed) continue;
      if (p.kind === 'torch' || p.kind === 'crystal' || p.kind === 'star_obelisk' || p.kind === 'mushroom') {
        const flick = Math.sin(time * 8 + p.x) * 10;
        lights.push({
          x: p.x,
          y: p.y - 16,
          radius: (p.kind === 'torch' ? 165 : 135) + flick,
          color:
            p.kind === 'torch'
              ? 'rgba(255, 152, 66, 0.45)'
              : zone.id === 'glade'
              ? 'rgba(72, 240, 185, 0.38)'
              : zone.id === 'sunken'
              ? 'rgba(84, 214, 255, 0.42)'
              : 'rgba(196, 136, 255, 0.4)',
          intensity: 0.9,
        });
      }
    }
    for (const portal of zone.portals) {
      if (portal.unlocked) {
        lights.push({ x: portal.x, y: portal.y, radius: 190, color: portal.color, intensity: 0.7 });
      }
    }
    for (const puz of zone.puzzles) {
      if (puz.activated && puz.kind !== 'gate') {
        lights.push({ x: puz.x, y: puz.y, radius: 140, color: 'rgba(255, 226, 130, 0.5)', intensity: 0.8 });
      }
    }
    for (const e of enemies) {
      if (!e.dead && e.isBoss) {
        lights.push({ x: e.x, y: e.y, radius: 260, color: e.colorGlow, intensity: 0.75 });
      }
    }
    for (let i = 0; i < Math.min(18, projectiles.length); i++) {
      const pr = projectiles[i];
      lights.push({ x: pr.x, y: pr.y, radius: 80, color: pr.color, intensity: 0.5 });
    }
    return lights;
  }

  private renderDynamicLighting(
    ctx: CanvasRenderingContext2D,
    pal: BiomePalette,
    lights: LightSource[],
    camera: CoopCamera,
    _time: number
  ): void {
    const lw = this.lightCanvas.width;
    const lh = this.lightCanvas.height;
    const scaleX = lw / this.viewW;
    const scaleY = lh / this.viewH;

    const lctx = this.lightCtx;
    lctx.save();
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, lw, lh);
    lctx.fillStyle = pal.tint;
    lctx.globalAlpha = pal.tintAlpha;
    lctx.fillRect(0, 0, lw, lh);

    // Stamp pre-baked radial mask sprite (15x faster than per-frame createRadialGradient)
    lctx.globalCompositeOperation = 'destination-out';
    for (const l of lights) {
      const sx = ((l.x - camera.x) * camera.zoom + this.viewW * 0.5) * scaleX;
      const sy = ((l.y - camera.y) * camera.zoom + this.viewH * 0.5) * scaleY;
      const r = l.radius * camera.zoom * scaleX;
      if (sx + r < 0 || sx - r > lw || sy + r < 0 || sy - r > lh) continue;
      lctx.globalAlpha = l.intensity;
      lctx.drawImage(this.lightMaskSprite, sx - r, sy - r, r * 2, r * 2);
    }
    lctx.restore();

    ctx.drawImage(this.lightCanvas, 0, 0, this.viewW, this.viewH);

    // Stamp pre-baked colored additive bloom halos
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.24;
    for (const l of lights) {
      const sx = (l.x - camera.x) * camera.zoom + this.viewW * 0.5;
      const sy = (l.y - camera.y) * camera.zoom + this.viewH * 0.5;
      const r = l.radius * 0.72 * camera.zoom;
      if (sx + r < 0 || sx - r > this.viewW || sy + r < 0 || sy - r > this.viewH) continue;
      const spr = this.getGlowSprite(l.color);
      ctx.drawImage(spr, sx - r, sy - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  private renderGodRays(ctx: CanvasRenderingContext2D, pal: BiomePalette, time: number): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = pal.godRayColor;
    for (let i = 0; i < 3; i++) {
      const baseX = (i * 0.36 + 0.08) * this.viewW + Math.sin(time * 0.38 + i * 1.7) * 42;
      const width = 95 + (i % 2) * 50;
      ctx.beginPath();
      ctx.moveTo(baseX, 0);
      ctx.lineTo(baseX + width, 0);
      ctx.lineTo(baseX + width + 240, this.viewH);
      ctx.lineTo(baseX + 240, this.viewH);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private renderVignette(ctx: CanvasRenderingContext2D, ultimateFlash: number): void {
    ctx.drawImage(this.vignetteCanvas, 0, 0, this.viewW, this.viewH);

    if (ultimateFlash > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 232, 165, ${ultimateFlash * 0.38})`;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
      ctx.restore();
    }
  }

  private drawMinimap(
    ctx: CanvasRenderingContext2D,
    zone: BiomeZone,
    heroes: HeroState[],
    enemies: EnemyState[]
  ): void {
    const mw = 196;
    const mh = Math.round((zone.height / zone.width) * mw);
    const mx = this.viewW - mw - 18;
    const my = this.viewH - mh - 156;
    if (my < 110) return;

    const sx = mw / zone.width;
    const sy = mh / zone.height;

    ctx.save();
    ctx.fillStyle = 'rgba(7, 11, 22, 0.78)';
    this.roundRect(ctx, mx - 6, my - 6, mw + 12, mh + 12, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.38)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Hazards
    for (const hz of zone.hazards) {
      ctx.fillStyle = hz.kind === 'lava' ? 'rgba(234, 88, 12, 0.65)' : hz.kind === 'water' ? 'rgba(14, 116, 144, 0.65)' : 'rgba(88, 28, 135, 0.6)';
      ctx.fillRect(mx + hz.x * sx, my + hz.y * sy, Math.max(2, hz.w * sx), Math.max(2, hz.h * sy));
    }

    // Walls
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    for (const w of zone.walls) {
      ctx.fillRect(mx + w.x * sx, my + w.y * sy, Math.max(1.5, w.w * sx), Math.max(1.5, w.h * sy));
    }

    // Portals
    for (const p of zone.portals) {
      ctx.fillStyle = p.unlocked ? p.color : '#64748b';
      ctx.beginPath();
      ctx.arc(mx + p.x * sx, my + p.y * sy, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Unopened Chests
    ctx.fillStyle = '#fde047';
    for (const c of zone.chests) {
      if (!c.opened) ctx.fillRect(mx + c.x * sx - 2, my + c.y * sy - 2, 4, 4);
    }

    // Enemies & Boss
    for (const e of enemies) {
      if (e.dead) continue;
      ctx.fillStyle = e.isBoss ? '#f43f5e' : 'rgba(251, 113, 133, 0.75)';
      ctx.beginPath();
      ctx.arc(mx + e.x * sx, my + e.y * sy, e.isBoss ? 4.8 : 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Heroes
    for (const h of heroes) {
      ctx.fillStyle = h.colorPrimary;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(mx + h.x * sx, my + h.y * sy, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
