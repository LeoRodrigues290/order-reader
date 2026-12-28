import { defineConfig, devices } from '@playwright/test';

const url = process.env.DEMO_URL ?? 'http://localhost:4175/order-reader/';

export default defineConfig({
    testDir: '../tests/demo',
    forbidOnly: !!process.env.CI,
    fullyParallel: true,
    use: { baseURL: url },
    projects: [
        { name: 'computer', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
        { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 375, height: 812 } }, grep: /@phone/ },
    ],
    webServer: process.env.DEMO_URL ? undefined : { command: 'npm run demo:preview', cwd: '..', url, reuseExistingServer: false },
});
