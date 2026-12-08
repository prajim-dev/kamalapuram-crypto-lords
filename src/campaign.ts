// Campaign rules: five opponents in random order, three attempts each.
// Rewards are added to the player's local wallet (wallet.ts) when a campaign ends.

import { ATTEMPTS_PER_OPPONENT, CHARACTERS, COIN_REWARD, CoinId } from './data/characters';
import { Difficulty } from './game/ai';

export interface MatchupResult { opponent: CoinId; won: boolean; attempts: number }

export interface Campaign {
  id: string;
  coin: CoinId;
  difficulty: Difficulty;
  order: CoinId[];
  index: number;
  attempt: number;
  results: MatchupResult[];
  claimed: boolean;
}

export function newCampaign(coin: CoinId, difficulty: Difficulty): Campaign {
  const order = CHARACTERS.map((c) => c.id).filter((id) => id !== coin);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { id: crypto.randomUUID(), coin, difficulty, order, index: 0, attempt: 1, results: [], claimed: false };
}

export type Outcome = 'won' | 'retry' | 'defeated';

/** Records one fight. A loss on the last attempt is a total defeat against that opponent. */
export function recordFight(c: Campaign, won: boolean): Outcome {
  const opponent = c.order[c.index];
  if (won) {
    c.results.push({ opponent, won: true, attempts: c.attempt });
    c.index++; c.attempt = 1;
    return 'won';
  }
  if (c.attempt < ATTEMPTS_PER_OPPONENT) { c.attempt++; return 'retry'; }
  c.results.push({ opponent, won: false, attempts: c.attempt });
  c.index++; c.attempt = 1;
  return 'defeated';
}

export const finished = (c: Campaign) => c.index >= c.order.length;
export const wins = (c: Campaign) => c.results.filter((r) => r.won).length;

/** The reward rule: coins per win and loss, plus a bonus title for three or more wins. */
export function previewReward(c: Campaign): { delta: number; title: string } {
  const w = wins(c);
  const l = c.results.length - w;
  let delta = w * COIN_REWARD.win + l * COIN_REWARD.loss;
  let title = 'Contested Ledger';
  if (c.results.length === 5 && w === 5) { delta += COIN_REWARD.cryptolord; title = 'Cryptolord'; }
  else if (w >= 3) { delta += COIN_REWARD.advocate; title = 'Advocate of Digitalization'; }
  return { delta, title };
}
