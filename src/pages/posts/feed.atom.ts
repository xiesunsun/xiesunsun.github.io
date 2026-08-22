import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

export const GET: APIRoute = async () => {
  const posts = await getCollection('posts');
  posts.sort((a, b) => new Date(b.data.date).getTime() - new Date(a.data.date).getTime());

  const siteUrl = 'https://blog.sunxie.me';

  const feedXml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>xie'blog</title>
  <subtitle>写字的人，在灯下。</subtitle>
  <link href="${siteUrl}/posts/feed.atom" rel="self"/>
  <link href="${siteUrl}/"/>
  <updated>${new Date().toISOString()}</updated>
  <id>${siteUrl}/</id>
  <author>
    <name>sunxie</name>
    <email>ssunxie@163.com</email>
  </author>
  ${posts.map(post => `
  <entry>
    <title>${post.data.title}</title>
    <link href="${siteUrl}/posts/${post.id}/"/>
    <id>${siteUrl}/posts/${post.id}/</id>
    <updated>${post.data.date.toISOString()}</updated>
    <summary>${post.data.excerpt || post.data.title}</summary>
  </entry>`).join('')}
</feed>`;

  return new Response(feedXml, {
    headers: {
      'Content-Type': 'application/atom+xml; charset=utf-8'
    }
  });
};
