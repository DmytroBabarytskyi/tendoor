import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Публічний сайт: статична сторінка + data.json, який щодня формує `python -m tendoor.public build`.
// Відносні шляхи — щоб сайт працював і в підкаталозі GitHub Pages, і на власному домені.
export default defineConfig({
  root: path.resolve(import.meta.dirname, 'site'),
  base: './',
  publicDir: path.resolve(import.meta.dirname, 'public'),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  build: { outDir: path.resolve(import.meta.dirname, 'dist-site'), emptyOutDir: true },
})
