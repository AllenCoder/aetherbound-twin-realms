import { BiomeId } from './types';

export type TextureKey =
  | 'floor_sanctum'
  | 'floor_glade'
  | 'floor_sunken'
  | 'floor_ember'
  | 'floor_astral'
  | 'solaris'
  | 'lunara'
  | 'boss_sylvanos'
  | 'boss_thalassa'
  | 'boss_vulcan'
  | 'boss_aetherion'
  | 'tree_glade'
  | 'tree_sanctum'
  | 'crystal'
  | 'pillar'
  | 'torch'
  | 'mushroom'
  | 'crate'
  | 'chest_closed'
  | 'chest_open'
  | 'shrine'
  | 'npc_elder'
  | 'npc_forge'
  | 'enemy_melee'
  | 'enemy_ranged'
  | 'enemy_heavy'
  | 'portal_ring'
  | 'glow_soft'
  | 'shadow_soft'
  | 'particle_circle'
  | 'particle_diamond'
  | 'particle_spark'
  | 'particle_ring'
  | 'slash_arc'
  | 'white_pixel';

export class AssetLibrary {
  private gl: WebGL2RenderingContext;
  private textures = new Map<TextureKey, WebGLTexture>();
  private fallbackTex: WebGLTexture;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.fallbackTex = this.createWhitePixelTexture();
    this.textures.set('white_pixel', this.fallbackTex);
    this.bakeProceduralTextures();
    this.loadGeneratedAssets();
  }

  public get(key: TextureKey): WebGLTexture {
    return this.textures.get(key) || this.fallbackTex;
  }

  public getFloorKey(biome: BiomeId): TextureKey {
    return `floor_${biome}` as TextureKey;
  }

  private createWhitePixelTexture(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return tex;
  }

  private uploadCanvas(key: TextureKey, canvas: HTMLCanvasElement, repeat = false): void {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    this.textures.set(key, tex);
  }

  private loadImageTexture(key: TextureKey, url: string, repeat = false): void {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const gl = this.gl;
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      this.textures.set(key, tex);
    };
    img.src = url;
  }

  private loadGeneratedAssets(): void {
    // 5 Seamless Hand-Painted Biome Floor Textures
    this.loadImageTexture('floor_sanctum', './assets/textures/floor_sanctum.jpg', true);
    this.loadImageTexture('floor_glade', './assets/textures/floor_glade.jpg', true);
    this.loadImageTexture('floor_sunken', './assets/textures/floor_sunken.jpg', true);
    this.loadImageTexture('floor_ember', './assets/textures/floor_ember.jpg', true);
    this.loadImageTexture('floor_astral', './assets/textures/floor_astral.jpg', true);

    // Razor-sharp Alpha-Cutout Hand-Painted Hero & Boss Sprites
    this.loadImageTexture('solaris', './assets/sprites/solaris.png', false);
    this.loadImageTexture('lunara', './assets/sprites/lunara.png', false);
    this.loadImageTexture('boss_sylvanos', './assets/sprites/boss_sylvanos.png', false);
  }

  private makeCanvas(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    draw(ctx, size);
    return c;
  }

  private bakeProceduralTextures(): void {
    // 1. Soft Radial Glow & Soft Contact Shadow
    this.uploadCanvas(
      'glow_soft',
      this.makeCanvas(128, (ctx, s) => {
        const h = s * 0.5;
        const g = ctx.createRadialGradient(h, h, 0, h, h, h);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
        g.addColorStop(0.7, 'rgba(255,255,255,0.14)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, s, s);
      })
    );

    this.uploadCanvas(
      'shadow_soft',
      this.makeCanvas(128, (ctx, s) => {
        const h = s * 0.5;
        const g = ctx.createRadialGradient(h, h, 4, h, h, h);
        g.addColorStop(0, 'rgba(0,0,0,0.68)');
        g.addColorStop(0.65, 'rgba(0,0,0,0.34)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, s, s);
      })
    );

    // 2. Crisp Particle Shapes
    this.uploadCanvas(
      'particle_circle',
      this.makeCanvas(64, (ctx, s) => {
        const h = s * 0.5;
        const g = ctx.createRadialGradient(h, h, 2, h, h, h - 2);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.55, 'rgba(255,255,255,0.85)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(h, h, h - 2, 0, Math.PI * 2);
        ctx.fill();
      })
    );

    this.uploadCanvas(
      'particle_diamond',
      this.makeCanvas(64, (ctx, s) => {
        const h = s * 0.5;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(h, 4);
        ctx.lineTo(s - 10, h);
        ctx.lineTo(h, s - 4);
        ctx.lineTo(10, h);
        ctx.closePath();
        ctx.fill();
      })
    );

    this.uploadCanvas(
      'particle_spark',
      this.makeCanvas(64, (ctx, s) => {
        const h = s * 0.5;
        const g = ctx.createLinearGradient(4, h, s - 4, h);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.5, 'rgba(255,255,255,1)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(h, h, h - 4, 6, 0, 0, Math.PI * 2);
        ctx.fill();
      })
    );

    this.uploadCanvas(
      'particle_ring',
      this.makeCanvas(128, (ctx, s) => {
        const h = s * 0.5;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(h, h, h - 8, 0, Math.PI * 2);
        ctx.stroke();
      })
    );

    // 3. Luminous Hand-Painted Slash Crescent Arc
    this.uploadCanvas(
      'slash_arc',
      this.makeCanvas(256, (ctx, s) => {
        const h = s * 0.5;
        ctx.save();
        ctx.translate(h, h);
        const grad = ctx.createRadialGradient(0, 0, h * 0.48, 0, 0, h * 0.96);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
        grad.addColorStop(0.82, 'rgba(255,255,255,1)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, h * 0.95, -Math.PI * 0.42, Math.PI * 0.42);
        ctx.arc(0, 0, h * 0.52, Math.PI * 0.42, -Math.PI * 0.42, true);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      })
    );

    // 4. Ornate Swirling Runic Portal Ring
    this.uploadCanvas(
      'portal_ring',
      this.makeCanvas(256, (ctx, s) => {
        const h = s * 0.5;
        const g = ctx.createRadialGradient(h, h, 8, h, h, h - 8);
        g.addColorStop(0, 'rgba(255,255,255,0.95)');
        g.addColorStop(0.4, 'rgba(255,255,255,0.55)');
        g.addColorStop(0.75, 'rgba(255,255,255,0.18)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(h, h, h - 8, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 5;
        ctx.setLineDash([22, 14]);
        ctx.beginPath();
        ctx.arc(h, h, h - 16, 0, Math.PI * 2);
        ctx.stroke();

        ctx.lineWidth = 2.5;
        ctx.setLineDash([8, 10]);
        ctx.beginPath();
        ctx.arc(h, h, h - 38, 0, Math.PI * 2);
        ctx.stroke();
      })
    );

    // 5. High-Craft Hades-Inked Environment Props (256x256 baked once!)
    const bakeTree = (c1: string, c2: string, c3: string, glow: string) =>
      this.makeCanvas(256, (ctx, s) => {
        // Gnarled roots & trunk
        ctx.fillStyle = '#2e1c14';
        ctx.strokeStyle = '#0d0907';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(106, 150);
        ctx.quadraticCurveTo(96, 215, 76, 232);
        ctx.lineTo(180, 232);
        ctx.quadraticCurveTo(160, 215, 150, 150);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Multi-tiered painterly canopy clusters with crisp ink rim
        const clusters = [
          [82, 118, 56, c1],
          [174, 120, 54, c1],
          [128, 86, 68, c1],
          [94, 106, 46, c2],
          [162, 108, 44, c2],
          [128, 78, 54, c2],
          [116, 70, 32, c3],
          [148, 92, 28, c3],
        ] as const;
        for (const [cx, cy, r, col] of clusters) {
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(7, 16, 14, 0.72)';
          ctx.lineWidth = 3.5;
          ctx.stroke();
        }
        // Bioluminescent blossoms
        ctx.fillStyle = glow;
        for (const [bx, by, br] of [
          [92, 92, 6],
          [142, 66, 7],
          [168, 108, 5.5],
          [118, 118, 5],
          [128, 50, 5],
        ]) {
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.fill();
        }
      });

    this.uploadCanvas('tree_glade', bakeTree('#0d3b2e', '#17664c', '#299c72', '#86ffdb'));
    this.uploadCanvas('tree_sanctum', bakeTree('#142f47', '#1f4e73', '#387ea8', '#a5f3fc'));

    this.uploadCanvas(
      'crystal',
      this.makeCanvas(256, (ctx) => {
        const shards = [
          [128, 22, 168, 152, 142, 228, 114, 228, 88, 152, '#ffffff', '#b8e8ff'],
          [78, 88, 106, 178, 92, 226, 66, 224, 52, 160, '#d8f0ff', '#7cc8ff'],
          [178, 96, 204, 162, 190, 224, 162, 226, 150, 176, '#d8f0ff', '#7cc8ff'],
        ] as const;
        for (const [x0, y0, x1, y1, x2, y2, x3, y3, x4, y4, hi, lo] of shards) {
          const g = ctx.createLinearGradient(x0, y0, x2, y2);
          g.addColorStop(0, hi);
          g.addColorStop(1, lo);
          ctx.fillStyle = g;
          ctx.strokeStyle = '#0c1220';
          ctx.lineWidth = 4.5;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.lineTo(x3, y3);
          ctx.lineTo(x4, y4);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      })
    );

    this.uploadCanvas(
      'pillar',
      this.makeCanvas(256, (ctx) => {
        ctx.strokeStyle = '#0a0f1c';
        ctx.lineWidth = 5;
        // Carved column shaft
        const g = ctx.createLinearGradient(76, 40, 180, 40);
        g.addColorStop(0, '#475569');
        g.addColorStop(0.35, '#94a3b8');
        g.addColorStop(0.75, '#334155');
        g.addColorStop(1, '#1e293b');
        ctx.fillStyle = g;
        ctx.fillRect(82, 54, 92, 168);
        ctx.strokeRect(82, 54, 92, 168);
        // Capital & base plinth
        ctx.fillStyle = '#64748b';
        ctx.fillRect(64, 34, 128, 28);
        ctx.strokeRect(64, 34, 128, 28);
        ctx.fillRect(68, 210, 120, 26);
        ctx.strokeRect(68, 210, 120, 26);
        // Glowing inlaid gold rune strip
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(128, 72);
        ctx.lineTo(128, 194);
        ctx.stroke();
      })
    );

    this.uploadCanvas(
      'torch',
      this.makeCanvas(128, (ctx) => {
        ctx.fillStyle = '#3b2416';
        ctx.strokeStyle = '#0b0908';
        ctx.lineWidth = 3.5;
        ctx.fillRect(54, 48, 20, 68);
        ctx.strokeRect(54, 48, 20, 68);
        ctx.fillStyle = '#78350f';
        ctx.fillRect(46, 42, 36, 14);
        ctx.strokeRect(46, 42, 36, 14);
        const fg = ctx.createRadialGradient(64, 28, 3, 64, 32, 28);
        fg.addColorStop(0, '#fffbeb');
        fg.addColorStop(0.45, '#f59e0b');
        fg.addColorStop(1, 'rgba(234,88,12,0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(64, 30, 26, 0, Math.PI * 2);
        ctx.fill();
      })
    );

    this.uploadCanvas(
      'mushroom',
      this.makeCanvas(128, (ctx) => {
        ctx.strokeStyle = '#081b1a';
        ctx.lineWidth = 4;
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(52, 62, 24, 50);
        ctx.strokeRect(52, 62, 24, 50);
        ctx.fillStyle = '#14b8a6';
        ctx.beginPath();
        ctx.ellipse(64, 60, 48, 30, 0, Math.PI, Math.PI * 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ccfbf1';
        ctx.beginPath();
        ctx.arc(46, 48, 7, 0, Math.PI * 2);
        ctx.arc(76, 44, 6, 0, Math.PI * 2);
        ctx.arc(62, 54, 5, 0, Math.PI * 2);
        ctx.fill();
      })
    );

    this.uploadCanvas(
      'crate',
      this.makeCanvas(128, (ctx) => {
        ctx.fillStyle = '#7c4a21';
        ctx.strokeStyle = '#1c1008';
        ctx.lineWidth = 5;
        ctx.fillRect(18, 22, 92, 86);
        ctx.strokeRect(18, 22, 92, 86);
        ctx.strokeStyle = '#d99b52';
        ctx.lineWidth = 6;
        ctx.strokeRect(24, 28, 80, 74);
        ctx.beginPath();
        ctx.moveTo(24, 28);
        ctx.lineTo(104, 102);
        ctx.stroke();
      })
    );

    const bakeChest = (opened: boolean) =>
      this.makeCanvas(160, (ctx) => {
        ctx.strokeStyle = '#0e0a07';
        ctx.lineWidth = 5;
        ctx.fillStyle = opened ? '#3f2e21' : '#854d0e';
        ctx.fillRect(22, 50, 116, 78);
        ctx.strokeRect(22, 50, 116, 78);
        ctx.strokeStyle = opened ? '#94a3b8' : '#fbbf24';
        ctx.lineWidth = 6;
        ctx.strokeRect(26, 54, 108, 70);
        if (!opened) {
          ctx.fillStyle = '#fef08a';
          ctx.beginPath();
          ctx.arc(80, 86, 13, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#78350f';
          ctx.lineWidth = 3;
          ctx.stroke();
        }
      });
    this.uploadCanvas('chest_closed', bakeChest(false));
    this.uploadCanvas('chest_open', bakeChest(true));

    this.uploadCanvas(
      'shrine',
      this.makeCanvas(192, (ctx) => {
        ctx.strokeStyle = '#091512';
        ctx.lineWidth = 5;
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.ellipse(96, 140, 66, 30, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#4ade80';
        ctx.beginPath();
        ctx.moveTo(96, 20);
        ctx.lineTo(132, 82);
        ctx.lineTo(96, 132);
        ctx.lineTo(60, 82);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ecfdf5';
        ctx.beginPath();
        ctx.moveTo(96, 36);
        ctx.lineTo(114, 82);
        ctx.lineTo(96, 114);
        ctx.lineTo(78, 82);
        ctx.closePath();
        ctx.fill();
      })
    );

    // 6. Hades-Inked NPC Sprites (Elder Lyra & Forge Altar)
    this.uploadCanvas(
      'npc_elder',
      this.makeCanvas(256, (ctx) => {
        ctx.strokeStyle = '#081312';
        ctx.lineWidth = 5;
        // Emerald gold robe
        ctx.fillStyle = '#065f46';
        ctx.beginPath();
        ctx.moveTo(74, 224);
        ctx.quadraticCurveTo(92, 110, 128, 96);
        ctx.quadraticCurveTo(164, 110, 182, 224);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Gold mantle
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(96, 118);
        ctx.lineTo(128, 170);
        ctx.lineTo(160, 118);
        ctx.stroke();
        // Silver hair & face
        ctx.fillStyle = '#e2e8f0';
        ctx.strokeStyle = '#081312';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(128, 74, 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fde6c8';
        ctx.beginPath();
        ctx.arc(128, 78, 22, 0, Math.PI * 2);
        ctx.fill();
        // Floating golden lantern
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(194, 102, 16, 0, Math.PI * 2);
        ctx.fill();
      })
    );

    this.uploadCanvas(
      'npc_forge',
      this.makeCanvas(256, (ctx) => {
        ctx.strokeStyle = '#0e0a09';
        ctx.lineWidth = 5;
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.moveTo(56, 220);
        ctx.lineTo(80, 120);
        ctx.lineTo(176, 120);
        ctx.lineTo(200, 220);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Glowing golden anvil core
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.ellipse(128, 120, 62, 24, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.moveTo(128, 30);
        ctx.lineTo(162, 82);
        ctx.lineTo(128, 118);
        ctx.lineTo(94, 82);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      })
    );

    // 7. High-Craft Inked Enemy Archetypes (Tinted per enemy in GPU shader!)
    const bakeEnemy = (kind: 'melee' | 'ranged' | 'heavy') =>
      this.makeCanvas(256, (ctx) => {
        ctx.strokeStyle = '#090d16';
        ctx.lineWidth = 6;
        if (kind === 'melee') {
          ctx.fillStyle = '#d4d4d8';
          ctx.beginPath();
          ctx.moveTo(128, 36);
          ctx.lineTo(204, 128);
          ctx.lineTo(176, 212);
          ctx.lineTo(80, 212);
          ctx.lineTo(52, 128);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          // Horns & fierce glowing eyes
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.moveTo(96, 110);
          ctx.lineTo(118, 124);
          ctx.lineTo(96, 132);
          ctx.closePath();
          ctx.moveTo(160, 110);
          ctx.lineTo(138, 124);
          ctx.lineTo(160, 132);
          ctx.closePath();
          ctx.fill();
        } else if (kind === 'ranged') {
          // Hooded arcane wraith silhouette
          ctx.fillStyle = '#d4d4d8';
          ctx.beginPath();
          ctx.moveTo(128, 28);
          ctx.quadraticCurveTo(192, 92, 184, 218);
          ctx.lineTo(128, 194);
          ctx.lineTo(72, 218);
          ctx.quadraticCurveTo(64, 92, 128, 28);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#111827';
          ctx.beginPath();
          ctx.arc(128, 96, 28, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(116, 96, 6, 0, Math.PI * 2);
          ctx.arc(140, 96, 6, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Armored brute juggernaut
          ctx.fillStyle = '#d4d4d8';
          ctx.beginPath();
          ctx.arc(62, 108, 42, 0, Math.PI * 2);
          ctx.arc(194, 108, 42, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.roundRect(62, 54, 132, 166, 36);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(92, 104, 26, 12);
          ctx.fillRect(138, 104, 26, 12);
        }
      });

    this.uploadCanvas('enemy_melee', bakeEnemy('melee'));
    this.uploadCanvas('enemy_ranged', bakeEnemy('ranged'));
    this.uploadCanvas('enemy_heavy', bakeEnemy('heavy'));

    // 8. High-Craft 512x512 Inked Boss Sprites for Thalassa, Vulcan, Aetherion (Sylvanos uses generated PNG!)
    this.uploadCanvas(
      'boss_thalassa',
      this.makeCanvas(512, (ctx) => {
        ctx.strokeStyle = '#041224';
        ctx.lineWidth = 8;
        // Translucent sapphire coral fan wings
        for (const side of [-1, 1]) {
          const g = ctx.createLinearGradient(256, 120, 256 + side * 220, 380);
          g.addColorStop(0, '#67e8f9');
          g.addColorStop(0.5, '#0284c7');
          g.addColorStop(1, '#1e3a8a');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(256 + side * 52, 160);
          ctx.quadraticCurveTo(256 + side * 235, 70, 256 + side * 225, 290);
          ctx.quadraticCurveTo(256 + side * 165, 390, 256 + side * 62, 330);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        // Serpentine armored body
        const bg = ctx.createRadialGradient(240, 190, 24, 256, 256, 170);
        bg.addColorStop(0, '#bae6fd');
        bg.addColorStop(0.45, '#0ea5e9');
        bg.addColorStop(1, '#0c4a6e');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.ellipse(256, 260, 118, 152, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Crystal trident crown
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath();
        ctx.moveTo(196, 128);
        ctx.lineTo(176, 48);
        ctx.lineTo(226, 98);
        ctx.lineTo(256, 24);
        ctx.lineTo(286, 98);
        ctx.lineTo(336, 48);
        ctx.lineTo(316, 128);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Radiant core & fierce eyes
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(256, 224);
        ctx.lineTo(290, 272);
        ctx.lineTo(256, 326);
        ctx.lineTo(222, 272);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(216, 176, 20, 10, -0.25, 0, Math.PI * 2);
        ctx.ellipse(296, 176, 20, 10, 0.25, 0, Math.PI * 2);
        ctx.fill();
      })
    );

    this.uploadCanvas(
      'boss_vulcan',
      this.makeCanvas(512, (ctx) => {
        ctx.strokeStyle = '#140806';
        ctx.lineWidth = 9;
        // Giant obsidian pauldrons
        for (const cx of [108, 404]) {
          ctx.fillStyle = '#291512';
          ctx.beginPath();
          ctx.arc(cx, 208, 78, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = '#fb923c';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(cx, 208, 52, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = '#140806';
          ctx.lineWidth = 9;
        }
        // Hulking basalt torso
        const g = ctx.createLinearGradient(150, 90, 360, 440);
        g.addColorStop(0, '#451a03');
        g.addColorStop(0.5, '#291512');
        g.addColorStop(1, '#1c0d0b');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(126, 118, 260, 310, 64);
        ctx.fill();
        ctx.stroke();
        // Horned volcanic crown
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.moveTo(188, 128);
        ctx.quadraticCurveTo(106, 62, 166, 22);
        ctx.quadraticCurveTo(176, 76, 222, 118);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(324, 128);
        ctx.quadraticCurveTo(406, 62, 346, 22);
        ctx.quadraticCurveTo(336, 76, 290, 118);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Molten furnace chest & eyes
        const cg = ctx.createRadialGradient(256, 290, 10, 256, 290, 74);
        cg.addColorStop(0, '#fffbeb');
        cg.addColorStop(0.45, '#fbbf24');
        cg.addColorStop(1, '#ea580c');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(256, 290, 62, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(194, 174, 44, 18);
        ctx.fillRect(274, 174, 44, 18);
      })
    );

    this.uploadCanvas(
      'boss_aetherion',
      this.makeCanvas(512, (ctx) => {
        ctx.strokeStyle = '#0c051c';
        ctx.lineWidth = 7;
        // 4 Celestial Eclipse Seraph Wings
        for (const side of [-1, 1]) {
          for (const [yOff, colA, colB] of [
            [0, '#e879f9', '#4c1d95'],
            [78, '#fde047', '#6d28d9'],
          ] as const) {
            const g = ctx.createLinearGradient(256, 140 + yOff, 256 + side * 240, 260 + yOff);
            g.addColorStop(0, colA);
            g.addColorStop(1, colB);
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.moveTo(256 + side * 44, 180 + yOff);
            ctx.quadraticCurveTo(256 + side * 242, 74 + yOff, 256 + side * 228, 254 + yOff);
            ctx.quadraticCurveTo(256 + side * 140, 310 + yOff, 256 + side * 48, 260 + yOff);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
        }
        // Rotating golden astrolabe ring
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(256, 236, 134, 0, Math.PI * 2);
        ctx.stroke();
        // Sovereign cosmic mantle
        const mg = ctx.createLinearGradient(256, 110, 256, 448);
        mg.addColorStop(0, '#581c87');
        mg.addColorStop(0.5, '#312e81');
        mg.addColorStop(1, '#0f0728');
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.moveTo(186, 160);
        ctx.lineTo(326, 160);
        ctx.lineTo(354, 438);
        ctx.lineTo(256, 404);
        ctx.lineTo(158, 438);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Black-hole Solar Eclipse Halo Head
        ctx.fillStyle = '#090414';
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.arc(256, 146, 54, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Glowing celestial eyes
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(236, 146, 10, 0, Math.PI * 2);
        ctx.arc(276, 146, 10, 0, Math.PI * 2);
        ctx.fill();
      })
    );
  }
}
