import { createHash } from 'node:crypto'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** Дозволяє сторінці лише власні файли: навіть якби в дані потрапив чужий код, браузер його не виконає. */
const csp: Plugin = {
  name: 'csp',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
        (m) => `'sha256-${createHash('sha256').update(m[1].replaceAll('\r\n', '\n')).digest('base64')}'`,
      )
      const policy = [
        "default-src 'none'",
        `script-src 'self' ${inline.join(' ')}`,
        "style-src 'self'",
        "font-src 'self' data:",
        "img-src 'self'",
        "connect-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
      ].join('; ')
      return html.replace(
        '<meta charset="UTF-8" />',
        `$&\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />\n    <meta name="referrer" content="no-referrer" />`,
      )
    },
  },
}

// Публічний сайт: статична сторінка + data.json, який щодня формує `python -m tendoor.public build`.
// Відносні шляхи — щоб сайт працював і в підкаталозі GitHub Pages, і на власному домені.
export default defineConfig({
  root: path.resolve(import.meta.dirname, 'site'),
  base: './',
  publicDir: path.resolve(import.meta.dirname, 'public'),
  plugins: [react(), tailwindcss(), csp],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  build: { outDir: path.resolve(import.meta.dirname, 'dist-site'), emptyOutDir: true },
})
