// Canvas renderer: code-drawn illustrated fighters on a rigged skeleton, layered arenas and effects.
// Nothing here affects the fight; it only reads the simulation state.

import { BY_ID, Character, CoinId, Fx, moveOf, MoveKind } from '../data/characters';
import { critCueOpen, Fighter, MAX_HP, SimState, St, STAGE_W } from './sim';

export const W = 1280;
export const H = 720;
const GROUND = 640;
const TAU = Math.PI * 2;

// ---------- coin emblems ----------

/** Draws a coin with its faction's fictional emblem, centred at 0,0 with radius r. */
export function drawCoin(ctx: CanvasRenderingContext2D, id: CoinId, r: number, spin = 1) {
  const c = BY_ID[id];
  ctx.save();
  ctx.scale(Math.max(0.08, Math.abs(spin)), 1);
  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
  g.addColorStop(0, '#fff3b0');
  g.addColorStop(0.5, '#e8b730');
  g.addColorStop(1, '#a86f12');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
  ctx.lineWidth = r * 0.12;
  ctx.strokeStyle = c.palette[0] === '#f4f1e8' || c.palette[0] === '#f2ead3' ? c.palette[1] : c.palette[0];
  ctx.stroke();
  ctx.strokeStyle = '#6b4208';
  ctx.fillStyle = '#6b4208';
  ctx.lineWidth = r * 0.12;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const s = r * 0.5;
  ctx.beginPath();
  switch (id) {
    case 'BBL': // rising chart arrow
      ctx.moveTo(-s, s * 0.6); ctx.lineTo(-s * 0.3, -s * 0.1); ctx.lineTo(s * 0.1, s * 0.25); ctx.lineTo(s, -s * 0.7);
      ctx.moveTo(s * 0.35, -s * 0.75); ctx.lineTo(s, -s * 0.7); ctx.lineTo(s * 0.95, -s * 0.1);
      ctx.stroke(); break;
    case 'OMN': // spiral of enlightenment
      for (let a = 0; a < TAU * 2.2; a += 0.2) { const rr = (a / (TAU * 2.2)) * s; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      ctx.stroke(); break;
    case 'ANN': // ribbon bow
      ctx.moveTo(0, 0); ctx.quadraticCurveTo(-s * 1.2, -s, -s, s * 0.2); ctx.closePath();
      ctx.moveTo(0, 0); ctx.quadraticCurveTo(s * 1.2, -s, s, s * 0.2); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-s * 0.2, s * 0.1); ctx.lineTo(-s * 0.5, s); ctx.moveTo(s * 0.2, s * 0.1); ctx.lineTo(s * 0.5, s); ctx.stroke(); break;
    case 'NNT': // megaphone
      ctx.moveTo(-s, -s * 0.25); ctx.lineTo(-s * 0.4, -s * 0.25); ctx.lineTo(s, -s * 0.8); ctx.lineTo(s, s * 0.8); ctx.lineTo(-s * 0.4, s * 0.25); ctx.lineTo(-s, s * 0.25); ctx.closePath(); ctx.fill(); break;
    case 'GUL': // sandal
      ctx.ellipse(0, 0, s * 0.55, s, 0.3, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-s * 0.35, -s * 0.2); ctx.lineTo(0, -s * 0.55); ctx.lineTo(s * 0.4, -s * 0.15); ctx.stroke(); break;
    case 'DDN': // vault dial
      ctx.arc(0, 0, s * 0.8, 0, TAU); ctx.stroke();
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; ctx.moveTo(Math.cos(a) * s * 0.8, Math.sin(a) * s * 0.8); ctx.lineTo(Math.cos(a) * s * 1.05, Math.sin(a) * s * 1.05); }
      ctx.moveTo(0, 0); ctx.lineTo(s * 0.5, -s * 0.3); ctx.stroke(); break;
  }
  ctx.restore();
}

// ---------- skeleton and poses ----------

export interface Pose {
  hipX: number; hipY: number; lean: number; head: number; rot: number; yOff: number;
  squash: number; // + flattens (landing, heavy hit), - stretches (leaping)
  arms: [[number, number], [number, number]]; // back, front: shoulder angle, elbow bend
  legs: [[number, number], [number, number]]; // back, front: hip angle, knee bend
  prop: number; // 0..1 how far the held prop is raised for a strike
  reach: 'hand' | 'foot' | null; // which limb is striking, for the motion smear
  turn: number; // 0..1 of a full turn about the upright axis, for spin-around strikes
  ghost: number; // 0..1 strength of the afterimages trailing a strike
}

const ease = (t: number) => t * t * (3 - 2 * t);
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

function attackPhase(f: Fighter): { k: number; p: number; phase: 0 | 1 | 2 } {
  const k = moveOf(BY_ID[f.id], f.strike);
  if (f.t < k.startup) return { k: f.strike, p: f.t / k.startup, phase: 0 };
  if (f.t < k.startup + k.active) return { k: f.strike, p: (f.t - k.startup) / k.active, phase: 1 };
  return { k: f.strike, p: Math.min(1, (f.t - k.startup - k.active) / k.recovery), phase: 2 };
}

/**
 * How far a strike is extended: a wind-up that pulls back (negative), a fast snap out during the
 * active frames, then a slow, eased return with a little follow-through.
 */
function extension(phase: 0 | 1 | 2, t: number): { out: number; wind: number } {
  if (phase === 0) return { out: 0, wind: ease(t) };
  if (phase === 1) return { out: easeOut(Math.min(1, t * 2.5)), wind: 0 };
  // Recovery springs a little past full reach before settling back, so a strike lands with weight.
  return { out: 1 - ease(t) + 0.14 * Math.sin(Math.min(1, t * 2.2) * Math.PI) * (1 - t), wind: 0 };
}

/** Body motion for combo parts: punches, kicks, sweeps, uppercuts, jump kicks and spins. */
function comboPose(p: Pose, kind: MoveKind, phase: 0 | 1 | 2, t: number) {
  const { out, wind } = extension(phase, t);
  switch (kind) {
    case 'jab':
      // Step in on the front foot, turn the shoulder and drive the fist straight out.
      p.arms[1] = [mix(0.9, 1.6, out) - wind * 0.35, mix(-2.0, -0.05, out)];
      p.arms[0] = [0.9 - out * 0.3, -1.9];
      p.lean = 0.08 + 0.22 * out - wind * 0.1;
      p.hipX = out * 12 - wind * 4;
      p.legs = [[-0.4 - out * 0.1, 0.2], [0.35 + out * 0.15, 0.2 - out * 0.1]];
      p.reach = 'hand';
      break;
    case 'kick':
      // Chamber the knee first, then snap the shin out; the body leans away to balance.
      p.legs = [[-0.25 - 0.15 * out, 0.12], [mix(0.5 + wind * 0.6, 1.55, out), mix(1.8 * Math.max(wind, 0.5), 0.05, out)]];
      p.lean = -0.08 - 0.3 * out - wind * 0.05;
      p.arms = [[mix(0.6, -0.3, out), -1.2], [mix(0.9, 1.3, out), -1.6]];
      p.hipY = 108 + out * 4;
      p.reach = 'foot';
      break;
    case 'sweep':
      p.hipY = mix(108, 50, Math.max(wind, out));
      p.legs = [[-0.5, 2.3 * Math.max(wind, out)], [mix(0.3, 1.62, out), 0.05]];
      p.arms = [[mix(0.6, -0.5, out), -0.4], [mix(0.9, 0.6, out), -0.6]];
      p.lean = 0.3 * Math.max(wind, out);
      p.rot = -0.08 * out;
      p.reach = 'foot';
      break;
    case 'uppercut':
      // Dip, then drive up through the legs into the fist.
      p.hipY = 108 - wind * 26 + out * 6;
      p.arms[1] = [phase === 0 ? mix(0.8, 0.3, wind) : mix(0.3, 3.0, out), mix(-1.2, -0.25, out)];
      p.arms[0] = [0.9, -1.8];
      p.lean = 0.2 * wind - 0.18 * out;
      p.yOff = out * 14;
      p.squash = wind * 0.08 - out * 0.06;
      p.reach = 'hand';
      break;
    case 'jumpkick':
      p.legs = [[-0.5, 1.8], [mix(0.7, 1.4, out), mix(1.7, 0.05, out)]];
      p.arms = [[mix(1.6, 2.6, out), -0.5], [mix(2.0, 0.8, out), -0.7]];
      p.lean = -0.35 * out;
      p.hipY = 100;
      p.reach = 'foot';
      break;
    case 'airpunch':
      // Tucked legs, fist driven down and forward from the top of the jump.
      p.legs = [[-0.6, 1.7], [0.6, 1.5]];
      p.arms[1] = [mix(1.9, 1.1, out) + wind * 0.5, mix(-1.6, -0.1, out)];
      p.arms[0] = [1.6, -1.2];
      p.lean = 0.15 + 0.25 * out; p.hipY = 100;
      p.reach = 'hand';
      break;
    case 'airkick':
      // Flying kick: one leg shoots out straight, the other folds under.
      p.legs = [[-0.7, 1.9], [mix(0.9, 1.25, out) - wind * 0.3, mix(1.6, 0.02, out)]];
      p.arms = [[mix(1.8, 2.5, out), -0.4], [mix(1.4, 0.4, out), -0.9]];
      p.lean = -0.3 * out; p.hipY = 100;
      p.reach = 'foot';
      break;
    case 'lowpunch':
      // Stays crouched and jabs at the body.
      p.hipY = 60; p.legs = [[-0.3, 2.2], [1.1, 1.9]];
      p.arms[1] = [mix(0.9, 1.5, out) - wind * 0.3, mix(-2.0, -0.05, out)];
      p.arms[0] = [1.0, -1.9];
      p.lean = 0.35 + 0.15 * out; p.hipX = out * 8;
      p.reach = 'hand';
      break;
    case 'lowkick':
      // Drops to the floor and sweeps the front leg along the ground.
      p.hipY = mix(60, 40, out); p.legs = [[-0.4, 2.4], [mix(1.0, 1.6, out), mix(1.6, 0.02, out)]];
      p.arms = [[mix(0.6, -0.4, out), -0.4], [mix(0.9, 0.5, out), -0.6]];
      p.lean = 0.4 - 0.2 * out; p.rot = -0.1 * out;
      p.reach = 'foot';
      break;
    case 'spin':
      p.rot = phase === 1 ? t * TAU * 2 : 0;
      p.arms = [[mix(0.6, 1.57, Math.max(out, wind)), -0.1], [mix(0.8, 1.57, Math.max(out, wind)), -0.1]];
      p.legs = [[-0.3, 0.2], [0.3, 0.2]];
      p.reach = 'hand';
      break;
  }
}

