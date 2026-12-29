import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    crossOrigin: false,
    modulePreload: false,
    rollupOptions: {
      output: {
        // Not "index-": index-mhM9b8v7.js is cached as HTML at Cloudflare since 2026-12-29.
        entryFileNames: 'assets/app-[hash].js',
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/socket.io': {
        target: 'http://localhost:3001',
        ws: true,
      },
      '/api': 'http://localhost:3001',
    },
  },
})
