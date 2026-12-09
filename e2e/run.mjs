// E2E 테스트 실행기
//
//   node e2e/run.mjs              모든 테스트 (설치형 + 웹)
//   node e2e/run.mjs desktop      설치형(Electron) 테스트만
//   node e2e/run.mjs web          웹(vite preview) 테스트만
//   node e2e/run.mjs notice popup 파일 경로에 해당 글자가 들어간 테스트만 (여러 개 가능)
//
// 빌드는 하지 않는다. 먼저 빌드하려면 npm run e2e (= 빌드 + 이 실행기).
// 하는 일
//   - 설치형 테스트: 테스트마다 가짜 투네이션 서버를 새로 띄운다 (앞 테스트의 상태가 남지 않게).
//     리눅스에서 화면(DISPLAY)이 없으면 xvfb-run -a 로 감싸 실행한다.
//   - 웹 테스트: vite preview를 한 번 띄워 두고 모든 웹 테스트가 같이 쓴다.
//   - 테스트마다 새 출력 폴더 e2e/.out/<desktop|web>/<이름>/ (스크린샷·프로필). 실행할 때마다 지우고 새로 만든다.
//   - 테스트는 하나씩 차례로 실행하고, 끝에 요약을 출력한다. FAIL이나 비정상 종료가 하나라도 있으면 종료 코드 1.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withFakeServer } from './fake-server.mjs';

const E2E = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(E2E, '..');
const OUT_ROOT = path.join(E2E, '.out');
const PREVIEW_PORT = 4173;
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}`;
/** 테스트 하나가 이보다 오래 걸리면 멈춘 것으로 보고 끝낸다 */
const TEST_TIMEOUT_MS = 4 * 60_000;

// ------------------------------------------------------------------ 실행할 테스트 고르기

const filters = process.argv.slice(2);
const all = ['desktop', 'web'].flatMap((kind) =>
  fs.readdirSync(path.join(E2E, kind)).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => ({ kind, name: f.replace(/\.test\.mjs$/, ''), file: path.join(E2E, kind, f) })),
);
const tests = filters.length ? all.filter((t) => filters.some((f) => f === t.kind || `${t.kind}/${t.name}`.includes(f))) : all;
if (!tests.length) {
  console.error(`실행할 테스트가 없습니다: ${filters.join(' ')}\n있는 테스트: ${all.map((t) => `${t.kind}/${t.name}`).join(', ')}`);
  process.exit(1);
}

// 빌드 결과가 있어야 한다 (이 실행기는 빌드하지 않는다)
const needs = [path.join(REPO, 'dist/index.html'), ...(tests.some((t) => t.kind === 'desktop') ? [path.join(REPO, 'dist-electron/main.cjs')] : [])];
const missing = needs.filter((f) => !fs.existsSync(f));
if (missing.length) {
  console.error(`빌드 결과가 없습니다: ${missing.map((f) => path.relative(REPO, f)).join(', ')}\n  npm run e2e 로 빌드부터 하세요 (또는 npm run build && npm run build:electron).`);
  process.exit(1);
}

// 리눅스에서 화면이 없으면 Electron을 가상 화면(xvfb)에서 띄운다
const useXvfb = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
if (useXvfb && tests.some((t) => t.kind === 'desktop') && spawnSync('xvfb-run', ['--help'], { stdio: 'ignore' }).error) {
  console.error('화면(DISPLAY)이 없고 xvfb-run도 없어 설치형 테스트를 실행할 수 없습니다.\n  sudo apt-get install -y xvfb  로 설치하세요.');
  process.exit(1);
}

// ------------------------------------------------------------------ 자식 프로세스 관리

const children = new Set();
/** 자식 프로세스를 새 프로세스 그룹으로 띄운다 (끝낼 때 그 아래 Electron·Xvfb까지 한 번에 끝내려고) */
function start(cmd, args, opts = {}) {
  const child = spawn(cmd, args, { cwd: REPO, detached: process.platform !== 'win32', ...opts });
  children.add(child);
  child.on('exit', () => children.delete(child));
  return child;
}
function kill(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform === 'win32') child.kill();
    else process.kill(-child.pid, 'SIGKILL');
  } catch {
    /* 이미 끝남 */
  }
}
const killAll = () => children.forEach(kill);
process.on('exit', killAll);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { killAll(); process.exit(130); });

async function waitForUrl(url, timeoutMs) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* 아직 안 뜸 */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${url} 이(가) ${timeoutMs / 1000}초 안에 열리지 않았습니다`);
}

