// The game's privacy policy. It follows the QDynamics site policy but only covers what this game collects.
// Shown from the home screen and as the stand-alone privacy.html page.
// Bump PRIVACY_VERSION whenever the text changes in substance.

import { h } from '../ui/dom';

export const PRIVACY_VERSION = '2026-12-08.1';
export const PRIVACY_CONTACT = 'josephacemann@gmail.com';

interface Section { title: string; items: string[] }

export const PRIVACY_INTRO =
  'Kamalapuram Crypto Lords is a free, open-source browser game made by QDynamics (Q Dynamics Pvt Ltd). ' +
  'This short policy covers the game only. It follows the main QDynamics privacy policy at qdynamics.in/privacy-policy.';

export const PRIVACY_SECTIONS: Section[] = [
  {
    title: 'What we collect',
    items: [
      'Nothing about you. There are no accounts, no sign-in, no email list and no analytics in the game.',
      'Your coins, settings, controls and whether you have seen the intro are saved in your own browser (local storage). They never leave your device, and clearing your browser data removes them.',
      'Like any website, the server that delivers the game files records technical details such as your IP address, browser type and time of each request, to keep the service secure and working.',
    ],
  },
  {
    title: 'Why and who',
    items: [
      'We do not sell data, show ads, or use advertising or tracking cookies. Coins are fictional game points with no money value.',
      'Hostinger hosts qdynamics.in, which serves the game files and keeps those server logs for a short period.',
      'Links to GitHub (Discussions, issues, sponsoring) take you to GitHub, which has its own privacy policy.',
    ],
  },
  {
    title: 'Your rights and questions',
    items: [
      'Under India’s Digital Personal Data Protection Act, 2023, and, if you live in Europe, the GDPR, you can ask what we hold about you. For this game the answer is only the short-lived server logs above. Email ' + PRIVACY_CONTACT + '; we reply within 30 days.',
      'If this policy changes in a way that matters, we will update this page and its version.',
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
