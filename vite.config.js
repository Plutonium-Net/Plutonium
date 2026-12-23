import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'
import { commitSha } from './scripts/build-info.mjs'
import { wallpaperApi } from './scripts/wallpaper-api.mjs'

const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'unsafe-none',
  'Cross-Origin-Embedder-Policy': 'unsafe-none',
}

// Standalone v4 build. Runs from inside v4/ and uses v4/public for engines,
// brand art, data and fonts.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: fileURLToPath(new URL('./public', import.meta.url)),
  plugins: [react(), tailwindcss(), wallpaperApi()],
  define: { __PLU_COMMIT__: JSON.stringify(commitSha()) },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    headers: isolationHeaders,
    allowedHosts: ['.trycloudflare.com'],
  },
  preview: { headers: isolationHeaders },
  build: {
    outDir: fileURLToPath(new URL('./dist', import.meta.url)),
    emptyOutDir: true,
  },
})
