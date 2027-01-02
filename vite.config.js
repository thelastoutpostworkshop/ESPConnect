import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import vuetify from 'vite-plugin-vuetify';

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
});
