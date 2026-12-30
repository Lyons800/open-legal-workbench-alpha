import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'isolated-document-preview',
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (request.url?.split('?')[0] !== '/document-preview.html') return next();
          response.setHeader('Cache-Control', 'no-store');
          response.setHeader('Content-Type', 'text/html; charset=utf-8');
          response.setHeader('X-Content-Type-Options', 'nosniff');
          response.setHeader('Referrer-Policy', 'no-referrer');
          response.setHeader(
            'Content-Security-Policy',
            "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; font-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
          );
          response.end(
            '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>',
          );
        });
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 5178,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:4310' },
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key,p12,pfx,cer,der}',
        '.npmrc',
        '.yarnrc.yml',
        '**/.git/**',
        '**/.local/**',
        '**/.data/**',
        '**/.artifacts/**',
        '**/.impeccable/**',
        '**/.taste-skill/**',
      ],
    },
  },
  build: { sourcemap: true },
});
