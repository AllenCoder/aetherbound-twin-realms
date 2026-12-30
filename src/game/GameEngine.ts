import { AudioEngine } from '../engine/audio';
import { CoopCamera } from '../engine/camera';
import { InputManager } from '../engine/input';
import {
  angleBetween,
  angleDiff,
  clamp,
  dist,
  lerp,
  normalize,
  pointInRect,
  resolveCircleRect,
  segmentCircleHit,
} from '../engine/math';
import { GameRenderer } from '../engine/renderer';
import { QualityPreset, WebGLGameRenderer } from '../engine/WebGLRenderer';
import {
  BiomeId,
  BiomeZone,
  ControlScheme,
  DialogueLine,
  EnemyState,
  HeroId,
  HeroState,
  PlayerInput,
  Projectile,
  QuestDef,
  SaveData,
  UpgradeLevels,
} from '../engine/types';
import { VFXManager } from '../engine/vfx';
import { createBiomeZone } from '../world/biomes';
import {
  createFreshSave,
  getRelicById,
  getUpgradeCost,
  loadSaveData,
  UPGRADE_TRACKS,
  writeSaveData,
} from '../world/relics';
import { BOSS_REWARD_RELIC, createEnemy } from './enemies';

export type GameScreenState = 'title' | 'playing' | 'paused' | 'dialogue' | 'forge' | 'map' | 'victory' | 'gameover';

export interface HudSnapshot {
  screen: GameScreenState;
  biomeId: BiomeId;
  biomeName: string;
  biomeSubtitle: string;
  heroes: HeroState[];
  activeBoss: EnemyState | null;
  resonance: number;
  shards: number;
  relicIds: string[];
  upgrades: UpgradeLevels;
  defeatedBosses: BiomeId[];
  controlScheme: ControlScheme;
  p1ActiveHero: HeroId;
  fps: number;
  renderMs: number;
  backendName: string;
  quality: QualityPreset;
  dialogue: DialogueLine[];
  dialogueIndex: number;
  banner: { title: string; subtitle: string; color: string; alpha: number } | null;
  toasts: Array<{ id: number; text: string; color: string }>;
  quests: QuestDef[];
  playTimeSeconds: number;
  totalKills: number;
  synergyCombos: number;
  hasSave: boolean;
  muted: boolean;
  connectedPads: number;
  p1Brand: PlayerInput['brand'];
  p2Brand: PlayerInput['brand'];
}

let nextProjectileId = 1;
let nextToastId = 1;

export class GameEngine {
  public renderer: WebGLGameRenderer | GameRenderer;
  public input: InputManager;
  public audio: AudioEngine;
  public camera: CoopCamera;
  public vfx: VFXManager;

  public screen: GameScreenState = 'title';
  public save: SaveData;
  public zone: BiomeZone;
  public heroes: HeroState[] = [];
  public enemies: EnemyState[] = [];
  public projectiles: Projectile[] = [];

  public resonance = 35; // 0..100 shared twin eclipse gauge
  public ultimateFlash = 0;
  public hitStopTimer = 0;
  public time = 0;
  public p1ActiveHero: HeroId = 'solaris';
  public quality: QualityPreset = 'balanced';

  private rafId: number | null = null;
  private lastTs = 0;
  private fpsSamples: number[] = [];
  private currentFps = 60;
  private uiNotifyTimer = 0;

  private activeDialogue: DialogueLine[] = [];
  private dialogueIndex = 0;
  private banner: { title: string; subtitle: string; color: string; timer: number; maxTimer: number } | null = null;
  private toasts: Array<{ id: number; text: string; color: string; timer: number }> = [];
  private interactHint: { x: number; y: number; text: string; color: string } | null = null;
  private p2ManualTimer = 0; // tracks recent manual input on P2 for seamless drop-in co-op
  private saveDebounce = 0;

  public onHudUpdate: ((snap: HudSnapshot) => void) | null = null;

  constructor(private canvas: HTMLCanvasElement, overlayCanvas: HTMLCanvasElement) {
    try {
      this.renderer = new WebGLGameRenderer(canvas, overlayCanvas);
    } catch {
      this.renderer = new GameRenderer(canvas);
    }
    this.input = new InputManager(canvas);
    this.audio = new AudioEngine();
    this.camera = new CoopCamera();
    this.vfx = new VFXManager();

    this.save = loadSaveData() || createFreshSave();
    this.zone = createBiomeZone('sanctum', this.save);
    this.initHeroes();
    this.loadBiome('sanctum', false, undefined, undefined, false);

    window.addEventListener('resize', () => this.renderer.resize());
    this.input.onPadChange = (pads) => {
      if (pads.length >= 2) {
        this.input.controlScheme = 'coop_auto';
        this.heroes[1].aiControlled = false;
        this.addToast('🎮 检测到双游戏手柄！已自动切换双人协作模式', '#4ade80');
      } else if (pads.length === 1) {
        this.addToast(`🎮 已连接手柄 (${pads[0].brand.toUpperCase()})`, '#38bdf8');
      }
      this.emitHud();
    };
  }

