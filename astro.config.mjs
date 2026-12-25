import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import react from '@astrojs/react';

// Canonical site origin: set SITE_URL explicitly, or let Vercel provide the
// production domain during builds. Local builds fall back to the project's
// default production alias.
const site =
  process.env.SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : 'https://devfreebooks.vercel.app');

/**
 * Injects the hashed /_astro build manifest into dist/sw.js so the service
 * worker can precache every island chunk and stylesheet, not just the HTML.
 */
function serviceWorkerPrecache() {
  return {
    name: 'fpb-sw-precache',
    hooks: {
      'astro:build:done': ({ dir }) => {
        const distDir = fileURLToPath(dir);
        const astroDir = path.join(distDir, '_astro');
        const swPath = path.join(distDir, 'sw.js');
        if (!fs.existsSync(astroDir) || !fs.existsSync(swPath)) return;
        const assets = fs
          .readdirSync(astroDir)
          .filter((file) => /\.(?:js|css)$/.test(file))
          .sort()
          .map((file) => `/_astro/${file}`);
        const version = crypto.createHash('sha256').update(assets.join('|')).digest('hex').slice(0, 8);
        let source = fs.readFileSync(swPath, 'utf-8');
        source = source.replace("const VERSION = '__BUILD_VERSION__';", `const VERSION = 'v1-${version}';`);
        source = source.replace('const BUILD_ASSETS = [];', `const BUILD_ASSETS = ${JSON.stringify(assets)};`);
        fs.writeFileSync(swPath, source);
        console.log(`[sw] precache manifest: ${assets.length} assets (v1-${version})`);
      },
    },
  };
}

// https://astro.build/config
export default defineConfig({
  site,
  integrations: [
    tailwind({
      applyBaseStyles: false,
    }),
    react(),
    serviceWorkerPrecache(),
  ],
});
