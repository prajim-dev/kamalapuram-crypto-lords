// Online fights. The lobby and connection setup run over a Supabase Realtime channel;
// the fight itself runs peer-to-peer over a WebRTC data channel with rollback netcode.
// If a direct connection cannot be made, inputs are relayed through the same channel instead.
// When the game uses its same-site relay, the lobby runs over a polled HTTP link instead (polllink.ts).

import { CoinId } from '../data/characters';
import { cloneSim, SimState, step } from '../game/sim';
import { proxied, supabase } from './backend';
import { PollLink } from './polllink';

/** The parts of a Realtime channel this file uses; PollLink provides the same. */
interface Link {
  on(type: string, filter: { event: string }, cb: (m: { payload: any }) => void): unknown; // eslint-disable-line @typescript-eslint/no-explicit-any
  subscribe(cb: (status: string) => void): unknown;
  track(meta: unknown): Promise<unknown>;
  presenceState<T>(): Record<string, T[]>;
  send(m: { type: 'broadcast'; event: string; payload: unknown }): unknown;
  unsubscribe(): unknown;
}

interface Peer { userId: string | null; pick: CoinId | null; ready: boolean; host: boolean }

export interface RoomState {
  myPick: CoinId | null; myReady: boolean;
  peerHere: boolean; peerPick: CoinId | null; peerReady: boolean; peerJustJoined: boolean;
  relay: boolean;
}

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];

function roomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
}

export class OnlineRoom {
  state: RoomState = { myPick: null, myReady: false, peerHere: false, peerPick: null, peerReady: false, peerJustJoined: false, relay: false };
  onChange: () => void = () => {};
  onStart: (s: { p1: CoinId; p2: CoinId; slot: 0 | 1 }) => void = () => {};
  onError: (msg: string) => void = () => {};
  peerUserId: string | null = null;

  private ch!: Link;
  private polling = false;
  private me = crypto.randomUUID();
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private matchNo = 0;
  private started = false;
  private onRemoteInputs: ((frames: number, list: number[]) => void) | null = null;

  private constructor(public id: string, public isHost: boolean, private userId: string | null) {}

  static async create(userId?: string) {
    const r = new OnlineRoom(roomCode(), true, userId ?? null);
    await r.connect();
    history.replaceState(null, '', `${location.pathname}?room=${r.id}`);
    return r;
  }

  static async join(id: string, userId?: string) {
    if (!/^[a-z0-9]{8,20}$/.test(id)) throw new Error('That invite link is not valid.');
    const r = new OnlineRoom(id, false, userId ?? null);
    await r.connect();
    return r;
  }

  inviteUrl() { return `${location.origin}${location.pathname}?room=${this.id}`; }
  matchId() { return `${this.id}-${this.matchNo}`; }
  get slot(): 0 | 1 { return this.isHost ? 0 : 1; }

