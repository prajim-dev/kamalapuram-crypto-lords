// Runs one fight: fixed 60 Hz simulation, rendering, sound and effects. A networked mode can swap in its own stepper.

import { BY_ID, CoinId, moveOf } from '../data/characters';
import { audio } from './audio';
import { Renderer, HudInfo } from './render';
import { createSim, SimEvent, SimState, step, St } from './sim';

export interface MatchSetup {
  p1: CoinId;
  p2: CoinId;
  arena: CoinId;
  labels: [string, string];
  /** HUD line under the timer; a function is re-read every frame. */
  status: string | (() => string);
  critWindow: number;
  cueFor: [boolean, boolean];
  /** Returns this frame's buttons for both fighters. */
  inputs: (s: SimState) => [number, number];
  /** Game speed for offline fights (1 = full speed). Easier levels play a little slower. */
  speed?: number;
  /** Optional replacement for the local stepper (for a future online rollback mode). */
  stepper?: { advance: (s: SimState) => SimState; dispose: () => void };
}

export interface MatchResult { winner: 0 | 1 | 2; hp: [number, number]; quit: boolean }

export class Match {
  private raf = 0;
  private acc = 0;
  private last = 0;
  private paused = false;
  private done = false;
  private intro = 120; // "ROUND START" countdown frames
  private outro = 0;
  sim: SimState;
  private combo: [number, number] = [0, 0];
  private slowmo = 0; // frames of slow motion left after a knockout
  private resolve!: (r: MatchResult) => void;
  onPause: (() => void) | null = null;

  constructor(private r: Renderer, private setup: MatchSetup) {
    this.sim = createSim(setup.p1, setup.p2, setup.critWindow);
  }

  run(): Promise<MatchResult> {
    audio.music(BY_ID[this.setup.arena].arena.ambience);
    audio.sfx('start');
    this.r.fx.list = [];
    this.last = performance.now();
    const p = new Promise<MatchResult>((res) => (this.resolve = res));
    const tick = (now: number) => {
      this.raf = requestAnimationFrame(tick);
      const dt = Math.min(100, now - this.last);
      this.last = now;
      // Online fights must keep real time; offline ones can slow down for difficulty and the K.O. moment.
      const rate = this.setup.stepper ? 1 : (this.setup.speed ?? 1) * (this.slowmo > 0 ? 0.4 : 1);
      if (!this.paused) this.acc += dt * rate;
      while (this.acc >= 1000 / 60) {
        this.acc -= 1000 / 60;
        this.update();
      }
      this.render();
    };
    this.raf = requestAnimationFrame(tick);
    return p;
  }

  setPaused(p: boolean) {
    this.paused = p;
    if (!p) this.last = performance.now();
  }

  get isPaused() { return this.paused; }

  quit() { this.finish(true); }

  private update() {
    if (this.done) return;
    if (this.intro > 0) { this.intro--; return; }
    if (this.sim.over) {
      if (this.outro === 0) this.celebrate();
      if (++this.outro > 200) this.finish(false);
      return;
    }
    if (this.setup.stepper) {
      this.sim = this.setup.stepper.advance(this.sim);
    } else {
      step(this.sim, this.setup.inputs(this.sim));
    }
    if (this.slowmo > 0) this.slowmo--;
    this.handle(this.sim.events);
  }

  private celebrate() {
    const w = this.sim.winner;
    if (w < 2) {
      const id = this.sim.f[w as 0 | 1].id;
      this.r.fx.coinRain(id, this.r.reduced ? 20 : 70);
      audio.voice(id, 'win');
      audio.sfx('coin');
    }
  }

