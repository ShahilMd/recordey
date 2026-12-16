import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/**
 * The latin Geist file is render-critical (it is the only font the app uses),
 * but its filename only gets its content hash once the bundle is built. Inject
 * the preload link into the built HTML so the browser starts fetching it as
 * soon as it parses the document instead of waiting for the CSS to load.
 */
function preloadGeistLatin(): Plugin {
  let base = '/'

  return {
    name: 'preload-geist-latin',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      base = config.base.endsWith('/') ? config.base : `${config.base}/`
    },
    generateBundle(_options, bundle) {
      const index = bundle['index.html']
      if (!index || index.type !== 'asset') return

      const font = Object.keys(bundle).find((fileName) =>
        /(?:^|\/)geist-latin-wght-normal-[^/]+\.woff2$/.test(fileName),
      )
      if (!font) return

      const html =
        typeof index.source === 'string'
          ? index.source
          : new TextDecoder().decode(index.source)
      const link = `<link rel="preload" as="font" type="font/woff2" crossorigin href="${base}${font}" />`
      const withPreload = html.includes('</title>')
        ? html.replace('</title>', `</title>\n    ${link}`)
        : html.replace('</head>', `    ${link}\n  </head>`)

      index.source = withPreload
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), preloadGeistLatin()],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, 'src'),
    },
  },
})
