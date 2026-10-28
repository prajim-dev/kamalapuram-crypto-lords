// The six Crypto Lords. All gameplay numbers live here so balance can be tuned in one place.
// Damage is in tenths of a health point (health is 1000), so 60 = 6 HP.

export type CoinId = 'BBL' | 'OMN' | 'ANN' | 'NNT' | 'GUL' | 'DDN';
export type HitHeight = 'high' | 'mid' | 'low';
export type Fx = 'ring' | 'paper' | 'confetti' | 'smoke' | 'dust' | 'mandala' | 'coins' | 'bubble' | 'shadow' | 'spark';

export interface Strike {
  name: string;
  damage: number;
  startup: number; // frames before the hit can land
  active: number; // frames the hit can land
  recovery: number; // frames before the fighter can act again
  reach: number; // distance in front of the body, in world units
  height: HitHeight;
  knockback: number;
  hitstun: number;
  dash?: number; // forward speed during startup and active frames
  hits?: number; // multi-hit strikes split damage across hits
  projectile?: { speed: number; life: number; size: number };
  lift?: boolean; // launches the fighter briefly into the air (dodges low strikes)
  fx: Fx;
  sound: 'snap' | 'thud' | 'whoosh' | 'boom' | 'chime' | 'clang';
  kind?: MoveKind; // body motion for combo parts; signature strikes animate by slot
  crouch?: boolean; // thrown from a crouch, so high strikes pass over it
}

export type MoveKind = 'jab' | 'kick' | 'sweep' | 'uppercut' | 'jumpkick' | 'spin' | 'airpunch' | 'airkick' | 'lowpunch' | 'lowkick';

/** A combo is three moves played back to back. Every Lord uses the same buttons; the moves differ. */
export interface Combo { name: string; parts: [Strike, Strike, Strike] }

/** Button sequences, the same for every Lord. Directions are relative to the way you face. */
export const COMBO_INPUTS = [
  { label: 'Down, Forward + Strike 1', keys: ['▼', '▶', '1'] },
  { label: 'Back, Forward + Strike 2', keys: ['◀', '▶', '2'] },
] as const;
export const COMBO_TOTAL = 180;

const BASE: Record<MoveKind, Omit<Strike, 'name' | 'damage' | 'kind'>> = {
  jab: { startup: 4, active: 3, recovery: 8, reach: 100, height: 'high', knockback: 2, hitstun: 22, dash: 3, fx: 'spark', sound: 'snap' },
  kick: { startup: 6, active: 4, recovery: 10, reach: 120, height: 'mid', knockback: 2, hitstun: 22, dash: 3, fx: 'dust', sound: 'thud' },
  sweep: { startup: 7, active: 4, recovery: 12, reach: 125, height: 'low', knockback: 2, hitstun: 22, dash: 2, fx: 'dust', sound: 'thud' },
  uppercut: { startup: 6, active: 4, recovery: 12, reach: 95, height: 'mid', knockback: 2, hitstun: 24, dash: 4, lift: true, fx: 'spark', sound: 'clang' },
  jumpkick: { startup: 8, active: 6, recovery: 10, reach: 110, height: 'mid', knockback: 3, hitstun: 24, dash: 5, fx: 'ring', sound: 'whoosh' },
  spin: { startup: 5, active: 8, recovery: 10, reach: 115, height: 'mid', knockback: 2, hitstun: 22, hits: 2, fx: 'ring', sound: 'whoosh' },
  airpunch: { startup: 4, active: 6, recovery: 8, reach: 105, height: 'mid', knockback: 3, hitstun: 20, fx: 'spark', sound: 'snap' },
  airkick: { startup: 6, active: 8, recovery: 10, reach: 125, height: 'mid', knockback: 5, hitstun: 22, fx: 'ring', sound: 'whoosh' },
  lowpunch: { startup: 4, active: 3, recovery: 9, reach: 95, height: 'mid', knockback: 2, hitstun: 18, fx: 'spark', sound: 'snap' },
  lowkick: { startup: 6, active: 4, recovery: 14, reach: 130, height: 'low', knockback: 4, hitstun: 24, fx: 'dust', sound: 'thud' },
};

/** Builds one combo part. The last part hits harder, flies further and leaves you open if blocked. */
function part(kind: MoveKind, name: string, damage: number, last = false, extra: Partial<Strike> = {}): Strike {
  const b = BASE[kind];
  return { ...b, name, damage, kind, ...(last ? { knockback: 12, hitstun: 26, recovery: b.recovery + 12 } : {}), ...extra };
}

