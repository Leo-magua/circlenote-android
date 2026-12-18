import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { inspectAttr } from 'kimi-plugin-inspect-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  // The signed manifest already versions every Android asset. Stable module URLs
  // avoid invalidating all importers when just one stylesheet or module changes.
  build: mode === 'hermes' ? {
    rollupOptions: { output: {
      entryFileNames: 'assets/main.js',
      chunkFileNames: 'assets/[name].js',
      assetFileNames: 'assets/[name][extname]',
    } },
  } : undefined,
  base: process.env.CIRCLENOTE_BASE_PATH || '/',
  plugins: [inspectAttr(), react()],
  server: {
    port: 3000,
    proxy: {
      '/api': { target: process.env.CIRCLENOTE_CONNECTOR_GATEWAY || 'http://127.0.0.1:3100', changeOrigin: false },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
