// Deterministic fight simulation. Pure data in, pure data out, fixed 60 steps per second.
// It stays rollback-ready (a future online mode re-runs it), so it must not read clocks, Math.random or the DOM.

import { AIR_KICK, AIR_PUNCH, BY_ID, CoinId, LOW_KICK, LOW_PUNCH, moveOf, ROUND_SECONDS, Strike } from '../data/characters';

export const BTN = { L: 1, R: 2, U: 4, D: 8, S1: 16, S2: 32, S3: 64, S4: 128, G: 256 } as const;
const STRIKE_BTNS = [BTN.S1, BTN.S2, BTN.S3, BTN.S4];

export const STAGE_W = 1400;
export const MAX_HP = 1000;
const GRAVITY = 1.15 / 1.3; // matches TEMPO in characters.ts so jumps keep their height but hang longer
const WALK_ACCEL = 0.45; // walking builds up and bleeds off speed instead of starting and stopping dead
const FRICTION = 0.82;
const LANDING_LAG = 4; // frames a fighter needs to recover their footing after a jump
const PUSHBACK = 2.2;
/** Every strike lands for this share of its listed damage, so fights last long enough to read. */
export const DAMAGE_SCALE = 0.7;
/** Damage share for the 4th, 5th and later strikes of one unbroken string, so long strings cannot end a fight alone. */
const PRORATE = [1, 1, 1, 0.8, 0.65, 0.5]; // the attacker is nudged back a little on every hit or block
const BODY = 42;
const HEAL_DELAY = 180; // 3 seconds without taking damage
const HEAL_EVERY = 2; // +0.1 HP every 2 frames = 3 HP a second
const COMBO_WINDOW = 18;
const BUFFER = 10; // a press this many frames early still comes out, so inputs feel responsive
const COMBO_GAP = 4; // frames between combo parts
const MOTION_WINDOW = 22; // frames allowed between the two direction presses of a combo
// Facing-relative direction codes recorded for combo inputs.
const D_BACK = 1, D_FWD = 2, D_DOWN = 3;

export const enum St { Idle, Walk, Jump, Crouch, Guard, Attack, Hitstun, Blockstun, KO, Win }

export interface Fighter {
  id: CoinId;
  x: number; y: number; vx: number; vy: number;
  facing: 1 | -1;
  hp: number;
  st: St; t: number; // state and frames spent in it
  strike: number; hitsLanded: number; confirmed: boolean;
  chain: number; crit: boolean;
  lastHurt: number;
  stun: number;
  prev: number;
  buf: number; bufAt: number;
  comboHits: number; comboAt: number;
  string: number; // strikes landed in a row without the opponent recovering
  d1: number; d1At: number; d2: number; d2At: number; // last two direction presses, for combos
  land: number; // landing-lag frames left
  hurtH: number; // height of the last hit taken: 0 high, 1 mid, 2 low (drives the hit reaction)
}

export interface Projectile {
  owner: 0 | 1; strike: number;
  x: number; y: number; vx: number; life: number; size: number;
  hitsLeft: number; cool: number; crit: boolean;
}

export type SimEvent =
  | { k: 'strike'; f: number; s: number }
  | { k: 'hit'; f: number; s: number; x: number; y: number; dmg: number; crit: boolean; combo: number }
  | { k: 'block'; f: number; x: number; y: number }
  | { k: 'jump' | 'land'; f: number }
  | { k: 'ko'; f: number }
  | { k: 'cue'; f: number };

export interface SimState {
  frame: number;
  timer: number;
  hitstop: number;
  f: [Fighter, Fighter];
  proj: Projectile[];
  over: boolean;
  winner: -1 | 0 | 1 | 2; // 2 = draw
  koAt: number;
  critWindow: number; // frames the CRITICAL timing cue stays open
  events: SimEvent[];
}

function fighter(id: CoinId, x: number, facing: 1 | -1): Fighter {
  return {
    id, x, y: 0, vx: 0, vy: 0, facing, hp: MAX_HP, st: St.Idle, t: 0,
    strike: -1, hitsLanded: 0, confirmed: false, chain: 0, crit: false,
    lastHurt: -HEAL_DELAY, stun: 0, prev: 0, buf: 0, bufAt: -99, comboHits: 0, comboAt: -99, string: 0,
    d1: 0, d1At: -99, d2: 0, d2At: -99, land: 0, hurtH: 1,
  };
}

