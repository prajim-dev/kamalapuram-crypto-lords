// Accounts, coin balances and the realtime channel, all through Supabase.
// The client library is loaded only when it is first needed, so the game starts fast.

import type { SupabaseClient, User } from '@supabase/supabase-js';
import { CoinId } from '../data/characters';
import { Campaign } from '../campaign';

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_KEY as string | undefined;
// Optional same-site relay for sign-in and data calls (public/api/index.php), for players whose
// internet provider blocks *.supabase.co, as several Indian providers do. A path like "api" is
// resolved against the game page.
const PROXY = import.meta.env.VITE_SUPABASE_PROXY as string | undefined;

export const backendConfigured = !!(URL && KEY);

let client: Promise<SupabaseClient> | null = null;

export function supabase(): Promise<SupabaseClient> {
  if (!backendConfigured) return Promise.reject(new Error('Accounts are not set up on this copy of the game.'));
  const base = PROXY ? new globalThis.URL(PROXY, location.href).href.replace(/\/$/, '') : URL!;
  client ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(base, KEY!, { auth: { persistSession: true, storageKey: 'kcl.auth' } }));
  return client;
}

let live: Promise<SupabaseClient> | null = null;

/** The client for online rooms. Realtime needs a live socket, which the relay cannot carry, so it goes direct. */
export function realtime(): Promise<SupabaseClient> {
  if (!PROXY) return supabase();
  if (!backendConfigured) return Promise.reject(new Error('Online play is not set up on this copy of the game.'));
  live ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(URL!, KEY!, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'kcl.live' } }));
  return live;
}

export type Balances = Partial<Record<CoinId, number>>;

export async function currentUser(): Promise<User | null> {
  if (!backendConfigured) return null;
  // Skip loading the library for players who have never signed in.
  // Links from confirmation and reset emails return with the session in the URL hash.
  const fromEmail = /access_token=/.test(location.hash);
  try { if (!fromEmail && !localStorage.getItem('kcl.auth')) return null; } catch { return null; }
  const sb = await supabase();
  const { data } = await sb.auth.getSession();
  if (fromEmail) history.replaceState(null, '', location.pathname + location.search);
  return data.session?.user ?? null;
}

export async function signUp(email: string, password: string, privacyVersion: string): Promise<{ needsConfirm: boolean }> {
  const sb = await supabase();
  const { data, error } = await sb.auth.signUp({
    email, password,
    // The policy version the player agreed to is kept with the account as a record of consent.
    options: { emailRedirectTo: location.href.split('?')[0], data: { privacy_version: privacyVersion, privacy_agreed_at: new Date().toISOString() } },
  });
  if (error) throw error;
  return { needsConfirm: !data.session };
}

/** Adds an email to the game-updates list. Safe to call twice: the server ignores repeats. */
export async function subscribeUpdates(email: string, privacyVersion: string, source: string) {
  const sb = await supabase();
  const { error } = await sb.rpc('subscribe_updates', { p_email: email, p_privacy_version: privacyVersion, p_source: source });
  if (error) throw error;
}

export async function signIn(email: string, password: string) {
  const sb = await supabase();
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function resetPassword(email: string) {
  const sb = await supabase();
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('?')[0] });
  if (error) throw error;
}

/** Logs sign-ins, sign-outs and signed-in visits, so each player's play history sits next to their coins. */
export async function recordSession(event: 'sign_in' | 'visit' | 'sign_out') {
  const sb = await supabase();
  const platform = matchMedia('(pointer: coarse)').matches ? 'touch' : 'desktop';
  const { error } = await sb.rpc('record_session', { p_platform: platform, p_event: event });
  if (error) throw error;
}

export async function signOut() {
  const sb = await supabase();
  await sb.auth.signOut();
}

export async function balances(): Promise<Balances> {
  const sb = await supabase();
  const { data, error } = await sb.from('coin_balances').select('coin, balance');
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((r) => [r.coin, r.balance]));
}

export async function claim(c: Campaign): Promise<{ delta: number; balance: number; title: string }> {
  const sb = await supabase();
  const { data, error } = await sb.rpc('claim_campaign', { p_campaign_id: c.id, p_coin: c.coin, p_results: c.results });
  if (error) throw error;
  return data;
}

export async function reportOnline(room: string, opponent: string, myCoin: CoinId, winner: string) {
  const sb = await supabase();
  const { data, error } = await sb.rpc('report_online_result', { p_room_id: room, p_opponent_id: opponent, p_my_coin: myCoin, p_winner_id: winner });
  if (error) throw error;
  return data as { status: string; balance?: number };
}

export function friendlyError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/Invalid login/i.test(m)) return 'That email and password do not match.';
  if (/already registered/i.test(m)) return 'That email already has an account. Sign in instead.';
  if (/Email not confirmed/i.test(m)) return 'Please confirm your email first. Check your inbox for the link.';
  if (/Password should be/i.test(m)) return 'Use a password with at least 8 characters.';
  if (/rate limit/i.test(m)) return 'Too many tries. Please wait a minute and try again.';
  if (/already claimed/i.test(m)) return 'These coins were already collected.';
  if (/daily claim limit/i.test(m)) return 'You have collected the most coins allowed today. Come back tomorrow!';
  if (/invalid email/i.test(m)) return 'Please enter a valid email.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'No connection. Check your internet and try again.';
  return m;
}
