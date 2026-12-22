import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url))
/** `vite build` writes one self-contained index.html: the web prototype and the UI inside the Android app are the same file. */
export default defineConfig(({ mode }) => ({
  root: at('.'),
  resolve: { alias: { '@core': at('../core/index.ts') } },
  plugins: [react(), viteSingleFile()],
  build: { outDir: at('../dist'), emptyOutDir: true, assetsInlineLimit: 1e8, minify: mode === 'readable' ? false : undefined, target: 'es2022' },
}))
