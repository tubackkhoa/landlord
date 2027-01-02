import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// The API picks the agency from the host name, so it must reach it unchanged: open http://oliversuites.localhost:5173
export default defineConfig({
  plugins: [react()],
  server: {
    host: 'localhost',
    port: 5173,
    proxy: { '/api': { target: 'http://127.0.0.1:3001', changeOrigin: false } },
  },
});
