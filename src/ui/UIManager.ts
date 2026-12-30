import { BiomeId } from '../engine/types';
import { QualityPreset } from '../engine/WebGLRenderer';
import { GameEngine, HudSnapshot } from '../game/GameEngine';
import { getRelicById, getUpgradeCost, UPGRADE_TRACKS } from '../world/relics';

declare global {
  interface Window {
    aetherDesktop?: {
      isDesktop: boolean;
      platform: string;
      arch: string;
      toggleFullscreen: () => void;
      quitApp: () => void;
    };
  }
}

interface HudDomRefs {
  solCard: HTMLElement;
  solName: HTMLElement;
  solTag: HTMLElement;
  solHpFill: HTMLElement;
  solShFill: HTMLElement;
  solSk1: HTMLElement;
  solSk2: HTMLElement;

  lunCard: HTMLElement;
  lunName: HTMLElement;
  lunTag: HTMLElement;
  lunHpFill: HTMLElement;
  lunShFill: HTMLElement;
  lunSk1: HTMLElement;
  lunSk2: HTMLElement;

  biomeName: HTMLElement;
  shardCount: HTMLElement;
  perfBadge: HTMLElement;
  forgeBtn: HTMLElement;
  modeBtn: HTMLElement;

  bossWrap: HTMLElement;
  bossName: HTMLElement;
  bossPhase: HTMLElement;
  bossHpFill: HTMLElement;
  bossArmorTrack: HTMLElement;
  bossArmorFill: HTMLElement;

  bannerEl: HTMLElement;
  bannerTitle: HTMLElement;
  bannerSub: HTMLElement;
  toastStack: HTMLElement;

  resBox: HTMLElement;
  resTitle: HTMLElement;
  resPct: HTMLElement;
  resFill: HTMLElement;

  questTitle: HTMLElement;
  questList: HTMLElement;
  modalSlot: HTMLElement;
}

/**
 * Zero-Reflow Retained DOM UIManager.
 * Mounts gameplay HUD skeleton ONCE and patches only transform:scaleX() & textContent
 * so live combat produces ZERO HTML parsing, ZERO image reloads, and ZERO layout reflows.
 */
export class UIManager {
  private mountedMode: 'none' | 'title' | 'hud' = 'none';
  private hudRefs: HudDomRefs | null = null;
  private lastModalKey = '';
  private lastToastKey = '';
  private lastQuestKey = '';
  private lastTitleKey = '';

  constructor(private root: HTMLElement, private engine: GameEngine) {
    this.root.addEventListener('click', this.handleClick);
  }

  private handleClick = (e: MouseEvent): void => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    const arg = target.dataset.arg || '';

