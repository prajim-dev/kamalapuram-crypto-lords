// The player's coin wallet, kept in this browser's local storage. No account, no server, no sign-in.
// Coins are fictional game points with no money value. Clearing the browser's site data resets them.

import { CHARACTERS, CoinId } from './data/characters';
import { Campaign, previewReward } from './campaign';

export type Balances = Partial<Record<CoinId, number>>;

const STORE = 'kcl.wallet.v1';
// Only the most recent campaign ids are kept, enough to stop one campaign being counted twice.
const MAX_IDS = 50;

interface Wallet { balances: Balances; collected: string[] }

/** Where the wallet lives. Swappable so tests can run without a browser. */
export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

function store(): KV | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

function read(kv: KV | null = store()): Wallet {
  try {
    const w = JSON.parse(kv?.getItem(STORE) || 'null') as Wallet | null;
    if (w && typeof w.balances === 'object' && Array.isArray(w.collected)) return w;
  } catch { /* corrupt or blocked: start fresh */ }
  return { balances: {}, collected: [] };
}

function write(w: Wallet, kv: KV | null = store()) {
  try { kv?.setItem(STORE, JSON.stringify(w)); } catch { /* storage full or blocked: coins last for this visit only */ }
}

export function balances(kv?: KV | null): Balances {
  return { ...read(kv).balances };
}

/**
 * Adds a finished campaign's coins to the wallet. Balances never drop below zero, the same rule the
 * game has always used. Collecting the same campaign twice changes nothing.
 */
export function collect(c: Campaign, kv?: KV | null): { delta: number; balance: number; title: string; already: boolean } {
  const w = read(kv);
  const { delta, title } = previewReward(c);
  if (w.collected.includes(c.id)) return { delta: 0, balance: w.balances[c.coin] ?? 0, title, already: true };
  const balance = Math.max(0, (w.balances[c.coin] ?? 0) + delta);
  w.balances[c.coin] = balance;
  w.collected = [...w.collected, c.id].slice(-MAX_IDS);
  write(w, kv);
  return { delta, balance, title, already: false };
}

export function total(b: Balances): number {
  return CHARACTERS.reduce((n, c) => n + (b[c.id] ?? 0), 0);
}

/** Empties the wallet, for players who want a fresh start. */
export function resetWallet(kv: KV | null = store()) {
  try { kv?.removeItem(STORE); } catch { /* ignore */ }
}