/** Each Lord's resting fighting stance, so they read as different people before they move. */
function stance(c: Character, p: Pose, breathe: number, time: number) {
  switch (c.id) {
    case 'BBL': // a tidy boxer's guard
      p.arms = [[0.85, -2.0], [1.1, -2.2]]; p.legs = [[-0.3, 0.2], [0.3, 0.15]]; p.lean = 0.08;
      break;
    case 'OMN': // open palms, floating
      p.arms = [[0.6, -0.7], [0.9, -0.9]]; p.legs = [[-0.12, 0.25], [0.15, 0.3]]; p.yOff = 10 + breathe * 5;
      break;
    case 'ANN': // wide and planted, hands low
      p.arms = [[0.45, -0.5], [0.75, -0.8]]; p.legs = [[-0.4, 0.15], [0.42, 0.15]]; p.hipY = 104; p.lean = 0.02;
      break;
    case 'NNT': // one hand ready, the other waving to the crowd now and then
      p.arms = [[0.9, -1.9], [1.0, -1.6]]; p.legs = [[-0.28, 0.2], [0.3, 0.2]];
      if (Math.sin(time * 0.013) > 0.6) p.arms[0] = [2.8 + Math.sin(time * 0.3) * 0.25, -0.4];
      break;
    case 'GUL': // low and bouncy
      p.arms = [[1.0, -2.1], [1.2, -2.2]]; p.legs = [[-0.42, 0.55], [0.5, 0.6]]; p.hipY = 96; p.lean = 0.2;
      p.yOff = Math.abs(Math.sin(time * 0.16)) * 6;
      break;
    case 'DDN': // still, cane hand forward, the other hand tucked
      p.arms = [[0.25, -1.4], [0.8, -0.9]]; p.legs = [[-0.2, 0.1], [0.24, 0.1]]; p.lean = -0.02;
      break;
  }
}

/**
 * Layers each Lord's fighting persona over a strike, so the same button reads differently per Lord:
 * Babu boxes tight and crisp, the Swami flows and floats, Annachi spins round into heavy blows,
 * Netaji plays to the crowd, Gully Gopi bounces in low and fast, and Don Dhandha lunges like a fencer.
 * `slot` is the strike button (0 jab, 1 heavy, 2 special, 3 finisher) or -1 for a combo part.
 */
function persona(c: Character, p: Pose, slot: number, kind: MoveKind | undefined, phase: 0 | 1 | 2, t: number, time: number) {
  const { out, wind } = extension(phase, t);
  const heavy = slot === 1 || slot === 2 || kind === 'spin';
  switch (c.id) {
    case 'BBL': // tight guard, shoulder rolls into every punch, chin tucked
      p.head = 0.18; p.lean += 0.06 * out - 0.05 * wind; p.hipX += 6 * out;
      if (p.reach === 'hand') p.arms[0] = [1.15 - out * 0.2, -2.2];
      p.ghost = phase === 1 ? 0.5 : 0;
      break;
    case 'OMN': // floats, palms trail in slow waves, leaves a shimmer behind
      p.yOff += 12 + Math.sin(time * 0.09) * 5 + out * 8;
      p.arms[0][1] += Math.sin(t * Math.PI) * 0.5; p.arms[1][1] += Math.sin(t * Math.PI + 1) * 0.35;
      p.lean -= 0.05;
      p.legs = [[p.legs[0][0] - 0.1, p.legs[0][1] + 0.35], [p.legs[1][0], p.legs[1][1] + 0.25]];
      p.ghost = phase === 2 ? 0.4 : 0.8;
      break;
    case 'ANN': // big wind-ups, spins all the way round before heavy blows, plants hard on impact
      p.hipX -= wind * 10; p.lean -= wind * 0.12;
      if (heavy && phase === 0) p.turn = ease(t);
      p.squash += out * 0.05 * (phase === 1 ? 1 : 0);
      p.legs[0][0] -= 0.12; p.legs[1][0] += 0.1;
      p.ghost = heavy && phase !== 2 ? 0.9 : phase === 1 ? 0.4 : 0;
      break;
    case 'NNT': // showy: wide swings, then a wave to the crowd as the strike recovers
      p.lean *= 1.25; p.hipX *= 1.2;
      if (phase === 2 && p.reach === 'hand') p.arms[0] = [mix(p.arms[0][0], 2.7 + Math.sin(time * 0.35) * 0.2, ease(t)), -0.35];
      if (heavy && phase === 1) p.turn = easeOut(t);
      p.ghost = phase === 1 ? 0.5 : 0;
      break;
    case 'GUL': // low, springy, hops into strikes
      p.hipY -= 8; p.lean += 0.1;
      p.yOff += phase === 0 ? Math.sin(t * Math.PI) * 16 : phase === 1 ? 6 * (1 - t) : 0;
      p.squash += phase === 0 ? -0.05 * Math.sin(t * Math.PI) : 0;
      p.ghost = phase === 1 ? 0.6 : 0;
      break;
    case 'DDN': // barely winds up, then a long fencing lunge
      if (p.reach === 'hand' && slot !== -1) {
        p.legs = [[-0.25 - 0.6 * out, 0.12], [0.3 + 0.55 * out, 0.35 * out]];
        p.hipX += 20 * out; p.hipY -= 12 * out; p.lean += 0.12 * out;
        p.arms[0] = [-0.3 * out + 0.25, -1.4];
      }
      p.hipX += wind * 3;
      p.ghost = phase === 1 ? 0.7 : 0;
      break;
  }
}

export function pose(f: Fighter, time: number): Pose {
  const c = BY_ID[f.id];
  const p: Pose = {
    hipX: 0, hipY: 108, lean: 0.05, head: 0, rot: 0, yOff: 0, squash: 0,
    arms: [[0.5, -0.9], [0.7, -1.3]],
    legs: [[-0.18, 0.1], [0.22, 0.1]],
    prop: 0, reach: null, turn: 0, ghost: 0,
  };
  const breathe = Math.sin(time * 0.06 + (f.id.charCodeAt(0) % 7));
  switch (f.st) {
    case St.Idle:
      stance(c, p, breathe, time);
      p.hipY += breathe * 1.5;
      p.arms[1][0] += breathe * 0.04;
      if (f.land > 0) { const k = f.land / 5; p.hipY -= 22 * k; p.legs[0][1] += 0.9 * k; p.legs[1][1] += 0.9 * k; p.squash = 0.1 * k; }
      break;
    case St.Win: {
      const b = Math.abs(Math.sin(f.t * 0.12));
      p.arms = [[2.7 + b * 0.2, -0.2], [2.9 - b * 0.2, -0.3]];
      p.yOff = b * 14; p.head = -0.1;
      if (c.id === 'OMN') p.yOff += 10;
      break;
    }
    case St.Walk: {
      // Stride is driven by distance covered, so feet do not slide on the floor.
      const ph = f.x * 0.045 * f.facing;
      const w = Math.sin(ph) * 0.45;
      stance(c, p, breathe, time);
      p.legs = [[-0.1 + w, Math.max(0, Math.cos(ph)) * 0.7 + 0.1], [0.1 - w, Math.max(0, -Math.cos(ph)) * 0.7 + 0.1]];
      p.arms[0][0] -= w * 0.4; p.arms[1][0] += w * 0.4;
      p.hipY += Math.abs(Math.cos(ph)) * 4 - 2;
      p.lean += Math.sign(f.vx * f.facing) * 0.06;
      break;
    }
    case St.Jump: {
      // Tuck on the way up, extend the legs to meet the ground on the way down.
      const rising = clamp01(f.vy / 12);
      const falling = clamp01(-f.vy / 12);
      p.legs = [[-0.5 + falling * 0.3, 1.6 - falling * 1.2], [0.8 - falling * 0.5, 1.8 - falling * 1.3]];
      p.hipY = 100;
      p.arms = [[1.4 + rising * 0.8, -0.6], [1.9 + rising * 0.6, -0.8]];
      p.squash = -0.06 * rising;
      break;
    }
    case St.Crouch:
      p.hipY = 58; p.legs = [[-0.3, 2.2], [1.1, 1.9]]; p.lean = 0.35;
      p.arms = [[0.9, -1.8], [1.1, -2.0]];
      break;
    case St.Guard:
    case St.Blockstun: {
      p.arms = [[1.3, -2.1], [1.5, -2.3]]; p.lean = -0.05; p.head = 0.2;
      p.legs = [[-0.4, 0.3], [0.38, 0.25]]; p.hipY = 102;
      if (f.st === St.Blockstun) { const a = 1 - ease(clamp01(f.t / 10)); p.lean = -0.22 * a; p.hipX = -8 * a; p.squash = 0.05 * a; }
      break;
    }
    case St.Hitstun: {
      // React to where the hit landed: heads snap back, bodies fold, legs buckle.
      const a = 1 - ease(clamp01(f.t / 22));
      p.hipX = -12 * a;
      if (f.hurtH === 0) {
        p.head = -0.7 * a; p.lean = -0.4 * a;
        p.arms = [[-0.2, -0.5], [1.8 * a + 0.5, -0.4]];
        p.legs = [[-0.35, 0.3], [0.45, 0.4]];
      } else if (f.hurtH === 1) {
        p.lean = 0.5 * a; p.head = 0.3 * a; p.hipY = 108 - 10 * a;
        p.arms = [[0.4, -2.2], [0.6, -2.3]];
        p.legs = [[-0.4, 0.5 * a], [0.3, 0.6 * a]];
      } else {
        p.hipY = 108 - 26 * a; p.lean = 0.2 * a; p.head = -0.2 * a;
        p.arms = [[-0.6 * a + 0.5, -0.4], [2.0 * a + 0.4, -0.3]];
        p.legs = [[-0.25, 1.2 * a], [0.5, 1.4 * a]];
      }
      p.squash = 0.07 * a;
      if (f.y > 0) { p.rot = -0.25 * a; p.legs = [[-0.6, 0.8], [0.2, 0.9]]; }
      break;
    }
    case St.KO: {
      const t = Math.min(1, f.t / 28);
      p.rot = -ease(t) * 1.45; p.lean = -0.3;
      p.arms = [[2.5, 0], [1.4, -0.3]];
      p.legs = [[0.1, 0.2], [0.4, 0.4]];
      p.yOff = f.y > 0 ? 0 : -8 * t;
      p.squash = f.y <= 0 && f.t > 20 && f.t < 30 ? 0.08 : 0;
      break;
    }
    case St.Attack: {
      const { k, p: t, phase } = attackPhase(f);
      const strike = moveOf(c, k);
      const e = ease(t);
      const { out, wind } = extension(phase, t);
      stance(c, p, 0, time);
      p.yOff = 0;
      if (strike.kind) comboPose(p, strike.kind, phase, t);
      else if (k === 0) { // quick jab
        p.arms[1] = [mix(0.9, 1.6, out) - wind * 0.3, mix(-2.0, -0.05, out)];
        p.lean = 0.08 + 0.2 * out - wind * 0.08;
        p.hipX = out * 10;
        p.reach = 'hand';
      } else if (k === 1) { // heavy swing with the prop: big wind-up, full body rotation, long follow-through
        const swing = phase === 0 ? 0 : phase === 1 ? easeOut(t) : 1;
        p.arms[0] = [mix(0.5, 2.9, phase === 0 ? e : 1) - swing * 1.7 - (phase === 2 ? e * 0.5 : 0), -0.3];
        p.arms[1] = [mix(0.7, 1.4, out), -0.8];
        p.lean = mix(-0.2 * wind, 0.35, swing) * (phase === 2 ? 1 - e : 1);
        p.hipX = swing * 14 * (phase === 2 ? 1 - e : 1);
        p.legs = [[-0.45, 0.25], [0.45 + swing * 0.15, 0.2]];
        p.prop = 1;
        p.reach = 'hand';
      } else if (k === 2) { // signature special
        p.arms = [[mix(0.5, 1.5, out) - wind * 0.4, -0.2], [mix(0.7, 1.6, out) - wind * 0.5, -0.1]];
        p.lean = 0.35 * out - wind * 0.12;
        if (strike.lift && phase === 1 && c.id !== 'ANN') p.rot = 0;
        if (strike.lift) p.yOff = Math.sin(Math.min(1, (f.t / (strike.startup + strike.active))) * Math.PI) * 50;
        if (strike.dash) { p.legs = [[-0.9 * out - wind * 0.2, 0.4], [0.8 * out, 0.3]]; p.lean += 0.15 * out; }
        if (strike.hits && !strike.projectile) p.rot = phase === 1 ? t * TAU * 2 : 0;
        p.reach = strike.projectile ? null : 'hand';
      } else { // finisher
        if (strike.projectile) {
          p.arms = [[mix(0.5, 1.7, out) - wind * 0.6, -0.1], [mix(0.7, 1.55, out) - wind * 0.6, 0]];
          p.lean = 0.25 * out - 0.15 * wind;
        } else if (strike.height === 'low' && !strike.lift) {
          p.hipY = mix(108, 70, Math.max(out, wind * 0.4));
          p.legs = [[-0.6, 1.6 * out], [mix(0.2, 1.45, out), 0]];
          p.arms = [[mix(0.5, 2.2, out), -0.3], [mix(0.7, 1.0, out), -0.5]];
          p.lean = -0.2 * out;
          p.reach = 'foot';
          if (c.id === 'GUL' || c.id === 'ANN') {
            // Overhead slam into the ground.
            p.legs = [[-0.3, 0.3 + out * 0.5], [0.35, 0.3 + out * 0.5]];
            p.hipY = 108 - out * 34;
            p.arms = [[mix(0.5, 3.0, phase === 0 ? e : 1 - out), -0.2], [mix(0.7, 3.0, phase === 0 ? e : 1 - out), -0.2]];
            p.squash = out * 0.08;
            p.reach = 'hand';
          }
        } else {
          p.arms = [[mix(0.5, 3.0, phase === 0 ? e : 0) + (phase === 1 ? 1.5 : 0), -0.2], [mix(0.7, 3.0, phase === 0 ? e : 0) + (phase === 1 ? 1.3 : 0), -0.2]];
          p.lean = phase === 1 ? 0.4 : -0.1 * wind;
          p.yOff = strike.lift ? Math.sin(Math.min(1, f.t / (strike.startup + strike.active)) * Math.PI) * 70 : 0;
          p.squash = -0.05 * out;
          p.reach = 'hand';
        }
        p.prop = 1;
      }
      persona(c, p, strike.kind ? -1 : k, strike.kind, phase, t, time);
      if (f.y > 0 && !strike.lift && strike.kind !== 'airpunch' && strike.kind !== 'airkick') p.hipY = Math.min(p.hipY, 100);
      break;
    }
  }
  return p;
}

