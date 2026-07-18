import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './', // GitHub Pagesなどのサブパスに対応するための相対パスビルド設定
  plugins: [react()],
  server: {
    port: 5173
  }
});