  public startLoop(): void {
    if (this.rafId !== null) return;
    this.lastTs = performance.now();
    const tick = (ts: number) => {
      const rawDt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
      this.lastTs = ts;

      this.fpsSamples.push(1 / rawDt);
      if (this.fpsSamples.length > 30) this.fpsSamples.shift();
      this.currentFps = Math.round(
        this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length
      );

      this.update(rawDt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public startNewGame(mode: ControlScheme): void {
    this.audio.unlock();
    this.audio.playUiClick(true);
    this.save = createFreshSave();
    writeSaveData(this.save);
    this.input.controlScheme = mode;
    this.p1ActiveHero = 'solaris';
    this.initHeroes();
    this.heroes[1].aiControlled = mode === 'solo_ai';
    this.resonance = 40;
    this.loadBiome('sanctum', true);
    this.screen = 'playing';
    this.showBanner('星辉圣殿 · 双界枢纽', '与长老莱拉对话，或踏入秘境传送门开启双人冒险', '#fde047');
    this.emitHud();
  }

  public continueGame(mode?: ControlScheme): void {
    this.audio.unlock();
    this.audio.playUiClick(true);
    const loaded = loadSaveData();
    if (loaded) this.save = loaded;
    if (mode) this.input.controlScheme = mode;
    this.initHeroes();
    this.heroes[1].aiControlled = this.input.controlScheme === 'solo_ai';
    this.loadBiome(this.save.currentBiome || 'sanctum', true);
    this.screen = 'playing';
    this.emitHud();
  }

  public setControlScheme(mode: ControlScheme): void {
    this.input.controlScheme = mode;
    this.heroes[0].aiControlled = mode === 'solo_ai' && this.p1ActiveHero !== 'solaris';
    this.heroes[1].aiControlled = mode === 'solo_ai' && this.p1ActiveHero !== 'lunara';
    this.addToast(
      mode === 'solo_ai' ? '🤖 已切换：单人 + 智能 AI 伙伴模式（按 C 可随时切换主控）' : '👥 已切换：双人本地协作模式（支持双手柄或双键盘）',
      '#67e8f9'
    );
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.muted);
    this.emitHud();
  }

  public setScreen(screen: GameScreenState): void {
    this.audio.unlock();
    this.audio.playUiClick(true);
    this.screen = screen;
    if (screen === 'title') {
      this.audio.setTheme('title');
    } else if (screen === 'playing') {
      const boss = this.enemies.find((e) => !e.dead && e.isBoss);
      this.audio.setTheme(boss ? 'boss' : this.zone.id);
    }
    this.emitHud();
  }

  public advanceDialogue(): void {
    this.audio.playUiClick(true);
    this.dialogueIndex++;
    if (this.dialogueIndex >= this.activeDialogue.length) {
      this.activeDialogue = [];
      this.dialogueIndex = 0;
      this.screen = 'playing';
    }
    this.emitHud();
  }

  public buyUpgrade(key: keyof UpgradeLevels): void {
    const track = UPGRADE_TRACKS.find((t) => t.key === key);
    if (!track) return;
    const lvl = this.save.upgrades[key];
    if (lvl >= track.maxLevel) return;
    const cost = getUpgradeCost(track, lvl);
    if (this.save.shards < cost) {
      this.audio.playUiClick(false);
      this.addToast('星辉碎片不足！击败怪物或开启秘境宝箱获取更多碎片', '#fb7185');
      this.emitHud();
      return;
    }
    this.save.shards -= cost;
    this.save.upgrades[key] = lvl + 1;
    this.applyProgressionStats(true);
    this.audio.playChestOpen();
    this.addToast(`✨ ${track.name} 升至 Lv.${lvl + 1}！双主角战力提升`, '#fde047');
    writeSaveData(this.save);
    this.emitHud();
  }

  public fastTravel(biome: BiomeId): void {
    const defeated = new Set(this.save.defeatedBosses);
    if (biome === 'astral' && !(defeated.has('glade') && defeated.has('sunken') && defeated.has('ember'))) {
      this.audio.playUiClick(false);
      this.addToast('🔒 需先击败精灵秘林、沉没星渊与炽焰熔炉三大守护者！', '#f43f5e');
      this.emitHud();
      return;
    }
    this.audio.playPuzzleSolved();
    this.loadBiome(biome, true);
    this.screen = 'playing';
    this.emitHud();
  }

  public reviveAtSanctum(): void {
    this.audio.playPuzzleSolved();
    for (const h of this.heroes) {
      h.downed = false;
      h.hp = h.maxHp;
      h.reviveProgress = 0;
      h.status.invuln = 2;
    }
    this.loadBiome('sanctum', true);
    this.screen = 'playing';
    this.showBanner('星辉圣殿 · 重生', '双主角已恢复全部生命值，整装再战！', '#4ade80');
    this.emitHud();
  }

  private getAggregatedBonuses() {
    let maxHpBonus = this.save.upgrades.vitality * 30;
    let attackPct = 0;
    let solarAtkBonus = this.save.upgrades.sunblade * 0.18;
    let lunarAtkBonus = this.save.upgrades.starweave * 0.18;
    let speedPct = 0;
    let critBonus = this.save.upgrades.aegis * 0.05;
    let skillHastePct = this.save.upgrades.starweave * 0.06;
    let lifestealPct = 0;
    let resonanceRatePct = this.save.upgrades.harmony * 0.15;
    let comboDamagePct = this.save.upgrades.harmony * 0.2;
    let shieldBonus = this.save.upgrades.aegis * 20;
    let dashCooldownPct = 0;

    for (const id of this.save.relicIds) {
      const r = getRelicById(id);
      if (!r) continue;
      maxHpBonus += r.effect.maxHpBonus || 0;
      attackPct += r.effect.attackPct || 0;
      speedPct += r.effect.speedPct || 0;
      critBonus += r.effect.critBonus || 0;
      skillHastePct += r.effect.skillHastePct || 0;
      lifestealPct += r.effect.lifestealPct || 0;
      resonanceRatePct += r.effect.resonanceRatePct || 0;
      comboDamagePct += r.effect.comboDamagePct || 0;
      shieldBonus += r.effect.shieldBonus || 0;
      dashCooldownPct += r.effect.dashCooldownPct || 0;
    }
    return {
      maxHpBonus,
      attackPct,
      solarAtkBonus,
      lunarAtkBonus,
      speedPct,
      critBonus,
      skillHastePct: Math.min(0.6, skillHastePct),
      lifestealPct,
      resonanceRatePct,
      comboDamagePct,
      shieldBonus,
      dashCooldownPct: Math.min(0.5, dashCooldownPct),
    };
  }

  private initHeroes(): void {
    const mkHero = (id: HeroId): HeroState => {
      const isSol = id === 'solaris';
      const nodes = Array.from({ length: 5 }, () => ({ x: 800, y: 600 }));
      return {
        id,
        name: isSol ? '索拉里斯' : '露娜拉',
        title: isSol ? '烈阳剑圣' : '星辉织法者',
        x: isSol ? 760 : 880,
        y: 630,
        vx: 0,
        vy: 0,
        radius: 17,
        facing: 0,
        hp: isSol ? 210 : 175,
        maxHp: isSol ? 210 : 175,
        energy: 100,
        maxEnergy: 100,
        comboStep: 0,
        comboResetTimer: 0,
        attackCooldown: 0,
        attackAnimTimer: 0,
        attackAnimDuration: 0.22,
        dashCooldown: 0,
        dashTimer: 0,
        dashDirX: 1,
        dashDirY: 0,
        skill1Cooldown: 0,
        skill1MaxCooldown: isSol ? 5.2 : 5.5,
        skill2Cooldown: 0,
        skill2MaxCooldown: isSol ? 6.0 : 5.8,
        skill2ActiveTimer: 0,
        hitFlash: 0,
        walkPhase: 0,
        downed: false,
        reviveProgress: 0,
        aiControlled: !isSol && this.input.controlScheme === 'solo_ai',
        aiPingTarget: null,
        aiPingTimer: 0,
        capeNodes: nodes,
        afterimages: [],
        status: { burn: 0, frost: 0, stun: 0, shield: 0, haste: 0, invuln: 0 },
        colorPrimary: isSol ? '#fbbf24' : '#38bdf8',
        colorAccent: isSol ? '#fef08a' : '#c4b5fd',
        colorGlow: isSol ? '#f59e0b' : '#67e8f9',
      };
    };
    this.heroes = [mkHero('solaris'), mkHero('lunara')];
    this.applyProgressionStats(true);
  }

  private applyProgressionStats(healFull = false): void {
    const b = this.getAggregatedBonuses();
    for (const h of this.heroes) {
      const baseHp = h.id === 'solaris' ? 210 : 175;
      const prevMax = h.maxHp;
      h.maxHp = Math.round(baseHp + b.maxHpBonus);
      if (healFull) {
        h.hp = h.maxHp;
      } else {
        h.hp = Math.min(h.maxHp, h.hp + Math.max(0, h.maxHp - prevMax));
      }
      if (b.shieldBonus > 0 && healFull) {
        h.status.shield = Math.max(h.status.shield, b.shieldBonus);
      }
    }
  }

  public loadBiome(id: BiomeId, showTitleBanner = true, customX?: number, customY?: number, persistSave = true): void {
    this.zone = createBiomeZone(id, this.save);
    this.save.currentBiome = id;
    this.renderer.invalidateBiomeCache();
    this.projectiles = [];
    this.vfx.clear();

    const p1x = customX ?? this.zone.spawnP1.x;
    const p1y = customY ?? this.zone.spawnP1.y;
    const p2x = customX ? customX + 52 : this.zone.spawnP2.x;
    const p2y = customY ? customY + 18 : this.zone.spawnP2.y;

    const b = this.getAggregatedBonuses();
    this.heroes[0].x = p1x;
    this.heroes[0].y = p1y;
    this.heroes[1].x = p2x;
    this.heroes[1].y = p2y;
    for (const h of this.heroes) {
      h.vx = 0;
      h.vy = 0;
      h.downed = false;
      h.reviveProgress = 0;
      h.hp = Math.max(h.hp, Math.round(h.maxHp * 0.65));
      h.status.shield = Math.max(h.status.shield, b.shieldBonus);
      h.capeNodes.forEach((n) => {
        n.x = h.x;
        n.y = h.y;
      });
    }

    this.enemies = this.zone.enemySpawns.map((s) => createEnemy(s.kind, id, s.x, s.y));
    if (this.zone.bossSpawn) {
      this.enemies.push(createEnemy(this.zone.bossSpawn.kind, id, this.zone.bossSpawn.x, this.zone.bossSpawn.y));
    }

    this.camera.snapTo((p1x + p2x) * 0.5, (p1y + p2y) * 0.5, 1.0);
    if (this.screen === 'playing') {
      this.audio.setTheme(id);
    }
    if (showTitleBanner) {
      const colorMap: Record<BiomeId, string> = {
        sanctum: '#fde047',
        glade: '#34d399',
        sunken: '#38bdf8',
        ember: '#fb923c',
        astral: '#c084fc',
      };
      this.showBanner(this.zone.name, this.zone.subtitle, colorMap[id]);
    }
    if (persistSave) {
      writeSaveData(this.save);
    }
  }

  private showBanner(title: string, subtitle: string, color: string): void {
    this.banner = { title, subtitle, color, timer: 3.2, maxTimer: 3.2 };
  }

  private addToast(text: string, color = '#fde047'): void {
    this.toasts.push({ id: nextToastId++, text, color, timer: 4.0 });
    if (this.toasts.length > 4) this.toasts.shift();
  }

  private update(dt: number): void {
    this.time += dt;
    const [p1In, p2In] = this.input.poll();

    // Update banner & toasts even in overlays
    if (this.banner) {
      this.banner.timer -= dt;
      if (this.banner.timer <= 0) this.banner = null;
    }
    for (let i = this.toasts.length - 1; i >= 0; i--) {
      this.toasts[i].timer -= dt;
      if (this.toasts[i].timer <= 0) this.toasts.splice(i, 1);
    }
    this.ultimateFlash = Math.max(0, this.ultimateFlash - dt * 1.6);

    // Handle UI navigation shortcuts via Gamepad or Keyboard
    if (this.screen === 'dialogue') {
      if (p1In.interactPressed || p1In.attackPressed || p1In.dashPressed || p2In.interactPressed) {
        this.advanceDialogue();
      }
      this.tickUiNotify(dt, p1In, p2In);
      return;
    }
    if (this.screen === 'paused' || this.screen === 'forge' || this.screen === 'map') {
      if (p1In.pausePressed || p2In.pausePressed || (this.screen === 'map' && p1In.mapPressed)) {
        this.setScreen('playing');
      }
      this.tickUiNotify(dt, p1In, p2In);
      return;
    }
    if (this.screen === 'title' || this.screen === 'victory' || this.screen === 'gameover') {
      // Gentle living background camera pan on title screen
      this.vfx.spawnBiomeAmbience(dt, this.zone.id, this.camera.x, this.camera.y, this.renderer.viewW, this.renderer.viewH);
      this.vfx.update(dt);
      this.camera.update(dt, this.heroes, this.renderer.viewW, this.renderer.viewH, this.zone.width, this.zone.height);
      this.tickUiNotify(dt, p1In, p2In);
      return;
    }

    // Playing state
    if (p1In.pausePressed || p2In.pausePressed) {
      this.setScreen('paused');
      return;
    }
    if (p1In.mapPressed) {
      this.setScreen('map');
      return;
    }

    this.save.playTimeSeconds += dt;
    this.saveDebounce += dt;
    if (this.saveDebounce > 15) {
      this.saveDebounce = 0;
      writeSaveData(this.save);
    }

    // HitStop freeze-frame for crisp impact feel
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= dt;
      this.camera.update(dt * 0.25, this.heroes, this.renderer.viewW, this.renderer.viewH, this.zone.width, this.zone.height);
      this.tickUiNotify(dt, p1In, p2In);
      return;
    }

    // Drop-in P2 detection: if P2 touches any movement/attack button, seamlessly give P2 manual control
    const p2ActiveNow =
      Math.hypot(p2In.moveX, p2In.moveY) > 0.15 ||
      p2In.attack ||
      p2In.dash ||
      p2In.skill1 ||
      p2In.skill2 ||
      p2In.interact;
    if (p2ActiveNow) {
      this.p2ManualTimer = 18;
      if (this.heroes[1].aiControlled && this.input.controlScheme === 'coop_auto') {
        this.heroes[1].aiControlled = false;
        this.addToast('👥 P2 已无缝接管星辉织法者 · 露娜拉！', '#38bdf8');
      }
    } else if (this.p2ManualTimer > 0) {
      this.p2ManualTimer -= dt;
    }

    // In coop_auto without a second player touching controls yet, keep gentle smart helper AI if no 2nd pad
    if (this.input.controlScheme === 'coop_auto') {
      const hasSecondPad = this.input.connectedPads.length >= 2;
      this.heroes[0].aiControlled = false;
      this.heroes[1].aiControlled = !hasSecondPad && this.p2ManualTimer <= 0;
    } else {
      // Solo + Smart AI: P1 can swap between Solaris & Lunara anytime with C
      if (this.input.p1SwapHeroPressed) {
        this.p1ActiveHero = this.p1ActiveHero === 'solaris' ? 'lunara' : 'solaris';
        this.audio.playUiClick(true);
        this.addToast(`🔄 切换主控角色：${this.p1ActiveHero === 'solaris' ? '烈阳剑圣 · 索拉里斯' : '星辉织法者 · 露娜拉'}`, '#fde047');
      }
      this.heroes[0].aiControlled = this.p1ActiveHero !== 'solaris';
      this.heroes[1].aiControlled = this.p1ActiveHero !== 'lunara';
    }

    // Assign inputs to Solaris & Lunara
    const solarisIn = this.heroes[0].aiControlled
      ? this.computeAiInput(this.heroes[0], this.heroes[1])
      : this.p1ActiveHero === 'solaris' || this.input.controlScheme === 'coop_auto'
      ? p1In
      : p2In;
    const lunaraIn = this.heroes[1].aiControlled
      ? this.computeAiInput(this.heroes[1], this.heroes[0])
      : this.input.controlScheme === 'solo_ai' && this.p1ActiveHero === 'lunara'
      ? p1In
      : p2In;

    // Ping partner command (G / D-pad Up)
    if (p1In.pingPressed) {
      const partner = this.heroes[0].aiControlled ? this.heroes[0] : this.heroes[1];
      const caller = partner === this.heroes[0] ? this.heroes[1] : this.heroes[0];
      const nearestPuzzle = this.findNearestPartnerPuzzle(partner, caller);
      if (nearestPuzzle) {
        partner.aiPingTarget = { x: nearestPuzzle.x, y: nearestPuzzle.y };
        partner.aiPingTimer = 7;
        this.vfx.addRing(nearestPuzzle.x, nearestPuzzle.y, 48, '#fde047', 0.5, 3);
        this.addToast('✦ 伙伴正在前往协助激活协作机关！', '#fde047');
      } else {
        partner.aiPingTarget = { x: caller.x, y: caller.y };
        partner.aiPingTimer = 4;
        this.vfx.addRing(caller.x, caller.y, 44, '#67e8f9', 0.45, 3);
      }
    }

    this.updateHero(this.heroes[0], solarisIn, dt, 0);
    this.updateHero(this.heroes[1], lunaraIn, dt, 1);

    // Co-op Revive Circle check
    this.updateReviveLogic(dt);

    // Elastic leash so neither hero drifts infinitely far off camera
    const dHeroes = dist(this.heroes[0].x, this.heroes[0].y, this.heroes[1].x, this.heroes[1].y);
    if (dHeroes > 840) {
      const midX = (this.heroes[0].x + this.heroes[1].x) * 0.5;
      const midY = (this.heroes[0].y + this.heroes[1].y) * 0.5;
      for (const h of this.heroes) {
        const dir = normalize(midX - h.x, midY - h.y);
        h.x += dir.x * (dHeroes - 840) * 0.08;
        h.y += dir.y * (dHeroes - 840) * 0.08;
      }
    }

    // Both downed -> Game Over overlay
    if (this.heroes[0].downed && this.heroes[1].downed) {
      this.screen = 'gameover';
      this.emitHud();
      return;
    }

    // Update Hazards, Puzzles, Shrines, Chests, Portals, NPCs
    this.updateWorldInteractions(dt, p1In, p2In);

    // Update Enemies & Bosses
    this.updateEnemies(dt);

    // Update Projectiles & Synergy Reflections
    this.updateProjectiles(dt);

    // Update VFX & Ambient Particles
    this.vfx.spawnBiomeAmbience(dt, this.zone.id, this.camera.x, this.camera.y, this.renderer.viewW, this.renderer.viewH);
    this.vfx.update(dt);

    // Camera follow
    this.camera.update(dt, this.heroes, this.renderer.viewW, this.renderer.viewH, this.zone.width, this.zone.height);

    // Dynamic Boss Music Switch
    const boss = this.enemies.find((e) => !e.dead && e.isBoss);
    if (boss && this.heroes.some((h) => dist(h.x, h.y, boss.x, boss.y) < boss.aggroRange)) {
      this.audio.setTheme('boss');
    } else {
      this.audio.setTheme(this.zone.id);
    }

    this.tickUiNotify(dt, p1In, p2In);
  }

  private tickUiNotify(dt: number, p1In: PlayerInput, p2In: PlayerInput): void {
    this.uiNotifyTimer += dt;
    if (this.uiNotifyTimer >= 0.08) {
      this.uiNotifyTimer = 0;
      this.emitHud(p1In.brand, p2In.brand);
    }
  }

  private findNearestPartnerPuzzle(partner: HeroState, caller: HeroState) {
    const needElem = partner.id === 'solaris' ? 'solar' : 'lunar';
    let best = null;
    let bestDist = 520;
    for (const p of this.zone.puzzles) {
      if (p.activated || p.kind === 'gate' || p.kind === 'bridge') continue;
      if (p.requiredElement && p.requiredElement !== 'any' && p.requiredElement !== needElem) continue;
      const d = dist(caller.x, caller.y, p.x, p.y);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  private computeAiInput(self: HeroState, partner: HeroState): PlayerInput {
    const out: PlayerInput = {
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      attack: false,
      attackPressed: false,
      dash: false,
      dashPressed: false,
      skill1: false,
      skill1Pressed: false,
      skill2: false,
      skill2Pressed: false,
      interact: false,
      interactPressed: false,
      ultimate: false,
      ultimatePressed: false,
      pingPressed: false,
      pausePressed: false,
      mapPressed: false,
      brand: 'keyboard',
      gamepadIndex: null,
    };
    if (self.downed) return out;

    // 1. Priority: Revive downed partner immediately!
    if (partner.downed) {
      const dir = normalize(partner.x - self.x, partner.y - self.y);
      out.moveX = dir.x;
      out.moveY = dir.y;
      if (dist(self.x, self.y, partner.x, partner.y) > 160 && self.dashCooldown <= 0) {
        out.dashPressed = true;
      }
      return out;
    }

    // 2. Priority: Cooperative Puzzle Helper! If partner is standing on a plate or pinged a puzzle, help!
    const partnerStandingOnPlate = this.zone.puzzles.some(
      (p) => p.kind === 'plate' && dist(partner.x, partner.y, p.x, p.y) < p.radius + 14
    );
    if (partnerStandingOnPlate || self.aiPingTimer > 0) {
      const targetPuz = this.findNearestPartnerPuzzle(self, partner);
      if (targetPuz) {
        const d = dist(self.x, self.y, targetPuz.x, targetPuz.y);
        if (d > 20) {
          const dir = normalize(targetPuz.x - self.x, targetPuz.y - self.y);
          out.moveX = dir.x;
          out.moveY = dir.y;
        }
        if (d < 90 && (targetPuz.kind === 'brazier' || targetPuz.kind === 'prism' || targetPuz.kind === 'crystal_switch')) {
          const dir = normalize(targetPuz.x - self.x, targetPuz.y - self.y);
          out.aimX = dir.x;
          out.aimY = dir.y;
          out.attackPressed = true;
          out.attack = true;
        }
        return out;
      }
    }

    // 3. Priority: Dodge dangerous telegraphs
    for (const e of this.enemies) {
      if (e.dead || !e.telegraphType || !e.telegraphRadius) continue;
      const tx = e.telegraphX ?? e.x;
      const ty = e.telegraphY ?? e.y;
      if (dist(self.x, self.y, tx, ty) < e.telegraphRadius + 24) {
        const away = normalize(self.x - tx, self.y - ty);
        out.moveX = away.x;
        out.moveY = away.y;
        if (self.dashCooldown <= 0) out.dashPressed = true;
        return out;
      }
    }

    // 4. Priority: Combat & Elemental Combo Setup
    let nearest: EnemyState | null = null;
    let nearestD = 430;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = dist(self.x, self.y, e.x, e.y);
      if (d < nearestD) {
        nearestD = d;
        nearest = e;
      }
    }

    if (nearest) {
      const dir = normalize(nearest.x - self.x, nearest.y - self.y);
      out.aimX = dir.x;
      out.aimY = dir.y;
      const preferredDist = self.id === 'solaris' ? 62 : 210;

      if (nearestD > preferredDist + 25) {
        out.moveX = dir.x;
        out.moveY = dir.y;
      } else if (nearestD < preferredDist - 40 && self.id === 'lunara') {
        out.moveX = -dir.x;
        out.moveY = -dir.y;
      } else {
        // Gentle strafe
        const strafe = Math.sin(this.time * 2.1 + (self.id === 'solaris' ? 0 : 2));
        out.moveX = -dir.y * strafe * 0.55;
        out.moveY = dir.x * strafe * 0.55;
      }

      if (nearestD <= (self.id === 'solaris' ? 105 : 360)) {
        out.attack = true;
        out.attackPressed = true;
      }
      if (self.skill1Cooldown <= 0 && nearestD < (self.id === 'solaris' ? 130 : 240)) {
        out.skill1Pressed = true;
      }
      if (self.skill2Cooldown <= 0 && nearestD < (self.id === 'solaris' ? 150 : 300)) {
        out.skill2Pressed = true;
      }
      return out;
    }

    // 5. Follow partner smoothly
    const dp = dist(self.x, self.y, partner.x, partner.y);
    if (dp > 105) {
      const dir = normalize(partner.x - self.x, partner.y - self.y);
      out.moveX = dir.x;
      out.moveY = dir.y;
    }
    return out;
  }

  private updateHero(h: HeroState, input: PlayerInput, dt: number, playerIdx: 0 | 1): void {
    const bonuses = this.getAggregatedBonuses();
    const hasteMult = 1 + bonuses.skillHastePct;

    h.attackCooldown = Math.max(0, h.attackCooldown - dt);
    h.attackAnimTimer = Math.max(0, h.attackAnimTimer - dt);
    h.comboResetTimer = Math.max(0, h.comboResetTimer - dt);
    if (h.comboResetTimer <= 0) h.comboStep = 0;
    h.dashCooldown = Math.max(0, h.dashCooldown - dt * (1 + bonuses.dashCooldownPct));
    h.skill1Cooldown = Math.max(0, h.skill1Cooldown - dt * hasteMult);
    h.skill2Cooldown = Math.max(0, h.skill2Cooldown - dt * hasteMult);
    h.skill2ActiveTimer = Math.max(0, h.skill2ActiveTimer - dt);
    h.hitFlash = Math.max(0, h.hitFlash - dt);
    h.aiPingTimer = Math.max(0, h.aiPingTimer - dt);
    h.status.invuln = Math.max(0, h.status.invuln - dt);
    h.status.haste = Math.max(0, h.status.haste - dt);

    // Update dash afterimages
    for (let i = h.afterimages.length - 1; i >= 0; i--) {
      h.afterimages[i].alpha -= dt * 4.5;
      if (h.afterimages[i].alpha <= 0) h.afterimages.splice(i, 1);
    }

    if (h.downed) return;

    // Facing / Aiming
    if (Math.hypot(input.aimX, input.aimY) > 0.15) {
      h.facing = Math.atan2(input.aimY, input.aimX);
    } else if (Math.hypot(input.moveX, input.moveY) > 0.12) {
      h.facing = Math.atan2(input.moveY, input.moveX);
    }

    // Dash / Phase Blink
    if (input.dashPressed && h.dashCooldown <= 0 && h.dashTimer <= 0) {
      const dir =
        Math.hypot(input.moveX, input.moveY) > 0.1
          ? normalize(input.moveX, input.moveY)
          : { x: Math.cos(h.facing), y: Math.sin(h.facing) };
      h.dashDirX = dir.x;
      h.dashDirY = dir.y;
      h.dashTimer = 0.19;
      h.dashCooldown = 0.85;
      h.status.invuln = Math.max(h.status.invuln, 0.28);
      this.audio.playDash();
      this.vfx.burst(h.x, h.y, 12, h.colorGlow, { speedMin: 40, speedMax: 140, shape: 'diamond' });
      this.input.playHaptic(playerIdx, 0.25, 0.1, 65);
    }

    const baseSpeed = (h.id === 'solaris' ? 255 : 275) * (1 + bonuses.speedPct) * (h.status.haste > 0 ? 1.25 : 1);
    if (h.dashTimer > 0) {
      h.dashTimer -= dt;
      const dashSpeed = h.id === 'solaris' ? 760 : 840;
      h.vx = h.dashDirX * dashSpeed;
      h.vy = h.dashDirY * dashSpeed;
      h.afterimages.push({ x: h.x, y: h.y, facing: h.facing, alpha: 0.9, color: h.colorGlow });
    } else {
      const moveSpeed = h.skill2ActiveTimer > 0 && h.id === 'solaris' ? baseSpeed * 0.68 : baseSpeed;
      h.vx = lerp(h.vx, input.moveX * moveSpeed, 1 - Math.exp(-16 * dt));
      h.vy = lerp(h.vy, input.moveY * moveSpeed, 1 - Math.exp(-16 * dt));
    }

    const prevX = h.x;
    const prevY = h.y;
    h.x += h.vx * dt;
    h.y += h.vy * dt;

    if (Math.hypot(h.vx, h.vy) > 25) {
      h.walkPhase += dt * 13;
    }

    // World collision resolution
    this.resolveActorCollisions(h, prevX, prevY);

    // Update flowing physics cape nodes
    h.capeNodes[0].x = h.x - Math.cos(h.facing) * 8;
    h.capeNodes[0].y = h.y - 6 - Math.sin(h.facing) * 6;
    for (let i = 1; i < h.capeNodes.length; i++) {
      const prev = h.capeNodes[i - 1];
      const cur = h.capeNodes[i];
      const windX = -Math.cos(h.facing) * 5 + Math.sin(this.time * 5 + i) * 1.4;
      const windY = -Math.sin(h.facing) * 5 + 1.8;
      cur.x = lerp(cur.x, prev.x + windX, 1 - Math.exp(-18 * dt));
      cur.y = lerp(cur.y, prev.y + windY, 1 - Math.exp(-18 * dt));
      const d = dist(prev.x, prev.y, cur.x, cur.y);
      if (d > 8) {
        const n = normalize(cur.x - prev.x, cur.y - prev.y);
        cur.x = prev.x + n.x * 8;
        cur.y = prev.y + n.y * 8;
      }
    }

    // Combat Actions
    if (input.attack && h.attackCooldown <= 0) {
      this.performPrimaryAttack(h, playerIdx);
    }
    if (input.skill1Pressed && h.skill1Cooldown <= 0) {
      this.performSkill1(h, playerIdx);
    }
    if (input.skill2Pressed && h.skill2Cooldown <= 0) {
      this.performSkill2(h, playerIdx);
    }
    if (input.ultimatePressed && this.resonance >= 100) {
      this.triggerTwinEclipseUltimate();
    }
  }

  private resolveActorCollisions(actor: { x: number; y: number; radius: number }, prevX: number, prevY: number): void {
    actor.x = clamp(actor.x, 54, this.zone.width - 54);
    actor.y = clamp(actor.y, 54, this.zone.height - 54);

    for (const w of this.zone.walls) {
      const r = resolveCircleRect(actor.x, actor.y, actor.radius, w);
      actor.x = r.x;
      actor.y = r.y;
    }

    for (const puz of this.zone.puzzles) {
      if (puz.kind === 'gate' && !puz.activated) {
        const r = resolveCircleRect(actor.x, actor.y, actor.radius, { x: puz.x, y: puz.y, w: puz.w, h: puz.h });
        actor.x = r.x;
        actor.y = r.y;
      }
    }

    for (const prop of this.zone.props) {
      if (!prop.solid || prop.destroyed) continue;
      const d = dist(actor.x, actor.y, prop.x, prop.y);
      const minD = actor.radius + prop.radius;
      if (d < minD && d > 0.001) {
        const push = minD - d;
        actor.x += ((actor.x - prop.x) / d) * push;
        actor.y += ((actor.y - prop.y) / d) * push;
      }
    }

    // Hazards (Water / Lava / Void) block walking unless covered by an active Bridge or cooled Lava!
    for (const hz of this.zone.hazards) {
      if (hz.kind === 'lava' && (hz.cooledTimer || 0) > 0) continue;
      const onBridge = this.zone.puzzles.some(
        (p) => p.kind === 'bridge' && p.activated && pointInRect(actor.x, actor.y, { x: p.x - 10, y: p.y - 10, w: p.w + 20, h: p.h + 20 })
      );
      if (onBridge) continue;
      const r = resolveCircleRect(actor.x, actor.y, actor.radius * 0.75, { x: hz.x, y: hz.y, w: hz.w, h: hz.h });
      if (r.collided) {
        actor.x = r.x;
        actor.y = r.y;
        // Fallback safety
        if (pointInRect(actor.x, actor.y, { x: hz.x, y: hz.y, w: hz.w, h: hz.h })) {
          actor.x = prevX;
          actor.y = prevY;
        }
      }
    }
  }

  private getSoftAimAngle(h: HeroState, maxRange: number): number {
    let bestAngle = h.facing;
    let bestScore = Infinity;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = dist(h.x, h.y, e.x, e.y);
      if (d > maxRange) continue;
      const a = angleBetween(h.x, h.y, e.x, e.y);
      const diff = angleDiff(h.facing, a);
      if (diff < 0.75) {
        const score = d + diff * 180;
        if (score < bestScore) {
          bestScore = score;
          bestAngle = a;
        }
      }
    }
    return bestAngle;
  }

  private performPrimaryAttack(h: HeroState, playerIdx: 0 | 1): void {
    const b = this.getAggregatedBonuses();
    const aim = this.getSoftAimAngle(h, h.id === 'solaris' ? 140 : 420);
    h.facing = aim;
    const step = h.comboStep;
    h.comboStep = (h.comboStep + 1) % 3;
    h.comboResetTimer = 0.85;
    h.attackAnimDuration = step === 2 ? 0.28 : 0.2;
    h.attackAnimTimer = h.attackAnimDuration;

    if (h.id === 'solaris') {
      h.attackCooldown = step === 2 ? 0.36 : 0.24;
      // Forward combat lunge
      h.vx += Math.cos(aim) * (step === 2 ? 260 : 140);
      h.vy += Math.sin(aim) * (step === 2 ? 260 : 140);
      this.audio.playSlash(step);

      const radius = step === 2 ? 102 : 84;
      const arcWidth = step === 2 ? 2.4 : 1.75;
      this.vfx.addSlash({
        x: h.x + Math.cos(aim) * 14,
        y: h.y - 6 + Math.sin(aim) * 14,
        angle: aim,
        arcWidth,
        radius,
        color: step === 2 ? '#f97316' : '#fbbf24',
        coreColor: '#fffbeb',
        maxLife: step === 2 ? 0.24 : 0.17,
        direction: step % 2 === 0 ? 1 : -1,
      });

      const baseDmg = (step === 2 ? 42 : 27) * (1 + b.attackPct + b.solarAtkBonus);
      let hitAny = false;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const d = dist(h.x, h.y, e.x, e.y);
        if (d <= radius + e.radius) {
          const aToE = angleBetween(h.x, h.y, e.x, e.y);
          if (angleDiff(aim, aToE) <= arcWidth * 0.56 || d < e.radius + 26) {
            this.damageEnemy(e, baseDmg, h, 'solar', step === 2);
            hitAny = true;
          }
        }
      }
      // Hit crates & solar puzzle switches
      this.hitWorldObjectsInArc(h.x, h.y, aim, radius + 16, arcWidth, 'solar');
      if (hitAny) {
        this.input.playHaptic(playerIdx, 0.35, step === 2 ? 0.55 : 0.25, 85);
      }
    } else {
      // Lunara 3-hit rapid Starlight Orb volley
      h.attackCooldown = step === 2 ? 0.34 : 0.23;
      this.audio.playStarCast(step);
      const baseDmg = (step === 2 ? 32 : 22) * (1 + b.attackPct + b.lunarAtkBonus);
      const angles = step === 2 ? [aim - 0.11, aim + 0.11] : [aim];
      for (const a of angles) {
        this.projectiles.push({
          id: nextProjectileId++,
          owner: 'lunara',
          x: h.x + Math.cos(a) * 24,
          y: h.y - 6 + Math.sin(a) * 24,
          vx: Math.cos(a) * 680,
          vy: Math.sin(a) * 680,
          radius: step === 2 ? 9 : 7,
          damage: baseDmg,
          life: 0.9,
          maxLife: 0.9,
          color: step === 2 ? '#c084fc' : '#38bdf8',
          glow: '#e0f2fe',
          element: 'lunar',
          pierce: step === 2 ? 2 : 0,
          hitIds: new Set(),
          trail: [],
        });
      }
      this.vfx.burst(h.x + Math.cos(aim) * 24, h.y - 6 + Math.sin(aim) * 24, 6, '#67e8f9', {
        speedMin: 30,
        speedMax: 110,
        angleCenter: aim,
        angleSpread: 0.9,
      });
    }
  }

