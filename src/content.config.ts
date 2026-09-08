import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    excerpt: z.string().optional(),
    date: z.coerce.date(),
    categories: z.array(z.string()).default([]),
    tags: z.array(z.string()).default([]),
    toc: z.boolean().optional(),
    audience: z.string().optional(),
    takeaways: z.array(z.string()).default([]),
    series: z.string().optional()
  })
});

export const collections = { posts };
