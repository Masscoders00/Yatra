import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Same-origin in dev so the session cookie is first-party. In production use a Vercel rewrite for /api/*.
    proxy: { '/api': { target: 'http://localhost:4000', changeOrigin: false, ws: true } },
  },
});