export function createSim(p1: CoinId, p2: CoinId, critWindow = 8): SimState {
  return {
    frame: 0, timer: ROUND_SECONDS * 60, hitstop: 0,
    f: [fighter(p1, STAGE_W * 0.32, 1), fighter(p2, STAGE_W * 0.68, -1)],
    proj: [], over: false, winner: -1, koAt: -1, critWindow, events: [],
  };
}

export function cloneSim(s: SimState): SimState {
  return {
    ...s,
    f: [{ ...s.f[0] }, { ...s.f[1] }],
    proj: s.proj.map((p) => ({ ...p })),
    events: [],
  };
}

const strikeOf = (f: Fighter): Strike => moveOf(BY_ID[f.id], f.strike);
/** True while a fighter is playing a combo, and the move index of its last part. */
const comboLast = (idx: number) => (idx >= 7 ? 9 : 6);
const grounded = (f: Fighter) => f.y <= 0;
const actionable = (f: Fighter) => f.st <= St.Guard;

/** Frames into the current strike's recovery during which the CRITICAL cue is open. */
export function critCueOpen(s: SimState, i: number): boolean {
  const f = s.f[i];
  if (f.st !== St.Attack || !f.confirmed || f.chain < 1) return false;
  const k = strikeOf(f);
  const intoRecovery = f.t - (k.startup + k.active);
  return intoRecovery >= 2 && intoRecovery < 2 + s.critWindow;
}

function startStrike(s: SimState, f: Fighter, idx: number, chained: boolean) {
  const i = s.f.indexOf(f);
  f.chain = chained ? f.chain + 1 : 0;
  f.crit = chained && f.chain >= 2 && critCueOpen(s, i);
  f.st = St.Attack; f.t = 0; f.strike = idx; f.hitsLanded = 0; f.confirmed = false; f.buf = 0;
  if (strikeOf(f).kind === 'jumpkick' && grounded(f)) { f.vy = 10.5; s.events.push({ k: 'jump', f: i }); }
  s.events.push({ k: 'strike', f: i, s: idx });
}

export function step(s: SimState, inputs: [number, number]) {
  s.events = [];
  if (s.over) return;
  s.frame++;

  for (let i = 0; i < 2; i++) {
    const f = s.f[i];
    const pressed = inputs[i] & ~f.prev;
    const fwd = f.facing === 1 ? BTN.R : BTN.L;
    const back = f.facing === 1 ? BTN.L : BTN.R;
    const dir = pressed & BTN.D ? D_DOWN : pressed & fwd ? D_FWD : pressed & back ? D_BACK : 0;
    if (dir) { f.d2 = f.d1; f.d2At = f.d1At; f.d1 = dir; f.d1At = s.frame; }
    for (let b = 0; b < 4; b++) if (pressed & STRIKE_BTNS[b]) { f.buf = b + 1; f.bufAt = s.frame; }
    // Combos: Down, Forward + Strike 1 and Back, Forward + Strike 2. Same buttons for every Lord.
    const motion = f.d1 === D_FWD && s.frame - f.d1At <= 10 && f.d1At - f.d2At <= MOTION_WINDOW;
    if (motion && f.d2 === D_DOWN && pressed & BTN.S1) f.buf = 5;
    else if (motion && f.d2 === D_BACK && pressed & BTN.S2) f.buf = 8;
    f.prev = inputs[i];
  }

  if (s.hitstop > 0) { s.hitstop--; return; }

  if (s.koAt < 0) s.timer--;

  for (let i = 0; i < 2; i++) control(s, i, inputs[i]);
  for (let i = 0; i < 2; i++) physics(s, i);
  separate(s);
  for (let i = 0; i < 2; i++) resolveStrike(s, i);
  projectiles(s);
  heal(s);
  finish(s);
}

