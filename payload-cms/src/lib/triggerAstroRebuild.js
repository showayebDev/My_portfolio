import { exec } from 'child_process';
import path from 'path';
import fs from 'fs';

let isRebuilding = false;
let queuedRebuild = false;

/**
 * Triggers an Astro SSG rebuild either via remote webhook (Cloudflare Workers/Pages, Vercel, Netlify)
 * or by executing a local background build of the astro directory.
 * Remote webhooks are awaited directly so serverless platforms (like Vercel) do not freeze
 * the function before the POST request completes.
 */
export async function triggerAstroRebuild(reason = 'content updated') {
  const webhookUrl = (
    process.env.CLOUDFLARE_DEPLOY_HOOK_URL ||
    process.env.ASTRO_REBUILD_WEBHOOK_URL ||
    ''
  ).trim();

  // 1. If remote deploy hook URL is defined, send POST immediately and await completion
  if (webhookUrl) {
    try {
      console.log(`[Payload Webhook] 🚀 Triggering Cloudflare deploy hook (${reason})...`);
      const res = await fetch(webhookUrl, {
        method: 'POST',
        signal: AbortSignal.timeout(5000),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        console.log(`[Payload Webhook] ✅ Cloudflare rebuild triggered successfully! HTTP ${res.status}:`, data);
      } else {
        console.warn(`[Payload Webhook] ⚠️ Cloudflare deploy hook HTTP ${res.status}:`, data);
      }
    } catch (err) {
      console.warn('[Payload Webhook] ⚠️ Cloudflare deploy hook call failed:', err?.message || err);
    }
    return;
  }

  // 2. Otherwise execute local Astro build
  if (isRebuilding) {
    queuedRebuild = true;
    return;
  }

  isRebuilding = true;
  console.log(`[Payload Hook] 🏗️ Rebuilding Astro SSG (${reason})...`);

  const astroSibling = path.resolve(process.cwd(), '../astro');
  const astroDir = fs.existsSync(astroSibling) ? astroSibling : path.resolve(process.cwd(), 'astro');

  const runtime = process.argv[0].includes('bun') || process.versions.bun ? 'bun' : 'npm';
  const buildCmd = runtime === 'bun'
    ? `bun run --cwd "${astroDir}" build`
    : `npm run build --prefix "${astroDir}"`;
  exec(buildCmd, (error, _stdout, _stderr) => {
    isRebuilding = false;
    if (error) {
      console.error('[Payload Hook] ❌ Astro build error:', error.message);
    } else {
      console.log('[Payload Hook] ✨ Astro SSG static site rebuilt successfully!');
    }

    if (queuedRebuild) {
      queuedRebuild = false;
      setTimeout(() => triggerAstroRebuild('queued updates'), 500);
    }
  });
}

export default triggerAstroRebuild;