const angDiff = (a: number, b: number) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

/** Eases one pose toward another, so states flow into each other instead of snapping. */
export function blendPose(a: Pose, b: Pose, k: number): Pose {
  const m = (x: number, y: number) => x + (y - x) * k;
  return {
    hipX: m(a.hipX, b.hipX), hipY: m(a.hipY, b.hipY), lean: m(a.lean, b.lean), head: m(a.head, b.head),
    rot: b.rot === 0 && Math.abs(a.rot % TAU) < 0.05 ? 0 : a.rot + angDiff(a.rot, b.rot) * k,
    yOff: m(a.yOff, b.yOff), squash: m(a.squash, b.squash),
    arms: [[m(a.arms[0][0], b.arms[0][0]), m(a.arms[0][1], b.arms[0][1])], [m(a.arms[1][0], b.arms[1][0]), m(a.arms[1][1], b.arms[1][1])]],
    legs: [[m(a.legs[0][0], b.legs[0][0]), m(a.legs[0][1], b.legs[0][1])], [m(a.legs[1][0], b.legs[1][0]), m(a.legs[1][1], b.legs[1][1])]],
    prop: b.prop > 0 ? b.prop : m(a.prop, 0) > 0.5 ? m(a.prop, 0) : 0,
    reach: b.reach, turn: b.turn, ghost: m(a.ghost, b.ghost),
  };
}

// ---------- fighter drawing ----------

/** Light comes from the upper left of the screen; `lx` turns that into the fighter's facing-flipped space. */
let lx = -1;
let rimColor = '#ffffff';
const INK = '#120d0a';

/**
 * A limb drawn as two tapered, cylinder-shaded segments with a dark ink outline,
 * so arms and legs read as round forms rather than flat strokes.
 */
function limb(ctx: CanvasRenderingContext2D, pts: [number, number][], w: number, color: string) {
  const widths = [w * 1.12, w * 0.92, w * 0.82];
  const seg = (i: number) => {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const nx = -(by - ay) / len, ny = (bx - ax) / len;
    const wa = widths[i] / 2, wb = widths[i + 1] / 2;
    const quad = new Path2D();
    quad.moveTo(ax + nx * wa, ay + ny * wa); quad.lineTo(bx + nx * wb, by + ny * wb);
    quad.lineTo(bx - nx * wb, by - ny * wb); quad.lineTo(ax - nx * wa, ay - ny * wa); quad.closePath();
    // Round caps are separate shapes so their winding can never cut a hole in the quad.
    const caps = [new Path2D(), new Path2D()];
    caps[0].arc(ax, ay, wa, 0, TAU); caps[1].arc(bx, by, wb, 0, TAU);
    // Shade across the limb: the side facing the light is lit, the other falls into shadow.
    const lit = nx * lx * 0.6 + ny * -0.8 > 0 ? 1 : -1;
    const g = ctx.createLinearGradient(ax - nx * wa * lit, ay - ny * wa * lit, ax + nx * wa * lit, ay + ny * wa * lit);
    g.addColorStop(0, shade(color, -0.38));
    g.addColorStop(0.45, color);
    g.addColorStop(0.78, shade(color, 0.22));
    g.addColorStop(1, shade(color, -0.05));
    return { quad, caps, g };
  };
  const parts = [seg(0), seg(1)];
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK; ctx.lineWidth = 5;
  for (const pt of parts) { ctx.stroke(pt.quad); ctx.stroke(pt.caps[0]); ctx.stroke(pt.caps[1]); }
  for (const pt of parts) { ctx.fillStyle = pt.g; ctx.fill(pt.caps[0]); ctx.fill(pt.caps[1]); ctx.fill(pt.quad); }
}

function joint(x: number, y: number, a: number, len: number): [number, number] {
  return [x + Math.sin(a) * len, y + Math.cos(a) * len];
}

function chain(x: number, y: number, a1: number, a2: number, l1: number, l2: number): [number, number][] {
  const m = joint(x, y, a1, l1);
  const e = joint(m[0], m[1], a1 + a2, l2);
  return [[x, y], m, e];
}

/** A ball with a soft highlight toward the light: fists, beads and knuckles. */
function blob(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
  const g = ctx.createRadialGradient(x + lx * r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, shade(fill, 0.3)); g.addColorStop(0.6, fill); g.addColorStop(1, shade(fill, -0.3));
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = g; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
}

/** A shoe that points along the foot, with a lit toe cap. */
function shoe(ctx: CanvasRenderingContext2D, leg: [number, number][], color: string) {
  const [kx, ky] = leg[1], [ax, ay] = leg[2];
  const shin = Math.atan2(ay - ky, ax - kx);
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(shin - Math.PI / 2);
  const g = ctx.createLinearGradient(0, -8, 0, 8);
  g.addColorStop(0, shade(color, 0.35)); g.addColorStop(1, shade(color, -0.3));
  ctx.beginPath();
  ctx.moveTo(-9, -6); ctx.quadraticCurveTo(20, -10, 23, 2); ctx.quadraticCurveTo(22, 8, 4, 8); ctx.lineTo(-9, 8); ctx.closePath();
  ctx.fillStyle = g; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
  ctx.restore();
}

