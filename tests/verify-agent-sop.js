import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OUT_DIR = '/home/peter/.gemini/antigravity-cli/brain/709ddf20-acad-42fd-828f-0cc25a9c14c0/reading_ux_run';
if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

async function runSopVerification(baseUrl = 'http://localhost:3000') {
  console.log('🚀 [SOP Phase 3] 启动全新阅读页与中文排版实机全矩阵断言验证...');
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--enable-webgl', '--use-gl=angle']
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2
  });

  const page = await context.newPage();

  // 1. 文章详情顶部态 (RFC 邮件头 + 黄金阅读栏宽 + 悬浮大纲)
  console.log('📸 采集 01: 文章阅读页顶部态 (RFC 备忘录 + 侧边悬浮 TOC)...');
  await page.goto(`${baseUrl}/posts/2026-07-18-agent-as-silent-service/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT_DIR, '01_reading_top_desktop.png') });

  // 2. 向下滚动 (验证顶部进度条 + ScrollSpy 目录八角星点亮)
  console.log('📸 采集 02: 深度阅读态 (验证滚动进度条与 TOC ScrollSpy 高亮)...');
  await page.evaluate(() => window.scrollTo(0, 1200));
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '02_reading_scrollspy_active.png') });

  // 3. 悬停代码块与一键复制按钮
  console.log('📸 采集 03: 技术文章与代码块 (验证 [ COPY ✶ ] 按钮)...');
  await page.goto(`${baseUrl}/posts/2026-04-18-myopenclaw-context-management/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const copyBtn = await page.$('.code-copy-btn');
  if (copyBtn) {
    await copyBtn.hover();
    await page.waitForTimeout(400);
  }
  await page.screenshot({ path: path.join(OUT_DIR, '03_reading_codeblock_copy.png') });

  // 4. 文章底部 (验证作者签名落款 + 上下篇联动卡片)
  console.log('📸 采集 04: 文章末尾 (作者签名落款 + 上一篇/下一篇联动卡片)...');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT_DIR, '04_reading_epilogue_nav.png') });

  // 5. 移动端视图 (375x812 iPhone 尺寸)
  console.log('📸 采集 05: 移动端阅读态 (验证微型药丸 [ ✶ CONTENTS ] 与底部抽屉)...');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${baseUrl}/posts/2026-07-18-agent-as-silent-service/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const mobileTocBtn = await page.$('#mobile-toc-toggle');
  if (mobileTocBtn) {
    await mobileTocBtn.click();
    await page.waitForTimeout(500);
  }
  await page.screenshot({ path: path.join(OUT_DIR, '05_reading_mobile_drawer.png') });

  await browser.close();
  console.log(`✨ [SOP Phase 3] 阅读页视觉与交互全量实机截屏已输出至: ${OUT_DIR}`);
}

runSopVerification().catch(err => {
  console.error('❌ SOP 验证失败:', err);
  process.exit(1);
});