/** vite preview를 띄운다 (웹 테스트용) */
async function startPreview() {
  const child = start(process.execPath, [path.join(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PREVIEW_PORT), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  try {
    await Promise.race([
      waitForUrl(PREVIEW_URL, 20_000),
      new Promise((_, reject) => child.on('exit', () => reject(new Error(`vite preview가 바로 끝났습니다 (포트 ${PREVIEW_PORT}를 다른 프로그램이 쓰고 있나요?)\n${log}`)))),
    ]);
  } catch (e) {
    kill(child);
    throw e;
  }
  return child;
}

/** 테스트 파일 하나를 실행하고 OK/FAIL 개수와 종료 상태를 돌려준다. 출력은 그대로 화면에 보여 준다 */
function runTestFile(test, env) {
  const node = [process.execPath, test.file];
  const [cmd, ...args] = test.kind === 'desktop' && useXvfb ? ['xvfb-run', '-a', ...node] : node;
  const child = start(cmd, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const counts = { ok: 0, fail: 0 };
  const failures = [];
  let buf = '';
  const onLine = (line) => {
    console.log(`  ${line}`);
    if (line.startsWith('OK ')) counts.ok++;
    if (line.startsWith('FAIL')) { counts.fail++; failures.push(line.slice(4).trim()); }
  };
  child.stdout.on('data', (d) => {
    buf += d;
    const lines = buf.split('\n');
    buf = lines.pop();
    lines.forEach(onLine);
  });
  // 표준 오류(Electron·Xvfb 경고가 많다)는 파일에 모아 두고, 테스트가 실패했을 때만 끝부분을 보여 준다
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d));
  return new Promise((resolve) => {
    const timer = setTimeout(() => { failures.push(`시간 초과 (${TEST_TIMEOUT_MS / 1000}초)`); kill(child); }, TEST_TIMEOUT_MS);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (buf) onLine(buf);
      fs.writeFileSync(path.join(env.E2E_OUT, 'stderr.log'), stderr);
      const r = { ...counts, failures, code: code ?? signal };
      if (r.code !== 0 || r.fail) {
        const tail = stderr.trim().split('\n').slice(-30);
        if (tail[0]) console.log(`  ── 표준 오류 끝부분 (전체: ${path.relative(REPO, env.E2E_OUT)}/stderr.log)\n${tail.map((l) => `  ! ${l}`).join('\n')}`);
      }
      resolve(r);
    });
  });
}

// ------------------------------------------------------------------ 실행

const results = [];
let preview;
const t0 = Date.now();
try {
  for (const test of tests) {
    const outDir = path.join(OUT_ROOT, test.kind, test.name);
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    console.log(`\n▶ ${test.kind}/${test.name}`);
    const started = Date.now();
    let r;
    try {
      if (test.kind === 'desktop') {
        r = await withFakeServer((url) => runTestFile(test, { E2E_OUT: outDir, E2E_FAKE_URL: url }));
      } else {
        preview ??= await startPreview();
        r = await runTestFile(test, { E2E_OUT: outDir, E2E_PREVIEW_URL: PREVIEW_URL });
      }
    } catch (e) {
      r = { ok: 0, fail: 0, failures: [String(e.message ?? e)], code: 'setup' };
      console.log(`  ! ${r.failures[0]}`);
    }
    r.passed = r.code === 0 && r.fail === 0;
    results.push({ test, ...r, secs: ((Date.now() - started) / 1000).toFixed(1) });
  }
} finally {
  if (preview) kill(preview);
}

// ------------------------------------------------------------------ 요약

console.log('\n──────── E2E 결과 ────────');
for (const r of results) {
  const why = r.passed ? '' : r.fail ? ` FAIL ${r.fail}개` : ` 비정상 종료(${r.code})`;
  console.log(`${r.passed ? 'PASS' : 'FAIL'}  ${`${r.test.kind}/${r.test.name}`.padEnd(32)} OK ${String(r.ok).padStart(2)}${why}  (${r.secs}초)`);
  for (const f of r.failures) console.log(`        - ${f}`);
}
const bad = results.filter((r) => !r.passed);
console.log(`\n${results.length - bad.length}/${results.length}개 통과 · ${((Date.now() - t0) / 1000).toFixed(0)}초 · 스크린샷: ${path.relative(REPO, OUT_ROOT)}/`);
process.exitCode = bad.length ? 1 : 0;
