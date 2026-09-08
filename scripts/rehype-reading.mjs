// Structural reading affordances are emitted at build time, including without JS.
export default function rehypeReading() {
  return tree => {
    let tableIndex = 0;
    function walk(parent) {
      if (!parent.children) return;
      parent.children = parent.children.map(node => {
        walk(node);
        if (node.type === 'element' && node.tagName === 'table') {
          tableIndex++;
          return { type: 'element', tagName: 'div', properties: { className: ['table-scroll'], tabIndex: 0, role: 'region', ariaLabel: `表格 ${tableIndex}，可左右滚动` }, children: [node] };
        }
        if (node.type === 'element' && node.tagName === 'img' && String(node.properties?.src).startsWith('data:image/svg+xml')) {
          node.properties.className = ['article-diagram'];
          return { type: 'element', tagName: 'figure', properties: { className: ['diagram-figure'] }, children: [node, {type:'element',tagName:'figcaption',properties:{},children:[{type:'text',value: (node.properties.alt || '流程图') + ' · 点击放大'}]}] };
        }
        return node;
      });
    }
    walk(tree);
  };
}
