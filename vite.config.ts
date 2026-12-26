import react from '@vitejs/plugin-react'
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin, ProxyOptions } from 'vite'
import { defineConfig } from 'vitest/config'

const COMFY = process.env.COMFY_URL ?? 'http://127.0.0.1:8188'

const comfy = (ws = false): ProxyOptions => ({
  target: COMFY,
  ws,
  configure: (proxy) => {
    proxy.on('proxyReq', (req) => req.removeHeader('origin'))
    // the dev proxy stalls large deflated frames (latent previews): ask ComfyUI for plain frames
    proxy.on('proxyReqWs', (req) => req.removeHeader('sec-websocket-extensions'))
  },
})

const globs = (): Plugin => ({
  name: 'comfyreel-glob-cache',
  configureVitest: ({ defineCacheKeyGenerator }) => {
    const tree = readdirSync(resolve(import.meta.dirname, 'src'), { recursive: true }).join()
    defineCacheKeyGenerator(({ sourceCode }) => sourceCode.includes('import.meta.glob') && tree)
  },
})

export default defineConfig({
  base: '/comfyreel/',
  plugins: [react(), globs()],
  server: {
    proxy: {
      '/api': comfy(true),
      '/ws': comfy(true),
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/__tests__/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.d.ts', 'src/__tests__/**', 'src/locales/**'],
      thresholds: { statements: 50, branches: 43, functions: 45, lines: 55 },
    },
  },
})
