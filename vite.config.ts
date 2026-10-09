import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { sqliteSaves } from './server/saves-plugin';

export default defineConfig({
  plugins: [react(), tailwindcss(), sqliteSaves()],
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts', 'test/**/*.test.tsx'],
    environment: 'node',
    setupFiles: ['test/setup.ts'],
    testTimeout: 300000, // the suite is CPU-bound on a shared machine; speed is tracked with bench/test timings, not timeouts
    hookTimeout: 60000, // a cold fixture cache generates leagues in beforeEach (~2.5 s each, far more under load)
  },
} as never);