function combo(name: string, a: [MoveKind, string, number], b: [MoveKind, string, number], c: [MoveKind, string, number], finish: Partial<Strike> = {}): Combo {
  return { name, parts: [part(a[0], a[1], a[2]), part(b[0], b[1], b[2]), part(c[0], c[1], c[2], true, finish)] };
}

export interface Look {
  skin: string;
  hair: string;
  outfit: string;
  outfit2: string;
  trim: string;
  head: 'businessman' | 'swami' | 'annachi' | 'netaji' | 'gully' | 'don';
  build: number; // body width multiplier
  height: number; // body height multiplier
}

export interface Arena {
  name: string;
  sky: [string, string];
  ground: string;
  accent: string;
  ambience: 'market' | 'chimes' | 'traffic' | 'rally' | 'street' | 'vault';
}

export interface Character {
  id: CoinId;
  name: string;
  title: string;
  coinName: string;
  palette: [string, string, string];
  bio: string;
  traits: string;
  walk: number; // world units per frame
  jump: number;
  voice: { pitch: number; wobble: number; wave: OscillatorType };
  look: Look;
  arena: Arena;
  strikes: [Strike, Strike, Strike, Strike];
  combos: [Combo, Combo];
}

export const CHARACTERS: Character[] = [
  {
    id: 'BBL',
    name: 'Babu Bullion',
    title: 'The Corporate Kingpin',
    coinName: 'Bullion Coin',
    palette: ['#1b2a5c', '#e3b341', '#c9d1d9'],
    bio: 'An overconfident dealmaker who thinks every public problem can be fixed with a premium subscription, an acquisition or a very expensive slide deck.',
    traits: 'Precise, economical, adjusts his tie after every hit.',
    walk: 5.4,
    jump: 19,
    voice: { pitch: 140, wobble: 4, wave: 'sawtooth' },
    look: { skin: '#b9825a', hair: '#1a1a1a', outfit: '#1b2a5c', outfit2: '#f5f5f0', trim: '#e3b341', head: 'businessman', build: 1.05, height: 1 },
    arena: { name: 'The IPO Bazaar', sky: ['#0b1433', '#2a3f8f'], ground: '#2b2f3a', accent: '#e3b341', ambience: 'market' },
    strikes: [
      { name: 'Golden Handshake', damage: 60, startup: 5, active: 3, recovery: 10, reach: 100, height: 'mid', knockback: 4, hitstun: 14, fx: 'ring', sound: 'snap' },
      { name: 'Briefcase Buyout', damage: 120, startup: 11, active: 5, recovery: 17, reach: 130, height: 'mid', knockback: 10, hitstun: 20, fx: 'spark', sound: 'clang' },
      { name: 'Paperwork Tsunami', damage: 100, startup: 10, active: 30, recovery: 16, reach: 0, height: 'mid', knockback: 3, hitstun: 14, hits: 3, projectile: { speed: 10, life: 70, size: 80 }, fx: 'paper', sound: 'whoosh' },
      { name: 'Hostile Takeover', damage: 120, startup: 14, active: 6, recovery: 20, reach: 105, height: 'low', knockback: 12, hitstun: 22, dash: 11, fx: 'coins', sound: 'boom' },
    ],
    combos: [
      combo('Leveraged Buyout', ['jab', 'Term Sheet', 40], ['jab', 'Due Diligence', 40], ['kick', 'Board Ousting', 100], { fx: 'coins', sound: 'boom' }),
      combo('Golden Parachute', ['kick', 'Quarterly Kick', 50], ['uppercut', 'Stock Split', 60], ['jumpkick', 'Golden Parachute', 70], { fx: 'coins', sound: 'boom' }),
    ],
  },
  {
    id: 'OMN',
    name: 'Swami Screenshotananda',
    title: 'The Guru of Infinite Wisdom',
    coinName: 'Om-Net Coin',
    palette: ['#e8772e', '#7b3fa0', '#46d4e6'],
    bio: 'A self-help celebrity who sells a seven-step enlightenment package for every worldly problem. Calm pauses, then cosmic theatrics.',
    traits: 'Glides, levitates briefly and lands with exaggerated serenity.',
    walk: 5.1,
    jump: 21,
    voice: { pitch: 110, wobble: 2, wave: 'triangle' },
    look: { skin: '#a8714a', hair: '#e9e4da', outfit: '#e8772e', outfit2: '#f0a050', trim: '#7b3fa0', head: 'swami', build: 1, height: 1.02 },
    arena: { name: 'The Enlightenment Express', sky: ['#1d0b33', '#5a3fa0'], ground: '#3a2d52', accent: '#46d4e6', ambience: 'chimes' },
    strikes: [
      { name: 'Karma Clap', damage: 60, startup: 5, active: 3, recovery: 10, reach: 100, height: 'high', knockback: 4, hitstun: 14, fx: 'ring', sound: 'chime' },
      { name: 'Chakra Checkmate', damage: 120, startup: 12, active: 6, recovery: 18, reach: 130, height: 'low', knockback: 9, hitstun: 20, fx: 'mandala', sound: 'whoosh' },
      { name: 'Cosmic Course Correction', damage: 100, startup: 9, active: 8, recovery: 16, reach: 95, height: 'mid', knockback: 8, hitstun: 18, dash: 12, lift: true, fx: 'mandala', sound: 'chime' },
      { name: 'Moksha Meteor', damage: 120, startup: 16, active: 5, recovery: 20, reach: 115, height: 'mid', knockback: 13, hitstun: 22, lift: true, fx: 'ring', sound: 'boom' },
    ],
    combos: [
      combo('Enlightenment Express', ['spin', 'Aura Spin', 50], ['jab', 'Third-Eye Poke', 40], ['uppercut', 'Ascension Uppercut', 90], { fx: 'mandala', sound: 'chime' }),
      combo('Levitation Loophole', ['jumpkick', 'Floating Kick', 70], ['kick', 'Mid-Air Sermon', 50], ['sweep', 'Grounding Sweep', 60], { fx: 'mandala', sound: 'chime' }),
    ],
  },
  {
    id: 'ANN',
    name: 'Annachi Allowance',
    title: 'The Master of Local Promises',
    coinName: 'Allowance Coin',
    palette: ['#f4f1e8', '#1f6b3a', '#b08d3c'],
    bio: 'A regional strongman whose every promise arrives with a ribbon-cutting ceremony. He takes credit for the weather and treats announcements as special attacks.',
    traits: 'Grounded stance, deliberate steps, a showy shoulder roll before heavy attacks.',
    walk: 5.3,
    jump: 18,
    voice: { pitch: 95, wobble: 6, wave: 'square' },
    look: { skin: '#8a5a3a', hair: '#141414', outfit: '#f4f1e8', outfit2: '#f4f1e8', trim: '#1f6b3a', head: 'annachi', build: 1.15, height: 0.98 },
    arena: { name: 'The Ribbon-Cutting Road', sky: ['#2a1608', '#c0662a'], ground: '#4a4440', accent: '#f2c14e', ambience: 'traffic' },
    strikes: [
      { name: 'Promise Punch', damage: 60, startup: 5, active: 3, recovery: 10, reach: 95, height: 'mid', knockback: 5, hitstun: 14, fx: 'confetti', sound: 'snap' },
      { name: 'Ribbon-Cutting Reversal', damage: 120, startup: 12, active: 5, recovery: 15, reach: 135, height: 'mid', knockback: 12, hitstun: 20, fx: 'confetti', sound: 'whoosh' },
      { name: 'Flyover Flip', damage: 100, startup: 11, active: 6, recovery: 16, reach: 100, height: 'mid', knockback: 9, hitstun: 18, dash: 8, lift: true, fx: 'dust', sound: 'thud' },
      { name: 'Inauguration Impact', damage: 120, startup: 13, active: 5, recovery: 20, reach: 115, height: 'low', knockback: 11, hitstun: 22, fx: 'confetti', sound: 'boom' },
    ],
    combos: [
      combo('Foundation Stone', ['jab', 'Ribbon Jab', 40], ['kick', 'Plaque Kick', 60], ['sweep', 'Ground-Breaking Sweep', 80], { fx: 'confetti', sound: 'boom' }),
      combo('Grand Opening', ['uppercut', 'Banner Lift', 50], ['jumpkick', 'Flyover Kick', 70], ['kick', 'Inauguration Boot', 60], { fx: 'confetti', sound: 'boom' }),
    ],
  },
  {
    id: 'NNT',
    name: 'Netaji Notification',
    title: 'The Campaign Perpetual',
    coinName: 'Notification Coin',
    palette: ['#f2ead3', '#e8772e', '#2f7de1'],
    bio: 'An election-season specialist who turns any situation into a rally. He waves at invisible supporters and has a slogan ready for every defeat.',
    traits: 'Switches from solemn to triumphant in a blink; his scarf moves like a banner.',
    walk: 4.8,
    jump: 19,
    voice: { pitch: 125, wobble: 8, wave: 'sawtooth' },
    look: { skin: '#b07a52', hair: '#d9d4c7', outfit: '#f2ead3', outfit2: '#f2ead3', trim: '#e8772e', head: 'netaji', build: 1.05, height: 1 },
    arena: { name: 'The Forever Rally', sky: ['#120a24', '#3a2a6a'], ground: '#3b3324', accent: '#2f7de1', ambience: 'rally' },
    strikes: [
      { name: 'Slogan Slap', damage: 60, startup: 6, active: 3, recovery: 11, reach: 95, height: 'high', knockback: 4, hitstun: 14, fx: 'bubble', sound: 'snap' },
      { name: 'Manifesto Maelstrom', damage: 120, startup: 13, active: 8, recovery: 18, reach: 110, height: 'mid', knockback: 8, hitstun: 20, hits: 3, fx: 'paper', sound: 'whoosh' },
      { name: 'Rally Rush', damage: 100, startup: 8, active: 8, recovery: 17, reach: 95, height: 'mid', knockback: 10, hitstun: 18, dash: 11, fx: 'spark', sound: 'thud' },
      { name: 'Landslide Landing', damage: 120, startup: 18, active: 5, recovery: 20, reach: 120, height: 'low', knockback: 12, hitstun: 22, lift: true, fx: 'confetti', sound: 'boom' },
    ],
    combos: [
      combo('Whistle-Stop Tour', ['jab', 'Handshake Jab', 50], ['jab', 'Photo-Op Jab', 50], ['jumpkick', 'Podium Leap', 80], { fx: 'confetti', sound: 'boom' }),
      combo('Push Notification Blitz', ['kick', 'Ping Kick', 50], ['kick', 'Reminder Kick', 50], ['spin', 'Unsubscribe Spin', 80], { fx: 'bubble', sound: 'boom' }),
    ],
  },
  {
    id: 'GUL',
    name: 'Gully Gajju',
    title: 'The King of Shortcut Economics',
    coinName: 'Gully Coin',
    palette: ['#c4562a', '#5b5f66', '#a6d63a'],
    bio: 'A small-time fixer convinced every queue, rule or obstacle has a shortcut. Fights dirty in a cartoon way with whatever is lying around.',
    traits: 'Ducks, feints and bounces between short bursts of chaotic movement.',
    walk: 5.8,
    jump: 20,
    voice: { pitch: 175, wobble: 10, wave: 'square' },
    look: { skin: '#9a6440', hair: '#2a1a10', outfit: '#c4562a', outfit2: '#3b3f46', trim: '#a6d63a', head: 'gully', build: 0.92, height: 0.96 },
    arena: { name: 'The Backstreet Bazaar', sky: ['#0d1410', '#2c4a3a'], ground: '#33302c', accent: '#a6d63a', ambience: 'street' },
    strikes: [
      { name: 'Shortcut Slug', damage: 60, startup: 4, active: 3, recovery: 11, reach: 85, height: 'mid', knockback: 4, hitstun: 13, fx: 'dust', sound: 'snap' },
      { name: 'Chappal Cyclone', damage: 120, startup: 12, active: 7, recovery: 18, reach: 125, height: 'mid', knockback: 10, hitstun: 20, hits: 2, fx: 'dust', sound: 'whoosh' },
      { name: 'Queue Jumper', damage: 100, startup: 9, active: 7, recovery: 17, reach: 90, height: 'low', knockback: 9, hitstun: 18, dash: 14, fx: 'dust', sound: 'thud' },
      { name: 'Gully Earthquake', damage: 120, startup: 16, active: 6, recovery: 21, reach: 170, height: 'low', knockback: 11, hitstun: 22, fx: 'dust', sound: 'boom' },
    ],
    combos: [
      combo('Lane Dash', ['jab', 'Corner Jab', 50], ['sweep', 'Pothole Sweep', 60], ['uppercut', 'Rooftop Uppercut', 70], { fx: 'dust', sound: 'boom' }),
      combo('Rooftop Run', ['kick', 'Wall Kick', 40], ['jumpkick', 'Terrace Leap', 80], ['sweep', 'Gutter Sweep', 60], { fx: 'dust', sound: 'boom' }),
    ],
  },
  {
    id: 'DDN',
    name: 'Don Dhandha',
    title: 'The Shadow Ledger',
    coinName: 'Dhandha Coin',
    palette: ['#15141a', '#7a1f2b', '#c9a24a'],
    bio: 'A theatrical underworld financier who believes every transaction has a hidden clause. Unnervingly polite until the fight begins.',
    traits: 'Slow and patient, then sudden dashes; his shadow moves a moment before he does.',
    walk: 4.4,
    jump: 18,
    voice: { pitch: 80, wobble: 3, wave: 'sine' },
    look: { skin: '#a87452', hair: '#0c0c0c', outfit: '#22202a', outfit2: '#7a1f2b', trim: '#c9a24a', head: 'don', build: 1.08, height: 1.04 },
    arena: { name: 'The Midnight Exchange', sky: ['#07050a', '#2a0c14'], ground: '#1e1a1f', accent: '#c9a24a', ambience: 'vault' },
    strikes: [
      { name: 'Ledger Jab', damage: 60, startup: 6, active: 3, recovery: 11, reach: 95, height: 'high', knockback: 4, hitstun: 14, fx: 'shadow', sound: 'snap' },
      { name: 'Black-Book Breaker', damage: 120, startup: 13, active: 4, recovery: 18, reach: 115, height: 'mid', knockback: 11, hitstun: 21, fx: 'paper', sound: 'clang' },
      { name: 'Smoke-and-Mirrors', damage: 120, startup: 9, active: 6, recovery: 22, reach: 90, height: 'mid', knockback: 8, hitstun: 18, dash: 15, fx: 'smoke', sound: 'whoosh' },
      { name: 'Final Settlement', damage: 100, startup: 17, active: 30, recovery: 22, reach: 0, height: 'low', knockback: 12, hitstun: 22, projectile: { speed: 8, life: 60, size: 70 }, fx: 'coins', sound: 'boom' },
    ],
    combos: [
      combo('Offshore Shuffle', ['spin', 'Shell-Company Spin', 50], ['kick', 'Hawala Heel', 50], ['jab', 'Final Audit', 80], { fx: 'shadow', sound: 'boom' }),
      combo('Silent Partner', ['sweep', 'Under-Table Sweep', 50], ['uppercut', 'Kickback Uppercut', 50], ['jumpkick', 'Getaway Kick', 80], { fx: 'coins', sound: 'boom' }),
    ],
  },
];

