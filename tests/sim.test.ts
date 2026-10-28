import { describe, expect, it, vi } from 'vitest';
import { CHARACTERS, CoinId, COMBO_TOTAL } from '../src/data/characters';
import { Bot } from '../src/game/ai';
import { BTN, checksum, cloneSim, createSim, DAMAGE_SCALE, MAX_HP, scaledDamage, step, St } from '../src/game/sim';
import { newCampaign, previewReward, recordFight } from '../src/campaign';

function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

describe('characters', () => {
  it('every Lord has the same total signature damage', () => {
    for (const c of CHARACTERS) expect(c.strikes.reduce((t, k) => t + k.damage, 0)).toBe(400);
  });
});

describe('combos', () => {
  it('every combo deals the same total damage', () => {
    for (const c of CHARACTERS) for (const k of c.combos) expect(k.parts.reduce((t, p) => t + p.damage, 0)).toBe(COMBO_TOTAL);
  });

  const perform = (seq: number[][], who: CoinId, vs: CoinId) => {
    const s = createSim(who, vs);
    s.f[0].x = 600; s.f[1].x = 690;
    for (const [b, n] of seq) for (let i = 0; i < n; i++) step(s, [b, 0]);
    for (let i = 0; i < 120; i++) step(s, [0, 0]);
    return s;
  };
  // Each hit is rounded on its own, so a combo can land a point either side of the scaled total.
  const comboDamage = COMBO_TOTAL * DAMAGE_SCALE;
  for (const c of CHARACTERS) {
    it(`${c.name}: both combos land in full from the shared inputs`, () => {
      const one = perform([[BTN.D, 2], [0, 1], [BTN.R, 2], [BTN.R | BTN.S1, 1]], c.id, 'ANN');
      expect(Math.abs(MAX_HP - one.f[1].hp - comboDamage)).toBeLessThanOrEqual(2);
      const two = perform([[BTN.L, 2], [0, 1], [BTN.R, 2], [BTN.R | BTN.S2, 1]], c.id, 'ANN');
      expect(Math.abs(MAX_HP - two.f[1].hp - comboDamage)).toBeLessThanOrEqual(2);
    });
  }

  it('a plain Strike 1 is not mistaken for a combo', () => {
    const s = perform([[BTN.S1, 1]], 'BBL', 'ANN');
    expect(MAX_HP - s.f[1].hp).toBe(Math.round(60 * DAMAGE_SCALE));
  });

  it('long strings deal less per strike', () => {
    expect(scaledDamage(100, false, 1)).toBe(70);
    expect(scaledDamage(100, false, 3)).toBe(70);
    expect(scaledDamage(100, false, 4)).toBe(56);
    expect(scaledDamage(100, false, 9)).toBe(35);
    expect(scaledDamage(100, true, 1)).toBe(105);
  });
});

describe('simulation', () => {
  it('is deterministic for the same inputs (needed for online rollback)', () => {
    const run = () => {
      const r = seeded(42);
      const s = createSim('BBL', 'DDN');
      for (let i = 0; i < 2000 && !s.over; i++) step(s, [Math.floor(r() * 512), Math.floor(r() * 512)]);
      return checksum(s);
    };
    expect(run()).toBe(run());
  });

  it('a cloned state replays identically', () => {
    const r = seeded(7);
    const inputs = Array.from({ length: 600 }, () => [Math.floor(r() * 512), Math.floor(r() * 512)] as [number, number]);
    const a = createSim('OMN', 'GUL');
    for (let i = 0; i < 300; i++) step(a, inputs[i]);
    const b = cloneSim(a);
    for (let i = 300; i < 600; i++) { step(a, inputs[i]); step(b, inputs[i]); }
    expect(checksum(a)).toBe(checksum(b));
  });

  it('a jab in range lands and deals its damage', () => {
    const s = createSim('BBL', 'ANN');
    s.f[0].x = 600; s.f[1].x = 700;
    step(s, [BTN.S1, 0]);
    for (let i = 0; i < 25; i++) step(s, [0, 0]);
    expect(s.f[1].hp).toBe(MAX_HP - Math.round(60 * DAMAGE_SCALE));
  });

  it('guarding blocks most of the damage', () => {
    const s = createSim('BBL', 'ANN');
    s.f[0].x = 600; s.f[1].x = 700;
    for (let i = 0; i < 3; i++) step(s, [0, BTN.G]);
    step(s, [BTN.S2, BTN.G]);
    for (let i = 0; i < 30; i++) step(s, [0, BTN.G]);
    expect(s.f[1].hp).toBeGreaterThan(MAX_HP - 30);
    expect(s.f[1].hp).toBeLessThan(MAX_HP);
  });

  it('heals slowly after three seconds without damage', () => {
    const s = createSim('BBL', 'ANN');
    s.f[1].hp = 500; s.f[1].lastHurt = 0;
    for (let i = 0; i < 170; i++) step(s, [0, 0]);
    expect(s.f[1].hp).toBe(500);
    for (let i = 0; i < 120; i++) step(s, [0, 0]);
    expect(s.f[1].hp).toBeGreaterThan(500);
    expect(s.f[1].hp).toBeLessThan(600);
  });

  it('ends with a winner on knockout', () => {
    const s = createSim('GUL', 'NNT');
    s.f[1].hp = 30; s.f[0].x = 600; s.f[1].x = 700;
    step(s, [BTN.S1, 0]);
    for (let i = 0; i < 200 && !s.over; i++) step(s, [0, 0]);
    expect(s.over).toBe(true);
    expect(s.winner).toBe(0);
    expect(s.f[1].st).toBe(St.KO);
  });

  it('time out goes to the fighter with more health', () => {
    const s = createSim('GUL', 'NNT');
    s.f[0].hp = 400; s.f[0].lastHurt = 1e9;
    s.timer = 5;
    for (let i = 0; i < 10; i++) step(s, [0, 0]);
    expect(s.winner).toBe(1);
  });
});