function drawProp(ctx: CanvasRenderingContext2D, c: Character, hx: number, hy: number, angle: number) {
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(-angle + Math.PI / 2);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#120d0a';
  switch (c.id) {
    case 'BBL': // glowing briefcase
      ctx.fillStyle = '#3a2410'; ctx.fillRect(-4, -18, 40, 30); ctx.strokeRect(-4, -18, 40, 30);
      ctx.fillStyle = '#e3b341'; ctx.fillRect(12, -22, 8, 6); ctx.fillRect(-4, -5, 40, 3);
      break;
    case 'OMN': // prayer-bead chain
      for (let i = 0; i < 9; i++) blob(ctx, i * 6, Math.sin(i) * 4, 4, i === 4 ? '#46d4e6' : '#7b3fa0');
      break;
    case 'ANN': // ceremonial scissors
      ctx.strokeStyle = '#d9d9d9'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(42, 4); ctx.moveTo(0, 6); ctx.lineTo(42, -4); ctx.stroke();
      blob(ctx, -4, -7, 5, '#f2c14e'); blob(ctx, -4, 7, 5, '#f2c14e');
      break;
    case 'NNT': // rolled manifesto
      ctx.fillStyle = '#f7f3e3'; ctx.fillRect(0, -7, 42, 14); ctx.strokeRect(0, -7, 42, 14);
      ctx.fillStyle = '#e8772e'; ctx.fillRect(18, -7, 6, 14);
      break;
    case 'GUL': // the infamous chappal
      ctx.fillStyle = '#6b4a2b'; ctx.beginPath(); ctx.ellipse(18, 0, 22, 9, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#a6d63a'; ctx.beginPath(); ctx.moveTo(10, -6); ctx.lineTo(18, 2); ctx.lineTo(26, -6); ctx.stroke();
      break;
    case 'DDN': // gold-topped cane
      ctx.strokeStyle = '#120d0a'; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(70, 0); ctx.stroke();
      ctx.strokeStyle = '#2a2026'; ctx.lineWidth = 4; ctx.stroke();
      blob(ctx, 0, 0, 7, '#c9a24a');
      break;
  }
  ctx.restore();
}

/** Paints a soft rim of arena light along the shadowed edge of a shape, which lifts it off the background. */
function rim(ctx: CanvasRenderingContext2D, shape: Path2D, width: number) {
  ctx.save();
  ctx.clip(shape);
  ctx.translate(lx * -width * 0.6, width * 0.2);
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = rimColor; ctx.lineWidth = width;
  ctx.stroke(shape);
  ctx.restore();
}

function drawHead(ctx: CanvasRenderingContext2D, c: Character, x: number, y: number, tilt: number, time: number, hurt: boolean) {
  const L = c.look;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  const r = 27;
  // neck, shaded under the jaw
  const ng = ctx.createLinearGradient(0, 12, 0, 30);
  ng.addColorStop(0, shade(L.skin, -0.45)); ng.addColorStop(1, shade(L.skin, -0.1));
  ctx.fillStyle = ng; ctx.fillRect(-9, 12, 18, 18);
  // swami's beard sits behind the face outline
  if (L.head === 'swami') {
    const bg = ctx.createLinearGradient(-20, 0, 24, 60);
    bg.addColorStop(0, '#ffffff'); bg.addColorStop(1, shade(L.hair, -0.25));
    ctx.fillStyle = bg; ctx.beginPath();
    ctx.moveTo(-22, 4); ctx.quadraticCurveTo(-18, 58, 6, 66); ctx.quadraticCurveTo(26, 50, 24, 4); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
  }
  // ear behind the cheek
  blob(ctx, -6, 2, 7, shade(L.skin, -0.08));
  // skull: lit from the key light, with a jaw shadow and a nose that breaks the outline
  const face = new Path2D();
  face.arc(0, 0, r, 0, TAU);
  face.moveTo(r - 2, -2); face.quadraticCurveTo(r + 7, 4, r - 1, 9);
  const g = ctx.createRadialGradient(lx * -r * 0.15 + r * 0.25, -r * 0.45, r * 0.15, 0, 0, r * 1.15);
  g.addColorStop(0, shade(L.skin, 0.22)); g.addColorStop(0.55, L.skin); g.addColorStop(1, shade(L.skin, -0.42));
  ctx.fillStyle = g; ctx.fill(face);
  ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke(face);
  ctx.fillStyle = 'rgba(80,20,10,.16)'; ctx.beginPath(); ctx.ellipse(12, 8, 7, 4, 0, 0, TAU); ctx.fill(); // cheek
  rim(ctx, face, 6);
  // hair and headwear
  const hg = ctx.createLinearGradient(0, -r - 10, 0, 0);
  hg.addColorStop(0, shade(L.hair, 0.28)); hg.addColorStop(1, shade(L.hair, -0.2));
  ctx.fillStyle = hg;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  switch (L.head) {
    case 'businessman':
      ctx.beginPath(); ctx.moveTo(-r, -2); ctx.quadraticCurveTo(-r, -r - 6, 4, -r - 4); ctx.quadraticCurveTo(r + 4, -r, r, -6); ctx.quadraticCurveTo(2, -16, -r, -2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, -4, r - 6, -2.4, -1.4); ctx.stroke();
      break;
    case 'swami':
      ctx.beginPath(); ctx.ellipse(-r + 2, 2, 6, 10, 0, 0, TAU); ctx.fill();
      break;
    case 'annachi':
      ctx.beginPath(); ctx.ellipse(0, -r + 6, r + 1, 12, 0, Math.PI, TAU); ctx.fill(); ctx.stroke();
      break;
    case 'netaji': {
      const cap = ctx.createLinearGradient(0, -r - 12, 0, -10);
      cap.addColorStop(0, '#ffffff'); cap.addColorStop(1, '#d9d2bd');
      ctx.fillStyle = cap;
      ctx.beginPath(); ctx.moveTo(-r - 2, -10); ctx.lineTo(-r + 6, -r - 12); ctx.lineTo(r - 4, -r - 10); ctx.lineTo(r + 2, -10); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = L.hair; ctx.fillRect(-r + 2, -10, 6, 10);
      break;
    }
    case 'gully':
      ctx.beginPath();
      for (let i = 0; i < 7; i++) { const a = Math.PI + (i / 6) * Math.PI; ctx.lineTo(Math.cos(a) * (r + 6 + (i % 2) * 6), Math.sin(a) * (r + 6 + (i % 2) * 6) + 2); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      break;
    case 'don':
      ctx.beginPath(); ctx.ellipse(-2, -r + 8, r + 2, 14, -0.1, Math.PI, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.beginPath(); ctx.arc(-2, -r + 10, r - 4, -2.6, -1.6); ctx.stroke();
      break;
  }
  // brow shadow over the eyes
  ctx.fillStyle = 'rgba(0,0,0,.14)'; ctx.beginPath(); ctx.ellipse(13, -7, 11, 4, 0, 0, TAU); ctx.fill();
  // eyes
  const blink = Math.sin(time * 0.05 + x) > 0.97;
  ctx.fillStyle = INK;
  if (L.head === 'don') {
    ctx.fillStyle = '#0a0a0a'; ctx.fillRect(2, -6, 24, 9); ctx.fillStyle = '#c9a24a'; ctx.fillRect(4, -5, 6, 2);
  } else if (L.head === 'netaji' || L.head === 'businessman') {
    ctx.beginPath(); ctx.arc(14, -3, 3, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.arc(14, -3, 7, 0, TAU); ctx.fill();
    ctx.strokeStyle = L.head === 'businessman' ? '#e3b341' : INK; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(14, -3, 7, 0, TAU); ctx.stroke();
  } else if (hurt || blink) {
    ctx.fillRect(9, -4, 10, 3);
  } else {
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(14, -3, 4.5, 3.6, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(15, -3, 2.6, 0, TAU); ctx.fill();
    if (L.head === 'swami') { ctx.fillStyle = shade(L.skin, -0.1); ctx.fillRect(9, -7.5, 11, 4); } // serene half-closed eyes
  }
  // moustaches, mouths and stubble
  ctx.fillStyle = L.head === 'swami' ? L.hair : '#141414';
  if (L.head === 'annachi') { ctx.beginPath(); ctx.ellipse(16, 10, 12, 5, 0.1, 0, TAU); ctx.fill(); }
  if (L.head === 'don') { ctx.fillRect(10, 9, 16, 3); }
  if (L.head === 'netaji') { ctx.fillStyle = '#e9e4da'; ctx.beginPath(); ctx.ellipse(16, 10, 10, 4, 0, 0, TAU); ctx.fill(); }
  if (L.head === 'gully') { ctx.fillStyle = 'rgba(20,20,20,.35)'; ctx.beginPath(); ctx.arc(8, 10, 15, 0, Math.PI); ctx.fill(); }
  ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
  ctx.beginPath();
  if (hurt) ctx.arc(18, 16, 5, 0, TAU);
  else if (L.head === 'gully' || L.head === 'businessman') ctx.arc(14, 12, 7, 0.2, Math.PI - 0.6); // grin, smirk
  else ctx.moveTo(10, 16), ctx.lineTo(22, 15);
  ctx.stroke();
  ctx.restore();
}

/** Skeleton points for a pose, in the fighter's local space. */
function rig(p: Pose) {
  const hipX = p.hipX;
  const hipY = -p.hipY;
  const neck: [number, number] = [hipX + Math.sin(p.lean) * 92, hipY - Math.cos(p.lean) * 92];
  const shoulder: [number, number] = [mix(hipX, neck[0], 0.88), mix(hipY, neck[1], 0.88)];
  // Arm angles are measured from "down", mirrored so a positive angle moves the arm forward.
  const arm = (a: [number, number], dx: number) => {
    const pts = chain(shoulder[0] + dx, shoulder[1], Math.PI - a[0] + Math.PI, a[1], 46, 44);
    for (const pt of pts) pt[0] = shoulder[0] + (pt[0] - shoulder[0]) * -1;
    return pts;
  };
  return {
    hipX, hipY, neck, shoulder,
    backArm: arm(p.arms[0], -6), frontArm: arm(p.arms[1], 4),
    backLeg: chain(hipX - 8, hipY, p.legs[0][0], -p.legs[0][1], 54, 56),
    frontLeg: chain(hipX + 8, hipY, p.legs[1][0], -p.legs[1][1], 54, 56),
  };
}

function drawFighter(ctx: CanvasRenderingContext2D, f: Fighter, time: number, highlight: boolean, p: Pose = pose(f, time), prev?: Pose) {
  const c = BY_ID[f.id];
  const L = c.look;
  const hurt = f.st === St.Hitstun || f.st === St.KO;
  lx = -f.facing;
  ctx.save();
  ctx.translate(0, -f.y - p.yOff);
  // A spin-around squeezes the body through side-on, so it reads as turning in depth, not flipping.
  const turn = Math.cos(p.turn * TAU);
  const sx = Math.sign(turn || 1) * Math.max(0.12, Math.abs(turn));
  ctx.scale(f.facing * sx * L.build * (1 + p.squash * 0.6), L.height * (1 - p.squash));
  ctx.rotate(p.rot);

  const { hipX, hipY, neck, backArm, frontArm, backLeg, frontLeg } = rig(p);
  const dark = (col: string) => shade(col, -0.3);
  const sleeve = L.outfit;
  const pants = L.head === 'annachi' ? '#f4f1e8' : L.head === 'netaji' ? '#f2ead3' : L.outfit2 === '#f5f5f0' ? L.outfit : L.outfit2;
  const shoeCol = L.head === 'gully' ? '#6b4a2b' : L.head === 'swami' ? '#7a4a2a' : '#1d1714';

  // Don Dhandha's shadow moves a beat early.
  if (c.id === 'DDN') {
    ctx.save(); ctx.globalAlpha = 0.25; ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.ellipse(30, -4 + f.y + p.yOff, 70, 10, 0, 0, TAU); ctx.fill(); ctx.restore();
  }

  // motion smear behind the striking hand or foot
  if (prev && p.reach && f.st === St.Attack) {
    const now = rig(p), was = rig(prev);
    const [a, b] = p.reach === 'hand' ? [was.frontArm[2], now.frontArm[2]] : [was.frontLeg[2], now.frontLeg[2]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d > 10) {
      const sg = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
      sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(1, hexA(c.palette[1], 0.55));
      ctx.strokeStyle = sg; ctx.lineCap = 'round'; ctx.lineWidth = 20;
      ctx.beginPath(); ctx.moveTo(a[0] - (b[0] - a[0]) * 0.6, a[1] - (b[1] - a[1]) * 0.6); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
  }

  // back limbs, darker because they are further from the light
  limb(ctx, backLeg, 22, dark(pants));
  shoe(ctx, backLeg, shade(shoeCol, -0.2));
  limb(ctx, backArm, 18, dark(sleeve));
  blob(ctx, backArm[2][0], backArm[2][1], 9, shade(L.skin, -0.2));
  if (p.prop > 0) drawProp(ctx, c, backArm[2][0], backArm[2][1], Math.atan2(backArm[2][1] - backArm[1][1], backArm[2][0] - backArm[1][0]) * -1 + Math.PI / 2);
  else if (c.id === 'BBL' || c.id === 'DDN') drawProp(ctx, c, backArm[2][0], backArm[2][1], c.id === 'DDN' ? 0.2 : Math.PI);

  // front leg
  limb(ctx, frontLeg, 22, pants);
  shoe(ctx, frontLeg, shoeCol);

  // veshti and long kurta drape over the legs, swinging with the body
  if (L.head === 'annachi' || L.head === 'netaji' || L.head === 'swami') {
    const len = L.head === 'annachi' ? 100 : L.head === 'swami' ? 104 : 58;
    const hem = Math.min(-6, hipY + len);
    const sway = Math.sin(time * 0.1) * 3 - f.vx * f.facing * 1.5 + (frontLeg[1][0] - hipX) * 0.25;
    const drape = new Path2D();
    drape.moveTo(hipX - 30, hipY - 10);
    drape.lineTo(hipX + 30, hipY - 10);
    drape.quadraticCurveTo(hipX + 38 + Math.sin(p.lean) * 10, (hipY + hem) / 2, hipX + 34 + sway + Math.sin(p.lean) * 10, hem);
    drape.lineTo(hipX - 34 + sway * 0.5, hem);
    drape.closePath();
    const base = L.head === 'swami' ? L.outfit : L.head === 'annachi' ? '#f4f1e8' : L.outfit;
    const dg = ctx.createLinearGradient(hipX - 34, 0, hipX + 34, 0);
    dg.addColorStop(0, shade(base, lx < 0 ? 0.12 : -0.25)); dg.addColorStop(0.5, base); dg.addColorStop(1, shade(base, lx < 0 ? -0.25 : 0.12));
    ctx.fillStyle = dg; ctx.fill(drape); ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke(drape);
    // fold lines
    ctx.strokeStyle = 'rgba(0,0,0,.14)'; ctx.lineWidth = 2;
    for (const fx of [-14, 8]) { ctx.beginPath(); ctx.moveTo(hipX + fx, hipY); ctx.lineTo(hipX + fx * 1.3 + sway * 0.5, hem - 4); ctx.stroke(); }
    if (L.head === 'annachi') { ctx.fillStyle = L.trim; ctx.fillRect(hipX - 34 + sway * 0.5, hem - 9, 68 + sway * 0.5, 7); }
  }

  // torso, shaded as a rounded form with a rim of arena light
  ctx.save();
  ctx.translate(hipX, hipY);
  ctx.rotate(p.lean);
  const torso = new Path2D();
  torso.moveTo(-30, 6); torso.lineTo(30, 6); torso.lineTo(36, -86); torso.quadraticCurveTo(0, -100, -36, -86); torso.closePath();
  const g = ctx.createRadialGradient(lx * -14 + 6, -64, 6, 0, -44, 70);
  g.addColorStop(0, shade(L.outfit, 0.24));
  g.addColorStop(0.55, L.outfit);
  g.addColorStop(1, shade(L.outfit, -0.35));
  ctx.fillStyle = g;
  ctx.fill(torso); ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke(torso);
  // outfit details
  switch (L.head) {
    case 'businessman':
    case 'don':
      ctx.fillStyle = L.head === 'don' ? L.outfit2 : '#f5f5f0';
      ctx.beginPath(); ctx.moveTo(-10, -88); ctx.lineTo(10, -88); ctx.lineTo(4, -40); ctx.lineTo(-4, -40); ctx.fill();
      ctx.fillStyle = L.head === 'don' ? '#0c0c0c' : L.trim;
      ctx.beginPath(); ctx.moveTo(-4, -86); ctx.lineTo(4, -86); ctx.lineTo(6, -50); ctx.lineTo(0, -44); ctx.lineTo(-6, -50); ctx.fill();
      ctx.strokeStyle = shade(L.outfit, 0.3); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-12, -88); ctx.lineTo(4, -30); ctx.moveTo(12, -88); ctx.lineTo(4, -30); ctx.stroke();
      if (L.head === 'don') { ctx.fillStyle = L.trim; ctx.beginPath(); ctx.arc(18, -60, 3, 0, TAU); ctx.fill(); }
      break;
    case 'swami':
      ctx.strokeStyle = L.trim; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(-30, -84); ctx.lineTo(28, 0); ctx.stroke();
      for (let i = 0; i < 9; i++) blob(ctx, -16 + Math.sin(i / 8 * Math.PI) * 18 + i * 2, -80 + i * 6, 4, i % 2 ? '#7b3fa0' : '#46d4e6');
      break;
    case 'annachi':
      ctx.strokeStyle = L.trim; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.moveTo(-28, -84); ctx.lineTo(26, 0); ctx.stroke();
      ctx.fillStyle = '#ccc'; for (let i = 0; i < 4; i++) ctx.fillRect(-2, -78 + i * 18, 4, 4);
      break;
    case 'netaji':
      ctx.fillStyle = '#d9d0b8'; for (let i = 0; i < 4; i++) ctx.fillRect(-2, -80 + i * 14, 4, 4);
      ctx.fillStyle = L.trim; ctx.beginPath(); ctx.arc(-16, -64, 7, 0, TAU); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
      break;
    case 'gully':
      ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.lineWidth = 4;
      for (let i = -24; i <= 24; i += 12) { ctx.beginPath(); ctx.moveTo(i, 4); ctx.lineTo(i * 1.2, -88); ctx.stroke(); }
      for (let j = -80; j < 0; j += 14) { ctx.beginPath(); ctx.moveTo(-32, j); ctx.lineTo(32, j); ctx.stroke(); }
      ctx.fillStyle = '#c9a24a'; ctx.fillRect(-14, -4, 28, 10); ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.strokeRect(-14, -4, 28, 10);
      break;
  }
  // the head casts a soft shadow on the chest; a rim of arena light runs down the back
  ctx.save(); ctx.clip(torso);
  ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(8, -90, 26, 12, 0, 0, TAU); ctx.fill();
  ctx.restore();
  rim(ctx, torso, 8);
  ctx.restore();

  // flowing scarves
  if (L.head === 'netaji' || L.head === 'gully') {
    const flap = Math.sin(time * 0.2) * 10 - (f.vx * f.facing) * 3;
    ctx.beginPath();
    ctx.moveTo(neck[0] - 14, neck[1] + 8);
    ctx.quadraticCurveTo(neck[0] - 40, neck[1] + 30 + flap, neck[0] - 70, neck[1] + 20 + flap * 2);
    ctx.lineTo(neck[0] - 64, neck[1] + 38 + flap * 2);
    ctx.quadraticCurveTo(neck[0] - 36, neck[1] + 44, neck[0] - 4, neck[1] + 22);
    ctx.closePath();
    const sg = ctx.createLinearGradient(neck[0], neck[1], neck[0] - 70, neck[1] + 30);
    sg.addColorStop(0, shade(L.trim, 0.15)); sg.addColorStop(1, shade(L.trim, -0.3));
    ctx.fillStyle = sg; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
  }

  drawHead(ctx, c, neck[0] + 4, neck[1] - 26, p.head + p.lean * 0.5, time + f.x, hurt);

  // front arm last so strikes read clearly
  limb(ctx, frontArm, 18, sleeve);
  blob(ctx, frontArm[2][0], frontArm[2][1], 10.5, L.skin);
  ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1.5; // knuckles
  ctx.beginPath(); ctx.arc(frontArm[2][0] + 3, frontArm[2][1], 6, -0.9, 0.9); ctx.stroke();
  if (c.id === 'ANN') { ctx.fillStyle = '#e3b341'; ctx.fillRect(frontArm[2][0] - 8, frontArm[2][1] - 14, 10, 8); }
  if (c.id === 'DDN') blob(ctx, frontArm[2][0] + 4, frontArm[2][1] - 4, 3, '#c9a24a');
  // A burst of light over the body on the first frames of a hit (cheaper than a canvas filter on phones).
  if (f.st === St.Hitstun && f.t < 4) {
    ctx.globalCompositeOperation = 'lighter';
    const fg = ctx.createRadialGradient(hipX + 10, hipY - 50, 10, hipX + 10, hipY - 50, 110);
    fg.addColorStop(0, `rgba(255,250,230,${0.55 - f.t * 0.12})`); fg.addColorStop(1, 'rgba(255,250,230,0)');
    ctx.fillStyle = fg; ctx.fillRect(hipX - 100, hipY - 160, 220, 220);
    ctx.globalCompositeOperation = 'source-over';
  }

  if (highlight) {
    ctx.beginPath();
    ctx.arc(0, -120, 120, 0, TAU);
    ctx.strokeStyle = 'rgba(255,240,140,.85)'; ctx.lineWidth = 5; ctx.setLineDash([12, 10]); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.restore();
}

function shade(hex: string, amt: number): string {
  let r: number, g: number, b: number;
  if (hex.startsWith('rgb')) [r, g, b] = hex.match(/\d+/g)!.map(Number);
  else { const n = parseInt(hex.slice(1), 16); r = n >> 16; g = (n >> 8) & 255; b = n & 255; }
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return `rgb(${ch(r)},${ch(g)},${ch(b)})`;
}

// ---------- arenas ----------

const bgCache = new Map<string, HTMLCanvasElement>();

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function arenaLayer(id: CoinId, layer: 'far' | 'mid'): HTMLCanvasElement {
  const key = id + layer;
  const hit = bgCache.get(key);
  if (hit) return hit;
  const c = BY_ID[id];
  const a = c.arena;
  const cv = document.createElement('canvas');
  cv.width = layer === 'far' ? 1500 : 1800;
  cv.height = H;
  const x = cv.getContext('2d')!;
  const r = rng(id.charCodeAt(0) * 97 + id.charCodeAt(2) + (layer === 'far' ? 1 : 2));
  if (layer === 'far') {
    const g = x.createLinearGradient(0, 0, 0, GROUND);
    g.addColorStop(0, a.sky[0]); g.addColorStop(1, a.sky[1]);
    x.fillStyle = g; x.fillRect(0, 0, cv.width, H);
    // moon or ledger in the sky
    x.globalAlpha = 0.85;
    x.fillStyle = a.accent;
    x.beginPath(); x.arc(cv.width * 0.72, 140, 60, 0, TAU); x.fill();
    x.globalAlpha = 1;
    x.fillStyle = a.sky[0]; x.beginPath(); x.arc(cv.width * 0.72 + 22, 128, 54, 0, TAU); x.fill();
    for (let i = 0; i < 80; i++) { x.fillStyle = `rgba(255,255,255,${r() * 0.6})`; x.fillRect(r() * cv.width, r() * 330, 2, 2); }
    // distant skyline with an old temple dome on the horizon
    x.fillStyle = shade(a.sky[0], 0.12);
    let px = 0;
    while (px < cv.width) {
      const w = 40 + r() * 90; const h = 80 + r() * 220;
      x.fillRect(px, GROUND - 120 - h, w, h + 120);
      x.fillStyle = `rgba(255,210,120,${0.25 + r() * 0.3})`;
      for (let wy = GROUND - 110 - h; wy < GROUND - 140; wy += 18) for (let wx = px + 6; wx < px + w - 8; wx += 14) if (r() < 0.35) x.fillRect(wx, wy, 6, 8);
      x.fillStyle = shade(a.sky[0], 0.12);
      px += w + 6;
    }
    x.beginPath(); x.arc(cv.width * 0.3, GROUND - 230, 48, Math.PI, TAU); x.fill();
    x.fillRect(cv.width * 0.3 - 6, GROUND - 300, 12, 30);
  } else {
    // mid layer: arena-specific set pieces
    x.clearRect(0, 0, cv.width, H);
    const acc = a.accent;
    switch (a.ambience) {
      case 'market': // trading floor above a night market
        for (let i = 0; i < 6; i++) {
          const sx = 60 + i * 300;
          x.fillStyle = '#1a2240'; x.fillRect(sx, GROUND - 330, 200, 120);
          x.strokeStyle = acc; x.lineWidth = 3; x.strokeRect(sx, GROUND - 330, 200, 120);
          x.beginPath(); x.moveTo(sx + 10, GROUND - 240);
          for (let k = 0; k < 10; k++) x.lineTo(sx + 10 + k * 20, GROUND - 240 - r() * 70);
          x.strokeStyle = k2(r) ? '#46e68a' : '#e64646'; x.stroke();
        }
        for (let i = 0; i < 14; i++) { // stall awnings
          x.fillStyle = i % 2 ? '#a8323a' : '#e3b341'; x.beginPath();
          x.moveTo(i * 130, GROUND - 90); x.lineTo(i * 130 + 120, GROUND - 90); x.lineTo(i * 130 + 110, GROUND - 60); x.lineTo(i * 130 + 10, GROUND - 60); x.fill();
        }
        break;
      case 'chimes': // floating retreat platforms and course certificates
        for (let i = 0; i < 6; i++) {
          x.fillStyle = 'rgba(70,212,230,.18)';
          x.beginPath(); x.ellipse(120 + i * 300, GROUND - 200 - (i % 2) * 90, 90, 18, 0, 0, TAU); x.fill();
          x.fillStyle = 'rgba(255,240,200,.12)'; x.fillRect(80 + i * 300, GROUND - 420 + (i % 3) * 30, 110, 76);
          x.strokeStyle = 'rgba(232,119,46,.6)'; x.lineWidth = 3; x.strokeRect(80 + i * 300, GROUND - 420 + (i % 3) * 30, 110, 76);
        }
        x.fillStyle = '#2a1f40'; x.beginPath(); x.moveTo(0, GROUND - 40); for (let i = 0; i <= 18; i++) x.lineTo(i * 100, GROUND - 120 - r() * 160); x.lineTo(cv.width, GROUND); x.lineTo(0, GROUND); x.fill();
        break;
      case 'traffic': // half-built flyover with inauguration banners
        x.fillStyle = '#6a625a'; x.fillRect(0, GROUND - 260, cv.width * 0.62, 34);
        for (let i = 0; i < 6; i++) x.fillRect(80 + i * 180, GROUND - 230, 40, 230);
        x.fillStyle = '#4a4440'; x.fillRect(cv.width * 0.62, GROUND - 262, 30, 8); // the flyover just stops
        for (let i = 0; i < 4; i++) {
          x.fillStyle = '#f2c14e'; x.fillRect(120 + i * 420, GROUND - 420, 240, 90);
          x.fillStyle = '#1f6b3a'; x.fillRect(120 + i * 420, GROUND - 420, 240, 16); x.fillRect(120 + i * 420, GROUND - 346, 240, 16);
          x.fillStyle = '#120d0a'; x.font = 'bold 26px system-ui'; x.fillText('OPENING SOON*', 140 + i * 420, GROUND - 368);
        }
        for (let i = 0; i < 16; i++) { x.fillStyle = i % 2 ? '#f56b1f' : '#f5f5f5'; x.beginPath(); x.moveTo(30 + i * 115, GROUND); x.lineTo(42 + i * 115, GROUND - 34); x.lineTo(54 + i * 115, GROUND); x.fill(); }
        break;
      case 'rally': // campaign ground, LED boards, empty chairs
        for (let i = 0; i < 5; i++) {
          x.fillStyle = '#0c0a18'; x.fillRect(60 + i * 360, GROUND - 400, 280, 140);
          x.strokeStyle = acc; x.lineWidth = 4; x.strokeRect(60 + i * 360, GROUND - 400, 280, 140);
        }
        for (let row = 0; row < 3; row++) for (let i = 0; i < 40; i++) {
          x.fillStyle = ['#d33', '#36c', '#e8772e'][(i + row) % 3];
          x.fillRect(i * 46 + row * 12, GROUND - 70 + row * 20, 26, 16);
        }
        break;
      case 'street': // shuttered lane with streetlights
        for (let i = 0; i < 9; i++) {
          x.fillStyle = shade('#3a3f46', (i % 3) * 0.05); x.fillRect(i * 200, GROUND - 260, 190, 260);
          x.fillStyle = '#5b5f66'; for (let s = 0; s < 12; s++) x.fillRect(i * 200 + 12, GROUND - 200 + s * 14, 166, 6);
          x.fillStyle = ['#a6d63a', '#e3b341', '#46d4e6'][i % 3]; x.fillRect(i * 200 + 20, GROUND - 250, 150, 30);
        }
        for (let i = 0; i < 5; i++) { x.fillStyle = '#222'; x.fillRect(150 + i * 380, GROUND - 400, 8, 400); x.fillRect(150 + i * 380, GROUND - 400, 60, 8); }
        break;
      case 'vault': // underground exchange
        for (let i = 0; i < 4; i++) {
          const cx = 220 + i * 440;
          x.globalAlpha = 0.55;
          x.fillStyle = '#2a2328'; x.beginPath(); x.arc(cx, GROUND - 240, 130, 0, TAU); x.fill();
          x.strokeStyle = acc; x.lineWidth = 5; x.stroke();
          for (let s = 0; s < 8; s++) { const an = (s / 8) * TAU; x.beginPath(); x.moveTo(cx + Math.cos(an) * 40, GROUND - 240 + Math.sin(an) * 40); x.lineTo(cx + Math.cos(an) * 110, GROUND - 240 + Math.sin(an) * 110); x.stroke(); }
        }
        x.globalAlpha = 1;
        x.fillStyle = 'rgba(122,31,43,.35)'; x.fillRect(0, GROUND - 470, cv.width, 12);
        break;
    }
  }
  bgCache.set(key, cv);
  return cv;
}

function k2(r: () => number) { return r() > 0.4; }

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

function drawArenaLive(ctx: CanvasRenderingContext2D, id: CoinId, camX: number, time: number, reduced: boolean) {
  const a = BY_ID[id].arena;
  const drift = reduced ? 0 : time;
  ctx.save();
  switch (a.ambience) {
    case 'market': { // scrolling ticker
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(0, 70, W, 34);
      ctx.fillStyle = a.accent; ctx.font = 'bold 20px system-ui';
      const t = 'BBL ▲ 12.4%   OMN ▼ 3.1%   ANN ▲ 0.2%   NNT ▲ 44%   GUL ▼ 9.9%   DDN ●  ———   ';
      const off = -(drift * 2 % 900);
      for (let i = 0; i < 3; i++) ctx.fillText(t, off + i * 900, 94);
      for (let i = 0; i < 6; i++) { // drifting contracts
        const px = ((i * 270 + drift * (0.6 + i * 0.1)) % (W + 200)) - 100;
        const py = 180 + Math.sin(drift * 0.02 + i) * 30 + i * 22;
        ctx.save(); ctx.translate(px, py); ctx.rotate(Math.sin(drift * 0.03 + i) * 0.3);
        ctx.fillStyle = 'rgba(240,240,255,.25)'; ctx.fillRect(-18, -24, 36, 48); ctx.restore();
      }
      break;
    }
    case 'chimes':
      for (let i = 0; i < 18; i++) {
        const px = (i * 97 + drift * 0.3) % W;
        const py = 120 + ((i * 53 + drift * 0.5) % 400);
        ctx.fillStyle = `rgba(70,212,230,${0.15 + 0.1 * Math.sin(drift * 0.05 + i)})`;
        ctx.beginPath(); ctx.arc(px, py, 3 + (i % 3), 0, TAU); ctx.fill();
      }
      break;
    case 'traffic':
      for (let i = 0; i < 3; i++) { // blinking work lights
        ctx.fillStyle = Math.floor(drift / 20 + i) % 2 ? 'rgba(255,170,40,.9)' : 'rgba(255,170,40,.15)';
        ctx.beginPath(); ctx.arc(200 + i * 420 - (camX * 0.3) % 420, 330, 9, 0, TAU); ctx.fill();
      }
      break;
    case 'rally': { // LED boards with changing slogans
      const slogans = ['FREE WIFI FOR CLOUDS', 'VOTE FOR LEDGER', 'PROMISES GUARANTEED*', 'ROADS TO EVERYWHERE', 'MY COIN, YOUR FUTURE'];
      ctx.font = 'bold 22px system-ui'; ctx.fillStyle = a.accent;
      const idx = Math.floor(drift / 150);
      for (let i = 0; i < 4; i++) {
        const bx = 70 + i * 360 - ((camX * 0.6) % 360);
        ctx.fillText(slogans[(idx + i) % slogans.length], bx, 200);
      }
      break;
    }
    case 'street':
      for (let i = 0; i < 4; i++) {
        const on = Math.sin(drift * 0.3 + i * 7) > -0.7 || reduced;
        if (!on) continue;
        const lx = 180 + i * 380 - ((camX * 0.6) % 380);
        const g = ctx.createRadialGradient(lx + 40, 250, 5, lx + 40, 400, 200);
        g.addColorStop(0, 'rgba(255,230,150,.35)'); g.addColorStop(1, 'rgba(255,230,150,0)');
        ctx.fillStyle = g; ctx.fillRect(lx - 160, 240, 400, 400);
      }
      break;
    case 'vault':
      for (let i = 0; i < 10; i++) { // drifting smoke
        const px = (i * 160 + drift * 0.4) % (W + 200) - 100;
        ctx.fillStyle = 'rgba(160,140,150,.06)';
        ctx.beginPath(); ctx.arc(px, 480 + Math.sin(drift * 0.01 + i) * 40, 90, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = `rgba(201,162,74,${0.3 + 0.2 * Math.sin(drift * 0.08)})`;
      ctx.font = 'bold 30px ui-monospace, monospace';
      for (let i = 0; i < 5; i++) ctx.fillText(String((i * 7919 + Math.floor(drift / 30)) % 99999).padStart(5, '0'), 80 + i * 260, 120 + (i % 2) * 30);
      break;
  }
  ctx.restore();
}

// ---------- particles ----------

interface Particle {
  x: number; y: number; vx: number; vy: number; life: number; max: number;
  kind: Fx | 'text' | 'coin' | 'star'; color: string; size: number; rot: number; vr: number; text?: string; coin?: CoinId;
}

export class Fx2 {
  list: Particle[] = [];

  burst(kind: Fx, x: number, y: number, color: string, dir: number, power = 1) {
    const n = { ring: 1, paper: 10, confetti: 22, smoke: 8, dust: 10, mandala: 1, coins: 10, bubble: 1, shadow: 8, spark: 10 }[kind];
    for (let i = 0; i < n * power; i++) {
      const a = Math.random() * TAU;
      const sp = 2 + Math.random() * 7;
      this.list.push({
        x, y, vx: Math.cos(a) * sp + dir * 3, vy: Math.sin(a) * sp - 4, life: 0, max: 30 + Math.random() * 25,
        kind, color, size: kind === 'ring' || kind === 'mandala' ? 20 : 6 + Math.random() * 8, rot: a, vr: (Math.random() - 0.5) * 0.4,
        text: kind === 'bubble' ? ['VOTE!', 'TRUST ME', 'PROMISE!', 'JAI HO!'][Math.floor(Math.random() * 4)] : undefined,
      });
    }
  }

  star(x: number, y: number, color: string, size: number) {
    this.list.push({ x, y, vx: 0, vy: 0, life: 0, max: 12, kind: 'star', color, size, rot: Math.random() * TAU, vr: 0 });
  }

  text(x: number, y: number, text: string, color: string, size = 34) {
    this.list.push({ x, y, vx: 0, vy: -1.4, life: 0, max: 50, kind: 'text', color, size, rot: 0, vr: 0, text });
  }

  coinRain(id: CoinId, n = 60) {
    for (let i = 0; i < n; i++) {
      this.list.push({ x: Math.random() * STAGE_W, y: 700 + Math.random() * 600, vx: (Math.random() - 0.5) * 2, vy: -2 - Math.random() * 3, life: 0, max: 220, kind: 'coin', color: '', size: 14 + Math.random() * 10, rot: Math.random() * TAU, vr: 0.1 + Math.random() * 0.2, coin: id });
    }
  }

  update() {
    for (const p of this.list) {
      p.life++;
      p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      if (p.kind === 'confetti' || p.kind === 'paper' || p.kind === 'coins' || p.kind === 'dust') p.vy += 0.35;
      if (p.kind === 'coin') { p.vy -= 0.06; if (p.y < 20) { p.y = 20; p.vy *= -0.4; p.vx *= 0.9; } }
      if (p.kind === 'smoke' || p.kind === 'shadow') { p.vx *= 0.94; p.vy *= 0.94; p.size += 0.6; }
    }
    this.list = this.list.filter((p) => p.life < p.max);
  }

  /** Particles live in world space; y is height above ground. */
  draw(ctx: CanvasRenderingContext2D) {
    for (const p of this.list) {
      const t = p.life / p.max;
      ctx.save();
      ctx.translate(p.x, -p.y);
      ctx.globalAlpha = Math.max(0, 1 - t * t);
      switch (p.kind) {
        case 'ring':
          ctx.strokeStyle = p.color; ctx.lineWidth = 6 * (1 - t);
          ctx.beginPath(); ctx.arc(0, 0, 20 + t * 90, 0, TAU); ctx.stroke(); break;
        case 'mandala':
          ctx.strokeStyle = p.color; ctx.lineWidth = 4 * (1 - t);
          for (let i = 0; i < 8; i++) { ctx.rotate(TAU / 8); ctx.beginPath(); ctx.ellipse(30 + t * 60, 0, 22 + t * 30, 9, 0, 0, TAU); ctx.stroke(); }
          break;
        case 'paper':
          ctx.rotate(p.rot); ctx.fillStyle = '#f2f0e6'; ctx.fillRect(-p.size, -p.size * 1.3, p.size * 2, p.size * 2.6);
          ctx.fillStyle = '#9aa'; ctx.fillRect(-p.size * 0.7, -p.size * 0.6, p.size * 1.4, 2); break;
        case 'confetti':
          ctx.rotate(p.rot); ctx.fillStyle = ['#e8772e', '#f5f5f5', '#1f6b3a', '#f2c14e', '#2f7de1'][Math.floor(p.size) % 5];
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); break;
        case 'smoke': case 'shadow':
          ctx.fillStyle = p.kind === 'shadow' ? 'rgba(20,10,20,.6)' : 'rgba(180,180,190,.4)';
          ctx.beginPath(); ctx.arc(0, 0, p.size, 0, TAU); ctx.fill(); break;
        case 'dust':
          ctx.fillStyle = 'rgba(200,180,150,.7)'; ctx.beginPath(); ctx.arc(0, 0, p.size * (1 + t), 0, TAU); ctx.fill(); break;
        case 'spark':
          ctx.rotate(p.rot); ctx.strokeStyle = p.color; ctx.lineWidth = 3 * (1 - t) + 1;
          ctx.beginPath(); ctx.moveTo(p.size, 0); ctx.lineTo(p.size * (3 + t * 3), 0); ctx.stroke(); break;
        case 'star': {
          const r1 = p.size * (1 + t * 2.5), r2 = r1 * 0.35;
          ctx.rotate(p.rot); ctx.fillStyle = p.color; ctx.strokeStyle = '#120d0a'; ctx.lineWidth = 3;
          ctx.beginPath();
          for (let i = 0; i < 16; i++) { const rr = i % 2 ? r2 : r1 * (0.7 + (i % 4) * 0.15); ctx.lineTo(Math.cos((i / 16) * TAU) * rr, Math.sin((i / 16) * TAU) * rr); }
          ctx.closePath(); ctx.fill(); ctx.stroke(); break;
        }
        case 'coins':
          ctx.fillStyle = '#e8b730'; ctx.strokeStyle = '#6b4208'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.ellipse(0, 0, p.size * Math.abs(Math.cos(p.rot)) + 1, p.size, 0, 0, TAU); ctx.fill(); ctx.stroke(); break;
        case 'bubble':
          ctx.fillStyle = '#fff'; ctx.strokeStyle = '#120d0a'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.ellipse(0, -30, 70, 32, 0, 0, TAU); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#120d0a'; ctx.font = 'bold 22px system-ui'; ctx.textAlign = 'center'; ctx.fillText(p.text!, 0, -22); break;
        case 'text':
          ctx.font = `900 ${p.size}px system-ui`; ctx.textAlign = 'center';
          ctx.lineWidth = 6; ctx.strokeStyle = '#120d0a'; ctx.strokeText(p.text!, 0, 0);
          ctx.fillStyle = p.color; ctx.fillText(p.text!, 0, 0); break;
        case 'coin':
          ctx.globalAlpha = t > 0.85 ? (1 - t) / 0.15 : 1;
          drawCoin(ctx, p.coin!, p.size, Math.cos(p.rot)); break;
      }
      ctx.restore();
    }
  }
}

// ---------- frame ----------

export interface HudInfo {
  names: [string, string];
  labels: [string, string]; // e.g. "YOU" / "CPU"
  status: string; // e.g. "Opponent 2 of 5 · Attempt 1 of 3"
  combo: [number, number];
  showCue: [boolean, boolean];
  banner?: { text: string; sub?: string };
}

export class Renderer {
  ctx: CanvasRenderingContext2D;
  camX = STAGE_W / 2;
  zoom = 1;
  shake = 0;
  reduced = false;
  highContrast = false;
  fx = new Fx2();
  time = 0;
  private trail: { x: number; y: number }[][] = [[], []];
  private poses: (Pose | null)[] = [null, null];
  private lastPoses: (Pose | null)[] = [null, null];
  private ghosts: Pose[][] = [[], []];
  private lastFrame = -1;
  private cut: { id: CoinId; text: string; sub: string; t: number } | null = null;
  private cutArt = new Map<CoinId, HTMLCanvasElement>();
  private flash = 0;

  /** A full-width cinematic banner for CRITICAL hits and knockouts. */
  cutIn(id: CoinId, text: string, sub: string) {
    this.cut = { id, text, sub, t: 0 };
    this.flash = this.reduced ? 0 : 6;
  }

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Layout width, not the on-screen box: on an upright phone the stage is turned sideways.
    const w = Math.max(320, this.canvas.clientWidth);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round((w * H / W) * dpr);
  }

  draw(s: SimState, arena: CoinId, hud: HudInfo) {
    this.time++;
    const ctx = this.ctx;
    const scale = this.canvas.width / W;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    // Camera: frame both fighters, zooming out slightly as they separate.
    const [a, b] = s.f;
    const mid = (a.x + b.x) / 2;
    const span = Math.abs(a.x - b.x);
    const targetZoom = Math.max(0.85, Math.min(1.05, 900 / (span + 400)));
    this.zoom += (targetZoom - this.zoom) * 0.08;
    const half = W / 2 / this.zoom;
    this.camX += (Math.max(half, Math.min(STAGE_W - half, mid)) - this.camX) * 0.12;

    const sx = this.reduced ? 0 : (Math.random() - 0.5) * this.shake;
    const sy = this.reduced ? 0 : (Math.random() - 0.5) * this.shake;
    this.shake *= 0.85;

    // background layers with parallax
    const far = arenaLayer(arena, 'far');
    const midL = arenaLayer(arena, 'mid');
    ctx.drawImage(far, -((this.camX - half) * 0.2) % (far.width - W) - 40, 0);
    ctx.drawImage(midL, -((this.camX - half) * 0.5) % (midL.width - W) - 60 + sx, sy);
    drawArenaLive(ctx, arena, this.camX, this.time, this.reduced);

    // ground
    const ar = BY_ID[arena].arena;
    const gg = ctx.createLinearGradient(0, GROUND - 10, 0, H);
    gg.addColorStop(0, shade(ar.ground, 0.15)); gg.addColorStop(1, shade(ar.ground, -0.4));
    ctx.fillStyle = gg; ctx.fillRect(0, GROUND - 10 + sy, W, H - GROUND + 20);
    ctx.fillStyle = 'rgba(255,255,255,.07)';
    for (let i = -2; i < 16; i++) { const gx = i * 120 - ((this.camX * this.zoom) % 120); ctx.fillRect(gx + sx, GROUND - 10 + sy, 2, H); }

    // world
    ctx.save();
    ctx.translate(W / 2 + sx, GROUND + sy);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX, 0);
    for (const f of s.f) { // soft contact shadows that shrink and fade as a fighter leaves the ground
      const k = Math.max(0.35, 1 - f.y / 260);
      const sg = ctx.createRadialGradient(f.x, 2, 4, f.x, 2, 70 * k);
      sg.addColorStop(0, `rgba(0,0,0,${0.55 * k})`); sg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sg;
      ctx.save(); ctx.translate(f.x, 2); ctx.scale(1, 0.18); ctx.translate(-f.x, -2);
      ctx.beginPath(); ctx.arc(f.x, 2, 70 * k, 0, TAU); ctx.fill(); ctx.restore();
    }
    rimColor = ar.accent;
    // Ease each fighter's pose toward this frame's target. Strikes and hits snap faster than walking or idling.
    const advanced = s.frame !== this.lastFrame;
    this.lastFrame = s.frame;
    for (let i = 0; i < 2; i++) {
      const f = s.f[i];
      const target = pose(f, this.time);
      const old = this.poses[i];
      const k = f.st === St.Attack ? 0.6 : f.st === St.Hitstun && f.t < 4 ? 0.75 : f.st === St.Jump || f.land > 0 ? 0.45 : 0.28;
      if (advanced) this.lastPoses[i] = old;
      this.poses[i] = old && !this.reduced ? blendPose(old, target, k) : target;
    }
    // the fighter who is not attacking is drawn first
    const order = s.f[0].st === St.Attack ? [1, 0] : [0, 1];
    for (const i of order) {
      const f = s.f[i];
      const tr = this.trail[i];
      tr.unshift({ x: f.x, y: f.y });
      if (tr.length > 7) tr.pop();
      const hist = this.ghosts[i];
      hist.unshift(this.poses[i]!);
      if (hist.length > 5) hist.pop();
      const pg = this.poses[i]!.ghost;
      if (pg > 0.05 && f.st === St.Attack && !this.reduced) {
        // Strike afterimages: earlier frames of the same move, fading out, in each Lord's style.
        for (const [n, a] of [[3, 0.2]] as const) {
          const g = hist[n];
          if (!g) continue;
          ctx.save(); ctx.globalAlpha = a * pg; ctx.translate(f.x, 0);
          drawFighter(ctx, f, this.time, false, g);
          ctx.restore();
        }
      }
      const fast = f.st === St.Attack && Math.abs(f.vx) > 5;
      if (fast && !this.reduced) {
        // Afterimages in the fighter's signature colour during dashes.
        for (let k = 6; k >= 2; k -= 2) {
          const g = tr[k];
          if (!g) continue;
          ctx.save(); ctx.globalAlpha = 0.18 * (1 - k / 8); ctx.translate(g.x, 0);
          drawFighter(ctx, { ...f, y: g.y }, this.time, false, this.poses[i]!);
          ctx.restore();
        }
      }
      ctx.save(); ctx.translate(f.x, 0);
      drawFighter(ctx, f, this.time, hud.showCue[i] && critCueOpen(s, i), this.poses[i]!, this.reduced ? undefined : this.lastPoses[i] ?? undefined);
      ctx.restore();
    }
    for (const p of s.proj) this.drawProjectile(ctx, s, p.owner, p.x, p.y, p.vx);
    this.fx.update();
    this.fx.draw(ctx);
    ctx.restore();

    this.drawLight(arena);
    this.drawHud(s, hud);
    this.drawCut();
  }

  /** Arena-coloured light from above plus a soft vignette, for depth. */
  private drawLight(arena: CoinId) {
    const ctx = this.ctx;
    const acc = BY_ID[arena].arena.accent;
    const g = ctx.createRadialGradient(W / 2, -200, 100, W / 2, 200, 900);
    g.addColorStop(0, hexA(acc, 0.16)); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 1.05);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.55)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
    if (this.flash > 0) { ctx.fillStyle = `rgba(255,250,230,${this.flash * 0.05})`; ctx.fillRect(0, 0, W, H); this.flash--; }
  }

  private drawCut() {
    const c = this.cut;
    if (!c) return;
    const ctx = this.ctx;
    const t = ++c.t;
    const dur = 70;
    if (t > dur) { this.cut = null; return; }
    const inT = Math.min(1, t / 8);
    const outT = t > dur - 10 ? (t - (dur - 10)) / 10 : 0;
    const ch = BY_ID[c.id];
    ctx.save();
    ctx.globalAlpha = 1 - outT;
    // diagonal stripe
    ctx.translate(W / 2, H / 2 - 40);
    ctx.rotate(-0.08);
    const sw = W * 1.3 * ease(inT);
    const grad = ctx.createLinearGradient(-sw / 2, 0, sw / 2, 0);
    grad.addColorStop(0, hexA(ch.palette[0], 0.95)); grad.addColorStop(0.5, hexA(ch.palette[1], 0.95)); grad.addColorStop(1, hexA(ch.palette[0], 0.95));
    ctx.fillStyle = grad;
    ctx.fillRect(-sw / 2, -70, sw, 140);
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    for (let i = -12; i < 12; i++) ctx.fillRect(i * 60 + ((t * 9) % 60), -70, 18, 140);
    ctx.strokeStyle = '#120d0a'; ctx.lineWidth = 6; ctx.strokeRect(-sw / 2, -70, sw, 140);
    // portrait sliding in from the left
    let art = this.cutArt.get(c.id);
    if (!art) {
      art = document.createElement('canvas'); art.width = 240; art.height = 320;
      drawPortrait(art, c.id, 10, true);
      this.cutArt.set(c.id, art);
    }
    const px = -W / 2 + 40 + (1 - ease(inT)) * -300 + t * 0.6;
    ctx.save(); ctx.beginPath(); ctx.rect(-sw / 2, -70, sw, 140); ctx.clip();
    ctx.drawImage(art, 0, 20, 240, 200, px, -110, 240, 200);
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.font = '900 76px system-ui';
    ctx.lineWidth = 10; ctx.strokeStyle = '#120d0a';
    const tx = 90 + (1 - ease(inT)) * 400 - t * 0.5;
    ctx.strokeText(c.text, tx, 10); ctx.fillStyle = '#fff36b'; ctx.fillText(c.text, tx, 10);
    ctx.font = '800 26px system-ui'; ctx.lineWidth = 6;
    ctx.strokeText(c.sub, tx, 50); ctx.fillStyle = '#fff'; ctx.fillText(c.sub, tx, 50);
    ctx.restore();
  }

  /** Animated scene behind the menus: a drifting skyline and the six coins orbiting. */
  drawMenu(arena: CoinId) {
    this.time++;
    const ctx = this.ctx;
    const scale = this.canvas.width / W;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const far = arenaLayer(arena, 'far');
    const drift = this.reduced ? 0 : this.time * 0.25;
    ctx.drawImage(far, -(drift % (far.width - W)), 0);
    ctx.fillStyle = 'rgba(10,8,40,.55)'; ctx.fillRect(0, 0, W, H);
    const ids: CoinId[] = ['BBL', 'OMN', 'ANN', 'NNT', 'GUL', 'DDN'];
    ids.forEach((id, i) => {
      const a = (i / 6) * TAU + this.time * (this.reduced ? 0 : 0.004);
      ctx.save();
      ctx.translate(W / 2 + Math.cos(a) * 520, H / 2 + Math.sin(a) * 250);
      ctx.globalAlpha = 0.5 + 0.3 * Math.sin(a);
      drawCoin(ctx, id, 34, this.reduced ? 1 : Math.cos(this.time * 0.03 + i));
      ctx.restore();
    });
    this.fx.update();
    this.fx.draw(ctx);
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, s: SimState, owner: number, x: number, y: number, vx: number) {
    const id = s.f[owner].id;
    ctx.save();
    ctx.translate(x, -y);
    if (id === 'BBL') {
      for (let i = 0; i < 7; i++) {
        ctx.save(); ctx.rotate(this.time * 0.3 + i); ctx.translate(18 + i * 3, 0); ctx.rotate(i);
        ctx.fillStyle = '#f2f0e6'; ctx.strokeStyle = '#120d0a'; ctx.lineWidth = 2;
        ctx.fillRect(-10, -14, 20, 28); ctx.strokeRect(-10, -14, 20, 28); ctx.restore();
      }
    } else {
      ctx.scale(Math.sign(vx), 1);
      const g = ctx.createRadialGradient(0, 0, 5, 0, 0, 50);
      g.addColorStop(0, 'rgba(201,162,74,.9)'); g.addColorStop(1, 'rgba(60,10,20,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 20, 60, 50, 0, 0, TAU); ctx.fill();
      for (let i = 0; i < 4; i++) { ctx.save(); ctx.translate(-i * 18, 30 - i * 8); drawCoin(ctx, 'DDN', 10, Math.cos(this.time * 0.3 + i)); ctx.restore(); }
    }
    ctx.restore();
  }

  private drawHud(s: SimState, hud: HudInfo) {
    const ctx = this.ctx;
    const hc = this.highContrast;
    ctx.save();
    for (let i = 0; i < 2; i++) {
      const f = s.f[i];
      const left = i === 0;
      const bx = left ? 30 : W - 30 - 470;
      // name plate
      ctx.font = '700 22px system-ui';
      ctx.textAlign = left ? 'left' : 'right';
      ctx.fillStyle = '#fff';
      ctx.lineWidth = 5; ctx.strokeStyle = '#000';
      const label = `${hud.labels[i]} · ${hud.names[i]}`;
      ctx.strokeText(label, left ? bx : bx + 470, 34);
      ctx.fillText(label, left ? bx : bx + 470, 34);
      // health bar: depletes toward the centre, with numbers so colour is never the only cue
      ctx.fillStyle = hc ? '#000' : 'rgba(0,0,0,.6)';
      ctx.fillRect(bx, 44, 470, 30);
      const pct = f.hp / MAX_HP;
      const col = hc ? '#ffffff' : pct > 0.5 ? '#3ccf6e' : pct > 0.25 ? '#f2c14e' : '#ef4444';
      ctx.fillStyle = col;
      const w = 466 * pct;
      ctx.fillRect(left ? bx + 2 + (466 - w) : bx + 2, 46, w, 26);
      ctx.lineWidth = 3; ctx.strokeStyle = hc ? '#ffff00' : '#f5e6b8'; ctx.strokeRect(bx, 44, 470, 30);
      ctx.font = '700 18px system-ui';
      ctx.fillStyle = hc ? '#ffff00' : '#fff';
      ctx.textAlign = left ? 'right' : 'left';
      ctx.fillText(`${Math.ceil(f.hp / 10)} / 100`, left ? bx + 462 : bx + 8, 66);
      // coin badge
      ctx.save(); ctx.translate(left ? bx + 18 : bx + 452, 98); drawCoin(ctx, f.id, 16); ctx.restore();
      if (hud.combo[i] > 1) {
        ctx.font = '900 30px system-ui'; ctx.textAlign = left ? 'left' : 'right';
        ctx.fillStyle = '#f2c14e'; ctx.strokeStyle = '#000'; ctx.lineWidth = 6;
        const t = `${hud.combo[i]} HIT COMBO`;
        ctx.strokeText(t, left ? bx + 44 : bx + 426, 108); ctx.fillText(t, left ? bx + 44 : bx + 426, 108);
      }
      if (hud.showCue[i] && critCueOpen(s, i)) {
        ctx.font = '900 22px system-ui'; ctx.textAlign = 'center';
        ctx.fillStyle = '#fff36b'; ctx.strokeStyle = '#000'; ctx.lineWidth = 5;
        ctx.strokeText('NOW! → CRITICAL', W / 2, 160); ctx.fillText('NOW! → CRITICAL', W / 2, 160);
      }
    }
    // timer
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(W / 2 - 46, 26, 92, 60);
    ctx.strokeStyle = '#f5e6b8'; ctx.lineWidth = 3; ctx.strokeRect(W / 2 - 46, 26, 92, 60);
    ctx.font = '900 40px system-ui';
    const secs = Math.max(0, Math.ceil(s.timer / 60));
    ctx.fillStyle = secs <= 10 ? '#ef4444' : '#fff';
    ctx.fillText(String(secs), W / 2, 72);
    ctx.font = '600 17px system-ui'; ctx.fillStyle = '#f5e6b8';
    ctx.strokeStyle = '#000'; ctx.lineWidth = 4;
    ctx.strokeText(hud.status, W / 2, 112); ctx.fillText(hud.status, W / 2, 112);
    if (hud.banner) {
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, H / 2 - 80, W, 150);
      ctx.font = '900 72px system-ui'; ctx.fillStyle = '#f2c14e'; ctx.strokeStyle = '#000'; ctx.lineWidth = 8;
      ctx.strokeText(hud.banner.text, W / 2, H / 2 + 6); ctx.fillText(hud.banner.text, W / 2, H / 2 + 6);
      if (hud.banner.sub) { ctx.font = '700 26px system-ui'; ctx.fillStyle = '#fff'; ctx.fillText(hud.banner.sub, W / 2, H / 2 + 50); }
    }
    ctx.restore();
  }
}

/** Static portrait used on character cards: draws the fighter idling into its own small canvas. */
export function drawPortrait(canvas: HTMLCanvasElement, id: CoinId, time: number, win = false) {
  const ctx = canvas.getContext('2d')!;
  const c = BY_ID[id];
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, c.arena.sky[1]); g.addColorStop(1, c.arena.sky[0]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, canvas.width, canvas.height);
  // The win pose raises the arms, so it needs a little more headroom.
  const s = canvas.height / (win ? 360 : 300);
  ctx.setTransform(s, 0, 0, s, canvas.width / 2, canvas.height - 12 * s);
  const f: Fighter = {
    id, x: 0, y: 0, vx: 0, vy: 0, facing: 1, hp: MAX_HP, st: win ? St.Win : St.Idle, t: time, strike: -1, hitsLanded: 0,
    confirmed: false, chain: 0, crit: false, lastHurt: 0, stun: 0, prev: 0, buf: 0, bufAt: 0, comboHits: 0, comboAt: 0,
    d1: 0, d1At: 0, d2: 0, d2At: 0, land: 0, hurtH: 1, string: 0,
  };
  rimColor = c.arena.accent;
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(0, 2, 60, 10, 0, 0, TAU); ctx.fill();
  drawFighter(ctx, f, time, false);
}