export const BY_ID: Record<CoinId, Character> = Object.fromEntries(CHARACTERS.map((c) => [c.id, c])) as Record<CoinId, Character>;

export const COIN_REWARD = { win: 100, loss: -25, cryptolord: 250, advocate: 100 };
export const ATTEMPTS_PER_OPPONENT = 3;
export const ROUND_SECONDS = 75;

/**
 * Fight tempo. The numbers above are written at arcade speed; this slows every strike down so
 * wind-ups read clearly, hits land with weight and recovery is a real risk. 1 = arcade speed.
 */
export const TEMPO = 1.3;

function paced(k: Strike): Strike {
  return {
    ...k,
    startup: Math.round(k.startup * TEMPO),
    active: Math.round(k.active * Math.sqrt(TEMPO)),
    recovery: Math.round(k.recovery * TEMPO),
    hitstun: Math.round(k.hitstun * TEMPO),
    knockback: k.knockback * 0.8,
    dash: k.dash && k.dash / Math.sqrt(TEMPO),
    projectile: k.projectile && { ...k.projectile, speed: k.projectile.speed / TEMPO, life: Math.round(k.projectile.life * TEMPO) },
  };
}

for (const c of CHARACTERS) {
  c.walk /= Math.sqrt(TEMPO);
  c.jump /= Math.sqrt(TEMPO);
  c.strikes = c.strikes.map(paced) as Character['strikes'];
  for (const cb of c.combos) cb.parts = cb.parts.map(paced) as Combo['parts'];
}

/**
 * Moves every Lord shares, in the air and crouching. Strike 1 or 2 punches, Strike 3 or 4 kicks.
 * Each Lord's persona still shapes how they look.
 */
export const AIR_PUNCH = 10, AIR_KICK = 11, LOW_PUNCH = 12, LOW_KICK = 13;
const SHARED: Strike[] = [
  paced(part('airpunch', 'Jumping punch', 50)),
  paced(part('airkick', 'Jumping kick', 70)),
  { ...paced(part('lowpunch', 'Crouching punch', 40)), crouch: true },
  { ...paced(part('lowkick', 'Sweeping kick', 60)), crouch: true },
];

/** Moves 0 to 3 are the signature strikes; 4 to 6 and 7 to 9 are the parts of combo 1 and combo 2; 10 to 13 are shared air and crouch moves. */
export function moveOf(c: Character, idx: number): Strike {
  if (idx >= AIR_PUNCH) return SHARED[idx - AIR_PUNCH];
  return idx < 4 ? c.strikes[idx] : c.combos[Math.floor((idx - 4) / 3)].parts[(idx - 4) % 3];
}
