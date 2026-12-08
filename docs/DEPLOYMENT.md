# Deploying Kamalapuram Crypto Lords

The game builds to plain static files. Any web server that can serve HTML, CSS and JavaScript can host it; no Node.js, PHP or database is needed on the server.

## 1. Build

```bash
npm install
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

Build command `npm run build`, publish directory `dist`.

## 3. Link it from your website

Add a link or card anywhere on your site pointing to the game folder, for example:

```html
<a href="/games/kamalapuram-crypto-lords/">Play Kamalapuram Crypto Lords</a>
```

The game is designed to sit on its own page, so it can take the whole screen and offer full screen on phones.

`site/games/index.html` is the games page used on qdynamics.in (it uses that site's header, footer and stylesheet). It links to the game, to its `privacy.html` and to this repository. Adapt it to your own site, or link straight to the game.

## Privacy

The game collects no personal data: there are no accounts, email lists or analytics, and coins and settings stay in the player's own browser. The policy text lives in `src/legal/privacy.ts`; update the contact email there for your own copy.

If you deployed an older version with accounts, the old `api/` folder on your server can be deleted. Old `?room=` and `?subscribe=1` links still open the game.

## Updating

Rebuild and upload the new `dist/` contents over the old ones. Delete old files in `assets/` afterwards if you want to tidy up; `index.html` only references the new ones.

## Troubleshooting

- **A blank page:** open the browser console (F12). If files under `assets/` return 404, upload the whole `dist/` folder, not just `index.html`.
- **An old version keeps showing:** make sure `index.html` is served with `Cache-Control: no-cache` (see the `.htaccess` above), then reload.
