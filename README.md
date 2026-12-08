<p align="center">
  <img src="public/og-image.jpg" alt="Kamalapuram Crypto Lords: two Lords trade blows in a neon city street" width="720">
</p>

<h1 align="center">Kamalapuram Crypto Lords</h1>

<p align="center">
  <b>Six coins. Six claimants. One ledger.</b><br>
  A free, open-source 2D fighting game that runs in any browser. No download, no sign-in, no tracking.
</p>

<p align="center">
  <a href="https://www.qdynamics.in/games/kamalapuram-crypto-lords/"><b>▶ Play now</b></a> ·
  <a href="https://github.com/prajim-dev/kamalapuram-crypto-lords/discussions">Discussions</a> ·
  <a href="CONTRIBUTING.md">Contribute</a> ·
  <a href="https://github.com/prajim-dev/kamalapuram-crypto-lords/issues/new/choose">Report a bug</a> ·
  <a href="https://www.qdynamics.in/contact-our-expert-software-developers">♥ Support or sponsor</a>
</p>

<p align="center">
  <a href="https://github.com/prajim-dev/kamalapuram-crypto-lords/actions/workflows/ci.yml"><img src="https://github.com/prajim-dev/kamalapuram-crypto-lords/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/licence-MIT-2ed3c6" alt="MIT licence">
  <img src="https://img.shields.io/badge/sign--in-none-e8b730" alt="No sign-in">
  <img src="https://img.shields.io/badge/PRs-welcome-5de033" alt="PRs welcome">
</p>

---

## Why this game exists

Everyone has met a Lord of Kamalapuram. The dealmaker who fixes every public problem with a premium subscription. The guru with a seven-step package for enlightenment. The strongman who cuts a ribbon on every promise. Each one is selling you a coin, and each one swears theirs is the one that will run the whole town.

**Kamalapuram Crypto Lords** turns that into a fighting game. Six satirical Lords, each with their own fictional coin, battle for control of the city's Central Ledger. Win and their coin becomes the currency of every trade. Lose and the ledger takes its cut.

It is a joke with a point: hype is loud, promises are cheap, and the ledger always remembers. The satire is aimed at systems and stereotypes, never at real people, parties or faiths.

