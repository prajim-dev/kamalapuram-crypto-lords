// Screens and game flow: intro, character pick, campaign, results, accounts, settings and online lobby.

import { BY_ID, CHARACTERS, CoinId, COIN_REWARD, COMBO_INPUTS } from './data/characters';
import { Bot, Difficulty } from './game/ai';
import { audio } from './game/audio';
import { ACTION_LABELS, Action, DEFAULT_KEYS, Input, keyName } from './game/input';
import { Match, MatchSetup } from './game/match';
import { drawCoin, drawPortrait, Renderer } from './game/render';
import { BTN } from './game/sim';
import { Campaign, finished, newCampaign, pendingCampaigns, previewReward, recordFight, savePending, wins } from './campaign';
import { loadSettings, saveSettings, Settings } from './settings';
import { announce, fullscreenSupported, h, modal, toggleFullscreen } from './ui/dom';
import * as api from './net/backend';
import { hasAgreed, privacyContent, PRIVACY_CONTACT, PRIVACY_VERSION, rememberAgreement } from './legal/privacy';
import type { OnlineRoom } from './net/online';

const DIFFICULTY: Record<Difficulty, { label: string; blurb: string; crit: number; speed: number }> = {
  easy: { label: 'Easy · Friendly rival', blurb: 'A slower fight, slow reactions and a generous CRITICAL timing window. Great for learning.', crit: 16, speed: 0.85 },
  medium: { label: 'Medium · Street contender', blurb: 'Blocks, moves, punishes some missed strikes and strings basic combos together.', crit: 10, speed: 0.93 },
  hard: { label: 'Hard · Ledger enforcer', blurb: 'Full speed, fast reactions, smart defence and it punishes every missed strike. Still beatable.', crit: 7, speed: 1 },
};

type Mode = { kind: 'solo'; difficulty: Difficulty } | { kind: 'local' } | { kind: 'online'; room: OnlineRoom };

export class App {
  /** Arena shown behind the menus; follows the player's last pick. */
  menuArena: CoinId = 'NNT';
  ui: HTMLElement;
  r: Renderer;
  input: Input;
  s: Settings;
  user: { id: string; email?: string } | null = null;
  bal: api.Balances = {};
  private portraits = new Set<{ cv: HTMLCanvasElement; id: CoinId; win: boolean }>();
  private match: Match | null = null;
  private pauseClose: (() => void) | null = null;
  private skipVerdictPrompt = false;