function control(s: SimState, i: number, input: number) {
  const f = s.f[i];
  const o = s.f[1 - i];
  f.t++;
  if (f.st === St.KO || f.st === St.Win) return;
  if (s.koAt >= 0) { if (actionable(f)) { f.st = St.Idle; f.vx = 0; } return; }

  if (f.st === St.Hitstun || f.st === St.Blockstun) {
    if (--f.stun <= 0 && grounded(f)) { f.st = St.Idle; f.t = 0; }
    return;
  }

  const buffered = f.buf > 0 && s.frame - f.bufAt <= BUFFER ? f.buf - 1 : -1;

  if (f.st === St.Attack) {
    const k = strikeOf(f);
    const total = k.startup + k.active + k.recovery;
    const intoRecovery = f.t - (k.startup + k.active);
    if (f.strike >= 4 && f.strike < AIR_PUNCH) {
      // Combo parts flow into each other a few frames after each hit window closes.
      if (f.strike < comboLast(f.strike) && intoRecovery >= COMBO_GAP) { startStrike(s, f, f.strike + 1, false); return; }
    } else if (buffered >= 0 && buffered < 4 && buffered !== f.strike && f.confirmed && intoRecovery >= 0 && intoRecovery < COMBO_WINDOW && f.chain < 3) {
      startStrike(s, f, buffered, true);
      return;
    }
    if (f.t >= total) { f.st = grounded(f) ? St.Idle : St.Jump; f.t = 0; f.strike = -1; f.chain = 0; }
    else if (k.dash && f.t < k.startup + k.active && grounded(f)) f.vx = k.dash * f.facing;
    else if (grounded(f)) f.vx *= 0.7;
    return;
  }

  if (grounded(f)) f.facing = o.x >= f.x ? 1 : -1;

  if (f.land > 0) { f.land--; f.vx *= FRICTION; return; }

  if (buffered >= 0) {
    // In the air or holding down, punches (1, 2) and kicks (3, 4) become jumping or crouching moves.
    const kick = buffered === 2 || buffered === 3;
    if (buffered < 4 && !grounded(f)) startStrike(s, f, kick ? AIR_KICK : AIR_PUNCH, false);
    else if (buffered < 4 && input & BTN.D) startStrike(s, f, kick ? LOW_KICK : LOW_PUNCH, false);
    else startStrike(s, f, buffered, false);
    return;
  }

  const c = BY_ID[f.id];
  if (!grounded(f)) {
    if (input & BTN.L) f.vx = Math.max(f.vx - 0.22, -c.walk);
    if (input & BTN.R) f.vx = Math.min(f.vx + 0.22, c.walk);
    return;
  }
  if (input & BTN.G) { if (f.st !== St.Guard) f.t = 0; f.st = St.Guard; f.vx *= FRICTION * 0.8; return; }
  if (input & BTN.U) {
    f.st = St.Jump; f.t = 0; f.vy = c.jump;
    // Jumps carry the momentum you had, plus whatever direction is held.
    const held = input & BTN.L ? -c.walk : input & BTN.R ? c.walk : 0;
    f.vx = held ? (held + f.vx) / 2 + held * 0.15 : f.vx * 0.5;
    s.events.push({ k: 'jump', f: i });
    return;
  }
  if (input & BTN.D) { if (f.st !== St.Crouch) f.t = 0; f.st = St.Crouch; f.vx *= FRICTION * 0.8; return; }
  const dir = (input & BTN.R ? 1 : 0) - (input & BTN.L ? 1 : 0);
  if (dir !== 0) {
    if (f.st !== St.Walk) f.t = 0;
    f.st = St.Walk;
    // Walking backwards is a little slower, as in most fighting games.
    const target = dir * c.walk * (dir === f.facing ? 1 : 0.8);
    f.vx += Math.max(-WALK_ACCEL * 2, Math.min(WALK_ACCEL * 2, (target - f.vx) * WALK_ACCEL));
  } else {
    if (f.st !== St.Idle) f.t = 0;
    f.st = St.Idle;
    f.vx = Math.abs(f.vx) < 0.2 ? 0 : f.vx * FRICTION;
  }
}

