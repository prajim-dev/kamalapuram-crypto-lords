// The game's privacy policy. It follows the QDynamics site policy but only covers what this game collects.
// Shown in the consent step before sign-up or subscribing, and as the stand-alone privacy.html page.
// Bump PRIVACY_VERSION whenever the text changes in substance, so players are asked to agree again.

import { h } from '../ui/dom';

export const PRIVACY_VERSION = '2026-10-28.2';
export const PRIVACY_CONTACT = 'josephacemann@gmail.com';
const STORE = 'kcl.privacy';

interface Section { title: string; items: string[] }

export const PRIVACY_INTRO =
  'Kamalapuram Crypto Lords is a free browser game made by QDynamics (Q Dynamics Pvt Ltd), who control the personal data described here. ' +
  'This short policy covers the game only. It follows the main QDynamics privacy policy at qdynamics.in/privacy-policy.';

export const PRIVACY_SECTIONS: Section[] = [
  {
    title: 'What we collect',
    items: [
      'Playing as a guest: nothing is sent to us. Your settings, controls and unfinished campaign are saved in your own browser.',
      'If you create an account: your email address, your password (stored only in scrambled, hashed form by our database provider), and when you signed up and last signed in.',
      'While signed in: your game coin balances, the history of coins you won or lost, campaign results, online match results, and the date and time of each visit with your device type (touch or desktop).',
      'If you subscribe to updates: your email address, the date and the version of this policy you agreed to.',
      'Like any website, the servers that deliver the game and run accounts record technical details such as your IP address, browser type and time of each request, to keep the service secure and working.',
    ],
  },
  {
    title: 'Online fights',
    items: [
      'Online fights connect your browser directly to your friend’s browser. To do that, each player’s IP address is shared with the other player’s browser and with a public connection helper (STUN server run by Google).',
      'Only the invite code, your chosen Lord and your button presses are sent during a fight. There is no voice or video.',
    ],
  },
  {
    title: 'Why we use it',
    items: [
      'To run your account, keep your coins and let you recover your password.',
      'To send the game updates you asked for, if you subscribed. You can unsubscribe at any time.',
      'To stop cheating and abuse.',
      'We do not sell your data, show ads, or use advertising or tracking cookies. Coins are fictional game points with no money value.',
    ],
  },
  {
    title: 'Who handles it for us',
    items: [
      'Supabase runs the accounts and the game database, in its Mumbai (India) region.',
      'Hostinger hosts qdynamics.in, which serves the game files.',
      'They process the data only to provide these services to us.',
    ],
  },
  {
    title: 'How long we keep it',
    items: [
      'Account, coin and visit data: until you ask us to delete your account.',
      'Update subscriptions: until you unsubscribe.',
      'Server logs: for a short period set by our providers.',
    ],
  },
  {
    title: 'Your rights',
    items: [
      'You can ask to see, correct or delete your data, withdraw your consent, or unsubscribe, by emailing ' + PRIVACY_CONTACT + '. We reply within 30 days.',
      'These rights apply under India’s Digital Personal Data Protection Act, 2023, and, if you live in Europe, the GDPR.',
      'Accounts and updates are for people aged 18 or over, or younger players with a parent’s or guardian’s permission.',
    ],
  },
  {
    title: 'Security and changes',
    items: [
      'Data travels over encrypted connections and is stored with access controls. No system on the internet can be guaranteed fully secure.',
      'If this policy changes in a way that matters, the game will ask you to agree again. Questions: ' + PRIVACY_CONTACT + '.',
    ],
  },
];

/** Renders the policy as DOM: an intro, then each section as a heading and a list. */
export function privacyContent(headingLevel: 'h2' | 'h3' = 'h3'): HTMLElement {
  return h('div', { class: 'policy' },
    h('p', {}, PRIVACY_INTRO),
    ...PRIVACY_SECTIONS.flatMap((s) => [h(headingLevel, {}, s.title), h('ul', {}, ...s.items.map((t) => h('li', {}, t)))]),
    h('p', { class: 'note' }, `Version ${PRIVACY_VERSION}.`));
}

export function hasAgreed(): boolean {
  try { return localStorage.getItem(STORE) === PRIVACY_VERSION; } catch { return false; }
}

export function rememberAgreement() {
  try { localStorage.setItem(STORE, PRIVACY_VERSION); } catch { /* storage blocked: we ask again next time */ }
}
