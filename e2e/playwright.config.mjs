import { join } from 'node:path'

import { defineConfig } from '@playwright/test'

import { OUT } from './lib/env.mjs'

const SOLO = [/canvas-settings\.spec/, /agent-settings\.spec/, /errors\.spec/, /library\.spec/, /people\.spec/, /canvas-groups\.spec/]

export default defineConfig({
  testDir: './specs',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: Math.max(1, Math.min(4, Number(process.env.E2E_WORKERS ?? 2))),
  fullyParallel: true,
  retries: 1,
  reporter: [['list'], ['json', { outputFile: join(OUT, process.env.E2E_RESULTS ?? 'results.json') }]],
  globalSetup: './global-setup.mjs',
  outputDir: join(OUT, 'test-results'),
  use: { actionTimeout: 15_000, trace: process.env.E2E_TRACE ? 'retain-on-failure' : 'off', screenshot: 'only-on-failure' },
  projects: [
    { name: 'shared', testIgnore: SOLO },
    { name: 'solo', testMatch: SOLO, workers: 1, fullyParallel: false },
  ],
})
