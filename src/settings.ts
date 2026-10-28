// Player preferences, saved in this browser only.

import { Difficulty } from './game/ai';
import { DEFAULT_KEYS, KeyMap } from './game/input';

export interface Settings {
  master: number;
  music: number;
  sfx: number;
  reducedMotion: boolean;
  highContrast: boolean;
  showControlsBeforeFight: boolean;
  difficulty: Difficulty;
  keys: [KeyMap, KeyMap];
}

const KEY = 'kcl.settings.v1';

function defaults(): Settings {
  return {
    master: 0.8,
    music: 0.5,
    sfx: 0.9,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    highContrast: matchMedia('(prefers-contrast: more)').matches,
    showControlsBeforeFight: true,
    difficulty: 'medium',
    keys: structuredClone(DEFAULT_KEYS),
  };
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...defaults(), ...JSON.parse(raw) };
  } catch { /* storage blocked: fall back to defaults */ }
  return defaults();
}

export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* not fatal */ }
}
