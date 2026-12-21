import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config.js';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ command, isPreview, mode }) => {
  if (command !== 'serve' || isPreview) throw new Error('ESPStub is a development-only trial.');
  if (!existsSync(here('../ESPStub/client/src/assembly.ts'))) {
    throw new Error('The ESPStub trial requires a sibling ESPStub checkout. See CONTRIBUTING.md.');
  }
  return mergeConfig(base, {
    cacheDir: mode === 'espstub-test' ? 'node_modules/.vite-espstub-test' : 'node_modules/.vite-espstub',
    resolve: {
      alias: [
        { find: './services/deviceBackend', replacement: here('./tools/espstubTrial.ts') },
      ],
    },
    server: {
      host: '127.0.0.1',
      port: 5183,
      strictPort: true,
      // Allow only the client source and its MD5 dependency outside this checkout.
      fs: { allow: [here('.'), here('../ESPStub/client/src'), here('../ESPStub/node_modules/js-md5')] },
    },
  });
});
