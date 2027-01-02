import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import vuetify from 'vite-plugin-vuetify';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const esptoolMock = path.resolve(rootDir, 'src/services/deviceBackend.mock.ts');

export default defineConfig({
  base: './',
  plugins: [
    vue(),
    vuetify({
      // The plugin in src/plugins/vuetify.ts already registers the components.
      // Avoid a second optimization pass as SFCs load in parallel.
      autoImport: false,
    }),
  ],
  resolve: {
    alias: [
      { find: './services/deviceBackend', replacement: esptoolMock },
    ],
  },
});
