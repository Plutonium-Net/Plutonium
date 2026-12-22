import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { inlineImageRefs } from './single-file.mjs'

// Rewrite CSS `url(...)` references (quoted or bare) to data URIs when the
// target is in the images map. Fonts must be inlined because app.css is loaded
// from jsDelivr, so a bare `/fonts/x.woff2` would resolve against
// cdn.jsdelivr.net instead of the lite page.
function inlineCssUrls(css, images) {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (match, _quote, url) => {
    const uri = images[url]
    return uri ? `url("${uri}")` : match
  })
}

// Turns a normal Vite build into the three files the stable client loads from
// jsDelivr: app.js (entry chunk), app.css and payload.json. Images referenced by
// absolute /img/... paths are inlined exactly like the self-contained build does,
// because those paths would otherwise resolve against the CDN root.
export function cdnBundle({ images = {}, payload = null, payloadName = 'payload.json' } = {}) {
  return {
    name: 'plutonium-cdn-bundle',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const name of Object.keys(bundle)) {
        if (name.toLowerCase().endsWith('.html')) delete bundle[name]
      }

      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk') {
          file.code = inlineImageRefs(file.code, images)
        } else if (String(file.fileName).toLowerCase().endsWith('.css')) {
          file.source = inlineImageRefs(inlineCssUrls(String(file.source), images), images)
        }
      }
    },
    writeBundle(options) {
      if (!payload) return
      if (!options.dir) throw new Error('cdn-bundle: the build needs an output directory to write payload.json')
      writeFileSync(join(options.dir, payloadName), JSON.stringify(payload))
    },
  }
}
