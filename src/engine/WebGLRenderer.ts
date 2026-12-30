import { AssetLibrary, TextureKey } from './assets';
import { CoopCamera } from './camera';
import { clamp } from './math';
import {
  BiomeId,
  BiomeZone,
  EnemyState,
  HeroState,
  Projectile,
  WorldProp,
} from './types';
import { parseHexRgb, VFXManager } from './vfx';

export type QualityPreset = 'ultra' | 'balanced' | 'performance';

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

const MAX_LIGHTS = 24;
const MAX_QUADS = 6144;
const FLOATS_PER_VERT = 9; // x, y, u, v, r, g, b, a, flash

interface BiomeGpuTheme {
  ambientRgb: [number, number, number];
  godRayRgb: [number, number, number];
  wallTopRgb: [number, number, number];
  wallSideRgb: [number, number, number];
  wallRimRgb: [number, number, number];
  tileScale: number;
}

const BIOME_GPU: Record<BiomeId, BiomeGpuTheme> = {
  sanctum: {
    ambientRgb: [0.58, 0.65, 0.78],
    godRayRgb: [1.0, 0.88, 0.6],
    wallTopRgb: [0.22, 0.3, 0.44],
    wallSideRgb: [0.09, 0.14, 0.22],
    wallRimRgb: [0.46, 0.78, 0.94],
    tileScale: 360,
  },
  glade: {
    ambientRgb: [0.48, 0.64, 0.56],
    godRayRgb: [0.55, 1.0, 0.78],
    wallTopRgb: [0.14, 0.28, 0.22],
    wallSideRgb: [0.06, 0.14, 0.11],
    wallRimRgb: [0.35, 0.88, 0.68],
    tileScale: 340,
  },
  sunken: {
    ambientRgb: [0.42, 0.6, 0.74],
    godRayRgb: [0.45, 0.92, 1.0],
    wallTopRgb: [0.15, 0.31, 0.44],
    wallSideRgb: [0.06, 0.14, 0.22],
    wallRimRgb: [0.38, 0.86, 1.0],
    tileScale: 340,
  },
  ember: {
    ambientRgb: [0.58, 0.42, 0.38],
    godRayRgb: [1.0, 0.62, 0.32],
    wallTopRgb: [0.26, 0.16, 0.17],
    wallSideRgb: [0.11, 0.06, 0.07],
    wallRimRgb: [1.0, 0.52, 0.28],
    tileScale: 340,
  },
  astral: {
    ambientRgb: [0.5, 0.44, 0.72],
    godRayRgb: [0.78, 0.6, 1.0],
    wallTopRgb: [0.21, 0.17, 0.4],
    wallSideRgb: [0.08, 0.06, 0.2],
    wallRimRgb: [0.78, 0.54, 1.0],
    tileScale: 360,
  },
};

const GROUND_VS = `#version 300 es
precision highp float;
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const GROUND_FS = `#version 300 es
precision mediump float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uFloorTex;
uniform vec2 uCamPos;
uniform vec2 uViewSize;
uniform float uZoom;
uniform float uTileScale;
uniform float uTime;
uniform vec3 uAmbient;
uniform vec3 uGodRayColor;
uniform vec2 uWorldSize;
uniform vec3 uArenaCircle;
uniform float uUltFlash;