  constructor(private stage: HTMLElement) {
    this.ui = stage.querySelector('#ui')!;
    this.s = loadSettings();
    this.r = new Renderer(stage.querySelector('#game')!);
    this.input = new Input(this.s.keys);
    this.applySettings();
    this.portraitLoop();
    this.setupTouch();
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.match) { e.preventDefault(); this.togglePause(); }
    });
    stage.querySelector('#pause')!.addEventListener('click', () => this.togglePause());
    addEventListener('pointerdown', () => audio.unlock(), { once: true });
    // Phones and tablets get a full-screen offer after the first tap (browsers only allow full screen after a tap).
    if (matchMedia('(pointer: coarse)').matches && fullscreenSupported()) {
      addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest?.('[aria-label="Full screen"]')) return; // that button toggles it itself
        setTimeout(() => this.offerFullscreen(), 0); // after the tap's own screen change
      }, { once: true, capture: true });
    }
    addEventListener('keydown', () => audio.unlock(), { once: true });
  }

  async start() {
    const fromEmail = /access_token=/.test(location.hash);
    api.currentUser().then(async (u) => {
      if (!u) return;
      await this.setUser(u, true, fromEmail ? 'sign_in' : 'visit');
      if (fromEmail) announce('Email confirmed. You are signed in.');
    }).catch(() => {});
    const q = new URLSearchParams(location.search);
    const room = q.get('room');
    if (room) return this.joinOnline(room);
    this.intro();
    if (q.has('subscribe')) this.subscribe();
  }

  private offerFullscreen() {
    const d = document as Document & { webkitFullscreenElement?: Element };
    if (d.fullscreenElement || d.webkitFullscreenElement || this.match) return;
    const close = modal(this.ui, 'Play full screen?', h('div', { class: 'col' },
      h('p', {}, 'Full screen hides the browser bars so the fight fills your screen. You can switch any time with the ⛶ button.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => { close(); toggleFullscreen(document.documentElement); } }, '⛶ Play full screen'),
        h('button', { class: 'btn ghost', onclick: () => close() }, 'Not now'))));
  }

  // ---------- shared chrome ----------

  private screen(cls = 'backdrop'): HTMLElement {
    this.portraits.clear();
    this.ui.querySelectorAll('.screen, .modal').forEach((n) => n.remove());
    const el = h('div', { class: `screen ${cls}` });
    el.append(this.topbar());
    this.ui.append(el);
    return el;
  }

  private topbar(): HTMLElement {
    return h('nav', { class: 'topbar', 'aria-label': 'Game menu' },
      h('button', { class: 'btn ghost', onclick: () => this.controls() }, 'Controls'),
      h('button', { class: 'btn ghost', onclick: () => this.settings() }, 'Settings'),
      h('button', { class: 'btn ghost', onclick: () => this.subscribe() }, 'Get updates'),
      this.accountButton(h('button', { class: 'btn ghost acct', onclick: () => this.account() })),
      fullscreenSupported() ? h('button', { class: 'btn ghost', 'aria-label': 'Full screen', title: 'Full screen', onclick: () => toggleFullscreen(document.documentElement) }, '⛶') : null);
  }

  private portrait(id: CoinId, win = false): HTMLCanvasElement {
    const cv = h('canvas', { class: 'portrait', width: 240, height: 320, 'aria-hidden': 'true' });
    this.portraits.add({ cv, id, win });
    drawPortrait(cv, id, 0, win);
    return cv;
  }

  private coinIcon(id: CoinId, size = 40): HTMLCanvasElement {
    const cv = h('canvas', { width: size, height: size, 'aria-hidden': 'true' });
    const x = cv.getContext('2d')!;
    x.translate(size / 2, size / 2);
    drawCoin(x, id, size / 2 - 2);
    return cv;
  }

  private portraitLoop() {
    let t = 0;
    const tick = () => {
      requestAnimationFrame(tick);
      if (this.match) return;
      this.r.drawMenu(this.menuArena);
      if (++t % 2 || this.s.reducedMotion) return;
      for (const p of this.portraits) if (p.cv.isConnected) drawPortrait(p.cv, p.id, t / 2, p.win);
    };
    requestAnimationFrame(tick);
  }

  private applySettings() {
    audio.volume = { master: this.s.master, music: this.s.music, sfx: this.s.sfx };
    audio.applyVolume();
    this.r.reduced = this.s.reducedMotion;
    this.r.highContrast = this.s.highContrast;
    document.body.classList.toggle('reduce', this.s.reducedMotion);
    document.body.classList.toggle('contrast', this.s.highContrast);
    this.input.maps = this.s.keys;
  }

  // ---------- intro ----------

  private intro() {
    audio.music('menu');
    const cards = [
      { big: 'Welcome to Kamalapuram.', text: 'A city of neon bazaars, half-built flyovers and very confident people.' },
      { big: 'Six coins. Six claimants. One ledger.', text: 'Whoever controls the Central Ledger decides which coin rules every trade in town.' },
      { big: 'Pick your Lord.', text: 'Their coin becomes yours to collect. Win fights to earn it. Lose, and the ledger takes some back.' },
      { big: 'Five rivals. Three attempts each.', text: 'Beat all five to become the Cryptolord. Beat three or four to become an Advocate of Digitalization.' },
    ];
    let i = 0;
    const el = this.screen();
    const logo = h('div', { class: 'logo pop' }, h('small', {}, 'QDYNAMICS PRESENTS'), 'Kamalapuram', h('br'), 'Crypto Lords');
    const holder = h('div', { class: 'card story pop', 'aria-live': 'polite' });
    const show = () => {
      holder.replaceChildren(
        h('p', { class: 'big' }, cards[i].big),
        h('p', {}, cards[i].text),
        h('div', { class: 'dots', 'aria-hidden': 'true' }, ...cards.map((_, j) => h('i', { class: j === i ? 'on' : '' }))),
        h('div', { class: 'spacer' }),
        h('div', { class: 'row' },
          h('button', { class: 'btn', onclick: next }, i < cards.length - 1 ? 'Next' : 'Meet the Lords'),
          h('button', { class: 'btn ghost', onclick: () => this.meet() }, 'Skip intro')));
      holder.classList.remove('pop'); void holder.offsetWidth; holder.classList.add('pop');
      holder.querySelector<HTMLButtonElement>('.btn')!.focus();
    };
    const next = () => {
      audio.unlock(); audio.music('menu'); audio.sfx('click');
      if (++i < cards.length) show(); else this.meet();
    };
    el.append(logo, h('div', { class: 'spacer' }), holder);
    show();
  }

  /** Pop-up introductions of each Lord, then on to choosing a mode. */
  private meet() {
    let seen = false;
    try { seen = !!localStorage.getItem('kcl.met'); } catch { /* ignore */ }
    if (seen) return this.home();
    let i = 0;
    const el = this.screen();
    el.append(h('h2', { class: 'logo', style: 'font-size:2em' }, 'Meet the Lords'));
    const slot = h('div', { style: 'width:100%;max-width:48em' });
    el.append(slot);
    const show = () => {
      const c = CHARACTERS[i];
      audio.voice(c.id, 'win');
      slot.replaceChildren(this.detailCard(c.id, h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => { audio.sfx('click'); if (++i < CHARACTERS.length) show(); else done(); } }, i < CHARACTERS.length - 1 ? `Next Lord (${i + 2} of 6)` : 'Choose how to play'),
        h('button', { class: 'btn ghost', onclick: done }, 'Skip'))));
      slot.querySelector<HTMLButtonElement>('.btn')?.focus();
    };
    const done = () => { try { localStorage.setItem('kcl.met', '1'); } catch { /* ignore */ } this.home(); };
    show();
  }

  private detailCard(id: CoinId, actions: Node): HTMLElement {
    const c = BY_ID[id];
    const keys = this.s.keys[0];
    return h('div', { class: 'card pop detail' },
      this.portrait(id, true),
      h('div', {},
        h('h2', {}, c.name),
        h('div', { class: 'note' }, c.title),
        h('p', {}, c.bio),
        h('p', { class: 'note' }, c.traits),
        h('div', { class: 'coinchip' }, this.coinIcon(id, 28), `${c.coinName} (${c.id})`),
        h('ul', { class: 'strikes', 'aria-label': 'Signature strikes' },
          ...c.strikes.map((k, n) => h('li', {}, h('span', {}, h('kbd', {}, matchMedia('(pointer: coarse)').matches ? String(n + 1) : keyName(keys[(['S1', 'S2', 'S3', 'S4'] as Action[])[n]][0])), ' ', k.name), h('span', { class: 'note' }, `${k.damage / 10} damage · ${k.height}`)))),
        h('ul', { class: 'strikes', 'aria-label': 'Combos' },
          ...c.combos.map((cb, n) => h('li', {}, h('span', {}, h('kbd', {}, COMBO_INPUTS[n].keys.join(' ')), ' ', cb.name), h('span', { class: 'note' }, cb.parts.map((p) => p.kind).join(' · '))))),
        h('p', { class: 'note' }, `Arena: ${c.arena.name}`),
        actions));
  }

  // ---------- home ----------

  private home() {
    audio.music('menu');
    const el = this.screen();
    const diff = h('div', { class: 'diff', role: 'radiogroup', 'aria-label': 'Difficulty' });
    const pick = (d: Difficulty) => { this.s.difficulty = d; saveSettings(this.s); render(); };
    const render = () => diff.replaceChildren(...(Object.keys(DIFFICULTY) as Difficulty[]).map((d) =>
      h('button', { class: `btn ${this.s.difficulty === d ? '' : 'ghost'}`, role: 'radio', 'aria-checked': String(this.s.difficulty === d), onclick: () => pick(d) }, DIFFICULTY[d].label)));
    render();
    el.append(
      h('div', { class: 'logo' }, h('small', {}, 'CHOOSE HOW TO PLAY'), 'Crypto Lords'),
      h('div', { class: 'row', style: 'align-items:stretch' },
        h('div', { class: 'card col pop', style: 'width:22em' },
          h('h3', {}, 'Solo campaign'),
          h('p', { class: 'note' }, 'Fight the other five Lords. Coins are saved to your account when you collect them.'),
          diff,
          h('button', { class: 'btn alt', onclick: () => this.select({ kind: 'solo', difficulty: this.s.difficulty }) }, 'Play solo')),
        h('div', { class: 'card col pop', style: 'width:16em' },
          h('h3', {}, 'Two players, one computer'),
          h('p', { class: 'note' }, 'Share a keyboard or plug in two gamepads. A friendly match: no coins change hands.'),
          h('button', { class: 'btn alt', onclick: () => this.select({ kind: 'local' }) }, 'Play together')),
        h('div', { class: 'card col pop', style: 'width:16em' },
          h('h3', {}, 'Invite a friend online'),
          h('p', { class: 'note' }, 'Get a private link, send it to a friend and fight in real time. Signed-in winners earn coins.'),
          h('button', { class: 'btn alt', onclick: () => this.hostOnline() }, 'Create invite link'))),
      h('div', { class: 'spacer' }),
      this.balanceStrip(),
      h('div', { class: 'row' },
        h('button', { class: 'btn ghost small', onclick: () => this.subscribe() }, 'Get game updates by email'),
        h('button', { class: 'btn ghost small', onclick: () => this.privacy() }, 'Privacy policy')));
    el.querySelector<HTMLButtonElement>('.btn.alt')?.focus();
  }

  private balanceStrip(): HTMLElement {
    const strip = h('div', { class: 'row note balances', 'aria-label': 'Your coin balances' });
    if (!this.user) { strip.append('Playing as a guest. Sign in to keep your coins between visits.'); return strip; }
    for (const c of CHARACTERS) strip.append(h('span', { class: 'coinchip' }, this.coinIcon(c.id, 24), String(this.bal[c.id] ?? 0)));
    return strip;
  }

  /** The top-bar account button shows who is signed in, or "Sign in" for guests. */
  private accountButton(b: HTMLElement): HTMLElement {
    const email = this.user?.email;
    b.textContent = this.user ? `👤 ${email ? email.split('@')[0] : 'My coins'}` : 'Sign in';
    b.title = this.user ? `Signed in as ${email ?? 'player'}. Open your coins.` : 'Sign in or create an account';
    b.setAttribute('aria-label', this.user ? `My coins, signed in as ${email ?? 'player'}` : 'Sign in');
    return b;
  }

  /** Signs a player in or out everywhere at once: top bar, balances, waiting coins and the visit log. */
  private async setUser(u: { id: string; email?: string } | null, claim = true, event: 'sign_in' | 'visit' = 'visit') {
    this.user = u ? { id: u.id, email: u.email } : null;
    this.bal = {};
    this.ui.querySelectorAll<HTMLElement>('.topbar .acct').forEach((b) => this.accountButton(b));
    if (!u) return this.renderBalances();
    api.recordSession(event).catch(() => {});
    if (claim && pendingCampaigns().some((p) => !p.claimed)) await this.claimPending(h('div'));
    else await this.refreshBalances();
  }

  /** Redraws any coin strip on screen after balances change. */
  private renderBalances() {
    this.ui.querySelectorAll('.balances').forEach((n) => n.replaceWith(this.balanceStrip()));
  }

  private async refreshBalances() {
    try { this.bal = await api.balances(); } catch { /* offline: keep last known */ }
    this.renderBalances();
  }

  // ---------- character select ----------

  private select(mode: Mode, slot: 0 | 1 = 0, p1?: CoinId) {
    const el = this.screen();
    const title = mode.kind === 'local' ? `Player ${slot + 1}, pick your Lord` : 'Pick your Lord';
    el.append(h('h2', { class: 'logo', style: 'font-size:2em' }, title),
      h('p', { class: 'tag' }, "Your Lord's coin is the currency you collect. Select a card to see their strikes."));
    const grid = h('div', { class: 'grid', role: 'list' });
    for (const c of CHARACTERS) {
      const taken = p1 === c.id;
      const card = h('button', {
        class: `fighter ${taken ? 'taken' : ''}`, role: 'listitem',
        'aria-label': `${c.name}, ${c.title}${taken ? ', taken by player 1' : ''}`,
        onclick: () => {
          audio.sfx('click');
          if (taken) return announce('Player 1 already picked this Lord.');
          const close = modal(this.ui, c.name, this.detailCard(c.id, h('div', { class: 'row' },
            h('button', { class: 'btn', onclick: () => { close(); this.picked(mode, slot, c.id, p1); } }, `Choose ${c.name.split(' ')[0]}`),
            h('button', { class: 'btn ghost', onclick: () => close() }, 'Back'))));
        },
      }, taken ? h('span', { class: 'badge' }, 'P1') : null, this.portrait(c.id), h('span', { class: 'meta' }, h('b', {}, c.name), h('span', {}, `${c.title} · ${c.id}`)));
      grid.append(card);
    }
    el.append(grid, h('div', { class: 'spacer' }), h('button', { class: 'btn ghost', onclick: () => this.home() }, 'Back'));
    grid.querySelector<HTMLButtonElement>('button')?.focus();
  }

  private picked(mode: Mode, slot: 0 | 1, id: CoinId, p1?: CoinId) {
    this.menuArena = id;
    audio.voice(id, 'win');
    if (mode.kind === 'local') {
      if (slot === 0) return this.select(mode, 1, id);
      return this.localMatch(p1!, id);
    }
    if (mode.kind === 'solo') return this.runCampaign(newCampaign(id, mode.difficulty));
  }

  // ---------- controls overlay before the first fight ----------

  private async controlsGate(lord?: CoinId): Promise<void> {
    if (!this.s.showControlsBeforeFight) return;
    await new Promise<void>((res) => this.controls(res, true, lord));
  }

  // ---------- solo campaign ----------

  private async runCampaign(c: Campaign): Promise<void> {
    await this.controlsGate(c.coin);
    while (!finished(c)) {
      const opp = c.order[c.index];
      await this.versus(c.coin, opp, `Opponent ${c.index + 1} of 5 · Attempt ${c.attempt} of 3`);
      const bot = new Bot(1, c.difficulty);
      this.input.merge = true;
      const res = await this.fight({
        p1: c.coin, p2: opp, arena: opp, labels: ['YOU', 'CPU'],
        status: `Opponent ${c.index + 1} of 5 · Attempt ${c.attempt} of 3`,
        critWindow: DIFFICULTY[c.difficulty].crit, speed: DIFFICULTY[c.difficulty].speed, cueFor: [true, false],
        inputs: (s) => [this.input.read(0), bot.input(s)],
      });
      if (res.quit) return this.home();
      const outcome = recordFight(c, res.winner === 0);
      const next = await this.afterFight(c, opp, outcome);
      if (next === 'restart') return this.runCampaign(newCampaign(c.coin, c.difficulty));
      if (next === 'home') return this.home();
    }
    this.verdict(c);
  }

  private versus(me: CoinId, opp: CoinId, status: string): Promise<void> {
    return new Promise((res) => {
      const el = this.screen();
      const a = BY_ID[me], b = BY_ID[opp];
      el.append(
        h('div', { class: 'row', style: 'gap:3em' },
          h('div', { class: 'col pop', style: 'width:14em;text-align:center' }, this.portrait(me, true), h('b', {}, a.name)),
          h('div', { class: 'logo', style: 'font-size:4em' }, 'VS'),
          h('div', { class: 'col pop', style: 'width:14em;text-align:center' }, this.portrait(opp), h('b', {}, b.name))),
        h('p', { class: 'tag' }, `${b.arena.name} · ${status}`),
        h('button', { class: 'btn', onclick: () => { audio.sfx('click'); res(); } }, 'Fight!'));
      announce(`${a.name} versus ${b.name}. ${status}.`);
      el.querySelector<HTMLButtonElement>('.btn:not(.ghost)')?.focus();
      audio.voice(opp, 'attack');
    });
  }

  private afterFight(c: Campaign, opp: CoinId, outcome: 'won' | 'retry' | 'defeated'): Promise<'next' | 'restart' | 'home'> {
    return new Promise((res) => {
      const el = this.screen();
      const b = BY_ID[opp];
      const me = BY_ID[c.coin];
      let card: HTMLElement;
      if (outcome === 'won') {
        card = h('div', { class: 'card col pop', style: 'text-align:center;max-width:32em' },
          this.portrait(c.coin, true),
          h('h2', {}, `Victory over ${b.name}!`),
          h('div', { class: 'coinchip', style: 'justify-content:center' }, this.coinIcon(c.coin, 32), `+${COIN_REWARD.win} ${me.coinName}`),
          h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => res('next') }, finished(c) ? 'See the ledger' : 'Next opponent')));
        announce(`You won. Plus ${COIN_REWARD.win} ${me.coinName}.`);
      } else if (outcome === 'retry') {
        card = h('div', { class: 'card col pop', style: 'text-align:center;max-width:32em' },
          h('h2', {}, `${b.name} wins this one`),
          h('p', {}, `Attempt ${c.attempt} of 3 is next. ${c.attempt === 3 ? 'This is your last try against this Lord.' : ''}`),
          h('p', { class: 'note' }, 'Tip: land a strike, then press a different strike while it finishes. Time the third to NOW! for a CRITICAL hit.'),
          h('div', { class: 'row' },
            h('button', { class: 'btn', onclick: () => res('next') }, 'Try again'),
            h('button', { class: 'btn ghost', onclick: () => res('home') }, 'Quit campaign')));
        announce(`You lost. Attempt ${c.attempt} of 3 next.`);
      } else {
        card = h('div', { class: 'card col pop', style: 'text-align:center;max-width:34em' },
          h('h2', {}, `Total defeat by ${b.name}`),
          h('p', {}, `Three attempts are up. The ledger takes ${-COIN_REWARD.loss} ${me.coinName} for this matchup.`),
          h('p', { class: 'note' }, 'Keep the coins you have collected and move on to the next rival, or restart the whole campaign.'),
          h('div', { class: 'row' },
            h('button', { class: 'btn', onclick: () => res('next') }, finished(c) ? 'Keep coins, see the ledger' : 'Keep coins and move on'),
            h('button', { class: 'btn ghost', onclick: () => res('restart') }, 'Restart campaign')));
        announce(`Total defeat by ${b.name}. Move on or restart.`);
      }
      el.append(card);
      card.querySelector<HTMLButtonElement>('.btn')?.focus();
    });
  }

  private verdict(c: Campaign) {
    const el = this.screen();
    const { delta, title } = previewReward(c);
    const w = wins(c);
    const me = BY_ID[c.coin];
    audio.music('menu');
    const claimBox = h('div', { class: 'col', 'aria-live': 'polite' });
    const card = h('div', { class: 'card pop', style: 'max-width:52em;width:100%' },
      h('div', { class: 'row', style: 'justify-content:space-between;align-items:flex-start' },
        h('div', { style: 'flex:1;min-width:16em' },
          h('div', { class: 'note' }, 'The ledger has spoken'),
          h('h2', { class: 'logo', style: 'font-size:2.2em;text-align:left' }, title),
          h('p', {}, w === 5 ? `${me.name} controls every trade in Kamalapuram!`
            : w >= 3 ? `The city adopts the ${me.coinName}. Not total control, but close.`
              : 'The ledger remains contested. Your coins are still yours to keep.'),
          h('table', {},
            h('thead', {}, h('tr', {}, h('th', {}, 'Rival'), h('th', {}, 'Result'), h('th', {}, 'Attempts'), h('th', {}, 'Coins'))),
            h('tbody', {}, ...c.results.map((r) => h('tr', {},
              h('td', {}, BY_ID[r.opponent].name),
              h('td', { class: r.won ? 'win' : 'loss' }, r.won ? 'Won' : 'Defeated'),
              h('td', {}, String(r.attempts)),
              h('td', {}, r.won ? `+${COIN_REWARD.win}` : String(COIN_REWARD.loss)))))),
          h('p', { class: 'coinchip' }, this.coinIcon(c.coin, 32), `Net change: ${delta >= 0 ? '+' : ''}${delta} ${me.coinName}`)),
        h('div', { class: 'verdict-art' }, this.portrait(c.coin, w >= 3))),
      claimBox,
      h('div', { class: 'row' },
        h('button', { class: 'btn alt', onclick: () => this.runCampaign(newCampaign(c.coin, c.difficulty)) }, w <= 2 ? 'Try again' : 'Play again'),
        h('button', { class: 'btn ghost', onclick: () => this.select({ kind: 'solo', difficulty: c.difficulty }) }, 'Choose another Lord'),
        h('button', { class: 'btn ghost', onclick: () => this.home() }, w <= 2 ? 'Keep my coins and exit' : 'Home')));
    el.append(card);
    if (w === 5) this.r.fx.coinRain(c.coin);
    announce(`${title}. ${w} of 5 won. Net ${delta} ${me.coinName}.`);
    this.claimFlow(c, claimBox);
  }

  private async claimFlow(c: Campaign, box: HTMLElement) {
    const pending = pendingCampaigns();
    if (!pending.find((p) => p.id === c.id)) pending.push(c);
    savePending(pending);
    if (!api.backendConfigured) { box.append(h('p', { class: 'note' }, 'Accounts are not set up on this copy of the game, so coins are not saved.')); return; }
    if (this.user) {
      box.append(h('p', {}, 'Collecting your coins…'));
      await this.claimPending(box);
      return;
    }
    if (this.skipVerdictPrompt) {
      this.skipVerdictPrompt = false;
      box.append(h('p', { class: 'note' }, 'Coins from this session are waiting. Sign in from the top menu to collect them before you close the tab.'));
      return;
    }
    box.append(
      h('h3', {}, 'Collect your coins'),
      h('p', { class: 'note' }, 'Create a free account with your email to keep these coins and see them next time. Guests lose them when this tab closes.'),
      h('div', { class: 'row', style: 'justify-content:flex-start' },
        h('button', { class: 'btn', onclick: () => this.account(() => this.claimPending(box)) }, 'Collect coins'),
        h('button', { class: 'btn ghost', onclick: (e: Event) => { this.skipVerdictPrompt = true; (e.target as HTMLElement).closest('.col')!.replaceChildren(h('p', { class: 'note' }, 'No problem. We will ask again at the end of your next campaign.')); } }, 'Not now, keep playing')));
  }

  private async claimPending(box: HTMLElement) {
    const list = pendingCampaigns();
    const done: string[] = [];
    let msg = '';
    for (const p of list) {
      try {
        const r = await api.claim(p);
        p.claimed = true;
        done.push(`${r.delta >= 0 ? '+' : ''}${r.delta} ${BY_ID[p.coin].coinName}`);
      } catch (e) {
        const m = api.friendlyError(e);
        if (/already collected/.test(m)) p.claimed = true; else msg = m;
      }
    }
    savePending(list);
    await this.refreshBalances();
    box.replaceChildren(
      done.length ? h('p', { class: 'win' }, `Collected: ${done.join(', ')}`) : '',
      msg ? h('p', { class: 'error' }, msg) : '',
      h('div', { class: 'note' }, 'Your balances:'),
      this.balanceStrip());
    announce(done.length ? `Coins collected. ${done.join(', ')}` : msg);
  }

  // ---------- fights ----------

  private fight(setup: MatchSetup) {
    this.screen('');
    this.ui.querySelector('.topbar')?.remove();
    this.stage.querySelector('#pause')!.classList.toggle('on', !this.onlineRoom);
    this.stage.querySelector('#touch')!.classList.toggle('on', matchMedia('(pointer: coarse)').matches);
    this.r.resize();
    this.input.clear();
    this.match = new Match(this.r, setup);
    return this.match.run().then((res) => {
      this.match = null;
      this.pauseClose?.();
      this.stage.querySelector('#pause')!.classList.remove('on');
      this.stage.querySelector('#touch')!.classList.remove('on');
      return res;
    });
  }

  private togglePause() {
    const m = this.match;
    if (!m) return;
    if (m.isPaused) { this.pauseClose?.(); return; }
    if (this.onlineRoom) { announce('Online fights cannot be paused.'); return; }
    m.setPaused(true);
    this.pauseClose = modal(this.ui, 'Paused', h('div', { class: 'col' },
      h('button', { class: 'btn', onclick: () => this.pauseClose?.() }, 'Resume'),
      h('button', { class: 'btn ghost', onclick: () => this.controls() }, 'Controls'),
      h('button', { class: 'btn ghost', onclick: () => this.settings() }, 'Settings'),
      fullscreenSupported() ? h('button', { class: 'btn ghost', onclick: () => toggleFullscreen(document.documentElement) }, '⛶ Full screen') : null,
      h('button', { class: 'btn ghost', onclick: () => { this.pauseClose?.(); m.quit(); } }, 'Quit fight')), () => {
      this.pauseClose = null;
      m.setPaused(false);
    });
  }

  private async localMatch(p1: CoinId, p2: CoinId) {
    await this.controlsGate(p1);
    this.input.merge = false;
    const res = await this.fight({
      p1, p2, arena: Math.random() < 0.5 ? p1 : p2, labels: ['P1', 'P2'], status: 'Friendly match · no coins',
      critWindow: 9, cueFor: [true, true],
      inputs: () => [this.input.read(0), this.input.read(1)],
    });
    this.input.merge = true;
    const el = this.screen();
    const w = res.winner;
    el.append(h('div', { class: 'card col pop', style: 'text-align:center;max-width:30em' },
      w < 2 ? this.portrait(w === 0 ? p1 : p2, true) : null,
      h('h2', {}, res.quit ? 'Match ended' : w === 2 ? 'A draw!' : `Player ${w + 1} wins!`),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => this.localMatch(p1, p2) }, 'Rematch'),
        h('button', { class: 'btn ghost', onclick: () => this.select({ kind: 'local' }) }, 'Pick new Lords'),
        h('button', { class: 'btn ghost', onclick: () => this.home() }, 'Home'))));
    el.querySelector<HTMLButtonElement>('.btn')?.focus();
  }

  // ---------- online ----------

  private onlineRoom: OnlineRoom | null = null;

  private async hostOnline() {
    if (!api.backendConfigured) return void modal(this.ui, 'Online play is off', h('p', {}, 'This copy of the game has no Supabase project configured. See the install guide.'));
    const { OnlineRoom } = await import('./net/online');
    const room = await OnlineRoom.create(this.user?.id);
    this.lobby(room);
  }

  private async joinOnline(id: string) {
    const el = this.screen();
    el.append(h('div', { class: 'card col pop', style: 'text-align:center;max-width:30em' },
      h('div', { class: 'logo', style: 'font-size:2em' }, 'Kamalapuram Crypto Lords'),
      h('p', {}, 'A friend has invited you to a fight.'),
      h('button', { class: 'btn', onclick: async () => {
        audio.unlock(); audio.music('menu');
        const { OnlineRoom } = await import('./net/online');
        try { this.lobby(await OnlineRoom.join(id, this.user?.id)); } catch (e) { announce(api.friendlyError(e)); this.home(); }
      } }, 'Join the fight'),
      h('p', { class: 'note' }, this.user ? 'You are signed in, so wins earn coins.' : 'Sign in from the top menu first if you want to earn coins.')));
    el.querySelector<HTMLButtonElement>('.btn')?.focus();
  }

  private lobby(room: OnlineRoom) {
    this.onlineRoom = room;
    const el = this.screen();
    const link = room.inviteUrl();
    const meSlot = h('div', { class: 'slot' });
    const themSlot = h('div', { class: 'slot' });
    const grid = h('div', { class: 'grid', role: 'list' });
    const leave = () => { room.leave(); this.onlineRoom = null; history.replaceState(null, '', location.pathname); this.home(); };
    const render = () => {
      const st = room.state;
      meSlot.replaceChildren(h('b', {}, 'You'), st.myPick ? this.portrait(st.myPick) : h('p', { class: 'state' }, 'Pick a Lord below'), h('div', { class: 'state' }, st.myReady ? 'Ready!' : 'Not ready'));
      themSlot.replaceChildren(h('b', {}, 'Your friend'),
        !st.peerHere ? h('p', { class: 'state' }, 'Waiting for your friend to open the link…')
          : st.peerPick ? this.portrait(st.peerPick) : h('p', { class: 'state' }, 'Joined! Choosing a Lord…'),
        h('div', { class: 'state' }, st.peerHere ? (st.peerReady ? 'Ready!' : 'Not ready') : ''));
      grid.querySelectorAll<HTMLButtonElement>('.fighter').forEach((b) => b.classList.toggle('picked', b.dataset.id === st.myPick));
      readyBtn.disabled = !st.myPick || !st.peerHere;
      readyBtn.textContent = st.myReady ? 'Waiting for friend…' : 'Ready';
    };
    for (const c of CHARACTERS) grid.append(h('button', {
      class: 'fighter', role: 'listitem', 'data-id': c.id, 'aria-label': c.name,
      onclick: () => { audio.sfx('click'); room.pick(c.id); },
    }, this.portrait(c.id), h('span', { class: 'meta' }, h('b', {}, c.name))));
    const readyBtn = h('button', { class: 'btn alt', onclick: () => room.ready(!room.state.myReady) }, 'Ready');
    const linkInput = h('input', { type: 'text', value: link, readonly: true, 'aria-label': 'Invite link' });
    el.append(
      h('h2', { class: 'logo', style: 'font-size:1.8em' }, 'Private fight room'),
      room.isHost ? h('div', { class: 'link', style: 'max-width:40em' }, linkInput,
        h('button', { class: 'btn small', onclick: async () => {
          try {
            if (typeof navigator.share === 'function') await navigator.share({ title: 'Kamalapuram Crypto Lords', text: 'Fight me in Kamalapuram!', url: link });
            else { await navigator.clipboard.writeText(link); announce('Invite link copied'); }
          } catch { linkInput.select(); }
        } }, typeof navigator.share === 'function' ? 'Share link' : 'Copy link')) : '',
      h('div', { class: 'lobby', style: 'max-width:40em;margin:.8em 0' }, meSlot, themSlot),
      grid,
      h('div', { class: 'row', style: 'margin-top:.8em' }, readyBtn, h('button', { class: 'btn ghost', onclick: leave }, 'Leave room')));
    room.onChange = () => {
      if (!this.ui.contains(meSlot)) return;
      render();
      if (room.state.peerJustJoined) { audio.sfx('coin'); announce('Your friend joined the room.'); }
    };
    room.onStart = (setup) => this.onlineFight(room, setup);
    room.onError = (m) => { announce(m); modal(this.ui, 'Connection problem', h('p', {}, m)); };
    render();
  }

  private async onlineFight(room: OnlineRoom, s: { p1: CoinId; p2: CoinId; slot: 0 | 1 }) {
    this.input.merge = true;
    const stepper = room.stepper(() => this.input.read(0));
    const res = await this.fight({
      p1: s.p1, p2: s.p2, arena: s.p2, // both players must see the same arena
      labels: s.slot === 0 ? ['YOU', 'FRIEND'] : ['FRIEND', 'YOU'],
      status: () => (room.state.relay ? 'Online · relayed connection' : 'Online · direct connection'),
      critWindow: 9, cueFor: [s.slot === 0, s.slot === 1],
      inputs: () => [0, 0], stepper,
    });
    const el = this.screen();
    const won = res.winner === s.slot;
    const card = h('div', { class: 'card col pop', style: 'text-align:center;max-width:32em' },
      res.winner < 2 ? this.portrait(res.winner === 0 ? s.p1 : s.p2, true) : null,
      h('h2', {}, res.quit ? 'The fight ended early' : res.winner === 2 ? 'A draw!' : won ? 'You win!' : 'Your friend wins!'));
    const coins = h('p', { class: 'note', 'aria-live': 'polite' });
    card.append(coins, h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => { room.rematch(); this.lobby(room); } }, 'Rematch'),
      h('button', { class: 'btn ghost', onclick: () => { room.leave(); this.onlineRoom = null; history.replaceState(null, '', location.pathname); this.home(); } }, 'Leave')));
    el.append(card);
    if (res.winner < 2 && !res.quit) {
      if (!this.user || !room.peerUserId) coins.textContent = 'Coins are only awarded when both players are signed in.';
      else {
        coins.textContent = 'Checking the result with your friend…';
        try {
          const r = await api.reportOnline(room.matchId(), room.peerUserId, s.slot === 0 ? s.p1 : s.p2, won ? this.user.id : room.peerUserId);
          coins.textContent = r.status === 'settled' ? (won ? `+${COIN_REWARD.win} coins collected!` : `${COIN_REWARD.loss} coins. Better luck next time.`)
            : r.status === 'waiting' ? 'Result saved. Coins move once your friend\'s game reports too.' : 'The two games disagreed on the winner, so no coins moved.';
          this.refreshBalances();
        } catch (e) { coins.textContent = api.friendlyError(e); }
      }
    }
  }

  // ---------- modals ----------

  controls(onDone?: () => void, gate = false, lord: CoinId = this.menuArena) {
    const k = this.s.keys;
    const acts = Object.keys(ACTION_LABELS) as Action[];
    const dont = h('input', { type: 'checkbox' }) as HTMLInputElement;
    type Dev = 'keyboard' | 'gamepad' | 'touch';
    const hasPad = [...(navigator.getGamepads?.() ?? [])].some(Boolean);
    let dev: Dev = matchMedia('(pointer: coarse)').matches ? 'touch' : hasPad ? 'gamepad' : 'keyboard';
    const row = (label: string, ...v: string[]) => [h('span', {}, label), ...v.map((x) => h('kbd', {}, x))];
    const panels: Record<Dev, () => Node> = {
      keyboard: () => h('div', { class: 'keys', role: 'table', 'aria-label': 'Keyboard controls' },
        h('b', {}, 'Action'), h('b', {}, 'Player 1'), h('b', {}, 'Player 2'),
        ...acts.flatMap((a) => [h('span', {}, ACTION_LABELS[a]), h('kbd', {}, k[0][a].map(keyName).join(' / ')), h('kbd', {}, k[1][a].map(keyName).join(' / '))])),
      gamepad: () => h('div', { class: 'col' },
        h('div', { class: 'keys two', role: 'table', 'aria-label': 'Gamepad controls' },
          h('b', {}, 'Action'), h('b', {}, 'Button'),
          ...row('Move, jump, duck', 'Left stick / D-pad'), ...row('Strike 1', 'X / ▢'), ...row('Strike 2', 'Y / △'),
          ...row('Strike 3', 'A / ✕'), ...row('Strike 4', 'B / ◯'), ...row('Guard', 'Any shoulder'), ...row('Pause', 'Esc on keyboard')),
        h('p', { class: 'note' }, hasPad ? 'Gamepad found. The first pad is Player 1, the second is Player 2.' : 'Plug in a gamepad and press any button. The first pad is Player 1, the second is Player 2.')),
      touch: () => h('div', { class: 'col' },
        h('div', { class: 'keys two', role: 'table', 'aria-label': 'Touch controls' },
          h('b', {}, 'Action'), h('b', {}, 'On screen'),
          ...row('Move', 'Slide the stick left or right'), ...row('Jump / duck', 'Slide the stick up / down'), ...row('Strikes', '1  2  3  4'), ...row('Guard', 'G'), ...row('Pause', '❚❚ top of screen')),
        h('p', { class: 'note' }, 'Hold your phone sideways and use Full screen for the biggest arena. You can press two buttons at once, like ▶ and 2.')),
    };
    // Combo buttons are the same for every Lord; only the moves they trigger differ.
    const comboKeys = (d: Dev, n: 0 | 1): string => {
      const fwd = d === 'keyboard' ? keyName(k[0].R[0]) : d === 'gamepad' ? '→' : '▶';
      const lead = n === 0 ? (d === 'keyboard' ? keyName(k[0].D[0]) : d === 'gamepad' ? '↓' : '▼') : (d === 'keyboard' ? keyName(k[0].L[0]) : d === 'gamepad' ? '←' : '◀');
      const hit = d === 'keyboard' ? keyName(k[0][n === 0 ? 'S1' : 'S2'][0]) : d === 'gamepad' ? (n === 0 ? 'X' : 'Y') : String(n + 1);
      return `${lead}, ${fwd} + ${hit}`;
    };
    const lc = BY_ID[lord];
    const combos = () => h('div', { class: 'combos' },
      h('h3', {}, `${lc.name.split(' ')[0]}'s combos`),
      ...lc.combos.map((cb, n) => h('div', { class: 'combo' },
        h('kbd', {}, comboKeys(dev, n as 0 | 1)),
        h('b', {}, cb.name),
        h('span', { class: 'note' }, cb.parts.map((p) => p.kind).join(' · ')))),
      h('p', { class: 'note' }, `Three moves in a row. Same buttons for every Lord, different moves. If blocked, you are open. ${dev === 'keyboard' ? 'Player 2 uses their own keys the same way. ' : ''}Facing left? Forward and back swap.`));
    const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Controls for' });
    const panel = h('div', { role: 'tabpanel' });
    const comboBox = h('div', {});
    const render = () => {
      tabs.replaceChildren(...(['keyboard', 'gamepad', 'touch'] as Dev[]).map((d) =>
        h('button', { class: 'tab' + (d === dev ? ' on' : ''), role: 'tab', 'aria-selected': d === dev ? 'true' : 'false', onclick: () => { dev = d; render(); } },
          d === 'keyboard' ? '⌨ Keyboard' : d === 'gamepad' ? '🎮 Gamepad' : '👆 Touch')));
      panel.replaceChildren(panels[dev]());
      comboBox.replaceChildren(combos());
    };
    render();
    // Actions sit beside the tabs so they never scroll out of view on a phone.
    const body = h('div', { class: 'col' },
      h('div', { class: 'tabbar' }, tabs,
        h('div', { class: 'row' },
          fullscreenSupported() ? h('button', { class: 'btn ghost small', onclick: () => toggleFullscreen(document.documentElement) }, '⛶ Full screen') : null,
          h('button', { class: 'btn small', onclick: () => close() }, gate ? "Let's fight" : 'Got it'))),
      gate ? h('label', { class: 'check' }, dont, "Don't show this before every fight") : null,
      h('div', { class: 'split' },
        panel,
        h('div', {},
          comboBox,
          h('h3', { style: 'margin-top:.6em' }, 'How to fight'),
          h('ul', { class: 'tips' },
            h('li', {}, 'Every Lord deals the same total damage, with different speed, reach and style.'),
            h('li', {}, 'Chain: land a strike, then press a different one as it finishes. Chain up to four.'),
            h('li', {}, 'CRITICAL! Press your third chained strike when NOW! flashes for 50% more.'),
            h('li', {}, 'Guard blocks most damage. Duck high strikes, jump low ones.'),
            h('li', {}, 'In the air or while ducking: Strike 1 or 2 punches, Strike 3 or 4 kicks. A ducking kick sweeps the legs.'),
            h('li', {}, 'Avoid damage for 3 seconds and you slowly heal.')))));
    const close = modal(this.ui, 'Controls', body, () => {
      if (gate && dont.checked) { this.s.showControlsBeforeFight = false; saveSettings(this.s); }
      onDone?.();
    });
  }

  settings() {
    const s = this.s;
    const slider = (label: string, key: 'master' | 'music' | 'sfx') => h('div', { class: 'field' },
      h('label', { for: 'set-' + key }, label),
      h('input', { id: 'set-' + key, type: 'range', min: 0, max: 1, step: 0.05, value: s[key], oninput: (e: Event) => { s[key] = +(e.target as HTMLInputElement).value; this.applySettings(); saveSettings(s); } }));
    const check = (label: string, key: 'reducedMotion' | 'highContrast' | 'showControlsBeforeFight') => {
      const box = h('input', { type: 'checkbox', onchange: (e: Event) => { s[key] = (e.target as HTMLInputElement).checked; this.applySettings(); saveSettings(s); } }) as HTMLInputElement;
      box.checked = s[key];
      return h('label', { class: 'check' }, box, label);
    };
    const keys = h('div', { class: 'keys' });
    const renderKeys = () => {
      keys.replaceChildren(h('b', {}, 'Action'), h('b', {}, 'Player 1'), h('b', {}, 'Player 2'));
      for (const a of Object.keys(ACTION_LABELS) as Action[]) {
        keys.append(h('span', {}, ACTION_LABELS[a]));
        for (const p of [0, 1] as const) {
          const b = h('button', { class: 'k', 'aria-label': `${ACTION_LABELS[a]} for player ${p + 1}: ${s.keys[p][a].map(keyName).join(' or ')}. Press to change.` }, s.keys[p][a].map(keyName).join(' / '));
          b.onclick = () => {
            b.classList.add('listening'); b.textContent = 'Press a key…';
            const grab = (e: KeyboardEvent) => {
              e.preventDefault(); e.stopPropagation();
              removeEventListener('keydown', grab, true);
              if (e.key !== 'Escape') {
                // Free the key from any other action so two actions never share one key.
                for (const q of [0, 1] as const) for (const x of Object.keys(s.keys[q]) as Action[]) s.keys[q][x] = s.keys[q][x].filter((c) => c !== e.code);
                s.keys[p][a] = [e.code];
                saveSettings(s); this.applySettings();
              }
              renderKeys();
            };
            addEventListener('keydown', grab, true);
          };
          keys.append(b);
        }
      }
    };
    renderKeys();
    // Phones and tablets without a keyboard skip key remapping, so settings fit on one screen.
    const touchOnly = matchMedia('(hover: none) and (pointer: coarse)').matches;
    const sound = h('div', { class: 'col' }, slider('Master volume', 'master'), slider('Music and ambience', 'music'), slider('Sound effects and voices', 'sfx'),
      check('Reduce motion (no screen shake, fewer particles)', 'reducedMotion'),
      check('High-contrast health bars', 'highContrast'),
      check('Show controls before each fight', 'showControlsBeforeFight'));
    modal(this.ui, 'Settings', touchOnly ? sound : h('div', { class: 'split' }, sound,
      h('div', { class: 'col' },
        h('h3', { style: 'margin:0' }, 'Keys'), h('p', { class: 'note', style: 'margin:0' }, 'Select a key, then press the new one. Esc cancels.'), keys,
        h('div', { class: 'row' }, h('button', { class: 'btn ghost small', onclick: () => { s.keys = structuredClone(DEFAULT_KEYS); saveSettings(s); this.applySettings(); renderKeys(); } }, 'Reset keys')))));
  }

  account(onSignedIn?: () => void) {
    if (!api.backendConfigured) return void modal(this.ui, 'Accounts', h('p', {}, 'This copy of the game has no Supabase project configured, so coins cannot be saved. See the install guide.'));
    if (this.user) {
      const close = modal(this.ui, 'My coins', h('div', { class: 'col' },
        h('p', { class: 'note' }, `Signed in as ${this.user.email ?? 'player'}`),
        this.balanceStrip(),
        h('p', { class: 'note' }, 'Coins are fictional game points. They have no money value and cannot be transferred.'),
        h('button', { class: 'btn ghost', onclick: async () => { await api.recordSession('sign_out').catch(() => {}); await api.signOut(); await this.setUser(null); close(); announce('Signed out'); } }, 'Sign out')));
      this.refreshBalances();
      return;
    }
    let mode: 'up' | 'in' | 'reset' = 'up';
    const email = h('input', { type: 'email', id: 'acc-email', autocomplete: 'email', required: true }) as HTMLInputElement;
    const pass = h('input', { type: 'password', id: 'acc-pass', autocomplete: 'new-password', minlength: 8, required: true }) as HTMLInputElement;
    const err = h('p', { class: 'error', role: 'alert' });
    const submit = h('button', { class: 'btn', type: 'submit' });
    const passField = h('div', { class: 'field' }, h('label', { for: 'acc-pass' }, 'Password (8 or more characters)'), pass);
    const consent = this.consentCheck('acc-consent');
    consent.box.addEventListener('change', () => { if (consent.box.checked) err.textContent = ''; });
    const swap = h('div', { class: 'row', style: 'justify-content:flex-start' });
    const render = () => {
      submit.textContent = mode === 'up' ? 'Create account and collect' : mode === 'in' ? 'Sign in' : 'Send reset link';
      passField.classList.toggle('hidden', mode === 'reset');
      consent.row.classList.toggle('hidden', mode !== 'up');
      pass.autocomplete = mode === 'up' ? 'new-password' : 'current-password';
      swap.replaceChildren(
        mode !== 'up' ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => { mode = 'up'; render(); } }, 'New here? Create an account') : '',
        mode !== 'in' ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => { mode = 'in'; render(); } }, 'I have an account') : '',
        mode === 'in' ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => { mode = 'reset'; render(); } }, 'Forgot password') : '');
    };
    const form = h('form', { class: 'col', novalidate: true },
      h('p', { class: 'note' }, 'Your email is used only to verify your account and recover it. We never email passwords.'),
      h('div', { class: 'field' }, h('label', { for: 'acc-email' }, 'Email'), email), passField, consent.row, err, submit, swap);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      if (!email.value.includes('@')) { err.textContent = 'Please enter a valid email.'; return; }
      if (mode !== 'reset' && pass.value.length < 8) { err.textContent = 'Use a password with at least 8 characters.'; return; }
      if (mode === 'up' && !consent.box.checked) { err.textContent = 'Please read and agree to the Privacy Policy to create an account.'; consent.box.focus(); return; }
      submit.disabled = true;
      try {
        if (mode === 'reset') { await api.resetPassword(email.value); err.textContent = 'Check your email for a reset link.'; return; }
        if (mode === 'up') {
          const r = await api.signUp(email.value, pass.value, PRIVACY_VERSION);
          if (r.needsConfirm) {
            form.replaceChildren(h('p', {}, `We sent a confirmation link to ${email.value}. Open it, then sign in here to collect your coins. Keep this tab open so your coins wait for you.`),
              h('button', { class: 'btn', type: 'button', onclick: () => { close(); this.account(onSignedIn); } }, 'I have confirmed, sign in'));
            return;
          }
        } else await api.signIn(email.value, pass.value);
        const u = await api.currentUser();
        close();
        if (u) {
          // The verdict screen collects its own coins and shows what was won.
          await this.setUser(u, !onSignedIn, 'sign_in');
          announce(`Signed in as ${u.email ?? 'player'}`);
        }
        onSignedIn?.();
      } catch (ex) {
        err.textContent = api.friendlyError(ex);
      } finally { submit.disabled = false; }
    });
    render();
    const close = modal(this.ui, 'Collect and keep your coins', form);
  }

  // ---------- privacy and updates ----------

  /** The short privacy policy. With `onAgree`, it is the consent step and offers an "I agree" button. */
  privacy(onAgree?: () => void) {
    const scroll = h('div', { class: 'policy-scroll', tabindex: 0, role: 'region', 'aria-label': 'Privacy policy text' }, privacyContent());
    const actions = h('div', { class: 'row' },
      onAgree ? h('button', { class: 'btn', onclick: () => { rememberAgreement(); close(); onAgree(); } }, 'I agree') : null,
      h('a', { class: 'btn ghost small', href: './privacy.html', target: '_blank', rel: 'noopener' }, 'Open as a page'),
      h('button', { class: 'btn ghost small', onclick: () => close() }, onAgree ? 'Not now' : 'Close'));
    const close = modal(this.ui, 'Privacy Policy', h('div', { class: 'col' }, scroll, actions));
  }

  /**
   * A consent checkbox for sign-up and subscribing. Ticking it opens the policy; it only becomes
   * ticked once the player chooses "I agree" there. Players who agreed to this version already see it ticked.
   */
  private consentCheck(id: string): { row: HTMLElement; box: HTMLInputElement } {
    const box = h('input', { type: 'checkbox', id }) as HTMLInputElement;
    box.checked = hasAgreed();
    box.addEventListener('click', (e) => {
      if (box.checked && !hasAgreed()) {
        e.preventDefault();
        this.privacy(() => { box.checked = true; box.dispatchEvent(new Event('change')); box.focus(); announce('Privacy Policy agreed'); });
      }
    });
    const link = h('button', { class: 'linkish', type: 'button', onclick: () => this.privacy(() => { box.checked = true; box.dispatchEvent(new Event('change')); box.focus(); }) }, 'Privacy Policy');
    const row = h('div', { class: 'consent' }, box, h('label', { for: id }, 'I have read and agree to the '), link);
    return { row, box };
  }

  /** Collects an email for game news. Needs the backend, and consent to the privacy policy. */
  subscribe() {
    if (!api.backendConfigured) return void modal(this.ui, 'Get updates', h('p', {}, 'This copy of the game has no Supabase project configured, so it cannot collect emails. See the install guide.'));
    const email = h('input', { type: 'email', id: 'sub-email', autocomplete: 'email', required: true, value: this.user?.email ?? '' }) as HTMLInputElement;
    const err = h('p', { class: 'error', role: 'alert' });
    const submit = h('button', { class: 'btn', type: 'submit' }, 'Subscribe');
    const consent = this.consentCheck('sub-consent');
    consent.box.addEventListener('change', () => { if (consent.box.checked) err.textContent = ''; });
    const form = h('form', { class: 'col', novalidate: true },
      h('p', { class: 'note' }, 'New Lords, arenas and tournaments from the QDynamics game team. A few emails a year, and you can unsubscribe at any time.'),
      h('div', { class: 'field' }, h('label', { for: 'sub-email' }, 'Email'), email), consent.row, err, submit);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) { err.textContent = 'Please enter a valid email.'; email.focus(); return; }
      if (!consent.box.checked) { err.textContent = 'Please read and agree to the Privacy Policy to subscribe.'; consent.box.focus(); return; }
      submit.disabled = true;
      try {
        await api.subscribeUpdates(email.value.trim(), PRIVACY_VERSION, 'game');
        form.replaceChildren(
          h('p', {}, `You are on the list. We will email ${email.value.trim()} when there is news.`),
          h('p', { class: 'note' }, `To unsubscribe, email ${PRIVACY_CONTACT}.`),
          h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Back to the game'));
        form.querySelector<HTMLButtonElement>('button')?.focus();
        announce('Subscribed to game updates');
      } catch (ex) {
        err.textContent = api.friendlyError(ex);
      } finally { submit.disabled = false; }
    });
    const close = modal(this.ui, 'Get game updates', form);
  }

  // ---------- touch ----------

  private setupTouch() {
    const t = this.stage.querySelector('#touch')!;
    // A thumb stick on the left and a diamond of strikes on the right, sized by --b in CSS.
    const at = (side: 'left' | 'right', x: number, y: number) => `${side}:calc(2% + var(--b) * ${x});bottom:calc(3% + var(--b) * ${y})`;
    // Movement is a thumb stick: slide left or right to walk, up to jump, down to duck.
    const knob = h('span', { class: 'knob' });
    const stick = h('div', { class: 'stick', role: 'application', 'aria-label': 'Movement stick. Slide to walk, up to jump, down to duck.' }, knob);
    const dirs = [BTN.L, BTN.R, BTN.U, BTN.D];
    // The stick centres on where the thumb lands, so a short push up or down jumps or ducks
    // straight away, even while sliding sideways.
    let ox = 0, oy = 0;
    const offset = (e: PointerEvent): [number, number] => {
      const r = stick.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      // On an upright phone the stage is turned a quarter turn, so turn the thumb's movement back.
      return matchMedia('(orientation: portrait) and (pointer: coarse)').matches ? [dy, -dx] : [dx, dy];
    };
    const move = (e: PointerEvent) => {
      const [px, py] = offset(e), rad = stick.offsetWidth / 2;
      const dx = px - ox, dy = py - oy;
      const d = Math.hypot(px, py), k = d > rad ? rad / d : 1;
      knob.style.transform = `translate(${px * k}px, ${py * k}px)`;
      const on = [dx < -rad * 0.25, dx > rad * 0.25, dy < -rad * 0.28, dy > rad * 0.28];
      dirs.forEach((bit, n) => this.input.setTouch(bit, on[n]));
    };
    const end = () => { knob.style.transform = ''; dirs.forEach((bit) => this.input.setTouch(bit, false)); stick.classList.remove('held'); };
    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault(); try { stick.setPointerCapture(e.pointerId); } catch { /* synthetic pointers */ }
      // Start from where the thumb lands, but a tap near the edge still counts as that direction.
      const [px, py] = offset(e), rad = stick.offsetWidth / 2;
      ox = Math.abs(px) > rad * 0.6 ? 0 : px; oy = Math.abs(py) > rad * 0.6 ? 0 : py;
      stick.classList.add('held'); move(e);
    });
    stick.addEventListener('pointermove', (e) => { if (stick.classList.contains('held')) move(e); });
    stick.addEventListener('pointerup', end);
    stick.addEventListener('pointercancel', end);
    t.append(stick);
    const btns: [string, number, string][] = [
      ['1', BTN.S1, at('right', 2, 1)], ['2', BTN.S2, at('right', 1, 2)], ['3', BTN.S3, at('right', 1, 0)], ['4', BTN.S4, at('right', 0, 1)], ['G', BTN.G, at('right', 3.3, 0.1) + ';border-radius:16px'],
    ];
    for (const [label, bit, pos] of btns) {
      const b = h('button', { style: pos, 'aria-label': label === 'G' ? 'Guard' : label }, label);
      const on = (e: Event) => { e.preventDefault(); this.input.setTouch(bit, true); };
      const off = (e: Event) => { e.preventDefault(); this.input.setTouch(bit, false); };
      b.addEventListener('pointerdown', on);
      b.addEventListener('pointerup', off);
      b.addEventListener('pointercancel', off);
      b.addEventListener('pointerleave', off);
      t.append(b);
    }
  }
}
