export function readingStats(body: string) {
  const text = body.replace(/```[\s\S]*?```/g, '').replace(/\$\$[\s\S]*?\$\$/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  const words = (text.match(/[\u4e00-\u9fff]/g) || []).length + (text.match(/[a-zA-Z0-9_-]+/g) || []).length;
  return { readingMinutes: Math.max(1, Math.ceil(words / 350)), wordCountDisplay: words >= 1000 ? `${(words / 1000).toFixed(1)}k 字` : `${words} 字` };
}
export const topics = [
  { id: 'engineering', title: 'Agent 工程', tags: ['Agent', 'Harness', 'Runtime', 'System', 'Sandbox'] },
  { id: 'context', title: '上下文与记忆', tags: ['Context', 'Memory', 'Context Engineering'] },
  { id: 'evaluation', title: '评测', tags: ['Evaluation', 'Benchmark'] },
];
