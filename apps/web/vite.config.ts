import { fileURLToPath, URL } from 'node:url';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolveRuntimeTarget } from './runtime-target.mts';
import { localDesigner } from './local-designer.mts';
import { localAccountSession } from './local-session.mts';
import { workflowAssist } from './workflow-assist.mts';
import { localObsDemo } from './local-obs-demo.mts';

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
      ...(obsLocal ? [localObsDemo({ ...env, ...process.env })] : []),
      localAccountSession(runtime),
      workflowAssist(runtime, { ...env, ...process.env }),
      ...(databaseUrl ? [localDesigner(databaseUrl)] : []),
    ],
    server: {
      port: 5173,
      proxy: {
        // Staging portal already serves JSON at /api/agent/v1/transactions.
        // Keep /eval/api/transactions as a local alias that rewrites to the same agent path
        // (or mushroom origin when STEEL_MUSHROOM_ORIGIN is set) so SPA HTML is never returned.
        '/api': runtime,
        '/eval/api/transactions': {
          target: process.env.STEEL_MUSHROOM_ORIGIN || runtime,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/eval\/api\/transactions/, '/api/agent/v1/transactions'),
        },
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
    },
  };
});
