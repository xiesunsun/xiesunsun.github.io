import { defineConfig } from 'astro/config';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

// https://astro.build/config
export default defineConfig({
  site: 'https://blog.sunxie.me',
  output: 'static',
  markdown: {
    remarkPlugins: [remarkMath],
    rehypePlugins: [rehypeKatex]
  },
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
