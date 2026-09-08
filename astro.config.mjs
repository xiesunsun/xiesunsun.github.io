import { defineConfig } from 'astro/config';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeMermaid from 'rehype-mermaid';
import rehypeReading from './scripts/rehype-reading.mjs';

// https://astro.build/config
export default defineConfig({
  site: 'https://blog.sunxie.me',
  output: 'static',
  markdown: {
    syntaxHighlight: { type: 'shiki', excludeLangs: ['mermaid'] },
    remarkPlugins: [remarkMath],
    rehypePlugins: [rehypeKatex, [rehypeMermaid, {
      strategy: 'img-svg',
      mermaidConfig: { theme: 'neutral', fontFamily: 'Arial, sans-serif', flowchart: { htmlLabels: false, useMaxWidth: false, rankSpacing: 24, padding: 12 } },
      errorFallback: (element, diagram, error) => { throw error; }
    }], rehypeReading]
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
