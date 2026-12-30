// 앱 아이콘 파일이 제자리에 맞는 크기로 있는지 확인한다.
// build/icon.png가 없으면 설치 파일이 조용히 Electron 기본 아이콘으로 만들어진다 (2.17.7까지 그랬다).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** electron-builder가 Windows 아이콘으로 바꾸려면 필요한 최소 크기 */
const MIN_INSTALLER_ICON = 256;

/** PNG 머리글에서 너비·높이를 읽는다 (16번째 바이트부터 4바이트씩) */
function pngSize(file: string): string {
  const png = readFileSync(file);
  expect(png.toString('latin1', 1, 4)).toBe('PNG');
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
}

describe('앱 아이콘', () => {
  it('설치 파일용 아이콘이 있고 충분히 크다', () => {
    expect(parseInt(pngSize('build/icon.png'), 10)).toBeGreaterThanOrEqual(MIN_INSTALLER_ICON);
  });

  it('웹앱 아이콘이 manifest에 적힌 크기와 같다', () => {
    const { icons } = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8')) as { icons: { src: string; sizes: string }[] };
    for (const icon of icons) expect(pngSize(`public/${icon.src}`)).toBe(icon.sizes);
  });
});
