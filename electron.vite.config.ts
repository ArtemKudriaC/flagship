import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import { resolve } from 'node:path'

const cjs = { output: { format: 'cjs' as const, entryFileNames: '[name].cjs' } }

export default defineConfig({
  main: {
    build: {
      externalizeDeps: true,
      rollupOptions: {
        input: { index: resolve('src/main/index.ts'), data: resolve('src/data/index.ts') },
        ...cjs,
      },
    },
  },
  preload: {
    build: { externalizeDeps: true, rollupOptions: { input: { index: resolve('src/preload/index.ts') }, ...cjs } },
  },
  renderer: {
    root: 'src/renderer',
    plugins: [react()],
    build: { rollupOptions: { input: resolve('src/renderer/index.html') }, target: 'chrome140' },
  },
})
