/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type ProxyOptions } from 'vite';

export default defineConfig(({ mode }) => {
  // Dev-server-only settings (no VITE_ prefix: they are never shipped to the browser).
  const env = loadEnv(mode, process.cwd(), '');
  // The backend listens on PORT ?? 4000 (backend/src/config/env.ts) and allows CORS from :5173 by default.
  const apiProxy: Record<string, ProxyOptions> = {
    '/api': { target: env.API_PROXY_TARGET || 'http://localhost:4000' },
  };
  // e.g. DEV_ALLOWED_HOSTS=.example.dev when the dev server is opened through a tunnel/preview host.
  const allowedHosts = env.DEV_ALLOWED_HOSTS?.split(',')
    .map((host) => host.trim())
    .filter(Boolean);

  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: apiProxy,
      ...(allowedHosts?.length ? { allowedHosts } : {}),
    },
    preview: { proxy: apiProxy },
    test: {
      environment: 'jsdom',
      environmentOptions: { jsdom: { url: 'http://localhost:5173/' } },
      setupFiles: ['./src/test/setup.ts'],
      restoreMocks: true,
      coverage: {
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['src/test/**', 'src/main.tsx', '**/*.test.{ts,tsx}'],
      },
    },
  };
});
