# Deploying Kamalapuram Crypto Lords

The game builds to plain static files. Any web server that can serve HTML, CSS and JavaScript can host it; no Node.js, PHP or database is needed on the server.

## 1. Build

```bash
npm install
cp .env.example .env    # add your Supabase URL and publishable key (see README)
npm test
npm run build           # output goes to dist/
```

`dist/` contains `index.html`, `favicon.svg` and an `assets/` folder. All paths are relative, so the folder can live at the site root or in any subfolder.

## 2. Upload

### Any static host or server

Copy the contents of `dist/` to a folder on your server, for example `public_html/games/kamalapuram-crypto-lords/`. Visit `https://your-site/games/kamalapuram-crypto-lords/`.

Recommended (Apache `.htaccess` in that folder) so returning players load instantly while updates still show up:

```apache
<IfModule mod_headers.c>
  <FilesMatch "\.(js|css|svg)$">
    Header set Cache-Control "public, max-age=31536000, immutable"
  </FilesMatch>
  <FilesMatch "index\.html$">
    Header set Cache-Control "no-cache"
  </FilesMatch>
</IfModule>
```

The files in `assets/` have content hashes in their names, so caching them for a year is safe.

### Hostinger (shared or business hosting)

1. Build locally as above.
2. In hPanel open **Files → File Manager**, go to `public_html`, create `games/kamalapuram-crypto-lords`, and upload the contents of `dist/` (you can upload a zip and extract it there).
3. Visit `https://your-domain/games/kamalapuram-crypto-lords/`.

Do not deploy this repository with a Git "deploy whole site" option on a domain that already has a website: that replaces the existing site. Upload only into the game's own folder.

### Netlify, Vercel, Cloudflare Pages, GitHub Pages

Build command `npm run build`, publish directory `dist`. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY` as build environment variables.

## 3. Link it from your website

Add a link or card anywhere on your site pointing to the game folder, for example:

```html
<a href="/games/kamalapuram-crypto-lords/">Play Kamalapuram Crypto Lords</a>
```

The game is designed to sit on its own page, so it can take the whole screen and offer full screen on phones.

`site/games/index.html` is the games page used on qdynamics.in (it uses that site's header, footer and stylesheet). It links to the game, to `?subscribe=1` (opens the "Get game updates" form inside the game) and to the game's `privacy.html`. Adapt it to your own site, or link straight to the game.

## Subscribers and privacy

- Emails from "Get updates" go to the `update_subscribers` table (created by the migrations). Nobody can read it through the public API; view or export it in the Supabase dashboard under **Table Editor**.
- To remove someone who asks to unsubscribe, delete their row there.
- The policy text lives in `src/legal/privacy.ts`. If you change it in a way that matters, raise `PRIVACY_VERSION` so players are asked to agree again. Update the contact email there for your own copy.

## 4. Supabase settings for your domain

In the Supabase dashboard, **Authentication → URL Configuration**:

- Site URL: the game's public address.
- Redirect URLs: the same address (verification and password-reset links return there).

## Keep Supabase awake

Free Supabase projects pause after seven days without activity. The repository already includes a daily keep-awake job, so this only needs switching on once. Each ping is a single tiny request (about 30 a month), far inside the free plan.

**Option A, GitHub Actions (built in).** `.github/workflows/keep-supabase-awake.yml` runs every day at 03:17 UTC. In the repository go to **Settings → Secrets and variables → Actions** and add two secrets:

- `SUPABASE_URL`: your project URL, for example `https://your-ref.supabase.co`
- `SUPABASE_KEY`: the publishable key

Then open **Actions → Keep Supabase awake → Run workflow** once to check it prints `Supabase replied: "ok"`. Without the secrets the job does nothing and still passes, so forks are not affected. GitHub pauses scheduled jobs in repositories with no commits for 60 days; if that happens, re-enable it on the Actions tab or use option B.

**Option B, a server cron job.** On Hostinger use **Advanced → Cron Jobs**; on Linux use `crontab -e`:

```bash
0 6 * * * SUPABASE_URL=https://YOUR-REF.supabase.co SUPABASE_KEY=YOUR_PUBLISHABLE_KEY sh /path/to/scripts/keep-awake.sh > /dev/null
```

or without the script:

```bash
0 6 * * * curl -s -X POST "https://YOUR-REF.supabase.co/rest/v1/rpc/ping" -H "apikey: YOUR_PUBLISHABLE_KEY" -H "Content-Type: application/json" -d '{}' > /dev/null
```

`ping()` only returns `ok`; it reads and writes nothing.

## Updating

Rebuild and upload the new `dist/` contents over the old ones. Delete old files in `assets/` afterwards if you want to tidy up; `index.html` only references the new ones.

## Troubleshooting

- **"Online play is off" / "Accounts" message:** the build had no Supabase values. Check `.env` (or your host's build variables) and rebuild.
- **Online fight says "relayed connection":** a firewall blocked the direct peer-to-peer link. The game still works through the relay, with a little more delay.
- **Verification email link opens the wrong page:** fix the Site URL and Redirect URLs in Supabase.

## Players in India: the Supabase relay

Several Indian internet providers (Jio, Airtel, ACT and others) block `*.supabase.co`. Players on those networks then see "No connection" when they sign in or sign up.

The game ships a small PHP relay at `api/index.php`. It forwards only `auth/v1` and `rest/v1` calls from your own domain to your Supabase project, and stores nothing. To use it:

1. Your host needs PHP with cURL and `.htaccess` rewrites. Shared hosts such as Hostinger have both.
2. Add `VITE_SUPABASE_PROXY=api` to `.env.local`, then run `npm run build`. The build writes `dist/api/config.php` with your project URL.
3. Upload `dist/api/` (including `.htaccess`) together with the rest of `dist/`.
4. In Supabase, go to **Authentication → Email Templates** and point the links at the relay. Supabase's default links go to `supabase.co`, which is blocked. Replace `{{ .ConfirmationURL }}` as follows, using your own game address:
   - **Confirm signup:** `https://YOUR-SITE/games/kamalapuram-crypto-lords/api/auth/v1/verify?token={{ .TokenHash }}&type=signup&redirect_to={{ .RedirectTo }}`
   - **Reset password:** the same link with `type=recovery`.

Online rooms use Supabase Realtime, a live socket that a PHP relay cannot carry. Players on blocked networks can therefore sign in and keep their coins, but online fights still need a network that reaches `supabase.co` (another network or a VPN), or a socket-capable proxy such as a Cloudflare Worker.