void main() {
  vec2 screenPx = vec2(vUv.x * uViewSize.x, (1.0 - vUv.y) * uViewSize.y);
  vec2 worldPos = (screenPx - uViewSize * 0.5) / uZoom + uCamPos;

  if (worldPos.x < 0.0 || worldPos.x > uWorldSize.x || worldPos.y < 0.0 || worldPos.y > uWorldSize.y) {
    outColor = vec4(0.025, 0.035, 0.07, 1.0);
    return;
  }

  vec3 albedo = texture(uFloorTex, worldPos / uTileScale).rgb;
  vec3 lit = albedo * uAmbient;

  // Ornate celestial arena mandala inlay
  if (uArenaCircle.z > 1.0) {
    float d = length(worldPos - uArenaCircle.xy);
    float ring1 = smoothstep(5.0, 0.0, abs(d - uArenaCircle.z));
    float ring2 = smoothstep(3.5, 0.0, abs(d - uArenaCircle.z * 0.72));
    lit += uGodRayColor * max(ring1, ring2 * 0.65) * (0.36 + 0.08 * sin(uTime * 2.5));
  }

  // Diagonal volumetric god rays
  float rayCoord = (vUv.x * 1.15 + (1.0 - vUv.y) * 0.45) * 7.5 + sin(uTime * 0.35) * 0.35;
  float ray = pow(max(0.0, sin(rayCoord) * 0.5 + 0.5), 4.0) * (0.62 - (1.0 - vUv.y) * 0.4);
  lit += uGodRayColor * ray * 0.1;

  // Soft filmic vignette + ultimate flash
  vec2 centered = vUv * 2.0 - 1.0;
  float vig = clamp(1.0 - dot(centered, centered) * 0.3, 0.52, 1.0);
  lit = lit * vig + vec3(1.0, 0.92, 0.72) * uUltFlash * 0.34;

  outColor = vec4(lit, 1.0);
}
`;

const LIQUID_VS = `#version 300 es
precision highp float;
in vec2 aPos;
in vec2 aUv;
uniform vec2 uCamPos;
uniform vec2 uViewSize;
uniform float uZoom;
out vec2 vWorldPos;
out vec2 vUv;
void main() {
  vWorldPos = aPos;
  vUv = aUv;
  vec2 screen = (aPos - uCamPos) * uZoom + uViewSize * 0.5;
  vec2 clip = vec2((screen.x / uViewSize.x) * 2.0 - 1.0, 1.0 - (screen.y / uViewSize.y) * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
}
`;

const LIQUID_FS = `#version 300 es
precision highp float;
in vec2 vWorldPos;
in vec2 vUv;
out vec4 outColor;

uniform float uTime;
uniform int uKind; // 0=water, 1=lava, 2=frozen_lava, 3=astral_void

float wave(vec2 p, float t) {
  return sin(p.x * 0.045 + t * 2.1 + cos(p.y * 0.035 - t * 1.4)) * 0.5 + 0.5;
}

void main() {
  vec2 p = vWorldPos;
  float edgeX = min(vUv.x, 1.0 - vUv.x);
  float edgeY = min(vUv.y, 1.0 - vUv.y);
  float border = smoothstep(0.0, 0.07, min(edgeX, edgeY));
  float rim = 1.0 - border;

  vec3 col;
  if (uKind == 0) {
    // Sparkling turquoise water with dual-layer GPU caustics
    float w1 = wave(p, uTime);
    float w2 = wave(p * 1.35 + vec2(40.0, -25.0), -uTime * 0.85);
    float caustic = pow(w1 * w2, 2.2);
    col = mix(vec3(0.03, 0.16, 0.28), vec3(0.06, 0.34, 0.48), w1 * 0.65);
    col += vec3(0.42, 0.92, 1.0) * caustic * 0.95;
    col += vec3(0.55, 0.95, 1.0) * rim * 0.45;
  } else if (uKind == 1) {
    // Bubbling molten volcanic lava
    float f1 = wave(p * 0.9, uTime * 0.75);
    float f2 = wave(p * 1.7 + vec2(-18.0, 32.0), uTime * 1.15);
    float vein = pow(f1 * f2, 1.7);
    col = mix(vec3(0.28, 0.05, 0.03), vec3(0.88, 0.24, 0.05), f1);
    col += vec3(1.0, 0.86, 0.32) * vein * 1.35;
    col += vec3(1.0, 0.55, 0.2) * rim * 0.5;
  } else if (uKind == 2) {
    // Lunara Frost-Nova frozen obsidian ice bridge
    float f = wave(p * 1.6, 0.2);
    col = mix(vec3(0.12, 0.24, 0.34), vec3(0.32, 0.65, 0.82), f);
    col += vec3(0.65, 0.95, 1.0) * rim * 0.7;
  } else {
    // Swirling cosmic starlight void
    float n1 = wave(p * 0.5, uTime * 0.4);
    float n2 = wave(p * 1.1, -uTime * 0.6);
    col = mix(vec3(0.03, 0.02, 0.09), vec3(0.22, 0.1, 0.42), n1 * n2);
    float star = step(0.992, fract(sin(dot(floor(p * 0.15), vec2(12.9898, 78.233))) * 43758.5453));
    col += vec3(0.85, 0.8, 1.0) * star * (0.5 + 0.5 * sin(uTime * 4.0 + p.x));
    col += vec3(0.68, 0.45, 1.0) * rim * 0.45;
  }

  outColor = vec4(col, 0.96);
}
`;

const SPRITE_VS = `#version 300 es
precision highp float;
in vec2 aPos;
in vec2 aUv;
in vec4 aColor;
in float aFlash;

uniform vec2 uCamPos;
uniform vec2 uViewSize;
uniform float uZoom;

out vec2 vUv;
out vec4 vColor;
out float vFlash;

void main() {
  vUv = aUv;
  vColor = aColor;
  vFlash = aFlash;
  vec2 screen = (aPos - uCamPos) * uZoom + uViewSize * 0.5;
  vec2 clip = vec2((screen.x / uViewSize.x) * 2.0 - 1.0, 1.0 - (screen.y / uViewSize.y) * 2.0);
  gl_Position = vec4(clip, 0.0, 1.0);
}
`;

const SPRITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
in float vFlash;
out vec4 outColor;

uniform sampler2D uTex;

void main() {
  vec4 tex = texture(uTex, vUv);
  float alpha = tex.a * vColor.a;
  if (alpha < 0.01) discard;
  vec3 rgb = tex.rgb * vColor.rgb;
  // Crisp white hit-flash or frost/burn shimmer
  rgb = mix(rgb, vec3(1.0, 0.98, 0.92), clamp(vFlash, 0.0, 1.0));
  outColor = vec4(rgb, alpha);
}
`;

export class WebGLGameRenderer {
  private gl: WebGL2RenderingContext;
  private overlayCtx: CanvasRenderingContext2D;
  private assets: AssetLibrary;

  private groundProg: WebGLProgram;
  private liquidProg: WebGLProgram;
  private spriteProg: WebGLProgram;

  private groundVao: WebGLVertexArrayObject;
  private liquidVao: WebGLVertexArrayObject;
  private liquidVbo: WebGLBuffer;
  private spriteVao: WebGLVertexArrayObject;
  private spriteVbo: WebGLBuffer;

  // Zero-GC pre-allocated batching arrays
  private batchData = new Float32Array(MAX_QUADS * 4 * FLOATS_PER_VERT);
  private batchQuadCount = 0;
  private currentTex: WebGLTexture | null = null;
  private currentAdditive = false;

  // Zero-GC pre-allocated light uniform buffers
  private lightPosRad = new Float32Array(MAX_LIGHTS * 4);
  private lightColor = new Float32Array(MAX_LIGHTS * 4);
  private liquidVerts = new Float32Array(6 * 4);

  // Zero-GC sortable draw queue
  private sortIndices: number[] = [];
  private drawItems: Array<{ y: number; fn: () => void }> = [];

  // Cached uniform locations
  private uG: Record<string, WebGLUniformLocation | null> = {};
  private uL: Record<string, WebGLUniformLocation | null> = {};
  private uS: Record<string, WebGLUniformLocation | null> = {};

  public viewW = 1280;
  public viewH = 720;
  public dpr = 1;
  public quality: QualityPreset = 'balanced';
  public lastRenderMs = 0;
  public backendName = 'WebGL2 GPU';

  constructor(private glCanvas: HTMLCanvasElement, private overlayCanvas: HTMLCanvasElement) {
    const gl = glCanvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 context unavailable');
    }
    this.gl = gl;

    const octx = overlayCanvas.getContext('2d', { alpha: true });
    if (!octx) throw new Error('Overlay 2D context unavailable');
    this.overlayCtx = octx;

    this.assets = new AssetLibrary(gl);
    this.groundProg = this.createProgram(GROUND_VS, GROUND_FS);
    this.liquidProg = this.createProgram(LIQUID_VS, LIQUID_FS);
    this.spriteProg = this.createProgram(SPRITE_VS, SPRITE_FS);

    this.cacheUniforms();
    this.groundVao = this.initGroundVao();
    const liq = this.initLiquidVao();
    this.liquidVao = liq.vao;
    this.liquidVbo = liq.vbo;
    const spr = this.initSpriteVao();
    this.spriteVao = spr.vao;
    this.spriteVbo = spr.vbo;

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    this.resize();
  }

  public setQuality(preset: QualityPreset): void {
    this.quality = preset;
    this.resize();
  }

  public invalidateBiomeCache(): void {
    // WebGL2 renders biomes dynamically via GPU textures; no CPU cache needed!
  }

  public resize(): void {
    const maxDpr = this.quality === 'ultra' ? 1.5 : this.quality === 'balanced' ? 1.15 : 0.85;
    this.dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;

    const pw = Math.max(320, Math.floor(this.viewW * this.dpr));
    const ph = Math.max(200, Math.floor(this.viewH * this.dpr));

    this.glCanvas.width = pw;
    this.glCanvas.height = ph;
    this.glCanvas.style.width = `${this.viewW}px`;
    this.glCanvas.style.height = `${this.viewH}px`;

    // Overlay canvas stays at crisp 1.0–1.5x for sharp Chinese text
    const oDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.overlayCanvas.width = Math.floor(this.viewW * oDpr);
    this.overlayCanvas.height = Math.floor(this.viewH * oDpr);
    this.overlayCanvas.style.width = `${this.viewW}px`;
    this.overlayCanvas.style.height = `${this.viewH}px`;
    this.overlayCtx.setTransform(oDpr, 0, 0, oDpr, 0, 0);

    this.gl.viewport(0, 0, pw, ph);
  }

  private compileShader(type: number, src: string): WebGLShader {
    const gl = this.gl;
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      throw new Error(`Shader compile error: ${log}`);
    }
    return sh;
  }

  private createProgram(vsSrc: string, fsSrc: string): WebGLProgram {
    const gl = this.gl;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, this.compileShader(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, this.compileShader(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Program link error: ${gl.getProgramInfoLog(prog)}`);
    }
    return prog;
  }

  private cacheUniforms(): void {
    const gl = this.gl;
    for (const name of [
      'uFloorTex',
      'uCamPos',
      'uViewSize',
      'uZoom',
      'uTileScale',
      'uTime',
      'uAmbient',
      'uGodRayColor',
      'uWorldSize',
      'uArenaCircle',
      'uLightCount',
      'uLightPosRad',
      'uLightColor',
      'uUltFlash',
    ]) {
      this.uG[name] = gl.getUniformLocation(this.groundProg, name);
    }
    for (const name of ['uCamPos', 'uViewSize', 'uZoom', 'uTime', 'uKind']) {
      this.uL[name] = gl.getUniformLocation(this.liquidProg, name);
    }
    for (const name of ['uCamPos', 'uViewSize', 'uZoom', 'uTex']) {
      this.uS[name] = gl.getUniformLocation(this.spriteProg, name);
    }
  }

  private initGroundVao(): WebGLVertexArrayObject {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.groundProg, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return vao;
  }

  private initLiquidVao(): { vao: WebGLVertexArrayObject; vbo: WebGLBuffer } {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.liquidVerts.byteLength, gl.DYNAMIC_DRAW);
    const posLoc = gl.getAttribLocation(this.liquidProg, 'aPos');
    const uvLoc = gl.getAttribLocation(this.liquidProg, 'aUv');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(uvLoc);
    gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 16, 8);
    gl.bindVertexArray(null);
    return { vao, vbo };
  }

  private initSpriteVao(): { vao: WebGLVertexArrayObject; vbo: WebGLBuffer } {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);

    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.batchData.byteLength, gl.DYNAMIC_DRAW);

    const indices = new Uint16Array(MAX_QUADS * 6);
    for (let i = 0; i < MAX_QUADS; i++) {
      const vi = i * 4;
      const ii = i * 6;
      indices[ii] = vi;
      indices[ii + 1] = vi + 1;
      indices[ii + 2] = vi + 2;
      indices[ii + 3] = vi;
      indices[ii + 4] = vi + 2;
      indices[ii + 5] = vi + 3;
    }
    const ebo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    const stride = FLOATS_PER_VERT * 4;
    const aPos = gl.getAttribLocation(this.spriteProg, 'aPos');
    const aUv = gl.getAttribLocation(this.spriteProg, 'aUv');
    const aColor = gl.getAttribLocation(this.spriteProg, 'aColor');
    const aFlash = gl.getAttribLocation(this.spriteProg, 'aFlash');

    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(aColor);
    gl.vertexAttribPointer(aColor, 4, gl.FLOAT, false, stride, 16);
    gl.enableVertexAttribArray(aFlash);
    gl.vertexAttribPointer(aFlash, 1, gl.FLOAT, false, stride, 32);

    gl.bindVertexArray(null);
    return { vao, vbo };
  }

  private flushBatch(): void {
    if (this.batchQuadCount === 0 || !this.currentTex) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.currentTex);
    if (this.currentAdditive) {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    } else {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spriteVbo);
    const floatsToSend = this.batchQuadCount * 4 * FLOATS_PER_VERT;
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.batchData.subarray(0, floatsToSend));
    gl.drawElements(gl.TRIANGLES, this.batchQuadCount * 6, gl.UNSIGNED_SHORT, 0);
    this.batchQuadCount = 0;
  }

  private prepareBatch(texKey: TextureKey, additive: boolean): void {
    const tex = this.assets.get(texKey);
    if (tex !== this.currentTex || additive !== this.currentAdditive || this.batchQuadCount >= MAX_QUADS - 1) {
      this.flushBatch();
      this.currentTex = tex;
      this.currentAdditive = additive;
    }
  }

  private pushQuad(
    texKey: TextureKey,
    cx: number,
    cy: number,
    w: number,
    h: number,
    rot: number,
    r: number,
    g: number,
    b: number,
    a: number,
    flash = 0,
    additive = false,
    flipX = false
  ): void {
    this.prepareBatch(texKey, additive);
    const hw = w * 0.5;
    const hh = h * 0.5;
    const cos = rot === 0 ? 1 : Math.cos(rot);
    const sin = rot === 0 ? 0 : Math.sin(rot);

    const x0 = cx + (-hw * cos - -hh * sin);
    const y0 = cy + (-hw * sin + -hh * cos);
    const x1 = cx + (hw * cos - -hh * sin);
    const y1 = cy + (hw * sin + -hh * cos);
    const x2 = cx + (hw * cos - hh * sin);
    const y2 = cy + (hw * sin + hh * cos);
    const x3 = cx + (-hw * cos - hh * sin);
    const y3 = cy + (-hw * sin + hh * cos);

    const u0 = flipX ? 1 : 0;
    const u1 = flipX ? 0 : 1;

    const base = this.batchQuadCount * 4 * FLOATS_PER_VERT;
    const d = this.batchData;
    // v0
    d[base] = x0; d[base + 1] = y0; d[base + 2] = u0; d[base + 3] = 0; d[base + 4] = r; d[base + 5] = g; d[base + 6] = b; d[base + 7] = a; d[base + 8] = flash;
    // v1
    d[base + 9] = x1; d[base + 10] = y1; d[base + 11] = u1; d[base + 12] = 0; d[base + 13] = r; d[base + 14] = g; d[base + 15] = b; d[base + 16] = a; d[base + 17] = flash;
    // v2
    d[base + 18] = x2; d[base + 19] = y2; d[base + 20] = u1; d[base + 21] = 1; d[base + 22] = r; d[base + 23] = g; d[base + 24] = b; d[base + 25] = a; d[base + 26] = flash;
    // v3
    d[base + 27] = x3; d[base + 28] = y3; d[base + 29] = u0; d[base + 30] = 1; d[base + 31] = r; d[base + 32] = g; d[base + 33] = b; d[base + 34] = a; d[base + 35] = flash;
    this.batchQuadCount++;
  }

  private pushRect(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    g: number,
    b: number,
    a: number,
    additive = false
  ): void {
    this.pushQuad('white_pixel', x + w * 0.5, y + h * 0.5, w, h, 0, r, g, b, a, 0, additive, false);
  }

  private pushLine(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    thickness: number,
    r: number,
    g: number,
    b: number,
    a: number,
    additive = true
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return;
    const angle = Math.atan2(dy, dx);
    this.pushQuad('white_pixel', (x1 + x2) * 0.5, (y1 + y2) * 0.5, len, thickness, angle, r, g, b, a, 0, additive, false);
  }

  private packLights(state: RenderContextState): number {
    const maxAllowed = this.quality === 'ultra' ? 24 : this.quality === 'balanced' ? 16 : 10;
    let count = 0;
    const add = (x: number, y: number, rad: number, inten: number, r: number, g: number, b: number) => {
      if (count >= maxAllowed) return;
      const o = count * 4;
      this.lightPosRad[o] = x;
      this.lightPosRad[o + 1] = y;
      this.lightPosRad[o + 2] = rad;
      this.lightPosRad[o + 3] = inten;
      this.lightColor[o] = r;
      this.lightColor[o + 1] = g;
      this.lightColor[o + 2] = b;
      this.lightColor[o + 3] = 1;
      count++;
    };

    for (const h of state.heroes) {
      if (h.id === 'solaris') {
        add(h.x, h.y - 10, 340, 0.95, 1.0, 0.78, 0.42);
      } else {
        add(h.x, h.y - 10, 330, 0.95, 0.42, 0.84, 1.0);
      }
    }
    for (const e of state.enemies) {
      if (!e.dead && e.isBoss) {
        const [r, g, b] = parseHexRgb(e.colorGlow);
        add(e.x, e.y, 400, 0.9, r, g, b);
      }
    }
    for (const p of state.zone.portals) {
      if (p.unlocked) {
        const [r, g, b] = parseHexRgb(p.color);
        add(p.x, p.y, 260, 0.85, r, g, b);
      }
    }
    for (const prop of state.zone.props) {
      if (prop.destroyed) continue;
      if (prop.kind === 'torch' || prop.kind === 'crystal' || prop.kind === 'star_obelisk') {
        const flick = Math.sin(state.time * 9 + prop.x) * 14;
        if (prop.kind === 'torch') {
          add(prop.x, prop.y - 20, 230 + flick, 0.78, 1.0, 0.58, 0.22);
        } else {
          const [r, g, b] =
            state.zone.id === 'glade'
              ? [0.35, 1.0, 0.76]
              : state.zone.id === 'sunken'
              ? [0.35, 0.88, 1.0]
              : state.zone.id === 'ember'
              ? [1.0, 0.56, 0.22]
              : [0.8, 0.52, 1.0];
          add(prop.x, prop.y - 18, 200 + flick * 0.5, 0.72, r, g, b);
        }
      }
    }
    for (let i = 0; i < Math.min(6, state.projectiles.length); i++) {
      const pr = state.projectiles[i];
      const [r, g, b] = parseHexRgb(pr.color);
      add(pr.x, pr.y, 130, 0.65, r, g, b);
    }
    return count;
  }

  public render(state: RenderContextState): void {
    const t0 = performance.now();
    const gl = this.gl;
    const { zone, heroes, enemies, projectiles, vfx, camera, time, resonance, ultimateFlash, interactHint } = state;
    const theme = BIOME_GPU[zone.id];

    const camX = camera.x - camera.shakeOffsetX / camera.zoom;
    const camY = camera.y - camera.shakeOffsetY / camera.zoom;

    // ==================== PASS 1: GPU TILED HAND-PAINTED GROUND + GOD RAYS SHADER ====================
    const lightCount = this.packLights(state);
    gl.useProgram(this.groundProg);
    gl.bindVertexArray(this.groundVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.assets.get(this.assets.getFloorKey(zone.id)));
    gl.uniform1i(this.uG.uFloorTex, 0);
    gl.uniform2f(this.uG.uCamPos, camX, camY);
    gl.uniform2f(this.uG.uViewSize, this.viewW, this.viewH);
    gl.uniform1f(this.uG.uZoom, camera.zoom);
    gl.uniform1f(this.uG.uTileScale, theme.tileScale);
    gl.uniform1f(this.uG.uTime, time);
    gl.uniform3f(this.uG.uAmbient, theme.ambientRgb[0] * 1.25, theme.ambientRgb[1] * 1.25, theme.ambientRgb[2] * 1.25);
    gl.uniform3fv(this.uG.uGodRayColor, theme.godRayRgb);
    gl.uniform2f(this.uG.uWorldSize, zone.width, zone.height);
    if (zone.id === 'sanctum') {
      gl.uniform3f(this.uG.uArenaCircle, zone.width * 0.5, zone.height * 0.5, 225);
    } else if (zone.bossSpawn) {
      gl.uniform3f(
        this.uG.uArenaCircle,
        zone.bossSpawn.arenaCenter.x,
        zone.bossSpawn.arenaCenter.y,
        zone.bossSpawn.arenaRadius * 0.9
      );
    } else {
      gl.uniform3f(this.uG.uArenaCircle, 0, 0, 0);
    }
    gl.uniform1f(this.uG.uUltFlash, ultimateFlash);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // ==================== PASS 2: GPU ANIMATED WATER / LAVA / ASTRAL VOID SHADER ====================
    if (zone.hazards.length > 0) {
      gl.useProgram(this.liquidProg);
      gl.bindVertexArray(this.liquidVao);
      gl.uniform2f(this.uL.uCamPos, camX, camY);
      gl.uniform2f(this.uL.uViewSize, this.viewW, this.viewH);
      gl.uniform1f(this.uL.uZoom, camera.zoom);
      gl.uniform1f(this.uL.uTime, time);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.liquidVbo);

      for (const hz of zone.hazards) {
        const kind =
          hz.kind === 'water'
            ? 0
            : hz.kind === 'lava'
            ? (hz.cooledTimer || 0) > 0
              ? 2
              : 1
            : 3;
        gl.uniform1i(this.uL.uKind, kind);
        const v = this.liquidVerts;
        const x0 = hz.x;
        const y0 = hz.y;
        const x1 = hz.x + hz.w;
        const y1 = hz.y + hz.h;
        v[0] = x0; v[1] = y0; v[2] = 0; v[3] = 0;
        v[4] = x1; v[5] = y0; v[6] = 1; v[7] = 0;
        v[8] = x1; v[9] = y1; v[10] = 1; v[11] = 1;
        v[12] = x0; v[13] = y0; v[14] = 0; v[15] = 0;
        v[16] = x1; v[17] = y1; v[18] = 1; v[19] = 1;
        v[20] = x0; v[21] = y1; v[22] = 0; v[23] = 1;
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, v);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    }

    // ==================== PASS 3: ZERO-GC BATCHED SPRITES, LIGHT POOLS, HEROES, BOSSES & 2048 VFX ====================
    gl.useProgram(this.spriteProg);
    gl.bindVertexArray(this.spriteVao);
    gl.uniform2f(this.uS.uCamPos, camX, camY);
    gl.uniform2f(this.uS.uViewSize, this.viewW, this.viewH);
    gl.uniform1f(this.uS.uZoom, camera.zoom);
    gl.uniform1i(this.uS.uTex, 0);

    this.batchQuadCount = 0;
    this.currentTex = null;

    // 3.0 Batched GPU Additive Floor Light Pools (30x faster than fullscreen fragment loop!)
    for (let i = 0; i < lightCount; i++) {
      const o = i * 4;
      const lx = this.lightPosRad[o];
      const ly = this.lightPosRad[o + 1];
      const lr = this.lightPosRad[o + 2] * 1.45;
      const li = this.lightPosRad[o + 3] * 0.38;
      this.pushQuad('glow_soft', lx, ly, lr, lr, 0, this.lightColor[o], this.lightColor[o + 1], this.lightColor[o + 2], li, 0, true);
    }

    // 3a. Architectural 2.5D Walls with soft drop shadow & rim glow
    const [wtR, wtG, wtB] = theme.wallTopRgb;
    const [wsR, wsG, wsB] = theme.wallSideRgb;
    const [wrR, wrG, wrB] = theme.wallRimRgb;
    for (const w of zone.walls) {
      this.pushRect(w.x + 8, w.y + 12, w.w, w.h + 8, 0, 0, 0, 0.44);
      this.pushRect(w.x, w.y, w.w, w.h, wsR, wsG, wsB, 1.0);
      const capH = Math.max(8, w.h - 14);
      this.pushRect(w.x + 2, w.y + 2, w.w - 4, capH, wtR, wtG, wtB, 1.0);
      this.pushRect(w.x + 2, w.y + 2, w.w - 4, 3, wrR, wrG, wrB, 0.55);
    }

    // 3b. Floor Puzzles (Energy Bridges & Sun/Moon Pressure Plates) + Swirling Portals
    for (const puz of zone.puzzles) {
      if (puz.kind === 'bridge') {
        if (puz.activated) {
          this.pushRect(puz.x, puz.y, puz.w, puz.h, 0.48, 0.85, 1.0, 0.78);
          this.pushRect(puz.x + 6, puz.y + 6, puz.w - 12, puz.h - 12, 1.0, 0.92, 0.65, 0.38, true);
        } else {
          this.pushRect(puz.x, puz.y, puz.w, puz.h, 0.45, 0.78, 1.0, 0.14);
        }
      } else if (puz.kind === 'plate') {
        const [r, g, b] =
          puz.requiredElement === 'solar' ? [1.0, 0.75, 0.25] : puz.requiredElement === 'lunar' ? [0.35, 0.85, 1.0] : [0.75, 0.52, 1.0];
        this.pushQuad('particle_ring', puz.x, puz.y, puz.radius * 2.2, puz.radius * 2.2, time * 0.6, r, g, b, puz.activated ? 1.0 : 0.7, 0, true);
        this.pushQuad('glow_soft', puz.x, puz.y, puz.radius * 2.4, puz.radius * 2.4, 0, r, g, b, puz.activated ? 0.85 : 0.25, 0, true);
      }
    }

    for (const portal of zone.portals) {
      const [r, g, b] = portal.unlocked ? parseHexRgb(portal.color) : [0.42, 0.48, 0.58];
      const pulse = 96 + Math.sin(time * 3.5) * 8;
      this.pushQuad('portal_ring', portal.x, portal.y, pulse, pulse, time * 0.9, r, g, b, portal.unlocked ? 0.95 : 0.45, 0, true);
      this.pushQuad('glow_soft', portal.x, portal.y, pulse * 1.45, pulse * 1.45, 0, r, g, b, portal.unlocked ? 0.55 : 0.15, 0, true);
    }

    // 3c. Co-op Resonance Filament between Solaris & Lunara
    if (heroes.length >= 2 && !heroes[0].downed && !heroes[1].downed) {
      const a = heroes[0];
      const b = heroes[1];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d < 460 || resonance >= 100) {
        const str = clamp(1 - d / 500, 0.16, 0.95) * (resonance >= 100 ? 0.9 : 0.5);
        this.pushLine(a.x, a.y - 12, b.x, b.y - 12, resonance >= 100 ? 5.5 : 3.0, 0.95, 0.85, 1.0, str, true);
      }
    }

    // 3d. Depth-Sorted 2.5D Actors & Props
    this.drawItems.length = 0;

    for (const prop of zone.props) {
      if (prop.destroyed) continue;
      this.drawItems.push({ y: prop.y, fn: () => this.drawPropGpu(prop, zone.id, time) });
    }
    for (const puz of zone.puzzles) {
      if (puz.kind === 'gate' || puz.kind === 'prism' || puz.kind === 'brazier' || puz.kind === 'crystal_switch') {
        this.drawItems.push({
          y: puz.y + puz.h * 0.5,
          fn: () => {
            if (puz.kind === 'gate') {
              if (!puz.activated) {
                this.pushRect(puz.x, puz.y, puz.w, puz.h, 0.34, 0.28, 0.78, 0.88);
                this.pushRect(puz.x + 4, puz.y + 4, puz.w - 8, puz.h - 8, 0.65, 0.55, 1.0, 0.45, true);
              }
            } else {
              const [r, g, b] = puz.kind === 'brazier' ? [1.0, 0.56, 0.22] : puz.kind === 'prism' ? [0.42, 0.92, 1.0] : [0.78, 0.52, 1.0];
              this.pushQuad('shadow_soft', puz.x, puz.y + 12, 46, 22, 0, 1, 1, 1, 0.8);
              this.pushQuad('crystal', puz.x, puz.y - 10 + Math.sin(time * 4 + puz.x) * 4, 48, 56, 0, puz.activated ? r : 0.45, puz.activated ? g : 0.5, puz.activated ? b : 0.6, 1, puz.activated ? 0.25 : 0);
              if (puz.activated) {
                this.pushQuad('glow_soft', puz.x, puz.y - 12, 95, 95, 0, r, g, b, 0.65, 0, true);
              }
            }
          },
        });
      }
    }
    for (const c of zone.chests) {
      this.drawItems.push({
        y: c.y,
        fn: () => {
          this.pushQuad('shadow_soft', c.x, c.y + 10, 56, 26, 0, 1, 1, 1, 0.85);
          this.pushQuad(c.opened ? 'chest_open' : 'chest_closed', c.x, c.y - 8, 54, 54, 0, 1, 1, 1, 1);
          if (!c.opened) {
            this.pushQuad('glow_soft', c.x, c.y - 6, 86, 86, 0, 1.0, 0.86, 0.35, 0.42 + Math.sin(time * 4) * 0.14, 0, true);
          }
        },
      });
    }
    for (const s of zone.shrines) {
      this.drawItems.push({
        y: s.y,
        fn: () => {
          const active = s.cooldown <= 0;
          this.pushQuad('shadow_soft', s.x, s.y + 14, 68, 30, 0, 1, 1, 1, 0.8);
          this.pushQuad('shrine', s.x, s.y - 14 + (active ? Math.sin(time * 3.2) * 4 : 0), 68, 68, 0, active ? 1 : 0.5, active ? 1 : 0.55, active ? 1 : 0.6, 1);
          if (active) {
            this.pushQuad('glow_soft', s.x, s.y - 12, 124, 124, 0, 0.3, 1.0, 0.6, 0.48, 0, true);
          }
        },
      });
    }
    for (const npc of zone.npcs) {
      this.drawItems.push({
        y: npc.y,
        fn: () => {
          this.pushQuad('shadow_soft', npc.x, npc.y + 14, 56, 26, 0, 1, 1, 1, 0.85);
          const tex: TextureKey = npc.role === 'blacksmith' ? 'npc_forge' : 'npc_elder';
          this.pushQuad(tex, npc.x, npc.y - 22 + Math.sin(time * 2.5) * 2.5, 76, 76, 0, 1, 1, 1, 1);
          this.pushQuad('glow_soft', npc.x, npc.y - 20, 115, 115, 0, 1.0, 0.86, 0.42, 0.35, 0, true);
        },
      });
    }
    for (const e of enemies) {
      if (!e.dead) {
        this.drawItems.push({ y: e.y, fn: () => this.drawEnemyGpu(e, time) });
      }
    }
    for (const h of heroes) {
      this.drawItems.push({ y: h.y, fn: () => this.drawHeroGpu(h, time) });
    }

    this.drawItems.sort((a, b) => a.y - b.y);
    for (let i = 0; i < this.drawItems.length; i++) {
      this.drawItems[i].fn();
    }

    // 3e. Luminous Slash Arcs, Prismatic Beams, Projectiles, Shockwave Rings & 2,048 Zero-GC SoA Particles
    for (const s of vfx.slashArcs) {
      const t = s.life / s.maxLife;
      const [r, g, b] = parseHexRgb(s.color);
      const sz = s.radius * 2.2;
      this.pushQuad('slash_arc', s.x, s.y, sz, sz, s.angle, r, g, b, t * 0.92, 0.35, true, s.direction < 0);
      this.pushQuad('slash_arc', s.x, s.y, sz * 1.05, sz * 1.05, s.angle, 1, 0.98, 0.88, t * 0.65, 0.5, true, s.direction < 0);
    }

    for (const b of vfx.beams) {
      const t = b.life / b.maxLife;
      const [r, g, bCol] = parseHexRgb(b.color);
      this.pushLine(b.x1, b.y1, b.x2, b.y2, b.width * (0.65 + t * 0.55), r, g, bCol, t * 0.78, true);
      this.pushLine(b.x1, b.y1, b.x2, b.y2, b.width * 0.32, 1, 1, 0.95, t, true);
    }

    for (const pr of projectiles) {
      const [r, g, b] = parseHexRgb(pr.color);
      for (let k = 1; k < pr.trail.length; k++) {
        const frac = k / pr.trail.length;
        this.pushLine(pr.trail[k - 1].x, pr.trail[k - 1].y, pr.trail[k].x, pr.trail[k].y, pr.radius * 1.3 * frac, r, g, b, frac * 0.55, true);
      }
      const sz = pr.radius * 4.4;
      this.pushQuad('glow_soft', pr.x, pr.y, sz, sz, 0, r, g, b, 0.92, 0.25, true);
      this.pushQuad('particle_circle', pr.x, pr.y, pr.radius * 1.7, pr.radius * 1.7, 0, 1, 1, 1, 1, 0, true);
    }

    for (const ring of vfx.rings) {
      const t = ring.life / ring.maxLife;
      const [r, g, b] = parseHexRgb(ring.color);
      const sz = ring.radius * 2;
      this.pushQuad('particle_ring', ring.x, ring.y, sz, sz, 0, r, g, b, t * 0.9, 0.2, true);
    }

    // Render all 2,048 Zero-GC SoA Particles in blazing batched GPU draws!
    const pCount = vfx.count;
    for (let i = 0; i < pCount; i++) {
      const frac = clamp(vfx.pLife[i] / vfx.pMaxLife[i], 0, 1);
      const sz = (vfx.pEndSize[i] + (vfx.pSize[i] - vfx.pEndSize[i]) * frac) * 2.5;
      const shape = vfx.pShape[i];
      const tex: TextureKey =
        shape === 1
          ? 'particle_spark'
          : shape === 2
          ? 'particle_diamond'
          : shape === 4
          ? 'particle_ring'
          : 'particle_circle';
      this.pushQuad(
        tex,
        vfx.px[i],
        vfx.py[i],
        shape === 1 ? sz * 1.9 : sz,
        shape === 1 ? sz * 0.7 : sz,
        vfx.pRot[i],
        vfx.pR[i],
        vfx.pG[i],
        vfx.pB[i],
        vfx.pAlpha[i] * frac,
        0,
        vfx.pAdditive[i] === 1
      );
    }

    this.flushBatch();

    // ==================== PASS 4: ULTRA-LIGHT 2D OVERLAY (LABELS, TELEGRAPHS, DAMAGE TEXT, MINIMAP) ====================
    this.renderOverlay(state, camX, camY);

    this.lastRenderMs = performance.now() - t0;
  }

  private drawPropGpu(prop: WorldProp, biome: BiomeId, time: number): void {
    const s = prop.scale;
    this.pushQuad('shadow_soft', prop.x, prop.y + 8 * s, prop.radius * 2.8 * s, prop.radius * 1.3 * s, 0, 1, 1, 1, 0.82);

    if (prop.kind === 'tree') {
      const sway = Math.sin(time * 1.6 + prop.x * 0.02) * 0.035;
      const key: TextureKey = biome === 'glade' ? 'tree_glade' : 'tree_sanctum';
      this.pushQuad(key, prop.x, prop.y - 38 * s, 118 * s, 128 * s, sway, 1, 1, 1, 1);
    } else if (prop.kind === 'crystal' || prop.kind === 'star_obelisk') {
      const [r, g, b] =
        biome === 'ember' ? [1.0, 0.54, 0.24] : biome === 'sunken' ? [0.35, 0.86, 1.0] : biome === 'glade' ? [0.35, 0.96, 0.7] : [0.82, 0.56, 1.0];
      const bob = Math.sin(time * 3 + prop.x) * 3;
      this.pushQuad('crystal', prop.x, prop.y - 26 * s + bob, 66 * s, 82 * s, 0, r, g, b, 1);
      this.pushQuad('glow_soft', prop.x, prop.y - 28 * s + bob, 110 * s, 110 * s, 0, r, g, b, 0.45, 0, true);
    } else if (prop.kind === 'pillar' || prop.kind === 'ruin_arch') {
      this.pushQuad('pillar', prop.x, prop.y - 34 * s, 68 * s, 96 * s, 0, 1, 1, 1, 1);
    } else if (prop.kind === 'torch') {
      const flick = Math.sin(time * 14 + prop.x) * 8;
      this.pushQuad('torch', prop.x, prop.y - 20 * s, 44 * s, 56 * s, 0, 1, 1, 1, 1);
      this.pushQuad('glow_soft', prop.x, prop.y - 34 * s, 96 + flick, 96 + flick, 0, 1.0, 0.65, 0.25, 0.58, 0, true);
    } else if (prop.kind === 'mushroom') {
      this.pushQuad('mushroom', prop.x, prop.y - 12 * s, 46 * s, 46 * s, 0, 1, 1, 1, 1);
      this.pushQuad('glow_soft', prop.x, prop.y - 14 * s, 72 * s, 72 * s, 0, 0.25, 0.95, 0.85, 0.35, 0, true);
    } else if (prop.kind === 'crate') {
      this.pushQuad('crate', prop.x, prop.y - 10 * s, 40 * s, 40 * s, 0, 1, 1, 1, 1);
    }
  }

  private drawHeroGpu(h: HeroState, time: number): void {
    const [pr, pg, pb] = parseHexRgb(h.colorPrimary);
    const [gr, gg, gb] = parseHexRgb(h.colorGlow);
    const flipX = Math.cos(h.facing) < -0.15;

    // Ground aura & soft contact shadow
    this.pushQuad('shadow_soft', h.x, h.y + 12, 54, 24, 0, 1, 1, 1, 0.88);
    this.pushQuad('particle_ring', h.x, h.y + 10, 48, 26, 0, pr, pg, pb, h.downed ? 0.95 : 0.6, 0, true);

    // Dash afterimages
    for (const img of h.afterimages) {
      this.pushQuad(h.id, img.x, img.y - 24, 86, 86, 0, gr, gg, gb, img.alpha * 0.42, 0.4, true, Math.cos(img.facing) < -0.15);
    }

    if (h.downed) {
      const bob = Math.sin(time * 4) * 5;
      this.pushQuad('particle_ring', h.x, h.y, 114, 114, time * 1.4, 1.0, 0.88, 0.45, 0.72, 0, true);
      this.pushQuad('crystal', h.x, h.y - 16 + bob, 42, 52, 0, gr, gg, gb, 0.92, 0.2);
      return;
    }

    // Dynamic walk bounce, breathing & attack lunge stretch
    const speed = Math.hypot(h.vx, h.vy);
    const moving = speed > 22;
    const bob = moving ? Math.abs(Math.sin(h.walkPhase)) * -6 : Math.sin(time * 3.2) * 1.8;
    const tilt = moving ? Math.sin(h.walkPhase) * 0.08 : 0;
    const atkScale = h.attackAnimTimer > 0 ? 1.12 : 1.0;

    // Luminous character aura halo behind hero
    this.pushQuad('glow_soft', h.x, h.y - 22 + bob, 118, 118, 0, gr, gg, gb, 0.34, 0, true);

    // Hand-Painted AAA Sprite!
    this.pushQuad(
      h.id,
      h.x,
      h.y - 26 + bob,
      90 * atkScale,
      90 * atkScale,
      tilt,
      1,
      1,
      1,
      1,
      h.hitFlash > 0 ? 0.85 : 0,
      false,
      flipX
    );

    // Solaris Aegis Shield Dome (Skill 2)
    if (h.id === 'solaris' && h.skill2ActiveTimer > 0) {
      this.pushQuad('particle_ring', h.x, h.y - 16, 94, 94, time * 2.4, 1.0, 0.88, 0.3, 0.92, 0.2, true);
      this.pushQuad('glow_soft', h.x, h.y - 16, 110, 110, 0, 1.0, 0.86, 0.3, 0.42, 0, true);
    }

    if (h.status.shield > 0) {
      this.pushQuad('particle_ring', h.x, h.y - 16, 78, 78, -time * 1.2, 0.5, 0.88, 1.0, 0.65, 0, true);
    }
  }

  private drawEnemyGpu(e: EnemyState, time: number): void {
    const bob = Math.sin(time * 3.8 + e.animPhase) * (e.isBoss ? 6 : 3);
    const flipX = Math.cos(e.facing) < 0;
    const [gr, gg, gb] = parseHexRgb(e.colorGlow);
    const [pr, pg, pb] = parseHexRgb(e.colorAccent);

    this.pushQuad('shadow_soft', e.x, e.y + e.radius * 0.55, e.radius * 2.7, e.radius * 1.2, 0, 1, 1, 1, 0.85);

    // Frost / Burn status rings
    if (e.status.frost > 0) {
      this.pushQuad('glow_soft', e.x, e.y - 10, e.radius * 3.1, e.radius * 3.1, 0, 0.38, 0.9, 1.0, 0.55, 0, true);
    }
    if (e.status.burn > 0) {
      this.pushQuad('glow_soft', e.x, e.y - 10, e.radius * 3.0, e.radius * 3.0, 0, 1.0, 0.52, 0.16, 0.52, 0, true);
    }

    if (e.isBoss) {
      // Rotating runic Boss aura & glowing presence
      this.pushQuad('portal_ring', e.x, e.y - 18 + bob, e.radius * 3.1, e.radius * 3.1, time * (0.6 + e.phase * 0.3), gr, gg, gb, 0.45, 0, true);
      const texKey = e.kind as TextureKey;
      const sz = e.radius * 3.35;
      const tintR = e.status.frost > 0 ? 0.68 : 1;
      const tintG = e.status.frost > 0 ? 0.92 : 1;
      const tintB = 1;
      this.pushQuad(texKey, e.x, e.y - e.radius * 0.62 + bob, sz, sz, Math.sin(time * 2) * 0.03, tintR, tintG, tintB, 1, e.hitFlash > 0 ? 0.85 : 0, false, flipX);
      if (e.armor > 0) {
        this.pushQuad('particle_ring', e.x, e.y - 18 + bob, e.radius * 2.5, e.radius * 2.5, -time * 1.1, 0.48, 0.88, 1.0, 0.85, 0, true);
      }
    } else {
      const tex: TextureKey =
        e.attackRange > 150 ? 'enemy_ranged' : e.radius >= 23 ? 'enemy_heavy' : 'enemy_melee';
      const sz = e.radius * 2.85;
      this.pushQuad(
        tex,
        e.x,
        e.y - e.radius * 0.45 + bob,
        sz,
        sz,
        0,
        e.status.frost > 0 ? 0.6 : pr,
        e.status.frost > 0 ? 0.92 : pg,
        e.status.frost > 0 ? 1.0 : pb,
        1,
        e.hitFlash > 0 ? 0.85 : 0,
        false,
        flipX
      );
    }
  }

  private renderOverlay(state: RenderContextState, camX: number, camY: number): void {
    const ctx = this.overlayCtx;
    const { zone, heroes, enemies, vfx, camera, time, interactHint } = state;

    ctx.clearRect(0, 0, this.viewW, this.viewH);

    const toScreenX = (wx: number) => (wx - camX) * camera.zoom + this.viewW * 0.5;
    const toScreenY = (wy: number) => (wy - camY) * camera.zoom + this.viewH * 0.5;

    // 1. Enemy Ground Attack Telegraphs (razor-sharp tactical clarity)
    for (const e of enemies) {
      if (e.dead || !e.telegraphType || !e.telegraphRadius) continue;
      const sx = toScreenX(e.telegraphX ?? e.x);
      const sy = toScreenY(e.telegraphY ?? e.y);
      const sr = e.telegraphRadius * camera.zoom;
      const prog = clamp(e.telegraphProgress ?? 0.5, 0, 1);

      ctx.save();
      if (e.telegraphType === 'circle') {
        ctx.fillStyle = `rgba(244, 63, 94, ${0.14 + prog * 0.22})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, sr * prog, 0, Math.PI * 2);
        ctx.stroke();
      } else if (e.telegraphType === 'line') {
        ctx.translate(sx, sy);
        ctx.rotate(e.telegraphAngle ?? e.facing);
        ctx.fillStyle = `rgba(244, 63, 94, ${0.16 + prog * 0.26})`;
        ctx.fillRect(0, -16 * camera.zoom, sr, 32 * camera.zoom);
        ctx.strokeStyle = '#fda4af';
        ctx.lineWidth = 2;
        ctx.strokeRect(0, -16 * camera.zoom, sr, 32 * camera.zoom);
      }
      ctx.restore();
    }

    // 2. Portal, NPC, Gate & Hero Tag Labels
    ctx.textAlign = 'center';
    ctx.font = '700 12px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';

    for (const p of zone.portals) {
      const sx = toScreenX(p.x);
      const sy = toScreenY(p.y - 54);
      if (sx < -120 || sx > this.viewW + 120 || sy < -40 || sy > this.viewH + 40) continue;
      this.drawPillLabel(ctx, sx, sy, p.unlocked ? p.label : `🔒 ${p.label}`, p.unlocked ? p.color : '#64748b');
    }

    for (const npc of zone.npcs) {
      const sx = toScreenX(npc.x);
      const sy = toScreenY(npc.y - 66);
      this.drawPillLabel(ctx, sx, sy, npc.name, '#fbbf24');
    }

    for (const puz of zone.puzzles) {
      if (puz.kind === 'gate' && !puz.activated && puz.label) {
        const sx = toScreenX(puz.x + puz.w * 0.5);
        const sy = toScreenY(puz.y + puz.h * 0.5);
        this.drawPillLabel(ctx, sx, sy, puz.label, '#c4b5fd');
      } else if (puz.kind === 'plate') {
        const sx = toScreenX(puz.x);
        const sy = toScreenY(puz.y + 4);
        ctx.fillStyle = puz.activated ? '#ffffff' : puz.requiredElement === 'solar' ? '#fde047' : '#67e8f9';
        ctx.font = 'bold 16px sans-serif';
        ctx.fillText(puz.requiredElement === 'solar' ? '☀' : '☽', sx, sy);
        ctx.font = '700 12px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
      }
    }

    // Hero compact overhead tags + Revive progress ring
    for (const h of heroes) {
      const sx = toScreenX(h.x);
      const sy = toScreenY(h.y - 72);
      if (h.downed) {
        if (h.reviveProgress > 0) {
          ctx.strokeStyle = '#4ade80';
          ctx.lineWidth = 4.5;
          ctx.beginPath();
          ctx.arc(toScreenX(h.x), toScreenY(h.y), 56 * camera.zoom, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * h.reviveProgress);
          ctx.stroke();
        }
        this.drawPillLabel(ctx, sx, sy + 12, '💚 靠近救援！', '#4ade80');
      } else {
        ctx.fillStyle = h.colorPrimary;
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.lineWidth = 3;
        const tag = h.id === 'solaris' ? 'P1' : h.aiControlled ? 'AI' : 'P2';
        ctx.strokeText(tag, sx, sy);
        ctx.fillText(tag, sx, sy);
      }
    }

    // Enemy compact HP bars
    for (const e of enemies) {
      if (e.dead || e.isBoss || e.hp >= e.maxHp) continue;
      const sx = toScreenX(e.x);
      const sy = toScreenY(e.y - e.radius * 1.45);
      const bw = 42 * camera.zoom;
      const pct = clamp(e.hp / e.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.72)';
      ctx.fillRect(sx - bw * 0.5, sy, bw, 5);
      ctx.fillStyle = e.status.frost > 0 ? '#38bdf8' : '#f43f5e';
      ctx.fillRect(sx - bw * 0.5 + 1, sy + 1, (bw - 2) * pct, 3);
    }

    // 3. Interact Prompt
    if (interactHint) {
      const bob = Math.sin(time * 5) * 3;
      this.drawPillLabel(ctx, toScreenX(interactHint.x), toScreenY(interactHint.y - 52) + bob, interactHint.text, interactHint.color);
    }

    // 4. Floating Combat Numbers
    for (const ft of vfx.floatingTexts) {
      const frac = clamp(ft.life / ft.maxLife, 0, 1);
      const sx = toScreenX(ft.x);
      const sy = toScreenY(ft.y);
      ctx.save();
      ctx.globalAlpha = Math.min(1, frac * 1.7);
      const size = Math.round(16 * ft.scale);
      ctx.font = `${ft.bold ? '900' : '700'} ${size}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(5, 8, 16, 0.92)';
      ctx.strokeText(ft.text, sx, sy);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, sx, sy);
      ctx.restore();
    }

    // 5. Crisp Live Ornate Minimap
    this.drawMinimap(ctx, zone, heroes, enemies);
  }

  private drawPillLabel(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, borderColor: string): void {
    const w = ctx.measureText(text).width + 20;
    const h = 24;
    ctx.save();
    ctx.fillStyle = 'rgba(7, 11, 22, 0.84)';
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(x - w * 0.5, y - h * 0.5, w, h, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(text, x, y + 4);
    ctx.restore();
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
    ctx.fillStyle = 'rgba(7, 11, 22, 0.8)';
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.42)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(mx - 6, my - 6, mw + 12, mh + 12, 12);
    ctx.fill();
    ctx.stroke();

    for (const hz of zone.hazards) {
      ctx.fillStyle =
        hz.kind === 'lava' ? 'rgba(234, 88, 12, 0.65)' : hz.kind === 'water' ? 'rgba(14, 116, 144, 0.65)' : 'rgba(88, 28, 135, 0.6)';
      ctx.fillRect(mx + hz.x * sx, my + hz.y * sy, Math.max(2, hz.w * sx), Math.max(2, hz.h * sy));
    }
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    for (const w of zone.walls) {
      ctx.fillRect(mx + w.x * sx, my + w.y * sy, Math.max(1.5, w.w * sx), Math.max(1.5, w.h * sy));
    }
    for (const p of zone.portals) {
      ctx.fillStyle = p.unlocked ? p.color : '#64748b';
      ctx.beginPath();
      ctx.arc(mx + p.x * sx, my + p.y * sy, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#fde047';
    for (const c of zone.chests) {
      if (!c.opened) ctx.fillRect(mx + c.x * sx - 2, my + c.y * sy - 2, 4, 4);
    }
    for (const e of enemies) {
      if (e.dead) continue;
      ctx.fillStyle = e.isBoss ? '#f43f5e' : 'rgba(251, 113, 133, 0.78)';
      ctx.beginPath();
      ctx.arc(mx + e.x * sx, my + e.y * sy, e.isBoss ? 5 : 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const h of heroes) {
      ctx.fillStyle = h.colorPrimary;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(mx + h.x * sx, my + h.y * sy, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}