  private async connect() {
    // With the relay on, every player uses the polled link, so players on blocked networks
    // (where Realtime cannot be reached) and everyone else still meet in the same room.
    await this.open(proxied);
    const others = Object.keys(this.ch.presenceState()).filter((k) => k !== this.me);
    if (!this.isHost && others.length === 0) {
      // Give presence a moment to arrive before deciding the host is gone.
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (Object.keys(this.ch.presenceState()).length > 2) {
      this.leave();
      throw new Error('This room already has two players.');
    }
  }

  private async open(poll: boolean) {
    this.polling = poll;
    this.ch = poll
      ? new PollLink(await supabase(), this.id, this.me)
      : (await supabase()).channel(`kcl-room-${this.id}`, { config: { presence: { key: this.me }, broadcast: { self: false } } }) as unknown as Link;
    this.ch.on('presence', { event: 'sync' }, () => this.syncPresence());
    this.ch.on('broadcast', { event: 'signal' }, ({ payload }) => this.signal(payload));
    this.ch.on('broadcast', { event: 'start' }, ({ payload }) => this.begin(payload));
    this.ch.on('broadcast', { event: 'in' }, ({ payload }) => this.onRemoteInputs?.(payload.f, payload.i));
    await new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new Error('Could not reach the game server. Check your connection.')), 10000);
      this.ch.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') { clearTimeout(t); await this.track(); res(); }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(t); rej(new Error('Could not join the room. Try the link again.')); }
      });
    });
  }

  private track() {
    return this.ch.track({ userId: this.userId, pick: this.state.myPick, ready: this.state.myReady, host: this.isHost } satisfies Peer);
  }

  private syncPresence() {
    const all = this.ch.presenceState<Peer>();
    const otherKey = Object.keys(all).find((k) => k !== this.me);
    const other = otherKey ? all[otherKey][0] : null;
    const was = this.state.peerHere;
    this.state.peerHere = !!other;
    this.state.peerJustJoined = !was && !!other;
    this.state.peerPick = other?.pick ?? null;
    this.state.peerReady = !!other?.ready;
    this.peerUserId = other?.userId ?? null;
    if (!was && other && this.isHost) this.offer();
    if (was && !other) {
      this.state.myReady = false;
      this.track();
      if (this.started) this.onError('Your friend left the room.');
    }
    this.onChange();
    if (this.isHost && !this.started && this.state.myReady && this.state.peerReady && this.state.myPick && this.state.peerPick) {
      const payload = { p1: this.state.myPick, p2: this.state.peerPick, n: this.matchNo + 1 };
      this.ch.send({ type: 'broadcast', event: 'start', payload });
      this.begin(payload);
    }
  }

  pick(id: CoinId) {
    if (this.started) return;
    this.state.myPick = id;
    this.state.myReady = false;
    this.track();
    this.onChange();
  }

  ready(r: boolean) {
    this.state.myReady = r && !!this.state.myPick;
    this.track();
    this.onChange();
  }

  rematch() {
    this.started = false;
    this.state.myReady = false;
    this.track();
  }

  leave() {
    try { this.dc?.close(); this.pc?.close(); } catch { /* ignore */ }
    this.ch?.unsubscribe();
  }

  private begin(p: { p1: CoinId; p2: CoinId; n: number }) {
    if (this.started) return;
    this.started = true;
    this.matchNo = p.n;
    this.onStart({ p1: p.p1, p2: p.p2, slot: this.slot });
  }

  // ---------- WebRTC ----------

  private newPc() {
    this.pc?.close();
    const pc = new RTCPeerConnection({ iceServers: ICE });
    pc.onicecandidate = (e) => { if (e.candidate) this.ch.send({ type: 'broadcast', event: 'signal', payload: { to: 'peer', from: this.me, ice: e.candidate.toJSON() } }); };
    pc.ondatachannel = (e) => this.useDc(e.channel);
    this.pc = pc;
    return pc;
  }

  private useDc(dc: RTCDataChannel) {
    this.dc = dc;
    dc.binaryType = 'arraybuffer';
    dc.onopen = () => { this.state.relay = false; this.onChange(); };
    dc.onmessage = (e) => {
      const a = new Int32Array(e.data as ArrayBuffer);
      this.onRemoteInputs?.(a[0], Array.from(a.subarray(1)));
    };
  }

  private async offer() {
    const pc = this.newPc();
    this.useDc(pc.createDataChannel('inputs', { ordered: false, maxRetransmits: 0 }));
    await pc.setLocalDescription(await pc.createOffer());
    this.ch.send({ type: 'broadcast', event: 'signal', payload: { from: this.me, sdp: pc.localDescription } });
  }

  private async signal(m: { from: string; sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit }) {
    if (m.from === this.me) return;
    try {
      if (m.sdp?.type === 'offer') {
        const pc = this.newPc();
        await pc.setRemoteDescription(m.sdp);
        await pc.setLocalDescription(await pc.createAnswer());
        this.ch.send({ type: 'broadcast', event: 'signal', payload: { from: this.me, sdp: pc.localDescription } });
      } else if (m.sdp?.type === 'answer') {
        await this.pc?.setRemoteDescription(m.sdp);
      } else if (m.ice) {
        await this.pc?.addIceCandidate(m.ice);
      }
    } catch { /* a failed handshake falls back to relay below */ }
  }

  private direct() { return this.dc?.readyState === 'open'; }

  // ---------- rollback ----------

  /**
   * Returns a stepper the Match uses instead of the plain simulation step.
   * Local inputs are delayed a few frames; missing remote inputs are predicted and corrected by rolling back.
   */
  stepper(readLocal: () => number) {
    const me = this.slot;
    const local = new Map<number, number>();
    const remote = new Map<number, number>();
    const used = new Map<number, number>(); // remote input each frame was simulated with
    const snaps = new Map<number, SimState>();
    let lastRemote = 0;
    let stalled = 0;
    let sendTick = 0;
    const startedAt = performance.now();

    this.onRemoteInputs = (first, list) => {
      list.forEach((b, i) => {
        const f = first + i;
        if (!remote.has(f)) remote.set(f, b);
      });
      while (remote.has(lastRemote + 1)) lastRemote++;
    };

    const delay = () => (this.direct() ? 2 : 4);
    const window = () => (this.direct() ? 10 : this.polling ? 30 : 20);
    const predict = (f: number) => remote.get(f) ?? remote.get(lastRemote) ?? 0;
    const pair = (f: number): [number, number] => {
      const l = local.get(f) ?? 0;
      const r = predict(f);
      used.set(f, r);
      return me === 0 ? [l, r] : [r, l];
    };

    const send = (upTo: number) => {
      const from = Math.max(1, upTo - 15);
      const list: number[] = [];
      for (let f = from; f <= upTo; f++) list.push(local.get(f) ?? 0);
      if (this.direct()) {
        this.dc!.send(new Int32Array([from, ...list]).buffer);
      } else if (++sendTick % (this.polling ? 8 : 4) === 0) {
        // Relay through Supabase: fewer, larger messages to stay inside realtime limits.
        this.ch.send({ type: 'broadcast', event: 'in', payload: { f: from, i: list } });
      }
    };

    return {
      advance: (s: SimState): SimState => {
        if (!this.direct() && performance.now() - startedAt > 4000 && !this.state.relay) { this.state.relay = true; this.onChange(); }
        const n = s.frame;
        const target = n + 1 + delay();
        for (let f = n + 1; f < target; f++) if (!local.has(f)) local.set(f, 0);
        if (!local.has(target)) local.set(target, readLocal());
        send(target);

        // Roll back to the first frame whose prediction turned out wrong.
        let bad = -1;
        for (let f = Math.max(1, n - window()); f <= n; f++) {
          if (remote.has(f) && used.has(f) && used.get(f) !== remote.get(f)) { bad = f; break; }
        }
        if (bad > 0 && snaps.has(bad - 1)) {
          s = cloneSim(snaps.get(bad - 1)!);
          for (let f = bad; f <= n; f++) {
            snaps.set(f - 1, cloneSim(s));
            step(s, pair(f));
          }
        }

        // Too far ahead of the other player: wait for them to catch up.
        if (n + 1 - lastRemote > window()) {
          s.events = [];
          if (++stalled > 300) { stalled = 0; this.onError('Your friend\'s connection dropped.'); }
          return s;
        }
        stalled = 0;
        snaps.set(n, cloneSim(s));
        step(s, pair(n + 1));
        for (const k of snaps.keys()) if (k < n - 40) { snaps.delete(k); used.delete(k); local.delete(k); remote.delete(k); }
        return s;
      },
      dispose: () => { this.onRemoteInputs = null; },
    };
  }
}
