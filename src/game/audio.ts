// Every sound is synthesised with Web Audio, so the game ships zero audio files.

import { BY_ID, CoinId, Arena } from '../data/characters';

type Sfx = 'snap' | 'thud' | 'whoosh' | 'boom' | 'chime' | 'clang' | 'block' | 'jump' | 'land' | 'ko' | 'crit' | 'coin' | 'click' | 'cue' | 'start';

class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private noise!: AudioBuffer;
  private loops: number[] = [];
  private ambient: AudioNode[] = [];
  volume = { master: 0.8, sfx: 0.9, music: 0.5 };

  /** Browsers only allow sound after a click or key press, so this runs on the first one. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.sfxBus = this.ctx.createGain();
    this.musicBus = this.ctx.createGain();
    const comp = this.ctx.createDynamicsCompressor();
    this.sfxBus.connect(this.master);
    this.musicBus.connect(this.master);
    this.master.connect(comp).connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, len);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolume();
  }

  applyVolume() {
    if (!this.ctx) return;
    this.master.gain.value = this.volume.master;
    this.sfxBus.gain.value = this.volume.sfx;
    this.musicBus.gain.value = this.volume.music;
  }

  private tone(freq: number, dur: number, type: OscillatorType, gain: number, bus: AudioNode, at = 0, glide?: number) {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(Math.max(20, glide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private burst(dur: number, filter: BiquadFilterType, freq: number, gain: number, bus: AudioNode, at = 0, sweepTo?: number) {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(bus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  sfx(name: Sfx, strength = 1) {
    if (!this.ctx) return;
    const b = this.sfxBus;
    const s = Math.min(1.4, strength);
    switch (name) {
      case 'snap': this.burst(0.08, 'highpass', 2000, 0.5 * s, b); this.tone(220, 0.08, 'square', 0.15 * s, b, 0, 90); break;
      case 'thud': this.burst(0.18, 'lowpass', 600, 0.8 * s, b); this.tone(110, 0.2, 'sine', 0.5 * s, b, 0, 45); break;
      case 'whoosh': this.burst(0.3, 'bandpass', 400, 0.4, b, 0, 3000); break;
      case 'boom': this.burst(0.5, 'lowpass', 900, 0.9 * s, b, 0, 80); this.tone(80, 0.5, 'sine', 0.7 * s, b, 0, 30); break;
      case 'chime': [880, 1320, 1760].forEach((f, i) => this.tone(f, 0.6, 'sine', 0.12, b, i * 0.03)); break;
      case 'clang': [523, 785, 1046, 1567].forEach((f) => this.tone(f * 1.01, 0.35, 'triangle', 0.1 * s, b)); this.burst(0.05, 'highpass', 3000, 0.4, b); break;
      case 'block': this.tone(900, 0.06, 'square', 0.15, b, 0, 600); this.burst(0.06, 'bandpass', 2500, 0.3, b); break;
      case 'jump': this.tone(300, 0.12, 'sine', 0.15, b, 0, 600); break;
      case 'land': this.burst(0.1, 'lowpass', 300, 0.35, b); break;
      case 'ko': this.tone(160, 1.2, 'sawtooth', 0.3, b, 0, 40); this.burst(0.8, 'lowpass', 1200, 0.6, b, 0, 60); break;
      case 'crit': [392, 523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.25, 'square', 0.12, b, i * 0.04)); this.burst(0.3, 'highpass', 1500, 0.5, b); break;
      case 'coin': this.tone(1318, 0.08, 'square', 0.08, b); this.tone(1760, 0.25, 'square', 0.08, b, 0.07); break;
      case 'click': this.tone(660, 0.05, 'triangle', 0.15, b); break;
      case 'cue': this.tone(1500, 0.05, 'sine', 0.12, b); break;
      case 'start': [262, 330, 392, 523].forEach((f, i) => this.tone(f, 0.3, 'sawtooth', 0.12, b, i * 0.09)); this.burst(0.4, 'lowpass', 2000, 0.4, b, 0.36); break;
    }
  }

  /** Short wordless vocal: each character has its own pitch, wobble and timbre. */
  voice(id: CoinId, kind: 'attack' | 'hurt' | 'win' | 'jump' | 'ko') {
    if (!this.ctx) return;
    const v = BY_ID[id].voice;
    const c = this.ctx;
    const t = c.currentTime;
    const shape = { attack: [1.2, 0.9, 0.16], hurt: [1.5, 0.7, 0.18], win: [1, 1.6, 0.6], jump: [1, 1.3, 0.1], ko: [1.4, 0.4, 0.7] }[kind];
    const o = c.createOscillator();
    o.type = v.wave;
    o.frequency.setValueAtTime(v.pitch * shape[0], t);
    o.frequency.exponentialRampToValueAtTime(v.pitch * shape[1], t + shape[2]);
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    lfo.frequency.value = 6 + v.wobble;
    lfoGain.gain.value = v.wobble * 2;
    lfo.connect(lfoGain).connect(o.frequency);
    // Two band-pass "formants" make the buzz sound like a voice.
    const f1 = c.createBiquadFilter();
    f1.type = 'bandpass'; f1.frequency.value = 700 + v.pitch; f1.Q.value = 4;
    const f2 = c.createBiquadFilter();
    f2.type = 'bandpass'; f2.frequency.value = 1200 + v.pitch * 2; f2.Q.value = 6;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + shape[2] + 0.05);
    o.connect(f1).connect(g);
    o.connect(f2).connect(g);
    g.connect(this.sfxBus);
    o.start(t); lfo.start(t);
    o.stop(t + shape[2] + 0.1); lfo.stop(t + shape[2] + 0.1);
  }

  stopLoops() {
    this.loops.forEach((id) => clearInterval(id));
    this.loops = [];
    this.ambient.forEach((n) => { try { (n as AudioScheduledSourceNode).stop(); } catch { /* already stopped */ } n.disconnect(); });
    this.ambient = [];
  }

  /** A looping dhol-and-bass groove. Tempo and scale shift with the arena's mood. */
  music(kind: 'menu' | Arena['ambience']) {
    this.stopLoops();
    if (!this.ctx) return;
    const tempo = { menu: 104, market: 112, chimes: 84, traffic: 118, rally: 124, street: 128, vault: 92 }[kind];
    const root = { menu: 110, market: 98, chimes: 130.8, traffic: 110, rally: 116.5, street: 103.8, vault: 73.4 }[kind];
    const scale = kind === 'chimes' ? [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3] : [1, 16 / 15, 5 / 4, 4 / 3, 3 / 2, 8 / 5];
    const beat = 60 / tempo / 2;
    let i = 0;
    const b = this.musicBus;
    this.loops.push(window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const step = i++ % 16;
      if (step % 4 === 0) this.tone(root / 2, 0.25, 'sine', 0.45, b, 0, root / 3); // dhol low
      if (step % 4 === 2 || step === 7) this.burst(0.08, 'bandpass', 1800, 0.18, b); // dhol slap
      if (step % 2 === 1) this.burst(0.03, 'highpass', 6000, 0.05, b); // shaker
      if (step % 8 === 0 || Math.random() < 0.18) {
        const n = scale[Math.floor(Math.random() * scale.length)];
        this.tone(root * 2 * n, beat * 1.8, kind === 'vault' ? 'sine' : 'triangle', 0.07, b);
      }
    }, beat * 1000));
    this.ambience(kind);
  }

  private ambience(kind: 'menu' | Arena['ambience']) {
    if (!this.ctx || kind === 'menu') return;
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    const g = c.createGain();
    f.type = 'bandpass';
    f.frequency.value = { market: 900, chimes: 3000, traffic: 160, rally: 600, street: 500, vault: 90 }[kind];
    f.Q.value = 0.8;
    g.gain.value = kind === 'vault' ? 0.25 : 0.05;
    src.connect(f).connect(g).connect(this.musicBus);
    src.start();
    this.ambient.push(src, f, g);
    // Occasional eerie accents: bells, horns, crowd swells or vault clunks.
    this.loops.push(window.setInterval(() => {
      if (!this.ctx || Math.random() > 0.35) return;
      const b = this.musicBus;
      if (kind === 'chimes') this.tone(1200 + Math.random() * 1200, 1.6, 'sine', 0.05, b);
      if (kind === 'traffic') this.tone(330, 0.4, 'square', 0.03, b, 0, 300);
      if (kind === 'rally') this.burst(1.2, 'bandpass', 700, 0.12, b);
      if (kind === 'market') this.tone(1760 + Math.random() * 400, 0.08, 'square', 0.03, b);
      if (kind === 'street') this.tone(2400, 0.3, 'sine', 0.03, b, 0, 1800);
      if (kind === 'vault') { this.tone(55, 0.8, 'sine', 0.2, b); this.burst(0.2, 'lowpass', 400, 0.2, b, 0.3); }
    }, 1400));
  }
}

export const audio = new AudioEngine();
