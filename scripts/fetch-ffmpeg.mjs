// 윈도우 설치 파일에 넣을 송출 엔진(ffmpeg)을 내려받는다 (릴리스·설치 파일 빌드 워크플로에서 실행).
// LGPL 빌드(BtbN FFmpeg-Builds)를 날짜를 고정해 받고 SHA-256으로 확인한다. x264(GPL)는 들어 있지 않다.
// 결과: vendor/ffmpeg/ffmpeg.exe + LICENSE.txt → electron-builder extraResources로 resources/ffmpeg/에 들어간다.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TAG = 'autobuild-2026-11-30-12-45';
const FILE = 'ffmpeg-n8.1.3-1018-g945159fc5b-win64-lgpl-8.1.zip';
const SHA256 = 'a38f0e8a61686838186ac51e7b81afe3e23a5950b5e9346b38114689da8e02bc';
const URL = `https://github.com/BtbN/FFmpeg-Builds/releases/download/${TAG}/${FILE}`;
const OUT = path.resolve('vendor/ffmpeg');

if (process.platform !== 'win32' && !process.argv.includes('--force')) {
  console.log('윈도우 빌드에서만 받습니다 (--force로 강제).');
  process.exit(0);
}
if (fs.existsSync(path.join(OUT, 'ffmpeg.exe'))) {
  console.log('이미 있습니다:', path.join(OUT, 'ffmpeg.exe'));
  process.exit(0);
}

const res = await fetch(URL);
if (!res.ok) throw new Error(`내려받기 실패 ${res.status}: ${URL}`);
const buf = Buffer.from(await res.arrayBuffer());
const sum = createHash('sha256').update(buf).digest('hex');
if (sum !== SHA256) throw new Error(`SHA-256이 다릅니다: ${sum}`);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ffmpeg-'));
const zip = path.join(tmp, FILE);
fs.writeFileSync(zip, buf);
// 윈도우 10 이상에는 zip을 풀 수 있는 tar(bsdtar)가 있다
const r = spawnSync('tar', ['-xf', zip, '-C', tmp], { stdio: 'inherit' });
if (r.status !== 0) throw new Error('압축 풀기 실패');
const dir = fs.readdirSync(tmp).map((d) => path.join(tmp, d)).find((d) => fs.statSync(d).isDirectory());
if (!dir) throw new Error('압축 안에 폴더가 없습니다');
fs.mkdirSync(OUT, { recursive: true });
fs.copyFileSync(path.join(dir, 'bin', 'ffmpeg.exe'), path.join(OUT, 'ffmpeg.exe'));
if (fs.existsSync(path.join(dir, 'LICENSE.txt'))) fs.copyFileSync(path.join(dir, 'LICENSE.txt'), path.join(OUT, 'LICENSE.txt'));
fs.writeFileSync(path.join(OUT, 'SOURCE.txt'), `FFmpeg (LGPL) — ${URL}\nSHA-256 ${SHA256}\n소스: https://github.com/FFmpeg/FFmpeg · 빌드 스크립트: https://github.com/BtbN/FFmpeg-Builds\n`);
// 빌드 기록에 이 ffmpeg가 가진 H.264 인코더를 남긴다 (QuickSync·NVENC·AMF·Media Foundation이 있어야 한다)
const enc = spawnSync(path.join(OUT, 'ffmpeg.exe'), ['-hide_banner', '-encoders'], { encoding: 'utf-8' });
const h264 = (enc.stdout ?? '').split('\n').filter((l) => /h264|aac/.test(l)).map((l) => l.trim());
console.log('H.264·AAC 인코더:\n  ' + h264.join('\n  '));
for (const need of ['h264_qsv', 'h264_mf', 'aac']) if (!h264.some((l) => l.includes(need))) throw new Error(`${need} 인코더가 없습니다`);
console.log('ffmpeg 준비 완료:', path.join(OUT, 'ffmpeg.exe'), `${(fs.statSync(path.join(OUT, 'ffmpeg.exe')).size / 1e6).toFixed(1)}MB`);
