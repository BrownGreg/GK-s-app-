import { defineConfig, devices } from '@playwright/test'

// E2E en mode LOCAL forcé : les variables Supabase sont vidées (elles priment
// sur .env), l'app ne parle donc jamais à la base de production.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  reporter: [['list']],
  // Préparation d'images et premier rendu Vite lents quand tous les workers tournent.
  expect: { timeout: 10_000 },
  use: {
    baseURL: 'http://localhost:5199',
    ...devices['iPhone 13'],
    browserName: 'chromium',
    locale: 'fr-FR',
    trace: 'retain-on-failure',
    // Caméra simulée par Chromium (ACCEPTANCE §2), sans invite de permission.
    permissions: ['camera'],
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }
  },
  webServer: {
    command: 'npx vite --port 5199 --strictPort',
    url: 'http://localhost:5199',
    reuseExistingServer: false,
    env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' }
  }
})