  private performSkill1(h: HeroState, playerIdx: 0 | 1): void {
    const b = this.getAggregatedBonuses();
    h.skill1Cooldown = h.skill1MaxCooldown;

    if (h.id === 'solaris') {
      // 炽阳旋斩 Solar Cyclone: 360° whirlwind + pull + BURN
      this.audio.playSlash(2);
      this.vfx.addRing(h.x, h.y, 145, '#fb923c', 0.36, 6);
      this.vfx.addSlash({
        x: h.x,
        y: h.y - 6,
        angle: h.facing,
        arcWidth: Math.PI * 1.9,
        radius: 120,
        color: '#f97316',
        coreColor: '#fef08a',
        maxLife: 0.32,
        direction: 1,
      });
      this.vfx.burst(h.x, h.y, 26, '#fb923c', { speedMin: 70, speedMax: 240, shape: 'spark' });
      this.camera.addTrauma(0.32);
      this.input.playHaptic(playerIdx, 0.5, 0.5, 140);

      const dmg = 56 * (1 + b.attackPct + b.solarAtkBonus);
      for (const e of this.enemies) {
        if (e.dead) continue;
        const d = dist(h.x, h.y, e.x, e.y);
        if (d <= 145 + e.radius) {
          e.status.burn = Math.max(e.status.burn, 5.0);
          // Pull non-bosses gently inward
          if (!e.isBoss && d > 35) {
            const pull = normalize(h.x - e.x, h.y - e.y);
            e.vx += pull.x * 260;
            e.vy += pull.y * 260;
          }
          this.damageEnemy(e, dmg, h, 'solar', true);
        }
      }
      this.hitWorldObjectsInArc(h.x, h.y, 0, 150, Math.PI * 2, 'solar');
    } else {
      // 寒星霜环 Frost Nova: Freezes enemies + Cools Lava into walkable obsidian!
      this.audio.playFrostNova();
      this.vfx.addRing(h.x, h.y, 185, '#67e8f9', 0.42, 6);
      this.vfx.burst(h.x, h.y, 32, '#bae6fd', { speedMin: 60, speedMax: 240, shape: 'diamond' });
      this.camera.addTrauma(0.28);
      this.input.playHaptic(playerIdx, 0.45, 0.35, 130);

      const dmg = 48 * (1 + b.attackPct + b.lunarAtkBonus);
      for (const e of this.enemies) {
        if (e.dead) continue;
        if (dist(h.x, h.y, e.x, e.y) <= 185 + e.radius) {
          e.status.frost = Math.max(e.status.frost, 5.5);
          this.damageEnemy(e, dmg, h, 'frost', false);
        }
      }
      // Cool nearby lava pools for 12 seconds!
      for (const hz of this.zone.hazards) {
        if (hz.kind === 'lava') {
          const cx = clamp(h.x, hz.x, hz.x + hz.w);
          const cy = clamp(h.y, hz.y, hz.y + hz.h);
          if (dist(h.x, h.y, cx, cy) <= 195) {
            hz.cooledTimer = 12;
            this.vfx.addText(cx, cy - 16, '❄ 熔岩已冻结！(12s)', '#67e8f9', 1.15, true);
          }
        }
      }
      this.hitWorldObjectsInArc(h.x, h.y, 0, 190, Math.PI * 2, 'lunar');
    }
  }

