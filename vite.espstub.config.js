import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config.js';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ command, isPreview, mode }) => {
  if (command !== 'serve' || isPreview) throw new Error('ESPStub is a development-only trial.');
  const modules = ['esp8266', 'firmware-esp8266-uart', 'esp32', 'esp32-diagnostics', 'esp32-programmer', 'firmware-esp32-uart',
    'firmware-esp32-writer-uart', 'auto', 'assembly', 'diagnostics', 'programmer', 'h2', 'h2-diagnostics', 'h2-programmer',
    'firmware-h2-uart', 'firmware-h2-writer-uart',
    'c3', 'c3-diagnostics', 'c3-programmer', 'firmware-c3', 'firmware-c3-uart', 'firmware-c3-writer', 'firmware-c3-writer-uart',
    'c6', 'c6-diagnostics', 'c6-programmer',
    'firmware-c6', 'firmware-c6-uart', 'firmware-c6-writer', 'firmware-c6-writer-uart'];
  if (modules.some(name => !existsSync(here(`../ESPStub/client/src/${name}.ts`)))) {
    throw new Error('The trial requires a sibling ESPStub checkout with ESP8266 and classic ESP32 UART and S3, C3, C6 and H2 USB and UART support. See CONTRIBUTING.md.');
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
