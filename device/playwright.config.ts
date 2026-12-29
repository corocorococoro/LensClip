import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
    testDir: './tests',
    testMatch: '*.spec.ts',
    workers: 1,
    timeout: 60_000,
    expect: { timeout: 12_000 },
    use: { baseURL: 'http://127.0.0.1:8795', viewport: { width: 390, height: 844 } },
    projects: [
        {
            name: 'chromium',
            use: {
                browserName: 'chromium',
                launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
            },
        },
        { name: 'webkit', use: { ...devices['iPhone 13'], browserName: 'webkit' } },
    ],
    webServer: {
        cwd: '..',
        command: 'npx wrangler dev --local --port 8795 --ip 127.0.0.1',
        url: 'http://127.0.0.1:8795/api/status',
        env: { WRANGLER_SEND_METRICS: 'false' },
    },
});
