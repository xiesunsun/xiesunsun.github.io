import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OUT_DIR = '/home/peter/.gemini/antigravity-cli/brain/709ddf20-acad-42fd-828f-0cc25a9c14c0/custom_blog_run';
if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

async function runSopVerification(baseUrl = 'http://localhost:3000') {
  console.log('🚀 [SOP Phase 3] 启动 xie\'blog 全矩阵实机视觉与交互断言验证...');
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--enable-webgl', '--use-gl=angle']
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2
  });

  const page = await context.newPage();

  // 1. 首页日间态
  console.log('📸 采集 01: 首页日间态 (验证 Slogan 悬浮)...');
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(OUT_DIR, '01_home_day.png') });

  // 验证 Shader 就绪
  const shaderReady = await page.$('.shader-ready');
  console.assert(shaderReady !== null, 'FAIL: WebGL Canvas 未获得 .shader-ready 标记');

  // 2. 首页夜间态
  console.log('📸 采集 02: 首页夜间态 (900ms 渐变后)...');
  await page.click('#theme-toggle');
  await page.waitForTimeout(1400);
  await page.screenshot({ path: path.join(OUT_DIR, '02_home_night.png') });

  // 3. 菜单展开
  console.log('📸 采集 03: 菜单展开态 (验证中文导航)...');
  await page.click('.menu-trigger-toggle');
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT_DIR, '03_menu_open_night.png') });

  // 4. 切回日间并访问文章列表
  console.log('📸 采集 04: 文章归档列表页 (8 篇 Markdown 文章)...');
  await page.click('#theme-toggle');
  await page.goto(`${baseUrl}/posts/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT_DIR, '04_posts_list_day.png') });

  // 5. 悬停文章标题 (验证八角星)
  console.log('📸 采集 05: 悬停文章标题 (激活旋转八角星 ✶)...');
  const firstPost = await page.$('.posts-list a');
  if (firstPost) {
    await firstPost.hover();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT_DIR, '05_posts_hover_star.png') });
  }

  // 6. 文章详情
  console.log('📸 采集 06: 文章详情 (验证 RFC 邮件头与中文字体排版)...');
  await page.goto(`${baseUrl}/posts/2026-07-18-agent-as-silent-service/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT_DIR, '06_post_detail_day.png') });

  // 7. 分类归档
  console.log('📸 采集 07: 分类归档折叠手风琴...');
  await page.goto(`${baseUrl}/categories/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT_DIR, '07_categories_day.png') });

  // 8. 标签索引
  console.log('📸 采集 08: 标签索引页...');
  await page.goto(`${baseUrl}/tags/`, { waitUntil: 'networkidle' });
  const firstTag = await page.$('.disclosure-summary');
  if (firstTag) {
    await firstTag.click();
    await page.waitForTimeout(400);
  }
  await page.screenshot({ path: path.join(OUT_DIR, '08_tags_open.png') });

  // 9. 关于页面
  console.log('📸 采集 09: 关于页面 (sunxie 个人介绍信笺)...');
  await page.goto(`${baseUrl}/about/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT_DIR, '09_about_letter.png') });

  // 10. 404 镜头运镜
  console.log('📸 采集 10: 404 页面 (等待 3.5s 运镜平滑拉远)...');
  await page.goto(`${baseUrl}/404`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: path.join(OUT_DIR, '10_404_camera_zoom.png') });

  await browser.close();
  console.log(`✨ [SOP Phase 3] xie'blog 全量实机截屏已成功输出至: ${OUT_DIR}`);
}

runSopVerification().catch(err => {
  console.error('❌ SOP 验证失败:', err);
  process.exit(1);
});
