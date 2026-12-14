import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    // 按书写顺序匹配：榜单（Pages Functions，wrangler pages dev 8788）必须排在编排服务（8000）的 /api 前面。
    proxy: {
      '/api/leaderboard': 'http://127.0.0.1:8788',
      '/api': 'http://127.0.0.1:8000',
    },
  },
});
