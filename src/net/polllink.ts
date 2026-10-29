// A stand-in for a Supabase Realtime channel that works over plain HTTP, for players whose internet
// provider blocks Supabase (as several Indian providers do). Messages go through the room_send and
// room_poll database functions, which the game reaches through its same-site relay. Presence is
// rebuilt from heartbeats. It covers only the parts of the channel API that online.ts uses.

import type { SupabaseClient } from '@supabase/supabase-js';

type Handler = (msg: { payload: any }) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Row { id: number; sender: string; event: string; payload: any; age: number } // eslint-disable-line @typescript-eslint/no-explicit-any

const BEAT = 2000; // presence heartbeat
const GONE = 7; // seconds without a heartbeat before a player counts as gone
const POLL = 250;

export class PollLink {
  private after = 0;
  private meta: unknown = null;
  private peers = new Map<string, { meta: unknown; seen: number }>();
  private handlers = new Map<string, Handler[]>();
  private onSync: (() => void) | null = null;
  private timers: number[] = [];
  private live = true;

  constructor(private sb: SupabaseClient, private room: string, private me: string) {}

  on(type: 'presence' | 'broadcast', filter: { event: string }, cb: Handler | (() => void)) {
    if (type === 'presence') this.onSync = cb as () => void;
    else this.handlers.set(filter.event, [...(this.handlers.get(filter.event) ?? []), cb as Handler]);
    return this;
  }

  async subscribe(cb: (status: string) => void) {
    try {
      // Read what is already in the room, but only keep fresh heartbeats: old signals and starts are stale.
      for (const r of await this.poll()) if (r.event === 'presence' && r.age < GONE && r.sender !== this.me) this.peers.set(r.sender, { meta: r.payload, seen: Date.now() - r.age * 1000 });
      cb('SUBSCRIBED');
    } catch {
      cb('CHANNEL_ERROR');
      return;
    }
    this.timers.push(window.setInterval(() => { if (this.meta) this.post('presence', this.meta); this.sweep(); }, BEAT));
    const loop = async () => {
      if (!this.live) return;
      try { this.handle(await this.poll()); } catch { /* try again next tick */ }
      this.timers.push(window.setTimeout(loop, POLL));
    };
    loop();
  }

  presenceState<T = unknown>(): Record<string, T[]> {
    const out: Record<string, T[]> = {};
    if (this.meta) out[this.me] = [this.meta as T];
    for (const [k, v] of this.peers) out[k] = [v.meta as T];
    return out;
  }

  async track(meta: unknown) {
    this.meta = meta;
    await this.post('presence', meta);
  }

  send(m: { type: 'broadcast'; event: string; payload: unknown }) {
    return this.post(m.event, m.payload);
  }

  unsubscribe() {
    this.live = false;
    this.timers.forEach((t) => clearTimeout(t));
    this.post('leave', {});
  }

  private async poll(): Promise<Row[]> {
    const { data, error } = await this.sb.rpc('room_poll', { p_room: this.room, p_after: this.after });
    if (error) throw error;
    const rows = (data ?? []) as Row[];
    if (rows.length) this.after = rows[rows.length - 1].id;
    return rows;
  }

  private async post(event: string, payload: unknown) {
    await this.sb.rpc('room_send', { p_room: this.room, p_sender: this.me, p_event: event, p_payload: payload ?? {} });
  }

  private handle(rows: Row[]) {
    let changed = false;
    for (const r of rows) {
      if (r.sender === this.me) continue;
      if (r.event === 'presence') {
        const before = JSON.stringify(this.peers.get(r.sender)?.meta);
        this.peers.set(r.sender, { meta: r.payload, seen: Date.now() });
        if (before !== JSON.stringify(r.payload)) changed = true;
      } else if (r.event === 'leave') {
        changed = this.peers.delete(r.sender) || changed;
      } else {
        this.handlers.get(r.event)?.forEach((h) => h({ payload: r.payload }));
      }
    }
    if (changed) this.onSync?.();
  }

  private sweep() {
    let changed = false;
    for (const [k, v] of this.peers) if (Date.now() - v.seen > GONE * 1000) { this.peers.delete(k); changed = true; }
    if (changed) this.onSync?.();
  }
}