function physics(s: SimState, i: number) {
  const f = s.f[i];
  const wasAir = !grounded(f);
  if (f.st === St.Hitstun || f.st === St.Blockstun || f.st === St.KO) f.vx *= grounded(f) ? 0.86 : 0.97;
  f.x += f.vx;
  if (wasAir || f.vy > 0) {
    f.y += f.vy;
    f.vy -= GRAVITY;
    if (f.y <= 0) {
      f.y = 0; f.vy = 0;
      // Landing ends a jumping attack.
      if (f.st === St.Jump || (f.st === St.Attack && (f.strike === AIR_PUNCH || f.strike === AIR_KICK))) { f.st = St.Idle; f.t = 0; f.strike = -1; f.chain = 0; f.vx *= 0.4; f.land = LANDING_LAG; }
      s.events.push({ k: 'land', f: i });
    }
  }
  f.x = Math.max(60, Math.min(STAGE_W - 60, f.x));
}

function separate(s: SimState) {
  const [a, b] = s.f;
  const dx = b.x - a.x;
  const overlap = BODY * 2 - Math.abs(dx);
  if (overlap > 0 && Math.abs(a.y - b.y) < 120) {
    const push = (overlap / 2) * (dx >= 0 ? 1 : -1);
    a.x -= push; b.x += push;
    a.x = Math.max(60, Math.min(STAGE_W - 60, a.x));
    b.x = Math.max(60, Math.min(STAGE_W - 60, b.x));
  }
}

function canHit(k: Strike, _att: Fighter, def: Fighter): boolean {
  if (def.st === St.KO) return false;
  if (k.height === 'low' && def.y > 40) return false; // jumped over it
  if (k.height === 'high' && (def.st === St.Crouch || (def.st === St.Attack && strikeOf(def).crouch))) return false; // ducked under it
  return true;
}

/** Damage after the global scale and the string proration. `first` is true for the first hit of a strike. */
export function scaledDamage(dmg: number, crit: boolean, stringLen: number): number {
  const pr = PRORATE[Math.min(PRORATE.length - 1, Math.max(0, stringLen - 1))];
  return Math.max(1, Math.round(dmg * DAMAGE_SCALE * pr * (crit ? 1.5 : 1)));
}

function applyHit(s: SimState, ai: number, k: Strike, idx: number, dmg: number, crit: boolean, x: number, first: boolean) {
  const att = s.f[ai];
  const def = s.f[1 - ai];
  const inString = def.st === St.Hitstun || !grounded(def);
  if (first) att.string = inString ? att.string + 1 : 1;
  const dir = def.x >= x ? 1 : -1;
  const blocking = def.st === St.Guard || (def.st === St.Blockstun);
  if (blocking && grounded(def)) {
    const chip = Math.round(dmg * DAMAGE_SCALE * 0.15);
    def.hp = Math.max(1, def.hp - chip);
    def.st = St.Blockstun; def.t = 0; def.stun = Math.round(k.hitstun * 0.6);
    def.vx = dir * k.knockback * 0.6;
    def.lastHurt = s.frame;
    if (grounded(att)) att.vx = -dir * PUSHBACK;
    s.hitstop = 5;
    s.events.push({ k: 'block', f: 1 - ai, x: def.x, y: def.y + 110 });
    return;
  }
  const total = scaledDamage(dmg, crit, att.string);
  def.hp = Math.max(0, def.hp - total);
  def.lastHurt = s.frame;
  def.st = St.Hitstun; def.t = 0; def.stun = k.hitstun;
  def.hurtH = k.height === 'high' ? 0 : k.height === 'low' ? 2 : 1;
  def.vx = dir * k.knockback;
  if (k.lift || !grounded(def)) def.vy = Math.max(def.vy, 8);
  if (grounded(att) && !k.dash) att.vx = -dir * PUSHBACK * 0.6;
  att.comboHits = s.frame - att.comboAt < 60 ? att.comboHits + 1 : 1;
  att.comboAt = s.frame;
  // Freeze-frames sell the weight of a hit: heavier strikes hold longer.
  s.hitstop = crit ? 14 : dmg >= 100 ? 9 : dmg >= 60 ? 6 : 5;
  s.events.push({ k: 'hit', f: ai, s: idx, x: def.x, y: def.y + 110, dmg: total, crit, combo: att.comboHits });
  if (def.hp <= 0) {
    def.st = St.KO; def.t = 0; def.vy = 9; def.vx = dir * 7;
    s.koAt = s.frame;
    s.hitstop = 40;
    s.events.push({ k: 'ko', f: 1 - ai });
  }
}

