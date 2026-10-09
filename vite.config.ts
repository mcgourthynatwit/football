import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { sqliteSaves } from './server/saves-plugin';

export default defineConfig({
  plugins: [react(), tailwindcss(), sqliteSaves()],
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    environment: 'node',
    testTimeout: 120000,
  },
} as never);
