import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['tools/espstub*.test.ts'] },
});
