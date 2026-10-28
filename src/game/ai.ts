// Computer opponent: a small state machine with a reaction delay.
// Difficulty changes how fast and how well it decides, never its health or damage.

import { BY_ID, moveOf } from '../data/characters';
import { BTN, critCueOpen, SimState, St } from './sim';

export type Difficulty = 'easy' | 'medium' | 'hard';

// react: frames between decisions. punish: chance of striking back while the player is stuck recovering
// from a missed strike, which is what makes higher levels feel sharper rather than just faster.
const PROFILE = {
  easy: { combo: 0.1, react: 30, defend: 0.15, chain: 0.15, aggression: 0.3, crit: 0.1, smart: 0.2, punish: 0.1 },
  medium: { combo: 0.2, react: 20, defend: 0.34, chain: 0.4, aggression: 0.45, crit: 0.4, smart: 0.5, punish: 0.3 },
  hard: { combo: 0.36, react: 10, defend: 0.66, chain: 0.8, aggression: 0.62, crit: 0.8, smart: 0.85, punish: 0.8 },
};

const STRIKES = [BTN.S1, BTN.S2, BTN.S3, BTN.S4];

export class Bot {
  private hold = 0;
  private wait = 0;
  private plan: 'approach' | 'retreat' | 'guard' | 'crouch' | 'idle' | 'jumpin' = 'idle';
  private pending = -1;
  private seq: number[] = []; // queued button frames for a combo
  private p: (typeof PROFILE)['easy'];

  constructor(private me: 0 | 1, difficulty: Difficulty) {
    this.p = PROFILE[difficulty];
  }

  input(s: SimState): number {
    const f = s.f[this.me];
    const o = s.f[1 - this.me];
    const toward = o.x > f.x ? BTN.R : BTN.L;
    const away = o.x > f.x ? BTN.L : BTN.R;
    const dist = Math.abs(o.x - f.x);
    const c = BY_ID[f.id];

    // Finish typing a combo, using the same buttons a player would.
    if (this.seq.length) return f.st <= St.Guard || f.st === St.Attack ? this.seq.shift()! : (this.seq = [], 0);

    // Chaining: once a strike lands, follow up during its recovery (and time it to the cue).
    if (f.st === St.Attack && f.confirmed && f.chain < 2) {
      if (this.pending < 0 && Math.random() < this.p.chain / 6) {
        this.pending = this.pickStrike(s, dist, f.strike);
      }
      if (this.pending >= 0) {
        const wantsCrit = f.chain >= 1 && Math.random() < this.p.crit;
        if (!wantsCrit || critCueOpen(s, this.me)) {
          const b = STRIKES[this.pending];
          this.pending = -1;
          return b;
        }
      }
      return 0;
    }
    this.pending = -1;

    if (--this.wait > 0 || f.st > St.Guard) return this.act(toward, away);
    this.wait = this.p.react + Math.floor(Math.random() * this.p.react * 0.6);

    // Punish a strike that is still recovering.
    if (o.st === St.Attack && f.st <= St.Walk) {
      const ok = moveOf(BY_ID[o.id], o.strike);
      const recovering = o.t >= ok.startup + ok.active && !ok.projectile;
      if (recovering && Math.random() < this.p.punish) {
        const idx = this.pickStrike(s, dist, -1);
        if (idx >= 0) { this.plan = 'idle'; return STRIKES[idx]; }
      }
    }

    // React to an incoming strike.
    if (o.st === St.Attack && dist < 260 && Math.random() < this.p.defend) {
      const k = moveOf(BY_ID[o.id], o.strike);
      if (k.height === 'high' && Math.random() < this.p.smart) this.plan = 'crouch';
      else if (k.height === 'low' && Math.random() < this.p.smart * 0.6) { this.plan = 'jumpin'; this.hold = 1; return BTN.U | away; }
      else this.plan = 'guard';
      this.hold = 18;
      return this.act(toward, away);
    }

    // Attack when in range.
    const best = c.strikes.reduce((m, k) => Math.max(m, k.projectile ? 600 : k.reach + 42 + (k.dash ?? 0) * (k.startup + k.active)), 0);
    if (dist < 190 && f.st <= St.Walk && Math.random() < this.p.combo * this.p.aggression * 2) {
      const which = Math.random() < 0.5;
      const lead = which ? BTN.D : away;
      this.seq = [lead, lead, 0, toward, toward, toward | (which ? BTN.S1 : BTN.S2)];
      return this.seq.shift()!;
    }
    if (dist < best && Math.random() < this.p.aggression) {
      const idx = this.pickStrike(s, dist, -1);
      if (idx >= 0) { this.hold = 0; this.plan = 'idle'; return STRIKES[idx]; }
    }

    // Low health makes it cautious; otherwise press forward.
    const r = Math.random();
    if (f.hp < 300 && r < 0.3) this.plan = 'retreat';
    else if (dist > 200 && r < 0.12 * (1 + this.p.aggression)) { this.plan = 'jumpin'; this.hold = 1; return BTN.U | toward; }
    else if (dist > 130) this.plan = 'approach';
    else this.plan = r < 0.5 ? 'idle' : 'retreat';
    this.hold = 10 + Math.floor(Math.random() * 20);
    return this.act(toward, away);
  }

  private act(toward: number, away: number): number {
    if (this.hold-- <= 0) return 0;
    switch (this.plan) {
      case 'approach': return toward;
      case 'retreat': return away;
      case 'guard': return BTN.G;
      case 'crouch': return BTN.D;
      default: return 0;
    }
  }

  private pickStrike(s: SimState, dist: number, not: number): number {
    const f = s.f[this.me];
    const o = s.f[1 - this.me];
    const options: number[] = [];
    BY_ID[f.id].strikes.forEach((k, i) => {
      if (i === not) return;
      const reach = k.projectile ? 900 : k.reach + 42 + (k.dash ?? 0) * (k.startup + k.active);
      if (dist > reach) return;
      if (o.st === St.Crouch && k.height === 'high' && Math.random() < this.p.smart) return;
      // Heavier strikes are weighted up when the opponent is stuck recovering.
      const weight = o.st === St.Hitstun || (o.st === St.Attack && o.t > 6) ? (k.damage >= 100 ? 3 : 1) : k.damage <= 60 ? 3 : 1;
      for (let w = 0; w < weight; w++) options.push(i);
    });
    return options.length ? options[Math.floor(Math.random() * options.length)] : -1;
  }
}
