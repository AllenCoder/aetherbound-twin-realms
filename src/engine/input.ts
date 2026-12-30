import { ControllerBrand, ControlScheme, PlayerInput } from './types';

function detectBrand(id: string): ControllerBrand {
  const lower = id.toLowerCase();
  if (lower.includes('dualsense') || lower.includes('dualshock') || lower.includes('sony') || lower.includes('054c') || lower.includes('playstation')) {
    return 'playstation';
  }
  if (lower.includes('xbox') || lower.includes('microsoft') || lower.includes('045e') || lower.includes('xinput')) {
    return 'xbox';
  }
  if (lower.includes('nintendo') || lower.includes('pro controller') || lower.includes('joy-con') || lower.includes('057e')) {
    return 'switch';
  }
  return 'generic';
}

function applyRadialDeadzone(x: number, y: number, deadzone = 0.18): { x: number; y: number } {
  const mag = Math.hypot(x, y);
  if (mag < deadzone) return { x: 0, y: 0 };
  const norm = Math.min(1, (mag - deadzone) / (1 - deadzone));
  return { x: (x / mag) * norm, y: (y / mag) * norm };
}

function emptyInput(): PlayerInput {
  return {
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
}

export interface ConnectedPadInfo {
  index: number;
  id: string;
  brand: ControllerBrand;
  assignedTo: 'P1' | 'P2' | 'Unassigned';
}

export class InputManager {
  private keysDown = new Set<string>();
  private keysJustPressed = new Set<string>();
  private prevPadButtons: Map<number, boolean[]> = new Map();
  private mousePos = { x: 0, y: 0 };
  private mouseLeftDown = false;
  private mouseLeftPressed = false;
  private mouseRightPressed = false;
  public controlScheme: ControlScheme = 'coop_auto';
  public p1SwapHeroPressed = false;
  public connectedPads: ConnectedPadInfo[] = [];
  public onPadChange: ((pads: ConnectedPadInfo[]) => void) | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('gamepadconnected', this.refreshPads);
    window.addEventListener('gamepaddisconnected', this.refreshPads);
    canvas.addEventListener('mousemove', this.handleMouseMove);
    canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.refreshPads();
  }

  destroy(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('gamepadconnected', this.refreshPads);
    window.removeEventListener('gamepaddisconnected', this.refreshPads);
    this.canvas.removeEventListener('mousemove', this.handleMouseMove);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(code)) {
      e.preventDefault();
    }
    if (!this.keysDown.has(code)) {
      this.keysJustPressed.add(code);
    }
    this.keysDown.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keysDown.clear();
    this.keysJustPressed.clear();
    this.mouseLeftDown = false;
  };

  private handleMouseMove = (e: MouseEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    this.mousePos.x = e.clientX - rect.left;
    this.mousePos.y = e.clientY - rect.top;
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mouseLeftDown = true;
      this.mouseLeftPressed = true;
    } else if (e.button === 2) {
      this.mouseRightPressed = true;
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.mouseLeftDown = false;
  };

  public refreshPads = (): void => {
    const raw = navigator.getGamepads ? navigator.getGamepads() : [];
    const active: Gamepad[] = [];
    for (let i = 0; i < raw.length; i++) {
      const gp = raw[i];
      if (gp && gp.connected) active.push(gp);
    }
    const list: ConnectedPadInfo[] = active.map((gp, idx) => ({
      index: gp.index,
      id: gp.id,
      brand: detectBrand(gp.id),
      assignedTo: idx === 0 ? 'P1' : idx === 1 ? 'P2' : 'Unassigned',
    }));
    const changed =
      list.length !== this.connectedPads.length ||
      list.some((p, i) => p.index !== this.connectedPads[i]?.index);
    this.connectedPads = list;
    if (changed && this.onPadChange) {
      this.onPadChange(list);
    }
  };

  private isKey(code: string): boolean {
    return this.keysDown.has(code);
  }

  private wasKey(code: string): boolean {
    return this.keysJustPressed.has(code);
  }

  public getMouseScreenPos(): { x: number; y: number } {
    return { x: this.mousePos.x, y: this.mousePos.y };
  }

  public playHaptic(playerIdx: 0 | 1, weak: number, strong: number, durationMs: number): void {
    const raw = navigator.getGamepads ? navigator.getGamepads() : [];
    const active = Array.from(raw).filter((g): g is Gamepad => Boolean(g && g.connected));
    const pad = active[playerIdx];
    if (!pad) return;
    const actuator = (pad as Gamepad & {
      vibrationActuator?: {
        playEffect?: (type: string, opts: { duration: number; strongMagnitude: number; weakMagnitude: number }) => Promise<void>;
      };
    }).vibrationActuator;
    if (actuator?.playEffect) {
      actuator
        .playEffect('dual-rumble', {
          duration: Math.max(20, Math.min(600, durationMs)),
          strongMagnitude: Math.max(0, Math.min(1, strong)),
          weakMagnitude: Math.max(0, Math.min(1, weak)),
        })
        .catch(() => {});
    }
  }

  public poll(): [PlayerInput, PlayerInput] {
    this.refreshPads();
    const raw = navigator.getGamepads ? navigator.getGamepads() : [];
    const activePads = Array.from(raw).filter((g): g is Gamepad => Boolean(g && g.connected));

    const p1 = emptyInput();
    const p2 = emptyInput();

    // Keyboard P1 (WASD + J/K/Q/E/F/R/G)
    let k1x = (this.isKey('KeyD') ? 1 : 0) - (this.isKey('KeyA') ? 1 : 0);
    let k1y = (this.isKey('KeyS') ? 1 : 0) - (this.isKey('KeyW') ? 1 : 0);
    const k1Len = Math.hypot(k1x, k1y);
    if (k1Len > 1) {
      k1x /= k1Len;
      k1y /= k1Len;
    }
    p1.moveX = k1x;
    p1.moveY = k1y;
    p1.attack = this.isKey('KeyJ') || this.mouseLeftDown;
    p1.attackPressed = this.wasKey('KeyJ') || this.mouseLeftPressed;
    p1.dash = this.isKey('KeyK') || this.isKey('Space');
    p1.dashPressed = this.wasKey('KeyK') || this.wasKey('Space');
    p1.skill1 = this.isKey('KeyQ') || this.isKey('KeyU');
    p1.skill1Pressed = this.wasKey('KeyQ') || this.wasKey('KeyU');
    p1.skill2 = this.isKey('KeyE') || this.isKey('KeyI') || this.mouseRightPressed;
    p1.skill2Pressed = this.wasKey('KeyE') || this.wasKey('KeyI') || this.mouseRightPressed;
    p1.interact = this.isKey('KeyF');
    p1.interactPressed = this.wasKey('KeyF');
    p1.ultimate = this.isKey('KeyR');
    p1.ultimatePressed = this.wasKey('KeyR');
    p1.pingPressed = this.wasKey('KeyG');
    p1.pausePressed = this.wasKey('Escape');
    p1.mapPressed = this.wasKey('KeyM') || this.wasKey('Tab');
    this.p1SwapHeroPressed = this.wasKey('KeyC');

    // Keyboard P2 (Arrows + Numpad / Comma-Period-Semicolon-Quote-Slash)
    let k2x = (this.isKey('ArrowRight') ? 1 : 0) - (this.isKey('ArrowLeft') ? 1 : 0);
    let k2y = (this.isKey('ArrowDown') ? 1 : 0) - (this.isKey('ArrowUp') ? 1 : 0);
    const k2Len = Math.hypot(k2x, k2y);
    if (k2Len > 1) {
      k2x /= k2Len;
      k2y /= k2Len;
    }
    p2.moveX = k2x;
    p2.moveY = k2y;
    p2.attack = this.isKey('Numpad1') || this.isKey('Comma');
    p2.attackPressed = this.wasKey('Numpad1') || this.wasKey('Comma');
    p2.dash = this.isKey('Numpad2') || this.isKey('Period');
    p2.dashPressed = this.wasKey('Numpad2') || this.wasKey('Period');
    p2.skill1 = this.isKey('Numpad4') || this.isKey('Semicolon');
    p2.skill1Pressed = this.wasKey('Numpad4') || this.wasKey('Semicolon');
    p2.skill2 = this.isKey('Numpad5') || this.isKey('Quote');
    p2.skill2Pressed = this.wasKey('Numpad5') || this.wasKey('Quote');
    p2.interact = this.isKey('Enter') || this.isKey('Slash') || this.isKey('Numpad3');
    p2.interactPressed = this.wasKey('Enter') || this.wasKey('Slash') || this.wasKey('Numpad3');
    p2.ultimate = this.isKey('ShiftRight') || this.isKey('Numpad0');
    p2.ultimatePressed = this.wasKey('ShiftRight') || this.wasKey('Numpad0');
    p2.pingPressed = this.wasKey('Backslash');

    // Merge Gamepads (Standard W3C Gamepad mapping: Xbox / PlayStation / Switch Pro on macOS)
    const mergePad = (pad: Gamepad, target: PlayerInput, isP1: boolean): void => {
      const prev = this.prevPadButtons.get(pad.index) || [];
      const cur = pad.buttons.map((b) => b.pressed || b.value > 0.45);
      const just = (i: number) => Boolean(cur[i] && !prev[i]);
      const held = (i: number) => Boolean(cur[i]);

      const leftStick = applyRadialDeadzone(pad.axes[0] || 0, pad.axes[1] || 0, 0.18);
      const rightStick = applyRadialDeadzone(pad.axes[2] || 0, pad.axes[3] || 0, 0.22);

      // D-pad movement fallback if stick neutral
      let dx = leftStick.x;
      let dy = leftStick.y;
      if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) {
        dx = (held(15) ? 1 : 0) - (held(14) ? 1 : 0);
        dy = (held(13) ? 1 : 0) - (held(12) ? 1 : 0);
      }

      if (Math.hypot(dx, dy) > 0.05) {
        target.moveX = dx;
        target.moveY = dy;
      }
      if (Math.hypot(rightStick.x, rightStick.y) > 0.1) {
        target.aimX = rightStick.x;
        target.aimY = rightStick.y;
      }

      // Standard layout:
      // 0: A / Cross (Dash or Interact/Confirm)
      // 1: B / Circle (Dash)
      // 2: X / Square (Primary Attack)
      // 3: Y / Triangle (Interact)
      // 4: LB / L1 (Skill 1)
      // 5: RB / R1 (Skill 2)
      // 6: LT / L2 (Skill 1 alt / Ultimate chord)
      // 7: RT / R2 (Attack alt / Ultimate chord)
      // 8: Back/Share (Map / Swap Hero)
      // 9: Start/Options (Pause)
      // 12: D-pad Up (Ping Partner)
      target.attack = target.attack || held(2) || held(7);
      target.attackPressed = target.attackPressed || just(2) || just(7);
      target.dash = target.dash || held(0) || held(1);
      target.dashPressed = target.dashPressed || just(0) || just(1);
      target.skill1 = target.skill1 || held(4);
      target.skill1Pressed = target.skill1Pressed || just(4);
      target.skill2 = target.skill2 || held(5);
      target.skill2Pressed = target.skill2Pressed || just(5);
      target.interact = target.interact || held(3);
      target.interactPressed = target.interactPressed || just(3);

      // Ultimate: LT + RT together, or L3 + R3, or LT tap when full
      const ultChord = (held(6) && just(7)) || (held(7) && just(6)) || (held(6) && held(5)) || just(10) || just(11);
      target.ultimate = target.ultimate || (held(6) && held(7));
      target.ultimatePressed = target.ultimatePressed || ultChord;
      target.pingPressed = target.pingPressed || just(12);
      target.pausePressed = target.pausePressed || just(9);
      target.mapPressed = target.mapPressed || just(8);

      if (isP1 && just(13) && Math.hypot(leftStick.x, leftStick.y) > 0.1) {
        this.p1SwapHeroPressed = true;
      }

      target.brand = detectBrand(pad.id);
      target.gamepadIndex = pad.index;
      this.prevPadButtons.set(pad.index, cur);
    };

    if (activePads.length >= 2) {
      mergePad(activePads[0], p1, true);
      mergePad(activePads[1], p2, false);
    } else if (activePads.length === 1) {
      mergePad(activePads[0], p1, true);
    }

    // Clear one-frame presses
    this.keysJustPressed.clear();
    this.mouseLeftPressed = false;
    this.mouseRightPressed = false;

    return [p1, p2];
  }

  public getGlyphs(brand: ControllerBrand, isP2 = false): {
    attack: string;
    dash: string;
    skill1: string;
    skill2: string;
    interact: string;
    ultimate: string;
  } {
    if (brand === 'playstation') {
      return { attack: '□ / R2', dash: '✕ / ○', skill1: 'L1', skill2: 'R1', interact: '△', ultimate: 'L2+R2' };
    }
    if (brand === 'xbox' || brand === 'generic') {
      return { attack: 'X / RT', dash: 'A / B', skill1: 'LB', skill2: 'RB', interact: 'Y', ultimate: 'LT+RT' };
    }
    if (brand === 'switch') {
      return { attack: 'Y / ZR', dash: 'B / A', skill1: 'L', skill2: 'R', interact: 'X', ultimate: 'ZL+ZR' };
    }
    if (isP2) {
      return { attack: ', / Num1', dash: '. / Num2', skill1: '; / Num4', skill2: "' / Num5", interact: 'Enter', ultimate: 'RShift' };
    }
    return { attack: 'J / 左键', dash: 'Space / K', skill1: 'Q', skill2: 'E', interact: 'F', ultimate: 'R' };
  }
}
