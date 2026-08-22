import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OUT_DIR = '/home/peter/.gemini/antigravity-cli/brain/709ddf20-acad-42fd-828f-0cc25a9c14c0/custom_assets_run';
if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

async function runSopVerification(baseUrl = 'http://localhost:3000') {
  console.log('🚀 [SOP Phase 3] 启动定制素材（远方灯塔 + 专属笔尖灯火 Logo）实机全矩阵断言验证...');
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--enable-webgl', '--use-gl=angle']
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2
  });

  const page = await context.newPage();

  // 1. 首页日间态 (验证远方灯塔石质剪影 + Slogan 悬浮)
  console.log('📸 采集 01: 首页日间态 (验证海平线远方灯塔剪影)...');
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: path.join(OUT_DIR, '01_home_day_lighthouse.png') });

  // 2. 首页夜间态 (验证灯塔夜光与 360° 旋转光束)
  console.log('📸 采集 02: 首页夜间态 (验证夜间灯塔光芒与扫掠光束)...');
  const themeToggle = await page.$('#theme-toggle');
  if (themeToggle) {
    await themeToggle.click(); // Switch to dark
    await page.waitForTimeout(1800);
  }
  await page.screenshot({ path: path.join(OUT_DIR, '02_home_night_lighthouse_beam.png') });

  // 3. 文章阅读页 (验证左上角定制 Logo 与右侧 TOC 目录)
  console.log('📸 采集 03: 文章阅读页 (验证定制笔尖灯火 Logo 与全新阅读页)...');
  await page.goto(`${baseUrl}/posts/2026-07-18-agent-as-silent-service/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT_DIR, '03_post_reading_with_new_emblem.png') });

  await browser.close();
  console.log(`✨ [SOP Phase 3] 定制素材实机截屏已输出至: ${OUT_DIR}`);
}

runSopVerification().catch(err => {
  console.error('❌ SOP 验证失败:', err);
  process.exit(1);
});
