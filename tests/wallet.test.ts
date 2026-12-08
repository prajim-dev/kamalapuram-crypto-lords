import { describe, expect, it } from 'vitest';
import { newCampaign, recordFight } from '../src/campaign';
import { balances, collect, KV, resetWallet } from '../src/wallet';

function memory(): KV {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

function play(wins: number) {
  const c = newCampaign('NNT', 'easy');
  for (let i = 0; i < 5; i++) {
    if (i < wins) recordFight(c, true);
    else { recordFight(c, false); recordFight(c, false); recordFight(c, false); }
  }
  return c;
}

describe('local wallet (no sign-in)', () => {
  it('starts empty', () => {
    expect(balances(memory())).toEqual({});
  });

  it('adds a full-sweep campaign with the Cryptolord bonus', () => {
    const kv = memory();
    const r = collect(play(5), kv);
    expect(r.title).toBe('Cryptolord');
    expect(r.delta).toBe(5 * 100 + 250);
    expect(balances(kv).NNT).toBe(750);
  });

  it('never counts the same campaign twice', () => {
    const kv = memory();
    const c = play(3);
    const first = collect(c, kv);
    const again = collect(c, kv);
    expect(again.already).toBe(true);
    expect(again.delta).toBe(0);
    expect(balances(kv).NNT).toBe(first.balance);
  });

  it('never goes below zero', () => {
    const kv = memory();
    collect(play(0), kv);
    expect(balances(kv).NNT).toBe(0);
  });

  it('survives corrupt storage and can be emptied', () => {
    const kv = memory();
    kv.setItem('kcl.wallet.v1', '{not json');
    expect(balances(kv)).toEqual({});
    collect(play(2), kv);
    resetWallet(kv);
    expect(balances(kv)).toEqual({});
  });
});
