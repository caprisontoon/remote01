// 앱 이름 확인: 눈에 보이는 이름은 모두 "투네이션 리모컨", 파일·폴더 이름은 TOONA (2.17.10).
// 파일·폴더 이름이 바뀌면 기존 사용자의 설치 폴더와 저장된 설정·로그인을 찾지 못한다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const APP_NAME = '투네이션 리모컨';
const FILE_NAME = 'TOONA';
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

describe('앱 이름', () => {
  it('보이는 이름은 모두 같다 (설치 파일·바로 가기·웹앱·창 제목)', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'));
    const title = readFileSync('index.html', 'utf8').match(/<title>(.*)<\/title>/)?.[1];
    expect([pkg.build.productName, pkg.build.nsis.shortcutName, manifest.name, manifest.short_name, title]).toEqual(Array(5).fill(APP_NAME));
  });

  it('설치 폴더·실행 파일·저장 폴더 이름은 그대로다', () => {
    expect(pkg.build.win.executableName).toBe(FILE_NAME);
    expect(pkg.productName).toBe(FILE_NAME);
  });
});
