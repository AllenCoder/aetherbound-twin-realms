export interface Vec2 {
  x: number;
  y: number;
}

export type HeroId = 'solaris' | 'lunara';

export type BiomeId = 'sanctum' | 'glade' | 'sunken' | 'ember' | 'astral';

export type ControlScheme = 'coop_auto' | 'solo_ai';

export type ControllerBrand = 'keyboard' | 'xbox' | 'playstation' | 'switch' | 'generic';

export interface PlayerInput {
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  attack: boolean;
  attackPressed: boolean;
  dash: boolean;
  dashPressed: boolean;
  skill1: boolean;
  skill1Pressed: boolean;
  skill2: boolean;
  skill2Pressed: boolean;
  interact: boolean;
  interactPressed: boolean;
  ultimate: boolean;
  ultimatePressed: boolean;
  pingPressed: boolean;
  pausePressed: boolean;
  mapPressed: boolean;
  brand: ControllerBrand;
  gamepadIndex: number | null;
}

export interface StatusEffects {
  burn: number;      // seconds remaining
  frost: number;     // seconds remaining (slows + primes Melt)
  stun: number;      // seconds remaining
  shield: number;    // absorb HP
  haste: number;     // speed buff seconds
  invuln: number;    // invulnerability seconds
}

export interface HeroStats {
  maxHp: number;
  attack: number;
  speed: number;
  critChance: number;
  skillHaste: number;
}

export interface HeroState {
  id: HeroId;
  name: string;
  title: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  facing: number; // radians
  hp: number;
  maxHp: number;
  energy: number; // 0..100
  maxEnergy: number;
  comboStep: number;
  comboResetTimer: number;
  attackCooldown: number;
  attackAnimTimer: number;
  attackAnimDuration: number;
  dashCooldown: number;
  dashTimer: number;
  dashDirX: number;
  dashDirY: number;
  skill1Cooldown: number;
  skill1MaxCooldown: number;
  skill2Cooldown: number;
  skill2MaxCooldown: number;
  skill2ActiveTimer: number; // Solaris shield / Lunara tether
  hitFlash: number;
  walkPhase: number;
  downed: boolean;
  reviveProgress: number; // 0..1
  aiControlled: boolean;
  aiPingTarget: Vec2 | null;
  aiPingTimer: number;
  capeNodes: Vec2[];
  afterimages: Array<{ x: number; y: number; facing: number; alpha: number; color: string }>;
  status: StatusEffects;
  colorPrimary: string;
  colorAccent: string;
  colorGlow: string;
}

export type EnemyKind =
  | 'bramble_stalker'
  | 'spore_weaver'
  | 'thorn_brute'
  | 'tide_wraith'
  | 'coral_sentinel'
  | 'abyss_mage'
  | 'cinder_hound'
  | 'magma_knight'
  | 'forge_pyromancer'
  | 'void_acolyte'
  | 'astral_knight'
  | 'eclipse_wisp'
  | 'boss_sylvanos'
  | 'boss_thalassa'
  | 'boss_vulcan'
  | 'boss_aetherion';

export interface EnemyState {
  id: number;
  kind: EnemyKind;
  name: string;
  isBoss: boolean;
  biome: BiomeId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  facing: number;
  hp: number;
  maxHp: number;
  armor: number; // 0..100 breakable shield for bosses/elites
  maxArmor: number;
  attack: number;
  speed: number;
  aggroRange: number;
  attackRange: number;
  state: 'idle' | 'chase' | 'windup' | 'attack' | 'recover' | 'special';
  stateTimer: number;
  attackCooldown: number;
  specialCooldown: number;
  phase: number; // 1, 2, 3 for bosses
  telegraphType?: 'circle' | 'cone' | 'line' | 'ring';
  telegraphX?: number;
  telegraphY?: number;
  telegraphAngle?: number;
  telegraphRadius?: number;
  telegraphProgress?: number;
  hitFlash: number;
  animPhase: number;
  status: StatusEffects;
  homeX: number;
  homeY: number;
  rewardShards: number;
  colorPrimary: string;
  colorAccent: string;
  colorGlow: string;
  dead: boolean;
}

export interface Projectile {
  id: number;
  owner: 'solaris' | 'lunara' | 'enemy';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  life: number;
  maxLife: number;
  color: string;
  glow: string;
  element: 'solar' | 'lunar' | 'frost' | 'void' | 'nature' | 'fire' | 'prism';
  pierce: number;
  hitIds: Set<number>;
  reflected?: boolean;
  homing?: boolean;
  trail: Vec2[];
}

export interface SlashArc {
  x: number;
  y: number;
  angle: number;
  arcWidth: number;
  radius: number;
  color: string;
  coreColor: string;
  life: number;
  maxLife: number;
  direction: number; // 1 or -1
}

