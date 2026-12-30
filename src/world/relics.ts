import { RelicDef, SaveData, UpgradeLevels } from '../engine/types';

export const RELICS: RelicDef[] = [
  {
    id: 'sunfire_crest',
    name: '烈阳余烬徽章',
    icon: '☀',
    rarity: 'rare',
    color: '#fbbf24',
    desc: '全队攻击力 +15%，烈阳剑圣的炽焰斩击更容易触发暴击 (+8%)。',
    effect: { attackPct: 0.15, critBonus: 0.08 },
  },
  {
    id: 'lunar_tear',
    name: '月蚀星泪吊坠',
    icon: '☽',
    rarity: 'rare',
    color: '#38bdf8',
    desc: '全队技能冷却缩减 +18%，移动速度 +8%。',
    effect: { skillHastePct: 0.18, speedPct: 0.08 },
  },
  {
    id: 'emerald_heart',
    name: '森灵翡翠之心',
    icon: '🌿',
    rarity: 'epic',
    color: '#34d399',
    desc: '双主角最大生命值 +55，攻击附带 4% 生命汲取。',
    effect: { maxHpBonus: 55, lifestealPct: 0.04 },
  },
  {
    id: 'prism_lens',
    name: '星渊折射棱镜',
    icon: '💎',
    rarity: 'epic',
    color: '#67e8f9',
    desc: '双人元素连携技（熔星/星火/圣光炮）伤害额外 +35%，共鸣积攒 +25%。',
    effect: { comboDamagePct: 0.35, resonanceRatePct: 0.25 },
  },
  {
    id: 'obsidian_aegis',
    name: '黑曜熔核护符',
    icon: '🛡',
    rarity: 'epic',
    color: '#fb923c',
    desc: '双主角最大生命值 +70，进入战斗或切换区域获得 45 点星能护盾。',
    effect: { maxHpBonus: 70, shieldBonus: 45 },
  },
  {
    id: 'gale_feather',
    name: '苍穹疾风之羽',
    icon: '🪶',
    rarity: 'rare',
    color: '#a7f3d0',
    desc: '瞬步/闪现冷却缩短 25%，移动速度 +12%。',
    effect: { dashCooldownPct: 0.25, speedPct: 0.12 },
  },
  {
    id: 'eclipse_crown',
    name: '日月同辉王冠',
    icon: '👑',
    rarity: 'legendary',
    color: '#c084fc',
    desc: '传奇遗物：全队攻击 +25%，暴击率 +12%，双人合体奥义充能效率 +40%。',
    effect: { attackPct: 0.25, critBonus: 0.12, resonanceRatePct: 0.4 },
  },
  {
    id: 'sylvan_seed',
    name: '古树复苏圣种',
    icon: '🌱',
    rarity: 'legendary',
    color: '#4ade80',
    desc: '击败希尔瓦诺斯的馈赠：最大生命 +90，攻击附带 5% 吸血，技能急速 +12%。',
    effect: { maxHpBonus: 90, lifestealPct: 0.05, skillHastePct: 0.12 },
  },
  {
    id: 'leviathan_pearl',
    name: '星潮利维坦宝珠',
    icon: '🔮',
    rarity: 'legendary',
    color: '#22d3ee',
    desc: '击败塔拉萨的馈赠：元素连携伤害 +45%，技能急速 +20%，护盾 +40。',
    effect: { comboDamagePct: 0.45, skillHastePct: 0.2, shieldBonus: 40 },
  },
  {
    id: 'vulcan_core',
    name: '熔炉霸主炽核',
    icon: '🔥',
    rarity: 'legendary',
    color: '#f97316',
    desc: '击败沃尔坎的馈赠：全队攻击 +30%，暴击率 +15%，最大生命 +60。',
    effect: { attackPct: 0.3, critBonus: 0.15, maxHpBonus: 60 },
  },
  {
    id: 'astral_sigil',
    name: '虚空星界神印',
    icon: '✦',
    rarity: 'legendary',
    color: '#e879f9',
    desc: '击败艾瑟里昂的至高荣耀：全属性大幅跃升！',
    effect: { attackPct: 0.4, maxHpBonus: 120, critBonus: 0.18, skillHastePct: 0.25, resonanceRatePct: 0.5 },
  },
];

export function getRelicById(id: string): RelicDef | undefined {
  return RELICS.find((r) => r.id === id);
}

export interface UpgradeTrack {
  key: keyof UpgradeLevels;
  name: string;
  icon: string;
  desc: string;
  maxLevel: number;
  baseCost: number;
  costStep: number;
}

export const UPGRADE_TRACKS: UpgradeTrack[] = [
  {
    key: 'vitality',
    name: '生命星泉',
    icon: '❤',
    desc: '每级提升双主角最大生命值 +30',
    maxLevel: 6,
    baseCost: 45,
    costStep: 35,
  },
  {
    key: 'sunblade',
    name: '烈阳锻锋',
    icon: '⚔',
    desc: '每级提升索拉里斯攻击力 +18%',
    maxLevel: 6,
    baseCost: 50,
    costStep: 40,
  },
  {
    key: 'starweave',
    name: '星辉织韵',
    icon: '✦',
    desc: '每级提升露娜拉法术伤害 +18% 与技能急速 +6%',
    maxLevel: 6,
    baseCost: 50,
    costStep: 40,
  },
  {
    key: 'harmony',
    name: '双契共鸣',
    icon: '☯',
    desc: '每级提升双人连携伤害 +20% 与奥义充能 +15%',
    maxLevel: 5,
    baseCost: 60,
    costStep: 45,
  },
  {
    key: 'aegis',
    name: '苍穹圣佑',
    icon: '🛡',
    desc: '每级提升暴击率 +5% 并获得开局护盾 +20',
    maxLevel: 5,
    baseCost: 55,
    costStep: 45,
  },
];

export function getUpgradeCost(track: UpgradeTrack, currentLevel: number): number {
  return track.baseCost + currentLevel * track.costStep;
}

const SAVE_KEY = 'aetherbound_twin_realms_save_v1';

export function createFreshSave(): SaveData {
  return {
    version: 1,
    timestamp: Date.now(),
    shards: 60,
    relicIds: [],
    upgrades: {
      vitality: 0,
      sunblade: 0,
      starweave: 0,
      harmony: 0,
      aegis: 0,
    },
    defeatedBosses: [],
    openedChests: [],
    solvedPuzzles: [],
    currentBiome: 'sanctum',
    playTimeSeconds: 0,
    totalKills: 0,
    synergyCombos: 0,
  };
}

export function loadSaveData(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SaveData;
    if (!parsed || parsed.version !== 1) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeSaveData(data: SaveData): void {
  try {
    data.timestamp = Date.now();
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota issues
  }
}

export function clearSaveData(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // Ignore
  }
}