  private performSkill2(h: HeroState, playerIdx: 0 | 1): void {
    const b = this.getAggregatedBonuses();
    h.skill2Cooldown = h.skill2MaxCooldown;

    if (h.id === 'solaris') {
      // 晨曦圣盾 Aegis Parry: 2.0s reflective shield + 55 absorb shield + reflects projectiles & Lunara bolts!
      h.skill2ActiveTimer = 2.0;
      h.status.shield = Math.max(h.status.shield, 55 + b.shieldBonus);
      this.audio.playParry();
      this.vfx.addRing(h.x, h.y, 74, '#fde047', 0.34, 4);
      this.vfx.addText(h.x, h.y - 36, '🛡 晨曦圣盾', '#fde047', 1.0, true);
      this.input.playHaptic(playerIdx, 0.3, 0.35, 100);
    } else {
      // 牵引星链 Astral Tether: Piercing beam dragging enemies + detonating BURN into Starfire Vortex + activates prisms!
      h.skill2ActiveTimer = 0.5;
      const aim = this.getSoftAimAngle(h, 420);
      h.facing = aim;
      const len = 360;
      const tx = h.x + Math.cos(aim) * len;
      const ty = h.y + Math.sin(aim) * len;
      this.audio.playStarCast(2);
      this.vfx.addBeam({
        x1: h.x,
        y1: h.y - 8,
        x2: tx,
        y2: ty - 8,
        width: 14,
        color: '#a855f7',
        coreColor: '#ffffff',
        maxLife: 0.34,
      });
      this.camera.addTrauma(0.22);
      this.input.playHaptic(playerIdx, 0.35, 0.3, 100);

      const dmg = 52 * (1 + b.attackPct + b.lunarAtkBonus);
      for (const e of this.enemies) {
        if (e.dead) continue;
        if (segmentCircleHit(h.x, h.y, tx, ty, e.x, e.y, e.radius + 22)) {
          if (!e.isBoss) {
            const pull = normalize(h.x - e.x, h.y - e.y);
            e.vx += pull.x * 320;
            e.vy += pull.y * 320;
          }
          this.damageEnemy(e, dmg, h, 'lunar', true);
        }
      }

      // Also check puzzle prisms/crystal switches along tether beam!
      for (const p of this.zone.puzzles) {
        if ((p.kind === 'prism' || p.kind === 'crystal_switch') && !p.activated) {
          if (segmentCircleHit(h.x, h.y, tx, ty, p.x, p.y, p.radius + 18)) {
            this.activatePuzzleObject(p, 'lunar');
          }
        }
      }
    }
  }

