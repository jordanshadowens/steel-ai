import { fileURLToPath, URL } from 'node:url';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolveRuntimeTarget } from './runtime-target.mts';
import { localDesigner } from './local-designer.mts';
import { localAccountSession } from './local-session.mts';
import { workflowAssist } from './workflow-assist.mts';
import { localObsDemo } from './local-obs-demo.mts';

/** Publish the marketing pages and account entry points beside /app on the portal host. */
function publishHostingRedirects(): Plugin {
  const redirectsRoot = fileURLToPath(new URL('./hosting-redirects', import.meta.url));
  const landingRoot = fileURLToPath(new URL('./hosting-landing', import.meta.url));
  const publicRoot = fileURLToPath(new URL('./public', import.meta.url));
  const landingAssets = {
    'index.html': 'text/html; charset=utf-8',
    'landing.css': 'text/css; charset=utf-8',
    'landing.js': 'text/javascript; charset=utf-8',
    'support-chat-workflow.png': 'image/png',
    'blog/support-chat.html': 'text/html; charset=utf-8',
    'blog/lead-qualification.html': 'text/html; charset=utf-8',
    'blog/document-processing.html': 'text/html; charset=utf-8',
    'blog/support-chat.webp': 'image/webp',
    'blog/lead-qualification.webp': 'image/webp',
    'blog/document-processing.webp': 'image/webp',
    'blog/support-chat-canvas.png': 'image/png',
  } as const;
  const pages = ['signup', 'billing'] as const;
  function publish() {
    mkdirSync(publicRoot, { recursive: true });
    mkdirSync(join(publicRoot, 'blog'), { recursive: true });
    for (const asset of Object.keys(landingAssets)) {
      copyFileSync(join(landingRoot, asset), join(publicRoot, asset));
    }
    for (const page of pages) {
      const destDir = join(publicRoot, page);
      mkdirSync(destDir, { recursive: true });
      copyFileSync(join(redirectsRoot, page, 'index.html'), join(destDir, 'index.html'));
    }
  }
  return {
    name: 'steel-hosting-redirects',
    buildStart: publish,
    configureServer(server) {
      publish();
      server.middlewares.use((req, res, next) => {
        const path = new URL(req.url ?? '/', 'http://localhost').pathname;
        const asset = path === '/' ? 'index.html' : path.slice(1);
        if (Object.hasOwn(landingAssets, asset)) {
          res.statusCode = 200;
          res.setHeader('Content-Type', landingAssets[asset as keyof typeof landingAssets]);
          res.end(readFileSync(join(landingRoot, asset)));
          return;
        }
        for (const page of pages) {
          if (path === `/${page}` || path === `/${page}/`) {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.end(readFileSync(join(redirectsRoot, page, 'index.html')));
            return;
          }
        }
        next();
      });
    },
  };
}

function readFileSyncIfPresent(path: URL) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw error;
  }
}

export default defineConfig(() => {
  const envFile = new URL('../../.env', import.meta.url);
  const contents = readFileSyncIfPresent(envFile);
  const env = parseEnv(contents);
  const runtime = resolveRuntimeTarget(
    process.env.STEEL_RUNTIME_URL || process.env.STEEL_RUN_TIME_URL ||
    env.STEEL_RUNTIME_URL || env.STEEL_RUN_TIME_URL,
  );
  const databaseUrl = (process.env.DATABASE_URL ?? env.DATABASE_URL ?? '').trim();
  const obsDemo = process.env.VITE_OBS_DEMO === '1' || process.env.STEEL_OBS_DEMO === '1';
  // Local Observability middleware prefers SteelTrustedRuntime / overlay SQLite.
  // Demo fixtures apply only when that store is empty and VITE_OBS_DEMO is set.
  const obsLocal = process.env.STEEL_OBS_LOCAL !== '0';
  return {
    root: fileURLToPath(new URL('./client', import.meta.url)),
    envDir: false as const,
    define: {
      'import.meta.env.VITE_STEEL_CLOUD': JSON.stringify(process.env.VITE_STEEL_CLOUD === '1' ? '1' : ''),
      'import.meta.env.VITE_OBS_DEMO': JSON.stringify(obsDemo ? '1' : ''),
      'import.meta.env.VITE_STEEL_ENVIRONMENT': JSON.stringify(
        process.env.VITE_STEEL_ENVIRONMENT ?? env.VITE_STEEL_ENVIRONMENT ?? '',
      ),
      'import.meta.env.VITE_STEEL_TRACE_ENABLED': JSON.stringify(
        process.env.VITE_STEEL_TRACE_ENABLED ?? env.VITE_STEEL_TRACE_ENABLED ?? '',
      ),
    },
    base: '/app/',
    plugins: [
      react(),
      publishHostingRedirects(),
      ...(obsLocal ? [localObsDemo({ ...env, ...process.env })] : []),
      localAccountSession(runtime),
      workflowAssist(runtime, { ...env, ...process.env }),
      ...(databaseUrl ? [localDesigner(databaseUrl)] : []),
    ],
    server: {
      port: 5173,
      fs: {
        // Client library reuses the open-runtime single-source agent workflow module.
        allow: [
          fileURLToPath(new URL('./client', import.meta.url)),
          fileURLToPath(new URL('../staging-open-runtime', import.meta.url)),
        ],
      },
      proxy: {
        // Eval monitor calls /api/agent/v1/transactions (unprefixed). Proxy /api to the runtime.
        '/api': runtime,
      },
    },
    build: {
      outDir: '../public/app',
      emptyOutDir: true,
      sourcemap: false,
    },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.{test,spec}.{ts,tsx}'],
      server: {
        deps: {
          // Allow vitest to load the shared open-runtime workflow module.
          inline: [/staging-open-runtime/],
        },
      },
    },
  };
});
