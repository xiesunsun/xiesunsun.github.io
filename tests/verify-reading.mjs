import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from 'parse5';
const root = resolve('dist');
const attr = (n, key) => n.attrs?.find(a => a.name === key)?.value;
function nodes(n) { return [n, ...(n.childNodes || []).flatMap(nodes)]; }
function text(n) { return n.nodeName === '#text' ? n.value : (n.childNodes || []).map(text).join(''); }
const cache = new Map();
function load(path) {
  if (!cache.has(path)) cache.set(path, nodes(parse(readFileSync(path, 'utf8'))));
  return cache.get(path);
}
let count = 0;
let diagramCount = 0;
for (const entry of readdirSync(join(root, 'posts'), {withFileTypes:true})) {
  if (!entry.isDirectory()) continue;
  const file = join(root, 'posts', entry.name, 'index.html');
  const all = load(file);
  const source = readFileSync(join('src/content/posts', `${entry.name}.md`), 'utf8');
  const expectedDiagrams = [...source.matchAll(/^```mermaid\s*$/gm)].length;
  const diagrams = all.filter(n=>n.tagName==='img' && attr(n,'class')?.includes('article-diagram'));
  assert.equal(diagrams.length, expectedDiagrams, `${entry.name}: Mermaid diagrams render as SVG`);
  for (const img of diagrams) {
    assert.match(attr(img,'src'), /^data:image\/svg\+xml,/);
    assert.ok(attr(img,'alt'));
    assert.ok(decodeURIComponent(attr(img,'src').split(',').slice(1).join(',')).includes('<svg'));
  }
  assert.ok(!all.some(n=>attr(n,'data-language') === 'mermaid' || attr(n,'class')?.includes('language-mermaid')));
  diagramCount += diagrams.length;
  const h1 = all.filter(n => n.tagName === 'h1');
  assert.equal(h1.length, 1, `${entry.name}: exactly one title`);
  assert.equal(attr(h1[0], 'id'), 'post-title');
  assert.ok(!attr(h1[0], 'class')?.includes('visually-hidden'));
  const body = all.find(n => attr(n,'class') === 'letter-body');
  assert.ok(body);
  function checkText(node, inCode = false) {
    const code = inCode || ['pre','code','annotation','math'].includes(node.tagName);
    if (!code && node.nodeName === '#text') assert.ok(!/\*\*[^\n]*\*\*/.test(node.value), `${entry.name}: raw emphasis ${node.value.slice(0,100)}`);
    for (const child of node.childNodes || []) checkText(child, code);
  }
  checkText(body);
  for (const node of all) {
    if (node.tagName === 'table') assert.equal(attr(node.parentNode, 'class'), 'table-scroll');
    if (node.tagName !== 'a') continue;
    const href = attr(node,'href');
    if (!href || !/^(\/|#)/.test(href) || href.startsWith('//')) continue;
    const url = new URL(href, `https://blog.sunxie.me/posts/${entry.name}/`);
    let target = join(root, decodeURIComponent(url.pathname));
    if (url.pathname.endsWith('/')) target = join(target, 'index.html');
    assert.ok(existsSync(target), `${entry.name}: missing ${href}`);
    if (url.hash && target.endsWith('.html')) {
      const id = decodeURIComponent(url.hash.slice(1));
      assert.ok(load(target).some(n => attr(n,'id') === id), `${entry.name}: broken anchor ${href}`);
    }
  }
  count++;
}
assert.ok(existsSync(join(root,'series/agent-evaluation/index.html')));
console.log(`Reading checks passed: ${count} articles, unique visible titles, emphasis, links, tables, and ${diagramCount} SVG diagrams.`);