  private triggerTwinEclipseUltimate(): void {
    this.resonance = 0;
    this.ultimateFlash = 1.0;
    this.hitStopTimer = 0.08;
    this.audio.playUltimate();
    this.camera.addTrauma(0.85);
    this.input.playHaptic(0, 0.9, 0.95, 420);
    this.input.playHaptic(1, 0.9, 0.95, 420);

    const midX = (this.heroes[0].x + this.heroes[1].x) * 0.5;
    const midY = (this.heroes[0].y + this.heroes[1].y) * 0.5;
    this.camera.setCinematic(midX, midY, 0.86, 0.75);

    this.vfx.addRing(midX, midY, 540, '#fde047', 0.75, 10);
    this.vfx.addRing(midX, midY, 440, '#67e8f9', 0.65, 8);
    this.vfx.addRing(midX, midY, 320, '#c084fc', 0.55, 6);
    this.vfx.burst(midX, midY, 70, '#fde047', { speedMin: 110, speedMax: 420, shape: 'diamond' });
    this.vfx.burst(midX, midY, 70, '#67e8f9', { speedMin: 110, speedMax: 420, shape: 'spark' });
    this.vfx.addText(midX, midY - 60, '☀☽ 日月同辉 · 苍穹终焉！', '#ffffff', 1.75, true);

    // Heal & shield both heroes (and revive downed partner!)
    for (const h of this.heroes) {
      if (h.downed) {
        h.downed = false;
        h.reviveProgress = 0;
        h.hp = Math.round(h.maxHp * 0.55);
      } else {
        h.hp = Math.min(h.maxHp, h.hp + Math.round(h.maxHp * 0.4));
      }
      h.status.shield = Math.max(h.status.shield, 75);
      h.status.invuln = 1.6;
    }

    const b = this.getAggregatedBonuses();
    const ultDmg = 240 * (1 + b.attackPct + b.comboDamagePct);
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (dist(midX, midY, e.x, e.y) <= 580) {
        e.armor = Math.max(0, e.armor - 120);
        e.status.stun = Math.max(e.status.stun, 1.4);
        this.damageEnemy(e, ultDmg, this.heroes[0], 'prism', true);
      }
    }
    this.save.synergyCombos++;
  }

  private damageEnemy(
    e: EnemyState,
    rawDmg: number,
    attacker: HeroState,
    element: 'solar' | 'lunar' | 'frost' | 'prism',
    heavy = false
  ): void {
    if (e.dead) return;
    const b = this.getAggregatedBonuses();
    const critChance = 0.14 + b.critBonus;
    const isCrit = Math.random() < critChance;
    let dmg = rawDmg * (isCrit ? 1.6 : 1.0);

    // Armor mitigation (Prismatic Beam & Synergy bypass armor!)
    if (e.armor > 0 && element !== 'prism') {
      const armorDmg = dmg * 0.7;
      e.armor = Math.max(0, e.armor - armorDmg);
      dmg *= 0.68;
      if (e.armor <= 0) {
        this.vfx.addText(e.x, e.y - e.radius - 26, '💥 破甲！', '#7dd3fc', 1.35, true);
        e.status.stun = Math.max(e.status.stun, 1.5);
        this.vfx.addRing(e.x, e.y, e.radius + 55, '#7dd3fc', 0.35, 5);
      }
    }

    // Check Co-op Elemental Synergy Detonations!
    if (element === 'solar' && e.status.frost > 0) {
      // MELT SHATTER COMBO!
      e.status.frost = 0;
      const comboDmg = dmg * (0.95 + b.comboDamagePct);
      dmg += comboDmg;
      this.save.synergyCombos++;
      this.addResonance(16);
      this.audio.playSynergyBurst();
      this.hitStopTimer = Math.max(this.hitStopTimer, 0.055);
      this.camera.addTrauma(0.45);
      this.vfx.addRing(e.x, e.y, 125, '#ff8c42', 0.38, 6);
      this.vfx.burst(e.x, e.y, 26, '#fde047', { speedMin: 90, speedMax: 280, shape: 'diamond' });
      this.vfx.addText(e.x, e.y - e.radius - 32, '🔥 熔星爆破！', '#fb923c', 1.45, true);
      // Splash nearby enemies
      for (const other of this.enemies) {
        if (other !== e && !other.dead && dist(e.x, e.y, other.x, other.y) <= 125) {
          other.hp -= comboDmg * 0.6;
          other.hitFlash = 0.14;
        }
      }
    } else if ((element === 'lunar' || element === 'frost') && e.status.burn > 0) {
      // STARFIRE VORTEX COMBO!
      e.status.burn = 0;
      const comboDmg = dmg * (0.9 + b.comboDamagePct);
      dmg += comboDmg;
      this.save.synergyCombos++;
      this.addResonance(16);
      this.audio.playSynergyBurst();
      this.hitStopTimer = Math.max(this.hitStopTimer, 0.05);
      this.camera.addTrauma(0.42);
      this.vfx.addRing(e.x, e.y, 140, '#c084fc', 0.4, 6);
      this.vfx.burst(e.x, e.y, 26, '#67e8f9', { speedMin: 90, speedMax: 280, shape: 'spark' });
      this.vfx.addText(e.x, e.y - e.radius - 32, '⚡ 星火风暴！', '#c084fc', 1.45, true);
      for (const other of this.enemies) {
        if (other !== e && !other.dead && dist(e.x, e.y, other.x, other.y) <= 155) {
          this.vfx.addBeam({
            x1: e.x,
            y1: e.y - 6,
            x2: other.x,
            y2: other.y - 6,
            width: 8,
            color: '#c084fc',
            coreColor: '#ffffff',
            maxLife: 0.25,
          });
          other.hp -= comboDmg * 0.65;
          other.hitFlash = 0.14;
        }
      }
    } else if (element === 'solar' && heavy) {
      e.status.burn = Math.max(e.status.burn, 4.0);
    }

    const finalDmg = Math.max(1, Math.round(dmg));
    e.hp -= finalDmg;
    e.hitFlash = 0.14;
    this.addResonance(heavy ? 5.5 : 3.2);

    // Lifesteal from Relics
    if (b.lifestealPct > 0 && !attacker.downed) {
      const heal = Math.max(1, Math.round(finalDmg * b.lifestealPct));
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + heal);
    }

    // Knockback
    if (!e.isBoss) {
      const kb = normalize(e.x - attacker.x, e.y - attacker.y);
      const force = heavy ? 280 : 155;
      e.vx += kb.x * force;
      e.vy += kb.y * force;
    }

    this.audio.playHit(isCrit || heavy);
    if (isCrit || heavy) {
      this.hitStopTimer = Math.max(this.hitStopTimer, 0.032);
      this.camera.addTrauma(0.18, Math.cos(attacker.facing) * 0.4, Math.sin(attacker.facing) * 0.4);
    }

    const textColor =
      element === 'prism'
        ? '#f0abfc'
        : isCrit
        ? '#fde047'
        : element === 'frost'
        ? '#67e8f9'
        : '#ffffff';
    this.vfx.addText(
      e.x,
      e.y - e.radius - 10,
      isCrit ? `${finalDmg}!` : `${finalDmg}`,
      textColor,
      isCrit ? 1.25 : 0.95,
      isCrit
    );
    this.vfx.burst(e.x, e.y - 6, isCrit ? 12 : 7, textColor, { speedMin: 55, speedMax: 180 });

    if (e.hp <= 0) {
      this.killEnemy(e);
    }
  }

  private addResonance(amount: number): void {
    const b = this.getAggregatedBonuses();
    this.resonance = clamp(this.resonance + amount * (1 + b.resonanceRatePct), 0, 100);
  }

  private killEnemy(e: EnemyState): void {
    if (e.dead) return;
    e.dead = true;
    this.save.totalKills++;
    this.save.shards += e.rewardShards;
    this.vfx.burst(e.x, e.y, e.isBoss ? 65 : 22, e.colorGlow, {
      speedMin: 60,
      speedMax: e.isBoss ? 340 : 200,
      shape: 'diamond',
    });
    this.vfx.addRing(e.x, e.y, e.isBoss ? 220 : 64, e.colorAccent, e.isBoss ? 0.65 : 0.3, 5);
    this.vfx.addText(e.x, e.y - 20, `+${e.rewardShards} ✦`, '#fde047', 1.1, true);

    if (e.isBoss) {
      this.hitStopTimer = 0.14;
      this.camera.addTrauma(0.95);
      this.audio.playUltimate();
      this.zone.bossDefeated = true;
      this.zone.cleared = true;
      if (!this.save.defeatedBosses.includes(this.zone.id)) {
        this.save.defeatedBosses.push(this.zone.id);
      }

      const rewardRelicId = BOSS_REWARD_RELIC[this.zone.id];
      if (rewardRelicId && !this.save.relicIds.includes(rewardRelicId)) {
        this.save.relicIds.push(rewardRelicId);
        const relic = getRelicById(rewardRelicId);
        this.applyProgressionStats(true);
        if (relic) {
          this.addToast(`🏆 获得传奇Boss遗物：${relic.icon} ${relic.name}！`, relic.color);
        }
      }

      // Spawn victory return portal inside boss arena
      this.zone.portals.push({
        id: `${this.zone.id}_victory_portal`,
        x: this.zone.bossSpawn?.arenaCenter.x ?? e.x,
        y: (this.zone.bossSpawn?.arenaCenter.y ?? e.y) - 90,
        targetBiome: 'sanctum',
        targetX: 820,
        targetY: 540,
        label: '凯旋返回星辉圣殿',
        color: '#fde047',
        unlocked: true,
      });

      writeSaveData(this.save);
      if (this.zone.id === 'astral') {
        this.showBanner('虚空日蚀已平息！', '双界重归光明 · 苍穹之契圆满达成', '#fde047');
        setTimeout(() => {
          this.screen = 'victory';
          this.emitHud();
        }, 2200);
      } else {
        this.showBanner(`守护者已击败：${e.name}`, '秘境封印解除！返回星辉圣殿强化并挑战下一界', '#4ade80');
      }
    }
  }

  private updateReviveLogic(dt: number): void {
    const [h0, h1] = this.heroes;
    const checkPair = (downed: HeroState, rescuer: HeroState) => {
      if (!downed.downed || rescuer.downed) return;
      if (dist(downed.x, downed.y, rescuer.x, rescuer.y) <= 68) {
        downed.reviveProgress += dt / 2.0;
        if (Math.random() < 0.3) {
          this.vfx.spawnParticle({
            x: downed.x + (Math.random() - 0.5) * 40,
            y: downed.y + (Math.random() - 0.5) * 40,
            vy: -45,
            color: '#4ade80',
            shape: 'diamond',
          });
        }
        if (downed.reviveProgress >= 1) {
          downed.downed = false;
          downed.reviveProgress = 0;
          downed.hp = Math.round(downed.maxHp * 0.55);
          downed.status.invuln = 2.4;
          downed.status.shield = 40;
          this.audio.playPuzzleSolved();
          this.vfx.addRing(downed.x, downed.y, 130, '#4ade80', 0.45, 6);
          this.vfx.addText(downed.x, downed.y - 34, '💚 伙伴复苏！', '#4ade80', 1.35, true);
        }
      } else {
        downed.reviveProgress = Math.max(0, downed.reviveProgress - dt * 0.45);
      }
    };
    checkPair(h0, h1);
    checkPair(h1, h0);
  }

  private hitWorldObjectsInArc(
    x: number,
    y: number,
    aim: number,
    radius: number,
    arcWidth: number,
    element: 'solar' | 'lunar'
  ): void {
    // Destructible crates
    for (const prop of this.zone.props) {
      if (!prop.destructible || prop.destroyed) continue;
      const d = dist(x, y, prop.x, prop.y);
      if (d <= radius + prop.radius && angleDiff(aim, angleBetween(x, y, prop.x, prop.y)) <= arcWidth * 0.6) {
        prop.destroyed = true;
        this.save.shards += 15;
        this.audio.playHit(false);
        this.vfx.burst(prop.x, prop.y, 14, '#d49a59', { shape: 'spark' });
        this.vfx.addText(prop.x, prop.y - 16, '+15 ✦', '#fde047', 0.95);
      }
    }
    // Puzzle switches (braziers, prisms, crystal_switch)
    for (const p of this.zone.puzzles) {
      if (p.activated || p.kind === 'gate' || p.kind === 'bridge' || p.kind === 'plate') continue;
      if (dist(x, y, p.x, p.y) <= radius + p.radius) {
        this.activatePuzzleObject(p, element);
      }
    }
  }

  private activatePuzzleObject(p: BiomeZone['puzzles'][number], element: 'solar' | 'lunar' | 'any'): void {
    if (p.activated) return;
    if (p.requiredElement && p.requiredElement !== 'any' && element !== 'any' && p.requiredElement !== element) {
      this.vfx.addText(
        p.x,
        p.y - 24,
        p.requiredElement === 'solar' ? '需烈阳攻击激活!' : '需星辉法术激活!',
        '#fbbf24',
        0.95
      );
      return;
    }
    p.activated = true;
    this.audio.playParry();
    this.vfx.addRing(p.x, p.y, 70, '#fde047', 0.35, 4);
    this.vfx.burst(p.x, p.y, 18, '#fde047', { shape: 'diamond' });
    this.checkLinkedPuzzleUnlock(p);
  }

  private checkLinkedPuzzleUnlock(trigger: BiomeZone['puzzles'][number]): void {
    if (!trigger.targetGateId) return;
    const target = this.zone.puzzles.find((z) => z.id === trigger.targetGateId);
    if (!target || target.activated) return;

    const allLinkedActive = (trigger.linkedIds || []).every((id) => {
      const linked = this.zone.puzzles.find((z) => z.id === id);
      return linked ? linked.activated : true;
    });
    if (trigger.activated && allLinkedActive) {
      target.activated = true;
      if (!this.save.solvedPuzzles.includes(target.id)) {
        this.save.solvedPuzzles.push(target.id);
      }
      this.audio.playPuzzleSolved();
      this.camera.addTrauma(0.4);
      this.vfx.addRing(target.x + target.w * 0.5, target.y + target.h * 0.5, 160, '#4ade80', 0.55, 6);
      this.addToast(
        target.kind === 'bridge' ? '🌈 星光能量桥已展开！' : '🔓 双人协作封印已解除！',
        '#4ade80'
      );
      writeSaveData(this.save);
    }
  }

  private updateWorldInteractions(dt: number, p1In: PlayerInput, p2In: PlayerInput): void {
    // Cool lava timers
    for (const hz of this.zone.hazards) {
      if (hz.cooledTimer && hz.cooledTimer > 0) {
        hz.cooledTimer = Math.max(0, hz.cooledTimer - dt);
      }
    }

    // Shrine cooldowns
    for (const s of this.zone.shrines) {
      if (s.cooldown > 0) s.cooldown = Math.max(0, s.cooldown - dt);
    }

    // Cooperative Pressure Plates
    for (const p of this.zone.puzzles) {
      if (p.kind !== 'plate') continue;
      const targetGate = p.targetGateId ? this.zone.puzzles.find((g) => g.id === p.targetGateId) : null;
      if (targetGate?.activated) {
        p.activated = true;
        continue;
      }
      const stepped = this.heroes.some((h) => {
        if (h.downed) return false;
        if (dist(h.x, h.y, p.x, p.y) > p.radius + 14) return false;
        if (p.requiredElement === 'solar') return h.id === 'solaris';
        if (p.requiredElement === 'lunar') return h.id === 'lunara';
        return true;
      });
      if (stepped && !p.activated) {
        p.activated = true;
        this.audio.playUiClick(true);
        this.vfx.addRing(p.x, p.y, 50, p.requiredElement === 'solar' ? '#fbbf24' : '#38bdf8', 0.3, 3);
        this.checkLinkedPuzzleUnlock(p);
      } else if (!stepped && p.activated && !targetGate?.activated) {
        p.activated = false;
      }
    }

    // Find closest interactable for contextual prompt & interact button
    const interactPressed = p1In.interactPressed || p2In.interactPressed;
    this.interactHint = null;
    const glyph = this.input.getGlyphs(p1In.brand).interact;

    // 1. NPCs
    for (const npc of this.zone.npcs) {
      if (this.heroes.some((h) => !h.downed && dist(h.x, h.y, npc.x, npc.y) < 76)) {
        this.interactHint = {
          x: npc.x,
          y: npc.y - 12,
          text: `[${glyph}] ${npc.role === 'blacksmith' ? '打开星核锻造强化' : `与 ${npc.name} 对话`}`,
          color: '#fde047',
        };
        if (interactPressed) {
          if (npc.role === 'blacksmith') {
            this.setScreen('forge');
          } else if (npc.dialogues[0]) {
            this.activeDialogue = npc.dialogues[0].lines;
            this.dialogueIndex = 0;
            this.setScreen('dialogue');
          }
          return;
        }
      }
    }

    // 2. Treasure Chests
    for (const c of this.zone.chests) {
      if (c.opened) continue;
      if (this.heroes.some((h) => !h.downed && dist(h.x, h.y, c.x, c.y) < 62)) {
        this.interactHint = { x: c.x, y: c.y - 8, text: `[${glyph}] 开启秘境宝箱`, color: '#fbbf24' };
        if (interactPressed) {
          c.opened = true;
          this.save.openedChests.push(c.id);
          this.save.shards += c.shards;
          this.audio.playChestOpen();
          this.vfx.burst(c.x, c.y, 28, '#fde047', { shape: 'diamond' });
          this.vfx.addText(c.x, c.y - 24, `+${c.shards} ✦`, '#fde047', 1.2, true);
          if (c.relicId && !this.save.relicIds.includes(c.relicId)) {
            this.save.relicIds.push(c.relicId);
            const relic = getRelicById(c.relicId);
            this.applyProgressionStats(false);
            if (relic) {
              this.addToast(`💎 获得遗物：${relic.icon} ${relic.name} — ${relic.desc}`, relic.color);
            }
          } else {
            this.addToast(`✨ 获得 ${c.shards} 星辉碎片！`, '#fde047');
          }
          writeSaveData(this.save);
          this.emitHud();
          return;
        }
      }
    }

    // 3. Healing Shrines
    for (const s of this.zone.shrines) {
      if (s.cooldown > 0) continue;
      if (this.heroes.some((h) => !h.downed && dist(h.x, h.y, s.x, s.y) < 66)) {
        this.interactHint = { x: s.x, y: s.y - 10, text: `[${glyph}] ${s.label} (全队满血)`, color: '#4ade80' };
        if (interactPressed) {
          s.cooldown = 25;
          this.audio.playPuzzleSolved();
          for (const h of this.heroes) {
            h.downed = false;
            h.hp = h.maxHp;
            h.status.shield = Math.max(h.status.shield, 35);
            this.vfx.addRing(h.x, h.y, 70, '#4ade80', 0.4, 4);
            this.vfx.addText(h.x, h.y - 28, 'HP FULL', '#4ade80', 1.15, true);
          }
          return;
        }
      }
    }

    // 4. Warp Portals
    for (const portal of this.zone.portals) {
      if (this.heroes.some((h) => !h.downed && dist(h.x, h.y, portal.x, portal.y) < 66)) {
        this.interactHint = {
          x: portal.x,
          y: portal.y - 18,
          text: portal.unlocked ? `[${glyph}] 传送至 ${portal.label}` : `🔒 ${portal.lockedReason || '封印未解'}`,
          color: portal.unlocked ? portal.color : '#fb7185',
        };
        if (interactPressed) {
          if (portal.unlocked) {
            this.audio.playPuzzleSolved();
            this.loadBiome(portal.targetBiome, true, portal.targetX, portal.targetY);
            this.emitHud();
          } else {
            this.audio.playUiClick(false);
            this.addToast(portal.lockedReason || '该区域尚未解锁', '#fb7185');
          }
          return;
        }
      }
    }
  }

  private updateEnemies(dt: number): void {
    for (const e of this.enemies) {
      if (e.dead) continue;
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.attackCooldown = Math.max(0, e.attackCooldown - dt);
      e.specialCooldown = Math.max(0, e.specialCooldown - dt);
      e.status.stun = Math.max(0, e.status.stun - dt);

      // Burn DoT
      if (e.status.burn > 0) {
        e.status.burn = Math.max(0, e.status.burn - dt);
        e.hp -= 12 * dt;
        if (Math.random() < 0.2) {
          this.vfx.spawnParticle({ x: e.x, y: e.y - 10, vy: -45, color: '#fb923c', size: 3.5 });
        }
        if (e.hp <= 0) {
          this.killEnemy(e);
          continue;
        }
      }
      if (e.status.frost > 0) {
        e.status.frost = Math.max(0, e.status.frost - dt);
      }

      // Boss Phase Transitions
      if (e.isBoss) {
        const hpFrac = e.hp / e.maxHp;
        const targetPhase = e.kind === 'boss_aetherion' ? (hpFrac < 0.35 ? 3 : hpFrac < 0.7 ? 2 : 1) : hpFrac < 0.5 ? 2 : 1;
        if (targetPhase > e.phase) {
          e.phase = targetPhase;
          e.armor = Math.round(e.maxArmor * 0.65);
          this.audio.playSynergyBurst();
          this.camera.addTrauma(0.65);
          this.vfx.addRing(e.x, e.y, 260, e.colorGlow, 0.55, 8);
          this.vfx.addText(e.x, e.y - e.radius - 32, `⚡ 第 ${e.phase} 阶段觉醒！`, e.colorGlow, 1.5, true);
          this.spawnBossRingProjectiles(e, e.phase === 3 ? 14 : 10, 260);
        }
      }

      // Velocity decay
      e.vx *= Math.pow(0.02, dt);
      e.vy *= Math.pow(0.02, dt);

      if (e.status.stun > 0) {
        e.telegraphType = undefined;
        e.state = 'idle';
        continue;
      }

      // Find nearest living hero
      const living = this.heroes.filter((h) => !h.downed);
      if (living.length === 0) continue;
      let target = living[0];
      let targetD = dist(e.x, e.y, target.x, target.y);
      for (let i = 1; i < living.length; i++) {
        const d = dist(e.x, e.y, living[i].x, living[i].y);
        if (d < targetD) {
          targetD = d;
          target = living[i];
        }
      }

      const slowMult = e.status.frost > 0 ? 0.52 : 1.0;

      if (e.state === 'windup') {
        e.stateTimer -= dt;
        const total = e.isBoss ? 0.78 : 0.58;
        e.telegraphProgress = clamp(1 - e.stateTimer / total, 0, 1);
        if (e.stateTimer <= 0) {
          this.executeEnemyAttack(e, target);
          e.telegraphType = undefined;
          e.state = 'recover';
          e.stateTimer = e.isBoss ? 0.55 : 0.45;
        }
      } else if (e.state === 'recover') {
        e.stateTimer -= dt;
        if (e.stateTimer <= 0) e.state = 'chase';
      } else if (targetD <= e.aggroRange) {
        e.facing = angleBetween(e.x, e.y, target.x, target.y);
        if (e.isBoss && e.specialCooldown <= 0) {
          // Boss telegraph special AoE / radial volley
          e.state = 'windup';
          e.stateTimer = 0.82;
          e.specialCooldown = e.phase >= 2 ? 3.8 : 5.2;
          e.telegraphType = 'circle';
          e.telegraphX = target.x;
          e.telegraphY = target.y;
          e.telegraphRadius = e.phase >= 2 ? 145 : 120;
          e.telegraphProgress = 0;
        } else if (targetD <= e.attackRange && e.attackCooldown <= 0) {
          e.state = 'windup';
          e.stateTimer = e.isBoss ? 0.72 : 0.55;
          e.attackCooldown = e.isBoss ? 1.55 - e.phase * 0.18 : 1.6;
          e.telegraphType = e.attackRange > 150 ? 'line' : 'circle';
          e.telegraphX = e.x;
          e.telegraphY = e.y;
          e.telegraphAngle = e.facing;
          e.telegraphRadius = e.attackRange > 150 ? 320 : e.radius + 64;
          e.telegraphProgress = 0;
        } else {
          // Chase
          const dir = normalize(target.x - e.x, target.y - e.y);
          const spd = e.speed * slowMult * (e.isBoss && e.phase >= 2 ? 1.22 : 1);
          e.vx = lerp(e.vx, dir.x * spd, 1 - Math.exp(-8 * dt));
          e.vy = lerp(e.vy, dir.y * spd, 1 - Math.exp(-8 * dt));
        }
      }

      const px = e.x;
      const py = e.y;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      this.resolveActorCollisions(e, px, py);
    }
  }

  private executeEnemyAttack(e: EnemyState, target: HeroState): void {
    const isRanged = e.attackRange > 150;
    if (e.isBoss) {
      const tx = e.telegraphX ?? target.x;
      const ty = e.telegraphY ?? target.y;
      const rad = e.telegraphRadius ?? 130;
      if (e.telegraphType === 'circle') {
        this.vfx.addRing(tx, ty, rad, e.colorGlow, 0.36, 6);
        this.vfx.burst(tx, ty, 24, e.colorAccent, { speedMin: 60, speedMax: 230 });
        this.camera.addTrauma(0.35);
        for (const h of this.heroes) {
          if (!h.downed && dist(h.x, h.y, tx, ty) <= rad + h.radius * 0.6) {
            this.damageHero(h, e.attack * 1.15, e.x, e.y);
          }
        }
        // Also unleash radial orb fan on phase 2+
        if (e.phase >= 2) {
          this.spawnBossRingProjectiles(e, 8 + e.phase * 2, 240);
        }
      } else {
        // Aimed 3-bolt fan
        const aim = angleBetween(e.x, e.y, target.x, target.y);
        for (let i = -1; i <= 1; i++) {
          const a = aim + i * 0.22;
          this.projectiles.push({
            id: nextProjectileId++,
            owner: 'enemy',
            x: e.x + Math.cos(a) * (e.radius + 10),
            y: e.y + Math.sin(a) * (e.radius + 10),
            vx: Math.cos(a) * 340,
            vy: Math.sin(a) * 340,
            radius: 10,
            damage: e.attack,
            life: 2.0,
            maxLife: 2.0,
            color: e.colorGlow,
            glow: e.colorAccent,
            element: 'void',
            pierce: 0,
            hitIds: new Set(),
            trail: [],
          });
        }
      }
      return;
    }

    if (isRanged) {
      const aim = e.telegraphAngle ?? angleBetween(e.x, e.y, target.x, target.y);
      this.projectiles.push({
        id: nextProjectileId++,
        owner: 'enemy',
        x: e.x + Math.cos(aim) * (e.radius + 8),
        y: e.y + Math.sin(aim) * (e.radius + 8),
        vx: Math.cos(aim) * 310,
        vy: Math.sin(aim) * 310,
        radius: 8,
        damage: e.attack,
        life: 1.8,
        maxLife: 1.8,
        color: e.colorGlow,
        glow: e.colorAccent,
        element: 'void',
        pierce: 0,
        hitIds: new Set(),
        trail: [],
      });
    } else {
      const rad = e.telegraphRadius ?? e.radius + 64;
      this.vfx.addRing(e.x, e.y, rad, e.colorAccent, 0.26, 4);
      for (const h of this.heroes) {
        if (!h.downed && dist(h.x, h.y, e.x, e.y) <= rad + h.radius * 0.6) {
          this.damageHero(h, e.attack, e.x, e.y);
        }
      }
    }
  }

  private spawnBossRingProjectiles(e: EnemyState, count: number, speed: number): void {
    const offset = this.time;
    for (let i = 0; i < count; i++) {
      const a = offset + (i / count) * Math.PI * 2;
      this.projectiles.push({
        id: nextProjectileId++,
        owner: 'enemy',
        x: e.x + Math.cos(a) * (e.radius + 6),
        y: e.y + Math.sin(a) * (e.radius + 6),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        radius: 9,
        damage: e.attack * 0.85,
        life: 2.4,
        maxLife: 2.4,
        color: e.colorGlow,
        glow: e.colorAccent,
        element: 'void',
        pierce: 0,
        hitIds: new Set(),
        trail: [],
      });
    }
  }

  private damageHero(h: HeroState, amount: number, srcX: number, srcY: number): void {
    if (h.downed || h.status.invuln > 0) return;

    // Solaris active Aegis Shield blocks 80% damage & sparks parry!
    if (h.id === 'solaris' && h.skill2ActiveTimer > 0) {
      amount *= 0.2;
      this.audio.playParry();
      this.vfx.addText(h.x, h.y - 34, '🛡 格挡！', '#fde047', 1.05, true);
    }

    let rem = Math.round(amount);
    if (h.status.shield > 0) {
      const absorbed = Math.min(h.status.shield, rem);
      h.status.shield -= absorbed;
      rem -= absorbed;
    }

    if (rem > 0) {
      h.hp = Math.max(0, h.hp - rem);
      h.hitFlash = 0.22;
      h.status.invuln = 0.45;
      this.audio.playDamagePlayer();
      this.camera.addTrauma(0.32);
      this.input.playHaptic(h.id === 'solaris' ? 0 : 1, 0.55, 0.65, 160);
      this.vfx.addText(h.x, h.y - 26, `-${rem}`, '#fb7185', 1.1, true);
      const kb = normalize(h.x - srcX, h.y - srcY);
      h.vx += kb.x * 240;
      h.vy += kb.y * 240;
    }

    if (h.hp <= 0) {
      h.downed = true;
      h.reviveProgress = 0;
      this.vfx.addRing(h.x, h.y, 88, '#fb7185', 0.5, 5);
      this.addToast(`💔 ${h.name} 已倒地！请伙伴靠近其星晶光环进行救援！`, '#fb7185');
    }
  }

  private updateProjectiles(dt: number): void {
    const solaris = this.heroes[0];
    const b = this.getAggregatedBonuses();

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }

      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 7) p.trail.shift();

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Wall collision
      let wallHit = p.x < 48 || p.x > this.zone.width - 48 || p.y < 48 || p.y > this.zone.height - 48;
      if (!wallHit) {
        for (const w of this.zone.walls) {
          if (pointInRect(p.x, p.y, w)) {
            wallHit = true;
            break;
          }
        }
      }
      if (!wallHit) {
        for (const puz of this.zone.puzzles) {
          if (puz.kind === 'gate' && !puz.activated && pointInRect(p.x, p.y, { x: puz.x, y: puz.y, w: puz.w, h: puz.h })) {
            wallHit = true;
            break;
          }
        }
      }
      if (wallHit) {
        this.vfx.burst(p.x, p.y, 6, p.color, { speedMin: 30, speedMax: 90 });
        this.projectiles.splice(i, 1);
        continue;
      }

      // CO-OP SYNERGY: Lunara's Starlight bolt hits Solaris's raised Aegis Shield -> PRISMATIC BEAM!
      if (
        p.owner === 'lunara' &&
        !solaris.downed &&
        solaris.skill2ActiveTimer > 0 &&
        dist(p.x, p.y, solaris.x, solaris.y) <= 42
      ) {
        this.projectiles.splice(i, 1);
        const beamAngle = solaris.facing;
        const beamLen = 580;
        const bx2 = solaris.x + Math.cos(beamAngle) * beamLen;
        const by2 = solaris.y + Math.sin(beamAngle) * beamLen;
        this.audio.playSynergyBurst();
        this.hitStopTimer = 0.05;
        this.camera.addTrauma(0.5);
        this.addResonance(22);
        this.save.synergyCombos++;
        this.vfx.addBeam({
          x1: solaris.x,
          y1: solaris.y - 8,
          x2: bx2,
          y2: by2 - 8,
          width: 28,
          color: '#38bdf8',
          coreColor: '#fef08a',
          maxLife: 0.45,
        });
        this.vfx.addText(solaris.x, solaris.y - 44, '🌈 折射圣光炮！', '#fde047', 1.5, true);

        const prismDmg = p.damage * (3.2 + b.comboDamagePct);
        for (const e of this.enemies) {
          if (!e.dead && segmentCircleHit(solaris.x, solaris.y, bx2, by2, e.x, e.y, e.radius + 26)) {
            e.armor = Math.max(0, e.armor - 90);
            this.damageEnemy(e, prismDmg, solaris, 'prism', true);
          }
        }
        for (const puz of this.zone.puzzles) {
          if ((puz.kind === 'prism' || puz.kind === 'crystal_switch' || puz.kind === 'brazier') && !puz.activated) {
            if (segmentCircleHit(solaris.x, solaris.y, bx2, by2, puz.x, puz.y, puz.radius + 26)) {
              this.activatePuzzleObject(puz, 'any');
            }
          }
        }
        continue;
      }

      if (p.owner === 'enemy') {
        // Check Solaris Aegis Shield Reflection!
        if (!solaris.downed && solaris.skill2ActiveTimer > 0 && dist(p.x, p.y, solaris.x, solaris.y) <= 44) {
          p.owner = 'solaris';
          p.vx = -p.vx * 1.65;
          p.vy = -p.vy * 1.65;
          p.damage *= 2.5;
          p.color = '#fde047';
          p.life = 1.4;
          this.audio.playParry();
          this.addResonance(10);
          this.vfx.addRing(solaris.x, solaris.y, 64, '#fde047', 0.25, 4);
          this.vfx.addText(solaris.x, solaris.y - 38, '✨ 完美弹反！', '#fde047', 1.25, true);
          continue;
        }
        let hitHero = false;
        for (const h of this.heroes) {
          if (!h.downed && dist(p.x, p.y, h.x, h.y) <= h.radius + p.radius) {
            this.damageHero(h, p.damage, p.x, p.y);
            hitHero = true;
            break;
          }
        }
        if (hitHero) {
          this.projectiles.splice(i, 1);
        }
      } else {
        // Player projectile hits enemies, crates, or puzzle crystals
        const attacker = p.owner === 'solaris' ? this.heroes[0] : this.heroes[1];
        let consumed = false;
        for (const e of this.enemies) {
          if (e.dead || p.hitIds.has(e.id)) continue;
          if (dist(p.x, p.y, e.x, e.y) <= e.radius + p.radius) {
            p.hitIds.add(e.id);
            this.damageEnemy(e, p.damage, attacker, p.element === 'solar' ? 'solar' : 'lunar', false);
            if (p.pierce > 0) {
              p.pierce--;
            } else {
              consumed = true;
              break;
            }
          }
        }
        // Hit destructible crates
        if (!consumed) {
          for (const prop of this.zone.props) {
            if (prop.destructible && !prop.destroyed && dist(p.x, p.y, prop.x, prop.y) <= prop.radius + p.radius) {
              prop.destroyed = true;
              this.save.shards += 15;
              this.vfx.burst(prop.x, prop.y, 12, '#d49a59', { shape: 'spark' });
              consumed = true;
              break;
            }
          }
        }
        // Hit puzzle crystals / prisms
        if (!consumed) {
          for (const puz of this.zone.puzzles) {
            if (
              !puz.activated &&
              (puz.kind === 'prism' || puz.kind === 'crystal_switch' || puz.kind === 'brazier') &&
              dist(p.x, p.y, puz.x, puz.y) <= puz.radius + p.radius + 6
            ) {
              this.activatePuzzleObject(puz, p.owner === 'solaris' ? 'solar' : 'lunar');
              consumed = true;
              break;
            }
          }
        }
        if (consumed) {
          this.projectiles.splice(i, 1);
        }
      }
    }
  }

  private render(): void {
    if (this.screen === 'title') return;
    this.renderer.render({
      zone: this.zone,
      heroes: this.heroes,
      enemies: this.enemies,
      projectiles: this.projectiles,
      vfx: this.vfx,
      camera: this.camera,
      time: this.time,
      resonance: this.resonance,
      ultimateFlash: this.ultimateFlash,
      interactHint: this.screen === 'playing' ? this.interactHint : null,
    });
  }

  private buildQuests(): QuestDef[] {
    const def = new Set(this.save.defeatedBosses);
    return [
      {
        id: 'q_glade',
        title: 'Ⅰ. 净化精灵微光秘林',
        desc: '解开双人日月符阵并击败古树守望者·希尔瓦诺斯',
        biome: 'glade',
        completed: def.has('glade'),
        progressText: def.has('glade') ? '已完成 ✓' : '待征服',
      },
      {
        id: 'q_sunken',
        title: 'Ⅱ. 唤醒沉没星渊遗迹',
        desc: '激活星光桥与棱镜机关，击败深渊利维坦·塔拉萨',
        biome: 'sunken',
        completed: def.has('sunken'),
        progressText: def.has('sunken') ? '已完成 ✓' : '待征服',
      },
      {
        id: 'q_ember',
        title: 'Ⅲ. 征服炽焰熔炉神殿',
        desc: '冰封熔岩并点燃双界火盆，击败熔核巨像·沃尔坎',
        biome: 'ember',
        completed: def.has('ember'),
        progressText: def.has('ember') ? '已完成 ✓' : '待征服',
      },
      {
        id: 'q_astral',
        title: '终章 · 决战星界苍穹圣域',
        desc: '击败前三境守护者后开启圣域，讨伐虚空日蚀君主·艾瑟里昂',
        biome: 'astral',
        completed: def.has('astral'),
        progressText: def.has('astral')
          ? '已通关 ★'
          : `${['glade', 'sunken', 'ember'].filter((b) => def.has(b as BiomeId)).length}/3 封印`,
      },
    ];
  }

  public setQuality(preset: QualityPreset): void {
    this.quality = preset;
    if ('setQuality' in this.renderer) {
      this.renderer.setQuality(preset);
    }
    this.vfx.ambientDensity = preset === 'ultra' ? 1.25 : preset === 'balanced' ? 0.85 : 0.45;
    const names: Record<QualityPreset, string> = {
      ultra: '极致光影 (1.5x · 24动态光源)',
      balanced: 'Intel i5 均衡 (60FPS 推荐 · 16动态光源)',
      performance: 'i5 极速节能 (0.85x · 10动态光源)',
    };
    this.addToast(`⚡ 画质已切换：${names[preset]}`, '#67e8f9');
    this.emitHud();
  }

  public emitHud(p1Brand: PlayerInput['brand'] = 'keyboard', p2Brand: PlayerInput['brand'] = 'keyboard'): void {
    if (!this.onHudUpdate) return;
    const activeBoss =
      this.enemies.find(
        (e) =>
          !e.dead &&
          e.isBoss &&
          this.heroes.some((h) => dist(h.x, h.y, e.x, e.y) < e.aggroRange + 120)
      ) || null;

    const renderMs = 'lastRenderMs' in this.renderer ? this.renderer.lastRenderMs : 0;
    const backendName = 'backendName' in this.renderer ? this.renderer.backendName : 'Canvas2D';

    this.onHudUpdate({
      screen: this.screen,
      biomeId: this.zone.id,
      biomeName: this.zone.name,
      biomeSubtitle: this.zone.subtitle,
      heroes: this.heroes,
      activeBoss,
      resonance: this.resonance,
      shards: this.save.shards,
      relicIds: this.save.relicIds,
      upgrades: this.save.upgrades,
      defeatedBosses: this.save.defeatedBosses,
      controlScheme: this.input.controlScheme,
      p1ActiveHero: this.p1ActiveHero,
      fps: this.currentFps,
      renderMs,
      backendName,
      quality: this.quality,
      dialogue: this.activeDialogue,
      dialogueIndex: this.dialogueIndex,
      banner: this.banner
        ? {
            title: this.banner.title,
            subtitle: this.banner.subtitle,
            color: this.banner.color,
            alpha: clamp(this.banner.timer / 0.6, 0, 1),
          }
        : null,
      toasts: this.toasts.map((t) => ({ id: t.id, text: t.text, color: t.color })),
      quests: this.buildQuests(),
      playTimeSeconds: this.save.playTimeSeconds,
      totalKills: this.save.totalKills,
      synergyCombos: this.save.synergyCombos,
      hasSave: Boolean(loadSaveData()),
      muted: this.audio.muted,
      connectedPads: this.input.connectedPads.length,
      p1Brand,
      p2Brand,
    });
  }
}
