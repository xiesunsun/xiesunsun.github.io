import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OUT_DIR = '/home/peter/.gemini/antigravity-cli/brain/709ddf20-acad-42fd-828f-0cc25a9c14c0/replication_run';
if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

async function runSopVerification(baseUrl = 'http://localhost:3000') {
  console.log('🚀 [SOP Phase 3] 启动自动化实机全矩阵截屏与断言验证...');
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--enable-webgl', '--use-gl=angle']
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2
  });

  const page = await context.newPage();

  // 1. 首页日间
  console.log('📸 采集 01: 首页日间态...');
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(OUT_DIR, '01_home_day.png') });

  // 验证 Shader 就绪
  const shaderReady = await page.$('.shader-ready');
  console.assert(shaderReady !== null, 'FAIL: WebGL Canvas 未获得 .shader-ready 标记');

  // 验证地平线 CSS 变量计算
  const horizonVal = await page.evaluate(() => 
    getComputedStyle(document.documentElement).getPropertyValue('--scene-horizon-from-bottom')
  );
  console.log(`ℹ️ 计算得到的地平线变量: ${horizonVal.trim()}`);
  console.assert(parseFloat(horizonVal) > 0, `FAIL: 地平线变量计算异常: ${horizonVal}`);

  // 2. 首页夜间态
  console.log('📸 采集 02: 首页夜间态 (900ms 渐变后)...');
  await page.click('#theme-toggle');
  await page.waitForTimeout(1400);
  await page.screenshot({ path: path.join(OUT_DIR, '02_home_night.png') });

  // 3. 菜单展开
  console.log('📸 采集 03: 菜单展开态...');
  await page.click('.menu-trigger-toggle');
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT_DIR, '03_menu_open_night.png') });

  // 4. 切回日间并访问文章列表
  console.log('📸 采集 04: 文章列表页 (带纸张遮罩)...');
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
  console.log('📸 采集 06: 文章详情 (验证 RFC 邮件备忘录头与排版)...');
  await page.goto(`${baseUrl}/posts/what-is-a-harness/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT_DIR, '06_post_detail_day.png') });

  // 7. 价值观列表
  console.log('📸 采集 07: 价值观列表...');
  await page.goto(`${baseUrl}/values/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT_DIR, '07_values_day.png') });

  // 8. 手风琴展开
  console.log('📸 采集 08: 手风琴展开 (验证 45° 旋转与星号列表)...');
  const firstDisclosure = await page.$('.disclosure-summary');
  if (firstDisclosure) {
    await firstDisclosure.click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT_DIR, '08_values_disclosure_open.png') });
  }

  // 9. 使命与宣言
  console.log('📸 采集 09: 使命与宣言页...');
  await page.goto(`${baseUrl}/purpose/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT_DIR, '09_purpose_letter.png') });

  // 10. 404 镜头运镜
  console.log('📸 采集 10: 404 页面 (等待 3.5s 运镜平滑拉远)...');
  await page.goto(`${baseUrl}/404`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: path.join(OUT_DIR, '10_404_camera_zoom.png') });

  await browser.close();
  console.log(`✨ [SOP Phase 3] 全量实机截屏已成功输出至: ${OUT_DIR}`);
}

runSopVerification().catch(err => {
  console.error('❌ SOP 验证失败:', err);
  process.exit(1);
});