    switch (action) {
      case 'start-coop':
        this.engine.startNewGame('coop_auto');
        break;
      case 'start-solo':
        this.engine.startNewGame('solo_ai');
        break;
      case 'continue':
        this.engine.continueGame();
        break;
      case 'resume':
        this.engine.setScreen('playing');
        break;
      case 'pause':
        this.engine.setScreen('paused');
        break;
      case 'open-map':
        this.engine.setScreen('map');
        break;
      case 'open-forge':
        this.engine.setScreen('forge');
        break;
      case 'to-title':
        this.engine.setScreen('title');
        break;
      case 'toggle-mode':
        this.engine.setControlScheme(this.engine.input.controlScheme === 'solo_ai' ? 'coop_auto' : 'solo_ai');
        break;
      case 'toggle-mute':
        this.engine.toggleMute();
        break;
      case 'set-quality':
        this.engine.setQuality(arg as QualityPreset);
        break;
      case 'fullscreen':
        if (window.aetherDesktop) {
          window.aetherDesktop.toggleFullscreen();
        } else if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen?.().catch(() => {});
        } else {
          document.exitFullscreen?.().catch(() => {});
        }
        break;
      case 'next-dialogue':
        this.engine.advanceDialogue();
        break;
      case 'buy-upgrade':
        this.engine.buyUpgrade(arg as keyof HudSnapshot['upgrades']);
        break;
      case 'travel':
        this.engine.fastTravel(arg as BiomeId);
        break;
      case 'revive-sanctum':
        this.engine.reviveAtSanctum();
        break;
      case 'quit-app':
        window.aetherDesktop?.quitApp();
        break;
    }
  };

  public render(snap: HudSnapshot): void {
    if (snap.screen === 'title') {
      const tKey = `${snap.hasSave}|${snap.defeatedBosses.length}|${snap.muted}|${snap.connectedPads}|${snap.backendName}|${snap.quality}`;
      if (this.mountedMode === 'title' && tKey === this.lastTitleKey) return;
      this.mountedMode = 'title';
      this.hudRefs = null;
      this.lastTitleKey = tKey;
      this.root.innerHTML = this.renderTitle(snap);
      return;
    }

    if (this.mountedMode !== 'hud' || !this.hudRefs) {
      this.mountHudSkeleton(snap);
    }
    this.patchHud(snap);
  }

  private mountHudSkeleton(snap: HudSnapshot): void {
    this.mountedMode = 'hud';
    this.lastModalKey = '__init__';
    this.lastToastKey = '__init__';
    this.lastQuestKey = '__init__';

    const g1 = this.engine.input.getGlyphs(snap.p1Brand, false);
    const g2 = this.engine.input.getGlyphs(snap.p2Brand, true);

    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hero-card" id="h-sol-card">
          <img class="hero-avatar" src="./assets/portrait_solaris.jpg" alt="Solaris" />
          <div class="hero-meta">
            <div class="hero-name-row">
              <span id="h-sol-name">☀ 索拉里斯</span>
              <span class="tag-badge" id="h-sol-tag">P1</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill-hp" id="h-sol-hp"></div>
              <div class="bar-fill-shield" id="h-sol-sh"></div>
            </div>
            <div class="skills-row">
              <span class="skill-pill ready" id="h-sol-sk1"></span>
              <span class="skill-pill ready" id="h-sol-sk2"></span>
            </div>
          </div>
        </div>

        <div class="hud-center-top">
          <div class="biome-pill">
            <span id="h-biome-name"></span>
            <span class="shard-count" id="h-shards"></span>
            <span style="color:#67e8f9;font-size:11px;" id="h-perf"></span>
          </div>
          <div class="quick-actions pointer-on">
            <button class="btn btn-sm" data-action="open-map">🗺 星图 (M)</button>
            <button class="btn btn-sm" data-action="open-forge" id="h-forge-btn">⚒ 锻造/遗物</button>
            <button class="btn btn-sm" data-action="toggle-mode" id="h-mode-btn"></button>
            <button class="btn btn-sm" data-action="pause">☰ 菜单 (Esc)</button>
          </div>
          <div class="boss-bar-wrap" id="h-boss-wrap" style="display:none;">
            <div class="boss-header">
              <span id="h-boss-name"></span>
              <span id="h-boss-phase"></span>
            </div>
            <div class="boss-hp-track">
              <div class="boss-hp-fill" id="h-boss-hp"></div>
            </div>
            <div class="boss-armor-track" id="h-boss-armor-track">
              <div class="boss-armor-fill" id="h-boss-armor"></div>
            </div>
          </div>
        </div>

        <div class="hero-card lunara" id="h-lun-card">
          <img class="hero-avatar" src="./assets/portrait_lunara.jpg" alt="Lunara" />
          <div class="hero-meta">
            <div class="hero-name-row">
              <span id="h-lun-name">☽ 露娜拉</span>
              <span class="tag-badge p2" id="h-lun-tag">P2</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill-hp lunara" id="h-lun-hp"></div>
              <div class="bar-fill-shield" id="h-lun-sh"></div>
            </div>
            <div class="skills-row">
              <span class="skill-pill ready" id="h-lun-sk1"></span>
              <span class="skill-pill ready" id="h-lun-sk2"></span>
            </div>
          </div>
        </div>
      </div>

      <div class="area-banner" id="h-banner" style="display:none;">
        <h2 id="h-banner-title"></h2>
        <p id="h-banner-sub"></p>
      </div>
      <div class="toast-stack" id="h-toasts"></div>

      <div class="hud-bottom">
        <div class="controls-mini">
          <div><strong style="color:#fde047;">P1 烈阳:</strong> WASD/左摇杆 · 攻击 <span class="kbd">${g1.attack}</span> · 瞬步 <span class="kbd">${g1.dash}</span> · 交互 <span class="kbd">${g1.interact}</span></div>
          <div><strong style="color:#67e8f9;">P2 星辉:</strong> 方向键/2P手柄 · 攻击 <span class="kbd">${g2.attack}</span> · 闪现 <span class="kbd">${g2.dash}</span> · 召唤 <span class="kbd">G</span></div>
          <div style="color:#c4b5fd;margin-top:2px;">💡 霜环+烈阳斩=熔星爆破 ｜ 星光射中圣盾=折射圣光炮</div>
        </div>

        <div class="resonance-box" id="h-res-box">
          <div class="resonance-label">
            <span id="h-res-title">☀☽ 双人合体奥义 · 日月同辉</span>
            <span id="h-res-pct" style="color:#67e8f9;"></span>
          </div>
          <div class="resonance-track">
            <div class="resonance-fill" id="h-res-fill"></div>
          </div>
        </div>

        <div class="quest-mini">
          <h4 id="h-quest-title"></h4>
          <div id="h-quest-list"></div>
        </div>
      </div>

      <div id="h-modal-slot"></div>
    `;

    const q = (id: string) => this.root.querySelector<HTMLElement>(`#${id}`)!;
    this.hudRefs = {
      solCard: q('h-sol-card'),
      solName: q('h-sol-name'),
      solTag: q('h-sol-tag'),
      solHpFill: q('h-sol-hp'),
      solShFill: q('h-sol-sh'),
      solSk1: q('h-sol-sk1'),
      solSk2: q('h-sol-sk2'),
      lunCard: q('h-lun-card'),
      lunName: q('h-lun-name'),
      lunTag: q('h-lun-tag'),
      lunHpFill: q('h-lun-hp'),
      lunShFill: q('h-lun-sh'),
      lunSk1: q('h-lun-sk1'),
      lunSk2: q('h-lun-sk2'),
      biomeName: q('h-biome-name'),
      shardCount: q('h-shards'),
      perfBadge: q('h-perf'),
      forgeBtn: q('h-forge-btn'),
      modeBtn: q('h-mode-btn'),
      bossWrap: q('h-boss-wrap'),
      bossName: q('h-boss-name'),
      bossPhase: q('h-boss-phase'),
      bossHpFill: q('h-boss-hp'),
      bossArmorTrack: q('h-boss-armor-track'),
      bossArmorFill: q('h-boss-armor'),
      bannerEl: q('h-banner'),
      bannerTitle: q('h-banner-title'),
      bannerSub: q('h-banner-sub'),
      toastStack: q('h-toasts'),
      resBox: q('h-res-box'),
      resTitle: q('h-res-title'),
      resPct: q('h-res-pct'),
      resFill: q('h-res-fill'),
      questTitle: q('h-quest-title'),
      questList: q('h-quest-list'),
      modalSlot: q('h-modal-slot'),
    };
  }

  private patchHud(snap: HudSnapshot): void {
    const r = this.hudRefs;
    if (!r) return;

    const sol = snap.heroes[0];
    const lun = snap.heroes[1];
    const g1 = this.engine.input.getGlyphs(snap.p1Brand, false);
    const g2 = this.engine.input.getGlyphs(snap.p2Brand, true);

    // Hero 1 Solaris (GPU scaleX, zero reflow)
    r.solCard.classList.toggle('downed', sol.downed);
    r.solName.textContent = sol.downed ? '☀ 索拉里斯 (倒地)' : '☀ 索拉里斯';
    r.solTag.textContent = `${sol.aiControlled ? 'AI' : 'P1'} · ${Math.ceil(sol.hp)}/${sol.maxHp}`;
    r.solHpFill.style.transform = `scaleX(${Math.max(0, Math.min(1, sol.hp / sol.maxHp))})`;
    r.solShFill.style.transform = `scaleX(${Math.max(0, Math.min(1, sol.status.shield / sol.maxHp))})`;
    r.solSk1.className = `skill-pill ${sol.skill1Cooldown <= 0 ? 'ready' : 'cooling'}`;
    r.solSk1.innerHTML = `<span class="kbd">${g1.skill1}</span> 旋斩 ${sol.skill1Cooldown > 0 ? `${Math.ceil(sol.skill1Cooldown)}s` : ''}`;
    r.solSk2.className = `skill-pill ${sol.skill2Cooldown <= 0 ? 'ready' : 'cooling'}`;
    r.solSk2.innerHTML = `<span class="kbd">${g1.skill2}</span> 圣盾 ${sol.skill2Cooldown > 0 ? `${Math.ceil(sol.skill2Cooldown)}s` : ''}`;

    // Hero 2 Lunara
    r.lunCard.classList.toggle('downed', lun.downed);
    r.lunName.textContent = lun.downed ? '☽ 露娜拉 (倒地)' : '☽ 露娜拉';
    r.lunTag.textContent = `${lun.aiControlled ? 'AI 协战' : 'P2'} · ${Math.ceil(lun.hp)}/${lun.maxHp}`;
    r.lunHpFill.style.transform = `scaleX(${Math.max(0, Math.min(1, lun.hp / lun.maxHp))})`;
    r.lunShFill.style.transform = `scaleX(${Math.max(0, Math.min(1, lun.status.shield / lun.maxHp))})`;
    r.lunSk1.className = `skill-pill ${lun.skill1Cooldown <= 0 ? 'ready' : 'cooling'}`;
    r.lunSk1.innerHTML = `<span class="kbd">${g2.skill1}</span> 霜环 ${lun.skill1Cooldown > 0 ? `${Math.ceil(lun.skill1Cooldown)}s` : ''}`;
    r.lunSk2.className = `skill-pill ${lun.skill2Cooldown <= 0 ? 'ready' : 'cooling'}`;
    r.lunSk2.innerHTML = `<span class="kbd">${g2.skill2}</span> 星链 ${lun.skill2Cooldown > 0 ? `${Math.ceil(lun.skill2Cooldown)}s` : ''}`;

    // Top Center Info & Telemetry
    r.biomeName.textContent = snap.biomeName;
    r.shardCount.textContent = `✦ ${snap.shards}`;
    r.perfBadge.textContent = `${snap.backendName} · ${snap.fps} FPS (${snap.renderMs.toFixed(1)}ms)`;
    r.forgeBtn.textContent = `⚒ 锻造/遗物 (${snap.relicIds.length})`;
    r.modeBtn.textContent = snap.controlScheme === 'solo_ai' ? '🤖 单人+AI' : '👥 双人模式';

    // Boss Bar
    if (snap.activeBoss) {
      r.bossWrap.style.display = 'block';
      r.bossName.textContent = `☠ ${snap.activeBoss.name}`;
      r.bossPhase.textContent = `阶段 ${['I', 'II', 'III'][snap.activeBoss.phase - 1] || 'I'} · ${Math.max(0, Math.ceil(snap.activeBoss.hp))}/${snap.activeBoss.maxHp}`;
      r.bossHpFill.style.transform = `scaleX(${Math.max(0, snap.activeBoss.hp / snap.activeBoss.maxHp)})`;
      if (snap.activeBoss.maxArmor > 0) {
        r.bossArmorTrack.style.display = 'block';
        r.bossArmorFill.style.transform = `scaleX(${Math.max(0, snap.activeBoss.armor / snap.activeBoss.maxArmor)})`;
      } else {
        r.bossArmorTrack.style.display = 'none';
      }
    } else {
      r.bossWrap.style.display = 'none';
    }

    // Area Banner
    if (snap.banner) {
      r.bannerEl.style.display = 'block';
      r.bannerEl.style.opacity = `${snap.banner.alpha}`;
      r.bannerTitle.style.color = snap.banner.color;
      r.bannerTitle.textContent = snap.banner.title;
      r.bannerSub.textContent = snap.banner.subtitle;
    } else {
      r.bannerEl.style.display = 'none';
    }

    // Toasts (only update when IDs change)
    const toastKey = snap.toasts.map((t) => t.id).join(',');
    if (toastKey !== this.lastToastKey) {
      this.lastToastKey = toastKey;
      r.toastStack.innerHTML = snap.toasts
        .map((t) => `<div class="toast-item" style="color:${t.color};">${t.text}</div>`)
        .join('');
    }

    // Resonance Gauge
    const ready = snap.resonance >= 100;
    r.resBox.classList.toggle('ready', ready);
    r.resTitle.style.color = ready ? '#fde047' : '#e2e8f0';
    r.resPct.textContent = ready ? `按 ${g1.ultimate} 释放！` : `${Math.floor(snap.resonance)}%`;
    r.resFill.style.transform = `scaleX(${Math.max(0, Math.min(1, snap.resonance / 100))})`;

    // Quest List (only update when progress changes)
    const qKey = snap.defeatedBosses.join(',');
    if (qKey !== this.lastQuestKey) {
      this.lastQuestKey = qKey;
      r.questTitle.textContent = `📜 主线征程 (${snap.defeatedBosses.length}/4 守护者)`;
      r.questList.innerHTML = snap.quests
        .map(
          (q) => `<div class="quest-row ${q.completed ? 'done' : ''}"><span>${q.title}</span><span>${q.progressText}</span></div>`
        )
        .join('');
    }

    // Modal Slot (only update when modal screen or its specific content changes)
    const mKey =
      snap.screen === 'playing'
        ? 'playing'
        : `${snap.screen}|${snap.dialogueIndex}|${snap.shards}|${snap.relicIds.length}|${snap.upgrades.vitality},${snap.upgrades.sunblade},${snap.upgrades.starweave},${snap.upgrades.harmony},${snap.upgrades.aegis}|${snap.controlScheme}|${snap.muted}|${snap.quality}|${snap.defeatedBosses.join(',')}`;
    if (mKey !== this.lastModalKey) {
      this.lastModalKey = mKey;
      if (snap.screen === 'playing') r.modalSlot.innerHTML = '';
      else if (snap.screen === 'dialogue') r.modalSlot.innerHTML = this.renderDialogue(snap);
      else if (snap.screen === 'forge') r.modalSlot.innerHTML = this.renderForgeModal(snap);
      else if (snap.screen === 'map') r.modalSlot.innerHTML = this.renderMapModal(snap);
      else if (snap.screen === 'paused') r.modalSlot.innerHTML = this.renderPauseModal(snap);
      else if (snap.screen === 'victory') r.modalSlot.innerHTML = this.renderVictoryModal(snap);
      else if (snap.screen === 'gameover') r.modalSlot.innerHTML = this.renderGameOverModal(snap);
    }
  }

  private renderTitle(snap: HudSnapshot): string {
    const padMsg =
      snap.connectedPads >= 2
        ? `已检测到 ${snap.connectedPads} 支手柄 · 双人原生即插即玩`
        : snap.connectedPads === 1
        ? `已检测到 1 支手柄 · 支持手柄+键盘双人或单人AI`
        : `免驱支持 PS5 / Xbox / Switch 双手柄 & 双人键盘`;

    return `
      <div class="title-screen pointer-on">
        <div class="title-bg" style="background-image:url('./assets/title_key_art.jpg');"></div>
        <div class="title-scrim"></div>

        <div class="title-top">
          <div class="brand-pill">
            <img src="./assets/app_icon.jpg" alt="icon" />
            <span>AETHERBOUND v2.0 · ${snap.backendName} · macOS INTEL i5 OPTIMIZED</span>
          </div>
          <div class="pad-status-chip">
            <span class="dot-live"></span>
            <span>🎮 ${padMsg}</span>
          </div>
        </div>

        <div class="title-center">
          <div class="game-eyebrow">AETHERBOUND : TWIN REALMS · V2.0 GPU EDITION</div>
          <h1 class="game-title">苍穹之契：双界秘境</h1>
          <p class="game-subtitle">
            烈阳剑圣「索拉里斯」与星辉织法者「露娜拉」并肩踏入四大奇幻生态秘境。
            全新 WebGL2 GPU 着色器管线 × 全手绘无缝贴图与立绘 × 零GC粒子物理，专为 Intel Mac 打造极致 60FPS 商业级双人冒险！
          </p>
          <div class="title-actions">
            ${
              snap.hasSave
                ? `<button class="btn btn-primary" data-action="continue">✦ 继续冒险旅程（已击败 ${snap.defeatedBosses.length}/4 守护者）</button>`
                : ''
            }
            <button class="btn ${snap.hasSave ? 'btn-cyan' : 'btn-primary'}" data-action="start-coop">
              👥 开启双人协作冒险（双手柄 / 双键盘 / 随时热加入）
            </button>
            <button class="btn" data-action="start-solo">
              🤖 单人 + 智能 AI 伙伴模式（按 C 随时切换主角）
            </button>
            <div style="display:flex;gap:10px;">
              <button class="btn btn-sm" style="flex:1;" data-action="fullscreen">⛶ 全屏切换</button>
              <button class="btn btn-sm" style="flex:1;" data-action="toggle-mute">${snap.muted ? '🔇 音效已静音' : '🔊 音效已开启'}</button>
              ${window.aetherDesktop ? '<button class="btn btn-sm" data-action="quit-app">退出游戏</button>' : ''}
            </div>
          </div>
        </div>

        <div class="title-footer">
          <div class="feature-chips">
            <span class="feature-chip">⚡ WebGL2 GPU 24光源实时着色器</span>
            <span class="feature-chip">🎨 全手绘无缝地表与 Hades 风格立绘</span>
            <span class="feature-chip">🌈 熔星爆破 / 星火风暴 / 折射圣光炮</span>
            <span class="feature-chip">🎮 原生双游戏手柄震动支持</span>
          </div>
          <div>v2.0.0 · WebGL2 Zero-GC Engine</div>
        </div>
      </div>
    `;
  }

  private renderDialogue(snap: HudSnapshot): string {
    const line = snap.dialogue[snap.dialogueIndex];
    if (!line) return '';
    return `
      <div class="dialogue-overlay pointer-on" data-action="next-dialogue">
        <div class="dialogue-box">
          <img class="dialogue-portrait" src="${line.portrait}" alt="${line.speaker}" />
          <div class="dialogue-body">
            <div class="dialogue-speaker" style="color:${line.color};">${line.speaker}</div>
            <div class="dialogue-text">${line.text}</div>
            <div class="dialogue-next">点击或按 [F / 攻击键 / 手柄 △] 继续 (${snap.dialogueIndex + 1}/${snap.dialogue.length}) ▸</div>
          </div>
        </div>
      </div>
    `;
  }

  private renderForgeModal(snap: HudSnapshot): string {
    const tracksHtml = UPGRADE_TRACKS.map((t) => {
      const lvl = snap.upgrades[t.key];
      const maxed = lvl >= t.maxLevel;
      const cost = getUpgradeCost(t, lvl);
      return `
        <div class="upgrade-card">
          <div class="upgrade-card-top">
            <span>${t.icon} ${t.name}</span>
            <span style="color:#fde047;">Lv.${lvl} / ${t.maxLevel}</span>
          </div>
          <div class="desc-muted">${t.desc}</div>
          <button class="btn btn-sm ${!maxed && snap.shards >= cost ? 'btn-primary' : ''}" data-action="buy-upgrade" data-arg="${t.key}" ${maxed ? 'disabled' : ''}>
            ${maxed ? '✦ 已达最高星阶' : `消耗 ${cost} ✦ 星辉碎片强化`}
          </button>
        </div>
      `;
    }).join('');

    const relicsHtml =
      snap.relicIds.length === 0
        ? '<p class="desc-muted">尚未收集遗物。探索秘境宝箱、解开双人协作机关或击败守护者即可获得强力传奇遗物！</p>'
        : snap.relicIds
            .map((id) => {
              const r = getRelicById(id);
              if (!r) return '';
              return `
                <div class="relic-card" style="border-color:${r.color};">
                  <div class="upgrade-card-top">
                    <span style="color:${r.color};">${r.icon} ${r.name}</span>
                    <span style="font-size:11px;text-transform:uppercase;color:${r.color};">${r.rarity}</span>
                  </div>
                  <div class="desc-muted">${r.desc}</div>
                </div>
              `;
            })
            .join('');

    return `
      <div class="modal-backdrop pointer-on">
        <div class="modal-card">
          <div class="modal-header">
            <h2>⚒ 星核锻造祭坛 & 遗物圣典</h2>
            <div style="display:flex;align-items:center;gap:14px;">
              <span class="shard-count" style="font-size:18px;">✦ ${snap.shards} 星辉碎片</span>
              <button class="btn btn-sm" data-action="resume">关闭 (Esc)</button>
            </div>
          </div>
          <h3 style="margin-bottom:10px;color:#7dd3fc;">双主角共鸣锻造</h3>
          <div class="grid-2" style="margin-bottom:22px;">${tracksHtml}</div>
          <h3 style="margin-bottom:10px;color:#c4b5fd;">已收集星辉遗物 (${snap.relicIds.length})</h3>
          <div class="grid-2">${relicsHtml}</div>
        </div>
      </div>
    `;
  }

  private renderMapModal(snap: HudSnapshot): string {
    const def = new Set(snap.defeatedBosses);
    const threeDone = def.has('glade') && def.has('sunken') && def.has('ember');
    const realms: Array<{ id: BiomeId; title: string; color: string; desc: string; status: string; locked?: boolean }> = [
      {
        id: 'sanctum',
        title: '✦ 星辉圣殿 · 双界枢纽',
        color: '#fde047',
        desc: '安全据点、长老对话、星核锻造升级与双人新手试炼机关。',
        status: snap.biomeId === 'sanctum' ? '当前位置' : '随时传送',
      },
      {
        id: 'glade',
        title: 'Ⅰ. 精灵微光秘林',
        color: '#34d399',
        desc: '双人日月符阵机关 · Boss：荆棘古树守望者 希尔瓦诺斯',
        status: def.has('glade') ? '已净化 ✓' : '待探索',
      },
      {
        id: 'sunken',
        title: 'Ⅱ. 沉没星渊遗迹',
        color: '#38bdf8',
        desc: '星光桥与棱镜折射机关 · Boss：深渊星潮利维坦 塔拉萨',
        status: def.has('sunken') ? '已净化 ✓' : '待探索',
      },
      {
        id: 'ember',
        title: 'Ⅲ. 炽焰熔炉神殿',
        color: '#fb923c',
        desc: '冰封熔岩渡河与烈阳火盆 · Boss：黑曜熔核巨像 沃尔坎',
        status: def.has('ember') ? '已净化 ✓' : '待探索',
      },
      {
        id: 'astral',
        title: '终章 · 星界苍穹圣域',
        color: '#c084fc',
        desc: '三阶段终极对决 · Boss：虚空日蚀君主 艾瑟里昂',
        status: def.has('astral') ? '已通关 ★' : threeDone ? '封印已解！' : '需先击败前三境守护者',
        locked: !threeDone,
      },
    ];

    return `
      <div class="modal-backdrop pointer-on">
        <div class="modal-card">
          <div class="modal-header">
            <h2>🗺 双界星图 · 快速传送</h2>
            <button class="btn btn-sm" data-action="resume">返回冒险 (M / Esc)</button>
          </div>
          <div class="grid-2">
            ${realms
              .map(
                (r) => `
                <div class="realm-card" style="border-color:${r.locked ? 'rgba(148,163,184,0.2)' : r.color};opacity:${r.locked ? 0.65 : 1};">
                  <div class="upgrade-card-top">
                    <span style="color:${r.color};">${r.title}</span>
                    <span style="font-size:12px;color:#e2e8f0;">${r.status}</span>
                  </div>
                  <div class="desc-muted">${r.desc}</div>
                  <button class="btn btn-sm ${!r.locked ? 'btn-cyan' : ''}" data-action="travel" data-arg="${r.id}" ${r.locked ? 'disabled' : ''}>
                    ${r.locked ? '🔒 尚未解锁' : snap.biomeId === r.id ? '↻ 重置并传送到此区域' : '✦ 立即传送'}
                  </button>
                </div>
              `
              )
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  private renderPauseModal(snap: HudSnapshot): string {
    return `
      <div class="modal-backdrop pointer-on">
        <div class="modal-card">
          <div class="modal-header">
            <h2>☰ 游戏暂停 · Intel i5 性能设置 & 手柄指南</h2>
            <button class="btn btn-primary btn-sm" data-action="resume">继续游戏 (Esc)</button>
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:16px;">
            <button class="btn btn-sm btn-cyan" data-action="toggle-mode">
              切换模式：${snap.controlScheme === 'solo_ai' ? '当前单人+AI（切双人）' : '当前双人协作（切单人AI）'}
            </button>
            <button class="btn btn-sm" data-action="toggle-mute">${snap.muted ? '🔇 取消静音' : '🔊 静音切换'}</button>
            <button class="btn btn-sm" data-action="fullscreen">⛶ 全屏切换</button>
            <button class="btn btn-sm" data-action="open-map">🗺 星图</button>
            <button class="btn btn-sm" data-action="open-forge">⚒ 锻造</button>
            <button class="btn btn-sm" data-action="to-title">返回主标题</button>
          </div>

          <div style="margin-bottom:18px;padding:12px 14px;border-radius:12px;background:rgba(15,23,42,0.85);border:1px solid rgba(56,189,248,0.35);">
            <div style="font-size:13px;font-weight:800;color:#67e8f9;margin-bottom:8px;">
              ⚡ Intel Mac i5 画质与渲染管线调优（当前：${snap.backendName}）
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="btn btn-sm ${snap.quality === 'performance' ? 'btn-primary' : ''}" data-action="set-quality" data-arg="performance">🔋 i5 极速节能 (0.85x · 10光源)</button>
              <button class="btn btn-sm ${snap.quality === 'balanced' ? 'btn-primary' : ''}" data-action="set-quality" data-arg="balanced">⚡ Intel i5 均衡推荐 (1.15x · 16光源)</button>
              <button class="btn btn-sm ${snap.quality === 'ultra' ? 'btn-primary' : ''}" data-action="set-quality" data-arg="ultra">✨ 极致光影 (1.5x · 24光源)</button>
            </div>
          </div>

          <h3 style="color:#fde047;margin-bottom:8px;">🎮 双人游戏手柄 / 键盘键位说明</h3>
          <div class="grid-2">
            <div class="upgrade-card">
              <div class="upgrade-card-top" style="color:#fde047;">☀ P1 烈阳剑圣 · 索拉里斯</div>
              <div class="desc-muted">
                • 移动：左摇杆 / WASD<br/>
                • 三段剑技：X(□) / RT(R2) / J / 鼠标左键<br/>
                • 烈阳瞬步(无敌帧)：A(✕) / B(○) / Space / K<br/>
                • 技能1 炽阳旋斩(聚怪+灼烧)：LB(L1) / Q<br/>
                • 技能2 晨曦圣盾(格挡弹反+折射光炮)：RB(R1) / E<br/>
                • 交互：Y(△) / F ｜ 合体奥义：LT+RT / R ｜ 召唤伙伴：十字键上 / G
              </div>
            </div>
            <div class="upgrade-card">
              <div class="upgrade-card-top" style="color:#67e8f9;">☽ P2 星辉织法者 · 露娜拉</div>
              <div class="desc-muted">
                • 移动：2P手柄左摇杆 / 方向键 ↑↓←→<br/>
                • 三连星光弹：X(□) / RT(R2) / 小键盘1 / 逗号(,)<br/>
                • 星辉闪现(无敌帧)：A(✕) / B(○) / 小键盘2 / 句号(.)<br/>
                • 技能1 寒星霜环(冻结敌人+冰封熔岩)：LB(L1) / 分号(;)<br/>
                • 技能2 牵引星链(拉怪+远程触发棱镜)：RB(R1) / 引号(')<br/>
                • 交互：Y(△) / Enter ｜ 合体奥义：LT+RT / 右Shift
              </div>
            </div>
          </div>

          <h3 style="color:#c4b5fd;margin-top:18px;margin-bottom:6px;">⚡ 双人元素连携技宝典</h3>
          <div class="synergy-grid">
            <div class="synergy-card">
              <strong style="color:#fb923c;">🔥 熔星爆破</strong><br/>
              露娜拉释放「寒星霜环」冻结敌人后，索拉里斯挥剑命中即可引爆巨额范围熔星伤害！
            </div>
            <div class="synergy-card">
              <strong style="color:#c084fc;">⚡ 星火风暴</strong><br/>
              索拉里斯「炽阳旋斩」点燃敌人后，露娜拉星光法术命中将触发连锁电火风暴！
            </div>
            <div class="synergy-card">
              <strong style="color:#67e8f9;">🌈 折射圣光炮</strong><br/>
              索拉里斯举起「晨曦圣盾」时，露娜拉将星光弹射向圣盾即可折射出贯穿全屏的超强破甲光炮！
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private renderVictoryModal(snap: HudSnapshot): string {
    const mins = Math.floor(snap.playTimeSeconds / 60);
    const secs = Math.floor(snap.playTimeSeconds % 60);
    return `
      <div class="modal-backdrop pointer-on">
        <div class="modal-card" style="text-align:center;">
          <div style="font-size:13px;letter-spacing:0.3em;color:#fde047;margin-bottom:8px;">AETHERBOUND : TWIN REALMS</div>
          <h2 style="font-size:34px;color:#fef08a;margin-bottom:12px;">🏆 苍穹之契 · 圆满凯旋！</h2>
          <p class="desc-muted" style="max-width:600px;margin:0 auto 18px;font-size:15px;">
            虚空日蚀君主艾瑟里昂已被烈阳与星辉的共鸣彻底净化。四大秘境重归生机，你们的传奇将铭刻于星界圣殿之巅！
          </p>
          <div class="stat-row">
            <div class="stat-box"><div class="num">${mins}:${secs.toString().padStart(2, '0')}</div><div class="lbl">冒险用时</div></div>
            <div class="stat-box"><div class="num">${snap.totalKills}</div><div class="lbl">击败魔物</div></div>
            <div class="stat-box"><div class="num">${snap.synergyCombos}</div><div class="lbl">双人连携触发</div></div>
            <div class="stat-box"><div class="num">${snap.relicIds.length}</div><div class="lbl">收集传奇遗物</div></div>
          </div>
          <div style="display:flex;justify-content:center;gap:14px;margin-top:20px;">
            <button class="btn btn-primary" data-action="resume">继续自由探索</button>
            <button class="btn" data-action="to-title">返回主菜单</button>
          </div>
        </div>
      </div>
    `;
  }

  private renderGameOverModal(_snap: HudSnapshot): string {
    return `
      <div class="modal-backdrop pointer-on">
        <div class="modal-card" style="text-align:center;max-width:520px;">
          <h2 style="font-size:30px;color:#fb7185;margin-bottom:10px;">💔 双星暂熄</h2>
          <p class="desc-muted" style="margin-bottom:22px;font-size:14px;">
            索拉里斯与露娜拉均已倒下。星辉圣殿正在召回你们的灵光——所有已获得的遗物、星辉碎片与解锁机关均会完整保留！
          </p>
          <div style="display:flex;justify-content:center;gap:12px;">
            <button class="btn btn-primary" data-action="revive-sanctum">✦ 于星辉圣殿满血重生</button>
            <button class="btn" data-action="to-title">返回主菜单</button>
          </div>
        </div>
      </div>
    `;
  }
}