  private handle(events: SimEvent[]) {
    const s = this.sim;
    for (const e of events) {
      const f = s.f[e.f];
      const c = BY_ID[f.id];
      switch (e.k) {
        case 'strike': {
          const k = moveOf(c, e.s);
          if (e.s > 0 && (e.s < 4 || e.s === 4 || e.s === 7)) audio.voice(f.id, 'attack');
          if (e.s === 4 || e.s === 7) this.r.fx.text(f.x, f.y + 290, c.combos[e.s === 4 ? 0 : 1].name.toUpperCase(), '#7ff7ea', 34);
          audio.sfx('whoosh', 0.5);
          if (k.fx === 'bubble') this.r.fx.burst('bubble', f.x + f.facing * 40, 230, '#fff', f.facing);
          if (k.fx === 'smoke' || k.fx === 'shadow') this.r.fx.burst('smoke', f.x, 100, '#999', 0);
          break;
        }
        case 'hit': {
          const k = moveOf(c, e.s);
          const o = s.f[1 - e.f];
          audio.sfx(k.sound, Math.min(1.2, e.dmg / 70));
          audio.voice(o.id, o.st === St.KO ? 'ko' : 'hurt');
          this.r.fx.burst(k.fx, e.x, e.y, c.palette[1], f.facing, e.crit ? 2 : 1);
          this.r.fx.burst('spark', e.x, e.y, '#fff6c0', f.facing);
          this.r.shake = Math.min(20, e.dmg / 4 + (e.crit ? 10 : 0));
          this.r.fx.text(e.x, e.y + 60, `-${Math.max(1, Math.round(e.dmg / 10))}`, '#ffe08a', 28);
          this.r.fx.star(e.x, e.y, '#fff6c0', e.crit ? 30 : 16);
          if (e.crit) { this.r.cutIn(f.id, 'CRITICAL!', k.name); audio.sfx('crit'); }
          else if (e.s === 6 || e.s === 9) { this.r.fx.text(e.x, e.y + 120, `${k.name.toUpperCase()}!`, '#fff36b', 40); this.r.shake = 16; }
          else if (e.s === 3 && e.dmg >= 56) this.r.fx.text(e.x, e.y + 120, k.name.toUpperCase(), '#fff36b', 30);
          this.combo[e.f] = e.combo;
          break;
        }
        case 'block': audio.sfx('block'); this.r.fx.burst('ring', e.x, e.y, '#9ad', 0); break;
        case 'jump': audio.sfx('jump'); if (Math.random() < 0.4) audio.voice(f.id, 'jump'); break;
        case 'land': audio.sfx('land'); this.r.fx.burst('dust', f.x, 4, '#ccc', 0, 0.4); break;
        case 'ko': this.slowmo = this.r.reduced ? 0 : 50; audio.sfx('ko'); { const w = s.f[1 - e.f]; this.r.cutIn(w.id, 'K.O.!', BY_ID[w.id].name); } break;
        case 'cue': if (this.setup.cueFor[e.f]) audio.sfx('cue'); break;
      }
    }
    for (let i = 0; i < 2; i++) if (s.frame - s.f[i].comboAt > 60) this.combo[i] = 0;
  }

  private render() {
    const s = this.sim;
    const hud: HudInfo = {
      names: [BY_ID[s.f[0].id].name, BY_ID[s.f[1].id].name],
      labels: this.setup.labels,
      status: typeof this.setup.status === 'function' ? this.setup.status() : this.setup.status,
      combo: this.combo,
      showCue: this.setup.cueFor,
    };
    if (this.intro > 0) hud.banner = { text: this.intro > 50 ? BY_ID[this.setup.arena].arena.name : 'FIGHT!', sub: this.intro > 50 ? 'Get ready' : undefined };
    else if (s.over) {
      const w = s.winner;
      hud.banner = w === 2 ? { text: 'DRAW', sub: 'The ledger is undecided' }
        : { text: s.koAt >= 0 ? 'K.O.!' : 'TIME!', sub: `${BY_ID[s.f[w as 0 | 1].id].name} wins` };
    }
    if (this.paused) hud.banner = { text: 'PAUSED', sub: 'Press Esc or the pause button to resume' };
    this.r.draw(s, this.setup.arena, hud);
  }

  private finish(quit: boolean) {
    if (this.done) return;
    this.done = true;
    cancelAnimationFrame(this.raf);
    this.setup.stepper?.dispose();
    const s = this.sim;
    this.resolve({ winner: (s.over ? s.winner : 2) as 0 | 1 | 2, hp: [s.f[0].hp, s.f[1].hp], quit });
  }
}
