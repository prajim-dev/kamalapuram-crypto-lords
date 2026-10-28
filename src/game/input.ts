// Keyboard, gamepad and touch input, each turned into the same button bitmask the simulation reads.

import { BTN } from './sim';

export type Action = keyof typeof BTN;
export type KeyMap = Record<Action, string[]>;

export const ACTION_LABELS: Record<Action, string> = {
  L: 'Move left', R: 'Move right', U: 'Jump', D: 'Duck', S1: 'Strike 1', S2: 'Strike 2', S3: 'Strike 3', S4: 'Strike 4', G: 'Guard',
};

export const DEFAULT_KEYS: [KeyMap, KeyMap] = [
  { L: ['KeyA'], R: ['KeyD'], U: ['KeyW'], D: ['KeyS'], S1: ['KeyJ'], S2: ['KeyK'], S3: ['KeyL'], S4: ['KeyI'], G: ['KeyU'] },
  {
    L: ['ArrowLeft'], R: ['ArrowRight'], U: ['ArrowUp'], D: ['ArrowDown'],
    S1: ['Numpad1', 'Comma'], S2: ['Numpad2', 'Period'], S3: ['Numpad3', 'Slash'], S4: ['Numpad4', 'Semicolon'], G: ['Numpad5', 'Quote'],
  },
];

export function keyName(code: string): string {
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ').replace(/^Arrow/, '')
    .replace('Comma', ',').replace('Period', '.').replace('Slash', '/').replace('Semicolon', ';').replace('Quote', "'");
}

function isTyping(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  return t instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button', 'submit', 'reset'].includes(t.type);
}

export class Input {
  private down = new Set<string>();
  private touch = 0;
  maps: [KeyMap, KeyMap];
  /** When true, player 1 also accepts player 2's keys (single player on one keyboard). */
  merge = true;

  constructor(maps: [KeyMap, KeyMap]) {
    this.maps = maps;
    addEventListener('keydown', (e) => {
      // Typing in a form (email, password, invite code) must never be swallowed by the fight controls.
      if (isTyping(e.target)) return;
      if (this.isGameKey(e.code)) e.preventDefault();
      this.down.add(e.code);
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());
  }

  private isGameKey(code: string) {
    return this.maps.some((m) => Object.values(m).some((codes) => codes.includes(code)));
  }

  private fromKeys(m: KeyMap): number {
    let b = 0;
    for (const a of Object.keys(m) as Action[]) if (m[a].some((c) => this.down.has(c))) b |= BTN[a];
    return b;
  }

  private fromPad(i: number): number {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const p = pads[i];
    if (!p) return 0;
    let b = 0;
    const ax = p.axes[0] ?? 0;
    const ay = p.axes[1] ?? 0;
    const btn = (n: number) => !!p.buttons[n]?.pressed;
    if (ax < -0.4 || btn(14)) b |= BTN.L;
    if (ax > 0.4 || btn(15)) b |= BTN.R;
    if (ay < -0.5 || btn(12)) b |= BTN.U;
    if (ay > 0.5 || btn(13)) b |= BTN.D;
    if (btn(2)) b |= BTN.S1; // X / Square
    if (btn(3)) b |= BTN.S2; // Y / Triangle
    if (btn(0)) b |= BTN.S3; // A / Cross
    if (btn(1)) b |= BTN.S4; // B / Circle
    if (btn(4) || btn(5) || btn(6) || btn(7)) b |= BTN.G; // any shoulder
    return b;
  }

  /** Buttons for player slot 0 or 1. */
  read(slot: 0 | 1): number {
    let b = this.fromKeys(this.maps[slot]) | this.fromPad(slot);
    if (slot === 0) {
      b |= this.touch;
      if (this.merge) b |= this.fromKeys(this.maps[1]) | this.fromPad(1);
    }
    return b;
  }

  setTouch(bit: number, on: boolean) {
    this.touch = on ? this.touch | bit : this.touch & ~bit;
  }

  clear() {
    this.down.clear();
    this.touch = 0;
  }
}