describe('balance', () => {
  it('no Lord dominates in bot-versus-bot fights', () => {
    // The bots use Math.random; seed it so the result is the same on every run.
    const rnd = seeded(2026);
    const spy = vi.spyOn(Math, 'random').mockImplementation(rnd);
    const wins: Record<string, number> = {};
    const games: Record<string, number> = {};
    const ids = CHARACTERS.map((c) => c.id);
    for (const a of ids) for (const b of ids) {
      if (a === b) continue;
      for (let n = 0; n < 16; n++) {
        const s = createSim(a as CoinId, b as CoinId);
        const x = new Bot(0, 'hard');
        const y = new Bot(1, 'hard');
        for (let i = 0; i < 60 * 85 && !s.over; i++) step(s, [x.input(s), y.input(s)]);
        games[a] = (games[a] ?? 0) + 1; games[b] = (games[b] ?? 0) + 1;
        if (s.winner === 0) wins[a] = (wins[a] ?? 0) + 1;
        if (s.winner === 1) wins[b] = (wins[b] ?? 0) + 1;
      }
    }
    const rates = ids.map((id) => [id, (wins[id] ?? 0) / games[id]] as const);
    console.log(rates.map(([id, r]) => `${id} ${(r * 100).toFixed(0)}%`).join('  '));
    spy.mockRestore();
    for (const [, r] of rates) { expect(r).toBeGreaterThan(0.3); expect(r).toBeLessThan(0.7); }
  });
});

describe('campaign', () => {
  it('allows three attempts, then moves on', () => {
    const c = newCampaign('BBL', 'easy');
    expect(c.order).toHaveLength(5);
    expect(c.order).not.toContain('BBL');
    expect(recordFight(c, false)).toBe('retry');
    expect(recordFight(c, false)).toBe('retry');
    expect(recordFight(c, false)).toBe('defeated');
    expect(c.index).toBe(1);
    expect(c.results[0]).toMatchObject({ won: false, attempts: 3 });
  });

  it('rewards match the server rules', () => {
    const c = newCampaign('OMN', 'hard');
    for (let i = 0; i < 5; i++) recordFight(c, true);
    expect(previewReward(c)).toEqual({ delta: 750, title: 'Cryptolord' });
    const d = newCampaign('OMN', 'hard');
    recordFight(d, true); recordFight(d, true); recordFight(d, true);
    for (let i = 0; i < 6; i++) recordFight(d, false);
    expect(previewReward(d)).toEqual({ delta: 300 - 50 + 100, title: 'Advocate of Digitalization' });
  });
});

describe('jumping and crouching attacks', () => {
  const setup = () => { const s = createSim('BBL', 'ANN'); s.f[0].x = 600; s.f[1].x = 700; return s; };
  it('punch and kick in the air become jumping moves and land on the opponent', () => {
    for (const [btn, move] of [[BTN.S1, 10], [BTN.S3, 11]] as const) {
      const s = setup();
      step(s, [BTN.U, 0]);
      for (let i = 0; i < 8; i++) step(s, [0, 0]);
      step(s, [btn, 0]);
      expect(s.f[0].strike).toBe(move);
      for (let i = 0; i < 60; i++) step(s, [0, 0]);
      expect(s.f[1].hp).toBeLessThan(MAX_HP);
    }
  });
  it('landing ends a jumping attack', () => {
    const s = setup(); s.f[1].x = 1200;
    step(s, [BTN.U, 0]);
    for (let i = 0; i < 25; i++) step(s, [0, 0]);
    step(s, [BTN.S3, 0]);
    for (let i = 0; i < 80 && s.f[0].y > 0; i++) step(s, [0, 0]);
    step(s, [0, 0]);
    expect(s.f[0].st).not.toBe(St.Attack);
  });
  it('holding down turns punches and kicks into crouching moves, and the sweep must be jumped', () => {
    for (const [btn, move] of [[BTN.S2, 12], [BTN.S4, 13]] as const) {
      const s = setup();
      step(s, [BTN.D, 0]);
      step(s, [BTN.D | btn, 0]);
      expect(s.f[0].strike).toBe(move);
      for (let i = 0; i < 40; i++) step(s, [BTN.D, 0]);
      expect(s.f[1].hp).toBeLessThan(MAX_HP);
    }
  });
});
