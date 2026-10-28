# Kamalapuram Crypto Lords

A free 2D arcade fighting game for the browser, made by [Q Dynamics](https://qdynamics.in).
Six satirical Lords of Kamalapuram fight for control of the city's ledger, each with their own fictional coin.

- **Solo campaign** against five rivals, with Easy, Medium and Hard computer opponents. Three attempts per rival.
- **Two players on one computer**, sharing a keyboard or with two gamepads.
- **Online with a friend** through a private invite link, peer to peer with rollback netcode.
- **Phones and tablets** get on-screen touch controls and a full-screen button.
- Four signature strikes and two combos per Lord. Every Lord deals the same total damage; they differ in speed, reach and style.
- Weighty, readable fights: strikes wind up, snap and follow through, hits freeze the frame and knock fighters back, and long strings deal less damage. Easy and Medium also run the whole fight a little slower.
- Optional accounts (email and password) keep the coins you win. Coins are fictional game points with no money value.
- A short privacy policy (`privacy.html`, also shown in the game). New players agree to it before creating an account or subscribing to updates by email.

The whole game is a static site: about 35 KB of gzipped JavaScript to start playing (the account and online code, about 30 KB more, loads only when needed), no image or audio files (art is drawn in code and sound is synthesised with Web Audio).

## Quick start

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/prajim-dev/kamalapuram-crypto-lords.git
cd kamalapuram-crypto-lords
npm install
cp .env.example .env   # then add your Supabase URL and publishable key, or leave empty
npm run dev            # opens a local server with hot reload
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Local development server |
| `npm test` | Simulation, balance and combo tests (Vitest) |
| `npm run build` | Type-checks and builds the static site into `dist/` |
| `npm run preview` | Serves the built `dist/` folder locally |

## Supabase setup (accounts, coins and online play)

Solo and local play work without any backend. Accounts, saved coins and online rooms need a free [Supabase](https://supabase.com) project:

1. Create a project and open **SQL Editor**.
2. Run the files in `supabase/migrations/` in name order. They create the coin tables, the update-subscribers list, row-level security and the server functions that award coins and add subscribers. Or, with the Supabase CLI: `supabase link --project-ref <ref>` then `supabase db push`.
3. In **Authentication → URL Configuration**, set the Site URL to where you will host the game (for example `https://example.com/games/kamalapuram-crypto-lords/`) and add it to Redirect URLs.
4. Optional: in **Authentication → Emails → SMTP Settings**, add your own mail server so verification emails come from your domain.
5. Copy the project URL and the publishable key from **Project Settings → API** into `.env`, then rebuild.

Online fights use Supabase Realtime only to find each other and exchange connection details. The fight itself runs directly between the two browsers over WebRTC, falling back to relaying inputs through Realtime when a direct connection is blocked.

Free Supabase projects pause after a week without traffic. The included daily job (`.github/workflows/keep-supabase-awake.yml`, or `scripts/keep-awake.sh` from any cron) keeps it awake; add the `SUPABASE_URL` and `SUPABASE_KEY` repository secrets to switch it on. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#keep-supabase-awake).

## Deploy

`npm run build` produces a self-contained `dist/` folder with relative paths, so it works from any folder on any static host (Apache, Nginx, Hostinger, Netlify, GitHub Pages, S3). Upload the contents of `dist/` and open `index.html`.

Step-by-step instructions, including Hostinger and adding the game to an existing website, are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Project layout

```
src/
  data/characters.ts   the six Lords: strikes, combos, looks, arenas (all balance numbers live here)
  game/sim.ts          deterministic 60 Hz fight simulation (rollback-safe: no clocks or randomness)
  game/ai.ts           computer opponent with three difficulty profiles
  game/render.ts       canvas renderer: rigged vector fighters, arenas, effects, HUD
  game/audio.ts        synthesised music, ambience, voices and effects
  game/match.ts        runs one fight: timing, sound and effects
  game/input.ts        keyboard, gamepad and touch input
  net/backend.ts       Supabase accounts and coin claims (loaded only when needed)
  net/online.ts        online rooms, WebRTC and rollback netcode
  legal/privacy.ts     the game's privacy policy text and consent version
  app.ts               menus, story, campaign flow, settings, sign-up, privacy consent, updates sign-up
privacy.html           stand-alone privacy policy page
site/games/index.html  the games page used on qdynamics.in (links to the game, subscribe and privacy)
supabase/migrations/   database schema and server functions
tests/                 Vitest suite
```

## Contributing

Pull requests are welcome. Please run `npm test` and `npm run build` before opening one. Characters are satire of systems and stereotypes, not of real people; please keep it that way and avoid real political party or religious symbols.

## Licence

© Q Dynamics Pvt Ltd. All rights reserved unless a `LICENSE` file in this repository says otherwise.
