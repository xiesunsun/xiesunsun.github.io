import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  site: 'https://blog.sunxie.me',
  output: 'static',
  server: {
    port: 3000,
    host: true
  },
  vite: {
    server: {
      allowedHosts: true,
      host: true,
      port: 3000
    },
    preview: {
      allowedHosts: true,
      host: true,
      port: 3000
    }
  }
});