export interface BeamEffect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  color: string;
  coreColor: string;
  life: number;
  maxLife: number;
}

export interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  lineWidth: number;
  life: number;
  maxLife: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  endSize: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  additive: boolean;
  shape: 'circle' | 'spark' | 'diamond' | 'leaf' | 'ring';
  rotation: number;
  rotSpeed: number;
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
  bold?: boolean;
}

export interface LightSource {
  x: number;
  y: number;
  radius: number;
  color: string;
  intensity: number;
  flicker?: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PuzzleObject {
  id: string;
  kind: 'plate' | 'prism' | 'brazier' | 'crystal_switch' | 'gate' | 'bridge';
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
  activated: boolean;
  requiredElement?: 'solar' | 'lunar' | 'any' | 'dual';
  linkedIds?: string[];
  targetGateId?: string;
  timer?: number;
  maxTimer?: number;
  label?: string;
  angle?: number; // for prism beam direction
  beamHit?: boolean;
}

export interface Chest {
  id: string;
  x: number;
  y: number;
  opened: boolean;
  relicId?: string;
  shards: number;
  lockedByGateId?: string;
}

export interface HealingShrine {
  id: string;
  x: number;
  y: number;
  used: boolean;
  cooldown: number;
  label: string;
}

export interface WarpPortal {
  id: string;
  x: number;
  y: number;
  targetBiome: BiomeId;
  targetX: number;
  targetY: number;
  label: string;
  color: string;
  lockedReason?: string;
  unlocked: boolean;
}

export interface NPC {
  id: string;
  name: string;
  title: string;
  portrait: string;
  x: number;
  y: number;
  color: string;
  accent: string;
  role: 'elder' | 'blacksmith' | 'chronicler';
  dialogues: DialogueNode[];
}

export interface DialogueLine {
  speaker: string;
  portrait: string;
  color: string;
  text: string;
}

export interface DialogueNode {
  id: string;
  condition?: string;
  lines: DialogueLine[];
}

export interface WorldProp {
  kind: 'tree' | 'crystal' | 'pillar' | 'ruin_arch' | 'torch' | 'mushroom' | 'lava_vent' | 'star_obelisk' | 'crate' | 'flower_patch';
  x: number;
  y: number;
  scale: number;
  radius: number;
  solid: boolean;
  destructible?: boolean;
  hp?: number;
  destroyed?: boolean;
  variant: number;
}

export interface WaterZone {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'water' | 'lava' | 'void';
  cooledTimer?: number; // Lunara frost nova temporarily freezes lava into walkable obsidian!
}

export interface BiomeZone {
  id: BiomeId;
  name: string;
  subtitle: string;
  width: number;
  height: number;
  ambientLight: string;
  ambientAlpha: number;
  spawnP1: Vec2;
  spawnP2: Vec2;
  walls: Rect[];
  hazards: WaterZone[];
  props: WorldProp[];
  puzzles: PuzzleObject[];
  chests: Chest[];
  shrines: HealingShrine[];
  portals: WarpPortal[];
  npcs: NPC[];
  bossSpawn?: { kind: EnemyKind; x: number; y: number; arenaCenter: Vec2; arenaRadius: number };
  enemySpawns: Array<{ kind: EnemyKind; x: number; y: number }>;
  cleared: boolean;
  bossDefeated: boolean;
}

export interface RelicDef {
  id: string;
  name: string;
  icon: string;
  rarity: 'rare' | 'epic' | 'legendary';
  color: string;
  desc: string;
  effect: {
    maxHpBonus?: number;
    attackPct?: number;
    speedPct?: number;
    critBonus?: number;
    skillHastePct?: number;
    lifestealPct?: number;
    resonanceRatePct?: number;
    comboDamagePct?: number;
    shieldBonus?: number;
    dashCooldownPct?: number;
  };
}

export interface UpgradeLevels {
  vitality: number;    // +HP for both heroes
  sunblade: number;    // +ATK for Solaris
  starweave: number;   // +ATK & Haste for Lunara
  harmony: number;     // +Co-op Combo & Resonance gain
  aegis: number;       // +Crit & Damage Reduction
}

export interface QuestDef {
  id: string;
  title: string;
  desc: string;
  biome: BiomeId;
  completed: boolean;
  progressText: string;
}

export interface SaveData {
  version: number;
  timestamp: number;
  shards: number;
  relicIds: string[];
  upgrades: UpgradeLevels;
  defeatedBosses: BiomeId[];
  openedChests: string[];
  solvedPuzzles: string[];
  currentBiome: BiomeId;
  playTimeSeconds: number;
  totalKills: number;
  synergyCombos: number;
}