function resolveStrike(s: SimState, i: number) {
  const f = s.f[i];
  if (f.st !== St.Attack) return;
  const k = strikeOf(f);
  if (f.t === k.startup && k.projectile) {
    s.proj.push({
      owner: i as 0 | 1, strike: f.strike, x: f.x + f.facing * 70, y: f.y + 90,
      vx: k.projectile.speed * f.facing, life: k.projectile.life, size: k.projectile.size,
      hitsLeft: k.hits ?? 1, cool: 0, crit: f.crit,
    });
    return;
  }
  if (k.projectile) return;
  // The CRITICAL cue opens once the strike has landed, so the next press can be timed to it.
  if (f.confirmed && f.chain >= 1 && f.t === k.startup + k.active + 2) s.events.push({ k: 'cue', f: i });
  if (f.t < k.startup || f.t >= k.startup + k.active) return;
  const hits = k.hits ?? 1;
  if (f.hitsLanded >= hits) return;
  const every = Math.max(1, Math.floor(k.active / hits));
  if ((f.t - k.startup) % every !== 0 && f.hitsLanded > 0) return;
  const o = s.f[1 - i];
  const dx = (o.x - f.x) * f.facing;
  const dy = Math.abs(o.y - f.y);
  // Jumping attacks strike downwards, so they reach an opponent standing below the top of the jump.
  const reachY = k.kind === 'airpunch' || k.kind === 'airkick' ? 210 : 150;
  if (dx > 0 && dx <= k.reach + BODY && dy < reachY && canHit(k, f, o)) {
    f.hitsLanded++;
    f.confirmed = true;
    applyHit(s, i, k, f.strike, Math.round(k.damage / hits), f.crit, f.x, f.hitsLanded === 1);
  }
}

function projectiles(s: SimState) {
  for (const p of s.proj) {
    p.x += p.vx;
    p.life--;
    if (p.cool > 0) { p.cool--; continue; }
    const o = s.f[1 - p.owner];
    const k = moveOf(BY_ID[s.f[p.owner].id], p.strike);
    if (Math.abs(o.x - p.x) < p.size / 2 + BODY && Math.abs(o.y + 90 - p.y) < 110 && canHit(k, s.f[p.owner], o)) {
      applyHit(s, p.owner, k, p.strike, Math.round(k.damage / (k.hits ?? 1)), p.crit, p.x, p.hitsLeft === (k.hits ?? 1));
      s.f[p.owner].confirmed = true;
      p.hitsLeft--;
      p.cool = 5;
    }
  }
  s.proj = s.proj.filter((p) => p.life > 0 && p.hitsLeft > 0 && p.x > -100 && p.x < STAGE_W + 100);
}

function heal(s: SimState) {
  if (s.koAt >= 0) return;
  for (const f of s.f) {
    if (f.hp > 0 && f.hp < MAX_HP && s.frame - f.lastHurt > HEAL_DELAY && s.frame % HEAL_EVERY === 0) f.hp++;
  }
}

function finish(s: SimState) {
  if (s.koAt >= 0) {
    if (s.frame - s.koAt > 90) {
      const w = s.f[0].hp > 0 ? 0 : s.f[1].hp > 0 ? 1 : 2;
      end(s, w as 0 | 1 | 2);
    }
    return;
  }
  if (s.timer <= 0) {
    const [a, b] = s.f;
    end(s, a.hp > b.hp ? 0 : b.hp > a.hp ? 1 : 2);
  }
}

function end(s: SimState, w: 0 | 1 | 2) {
  s.over = true;
  s.winner = w;
  if (w < 2) { const f = s.f[w as 0 | 1]; f.st = St.Win; f.t = 0; }
}

/** A cheap fingerprint used to detect online desyncs. */
export function checksum(s: SimState): number {
  let h = s.frame | 0;
  for (const f of s.f) h = (h * 31 + Math.round(f.x * 10) + f.hp * 7 + Math.round(f.y)) | 0;
  return h;
}