It is also an experiment by [QDynamics](https://www.qdynamics.in) in how much game you can fit into a single web page, and an open invitation for players, artists and developers, especially from India, to build the next chapter with us.

## What makes it different

| | |
|---|---|
| **Tiny and instant** | About 35 KB of gzipped JavaScript. There are **no image or audio files** in the game: every fighter, arena and effect is drawn in code, and all music, voices and hits are synthesised live with the Web Audio API. It loads on a slow phone connection in a second or two. |
| **No sign-in, no tracking** | No accounts, no email list, no analytics, no ads. Your coins and settings live in your own browser's local storage and never leave your device. |
| **A real fighting engine** | A deterministic 60 Hz simulation with no clocks or randomness inside, so every fight can be replayed frame for frame. That makes it testable, fair, and ready for rollback netcode. |
| **Fair by design** | Every Lord deals the same total damage. They differ in speed, reach and style, and an automated balance test keeps it that way. |
| **Plays everywhere** | Keyboard, two gamepads, or on-screen touch controls with a thumb stick. Phones, tablets, laptops. |
| **Accessible** | Remappable keys, reduced motion, high-contrast health bars, screen-reader announcements and an adjustable pace on Easy and Medium. |

## Meet the Lords

| Lord | Coin | Fighting style |
|---|---|---|
| **Babu Bullion**, the Corporate Kingpin | Bullion Coin | Thinks every problem can be fixed with an acquisition or a very expensive slide deck. |
| **Swami Screenshotananda**, the Guru of Infinite Wisdom | Om-Net Coin | Calm pauses, then cosmic theatrics. |
| **Annachi Allowance**, the Master of Local Promises | Allowance Coin | Treats announcements as special attacks. |
| **Netaji Notification**, the Campaign Perpetual | Notification Coin | Turns any situation into a rally. Has a slogan ready for every defeat. |
| **Gully Gajju**, the King of Shortcut Economics | Gully Coin | Fights dirty, in a cartoon way, with whatever is lying around. |
| **Don Dhandha**, the Shadow Ledger | Dhandha Coin | Unnervingly polite until the fight begins. |

Each has four signature strikes and two three-hit combos. Chain strikes, time the third for a **CRITICAL** hit, duck the high ones and jump the low ones.

## Ways to play

- **Solo campaign:** pick a Lord and fight the other five, with three attempts each, on Easy, Medium or Hard. Beat all five to become the **Cryptolord**; beat three to become an **Advocate of Digitalization**.
- **Two players, one device:** share a keyboard or plug in two gamepads.
- **Your wallet:** coins you win are kept in this browser. Coins are fictional game points with no money value.

## Join the community

This is a community game now. Here is how to be part of it:

- 💬 **[Discussions](https://github.com/prajim-dev/kamalapuram-crypto-lords/discussions):** pitch a new Lord or arena, share fight tips and fan art, show off a Cryptolord run.
- 🐞 **[Issues](https://github.com/prajim-dev/kamalapuram-crypto-lords/issues/new/choose):** report a bug or a balance problem, or propose a feature.
- 🛠️ **[Contribute](CONTRIBUTING.md):** code, art direction, sound, writing and translations are all welcome. Look for [`good first issue`](https://github.com/prajim-dev/kamalapuram-crypto-lords/labels/good%20first%20issue) and [`help wanted`](https://github.com/prajim-dev/kamalapuram-crypto-lords/labels/help%20wanted).
- ⭐ **Star and watch** the repository (Releases only) to hear about new versions.
- ♥ **[Support or sponsor](https://www.qdynamics.in/contact-our-expert-software-developers)** to keep the game free and ad-free.

### Where we would love help

- **Online play without servers:** a serverless WebRTC mode where friends swap a short code. The simulation is already rollback-ready.
- **New Lords and arenas** that satirise a system, not a person.
- **Translations:** Telugu, Hindi, Tamil, Kannada, Malayalam and beyond.
- **Tournament and training modes**, combo trials and replays.
- **Sound and music** made with the built-in synthesiser.

## Quick start

You need [Node.js](https://nodejs.org) 18 or newer. There are no keys, accounts or environment variables to set up.

```bash
git clone https://github.com/prajim-dev/kamalapuram-crypto-lords.git
cd kamalapuram-crypto-lords
npm install
npm run dev            # local server with hot reload
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Local development server |
| `npm test` | Simulation, balance, combo and wallet tests (Vitest) |
| `npm run build` | Type-checks and builds the static site into `dist/` |
| `npm run preview` | Serves the built `dist/` folder locally |

## Deploy your own copy

`npm run build` produces a self-contained `dist/` folder with relative paths. Upload its contents to any static host (Apache, Nginx, Hostinger, Netlify, Vercel, Cloudflare Pages, GitHub Pages, S3) and open `index.html`. No server code or database is needed. Details are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## How it is built

```
src/
  data/characters.ts   the six Lords: strikes, combos, looks, arenas (all balance numbers live here)
  game/sim.ts          deterministic 60 Hz fight simulation (no clocks or randomness inside)
  game/ai.ts           computer opponent with three difficulty profiles
  game/render.ts       canvas renderer: rigged vector fighters, arenas, effects, HUD
  game/audio.ts        synthesised music, ambience, voices and effects
  game/match.ts        runs one fight: timing, sound and effects
  game/input.ts        keyboard, gamepad and touch input
  campaign.ts          campaign rules and rewards
  wallet.ts            the player's coins, kept in local storage
  community.ts         links to this repository
  legal/privacy.ts     the game's privacy policy text
  app.ts               menus, story, campaign flow, settings and community screens
privacy.html           stand-alone privacy policy page
site/games/index.html  the games page used on qdynamics.in
tests/                 Vitest suite
```

## Licence

The code is [MIT licensed](LICENSE). The QDynamics name and logo, the game's name and the six Lords as characters are reserved: see [TRADEMARKS.md](TRADEMARKS.md). Fork freely, and give your own version its own name.

Made in India by [QDynamics](https://www.qdynamics.in) and the people in the [contributors list](https://github.com/prajim-dev/kamalapuram-crypto-lords/graphs/contributors).
