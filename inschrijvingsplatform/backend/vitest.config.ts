import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 300_000, // migraties + seed in een lege lokale D1 duren op een trage schijf (OneDrive) ruim twee minuten
    // Eén databank voor alle scenario's: sequentieel uitvoeren
    sequence: { concurrent: false },
    fileParallelism: false,
  },
});
