// 앱 아이콘 만들기: build/icon-mark.svg(리모컨 그림) 하나로 설치형·웹 아이콘을 모두 만든다.
// 쓰는 법: npm run icons (그림을 바꿨을 때만. 결과 PNG는 저장소에 함께 올린다)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MARK = `data:image/svg+xml;base64,${fs.readFileSync(path.join(ROOT, 'build/icon-mark.svg')).toString('base64')}`;

/** 바탕색 (투네이션 파랑) */
const BACKGROUND = '#509BFF';
/** 바탕 모서리 둥글기 (한 변에 대한 비율). 둥글리지 않는 것은 휴대폰이 알아서 잘라 쓰는 아이콘 */
const ROUND = 0.22;
/** 그림 크기 (한 변에 대한 비율). 휴대폰이 모서리를 잘라도 그림이 잘리지 않게 작게 넣는다.
    maskable은 가운데 지름 80% 원 안만 안전하다고 정해져 있다 */
const MARK_SIZE = 1;
const TOUCH_MARK_SIZE = 0.9;
const MASKABLE_MARK_SIZE = 0.75;

const ICONS = [
  { file: 'build/icon.png', size: 512, round: ROUND, mark: MARK_SIZE }, // 설치 파일·작업 표시줄 (electron-builder가 .ico로 바꾼다)
  { file: 'public/icons/icon-512.png', size: 512, round: ROUND, mark: MARK_SIZE },
  { file: 'public/icons/icon-192.png', size: 192, round: ROUND, mark: MARK_SIZE },
  { file: 'public/icons/favicon-64.png', size: 64, round: ROUND, mark: MARK_SIZE },
  { file: 'src/assets/brand/remocon-icon-96.png', size: 96, round: ROUND, mark: MARK_SIZE }, // 상단 바 왼쪽
  { file: 'public/icons/apple-touch-icon.png', size: 180, round: 0, mark: TOUCH_MARK_SIZE },
  { file: 'public/icons/icon-maskable-512.png', size: 512, round: 0, mark: MASKABLE_MARK_SIZE },
];

// 브라우저 위치는 시험과 같다 (e2e/README.md)
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined });
const page = await browser.newPage();
for (const { file, size, round, mark } of ICONS) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>
    body { margin: 0; }
    div { width: ${size}px; height: ${size}px; border-radius: ${size * round}px; background: ${BACKGROUND}; display: grid; place-items: center; }
    img { width: ${size * mark}px; }
  </style><div><img src="${MARK}"></div>`);
  await page.locator('img').evaluate((img) => img.decode());
  await page.screenshot({ path: path.join(ROOT, file), omitBackground: true });
  console.log(`${file} (${size}px)`);
}
await browser.close();
