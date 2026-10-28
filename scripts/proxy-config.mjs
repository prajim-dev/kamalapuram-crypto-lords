// Writes dist/api/config.php so the Supabase relay knows which project to forward to.
// Reads VITE_SUPABASE_URL from the environment or .env.local / .env, like Vite does.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

let url = process.env.VITE_SUPABASE_URL;
for (const f of ['.env.local', '.env']) {
  if (url || !existsSync(f)) continue;
  url = readFileSync(f, 'utf8').match(/^VITE_SUPABASE_URL=(.*)$/m)?.[1]?.trim();
}
if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) {
  console.log('proxy-config: no Supabase URL, relay left unconfigured');
} else if (existsSync('dist/api')) {
  writeFileSync('dist/api/config.php', `<?php\ndefine('SUPABASE_UPSTREAM', '${url}');\n`);
  console.log('proxy-config: relay forwards to', url);
}
