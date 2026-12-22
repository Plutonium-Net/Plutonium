import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'
import { collectFolders, collectImages, collectRootImages, singleFile } from './build/single-file.mjs'
import { commitSha, history } from './scripts/build-info.mjs'

const PUBLIC_DIR = fileURLToPath(new URL('./public', import.meta.url))
const images = {
  ...collectRootImages(PUBLIC_DIR),
  ...collectImages(PUBLIC_DIR),
  ...collectFolders(PUBLIC_DIR, ['fonts']),
}

/* Fonts are loaded from /fonts/*.woff2 in the shared styles. Swap those URLs
   for data URIs so the download page carries its own fonts. */
function inlineCssUrls() {
  return {
    name: 'plutonium-inline-css-urls',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('.css') && !id.includes('type=style')) return null
      let next = code
      for (const [url, uri] of Object.entries(images)) {
        const escaped = url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        next = next.replace(new RegExp(`(['"]?)${escaped}\\1`, 'g'), uri)
      }
      return next === code ? null : next
    },
  }
}

export default defineConfig({
  publicDir: false,
  base: './',
  define: {
    __PLU_COMMIT__: JSON.stringify(commitSha()),
    __PLU_HISTORY__: JSON.stringify(history()),
    __PLU_SIZE__: JSON.stringify(process.env.PLU_SIZE || ''),
    __PLU_SVG_SIZE__: JSON.stringify(process.env.PLU_SVG_SIZE || ''),
    __PLU_XHTML_SIZE__: JSON.stringify(process.env.PLU_XHTML_SIZE || ''),
  },
  plugins: [inlineCssUrls(), react(), tailwindcss(), singleFile({ images })],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist-download-page',
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: 32 * 1024 * 1024,
    modulePreload: false,
    chunkSizeWarningLimit: 2048,
    rollupOptions: {
      input: fileURLToPath(new URL('./download.html', import.meta.url)),
    },
  },
})
