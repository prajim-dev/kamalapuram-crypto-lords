# Contributing to Kamalapuram Crypto Lords

Thank you for wanting to make the ledger a little more chaotic. Players, coders, artists, writers and translators are all welcome, and your first contribution can be small.

## Ways to help

- **Play and report.** Found a bug, a move that feels unfair, or a screen that doesn't fit your phone? [Open an issue](https://github.com/prajim-dev/kamalapuram-crypto-lords/issues/new/choose).
- **Pitch ideas.** New Lords, arenas, combos and modes start in [Discussions → Ideas](https://github.com/prajim-dev/kamalapuram-crypto-lords/discussions/categories/ideas).
- **Write code.** Pick an issue labelled `good first issue` or `help wanted`, or propose your own.
- **Translate.** All text is in `src/app.ts`, `src/data/characters.ts` and `src/legal/privacy.ts`. Say in Discussions which language you'd like to take on.

## Set up

```bash
git clone https://github.com/prajim-dev/kamalapuram-crypto-lords.git
cd kamalapuram-crypto-lords
npm install
npm run dev
```

No accounts, keys or environment variables are needed.

## Before you open a pull request

1. Branch from `main`, and keep one change per pull request.
2. Run `npm test` and `npm run build`. Both must pass; CI runs the same.
3. Changing balance numbers in `src/data/characters.ts`? The balance test must still pass. Every Lord deals the same total damage.
4. Keep the simulation deterministic: no `Math.random`, `Date`, `performance.now` or DOM access inside `src/game/sim.ts`.
5. Keep the game small: no image or audio files without discussing it first. Art is drawn in code and sound is synthesised.
6. Keep it private: no analytics, trackers, sign-ins or calls to outside services.
7. Fill in the pull request template, with a screenshot or short clip for anything visual.

## Writing a new Lord

A Lord satirises a **system or a stereotype**, never a real, named person, a real political party, or a religious symbol. A good Lord has:

- a name that is a pun, a title, a fictional coin and a two-line bio;
- four strikes and two combos that fit the joke (Netaji's "Unsubscribe Spin" is the bar to beat);
- the same total damage as everyone else, with a different speed, reach and style;
- an arena that is part of Kamalapuram.

Open an idea in Discussions first, so we can talk about the joke before the code.

## Style

- TypeScript, two-space indent, small functions, and comments that say why.
- UI text in plain, friendly English with sentence case. Buttons say what they do.
- Accessible by default: every control reachable by keyboard, every important change announced to screen readers.

## Licence of contributions

By contributing you agree that your code is released under the [MIT licence](LICENSE), and that names, characters and story you add become part of the official game under [TRADEMARKS.md](TRADEMARKS.md).

Please follow our [Code of Conduct](CODE_OF_CONDUCT.md). Thank you!
