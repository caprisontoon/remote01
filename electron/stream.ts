// 방송 송출 엔진 (1단계) — 설치형 메인 프로세스.
// 숨은 방송 화면 창(오프스크린 렌더링, #/program)이 장면을 송출 크기로 그린다.
//   화면: 'paint' 이벤트의 BGRA 비트맵 → ffmpeg stdin
//   소리: 방송 화면 창이 마이크(·데스크톱 소리)를 섞은 PCM → ffmpeg 파이프 3
// ffmpeg가 H.264(인텔 QuickSync 등 하드웨어 우선) + AAC로 인코딩해 RTMP(유튜브)로 보낸다.
// 스트림 키는 이 PC에만 암호화(safeStorage)해 저장하고, 기록·오류 문구에서는 가린다.
import { BrowserWindow, app, desktopCapturer, safeStorage, screen, type WebContents } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  ENCODER_LABEL,
  candidates,
  explainFfmpegError,
  maskKey,
  parseProgress,
  probeArgs,
  rtmpUrl,
  streamArgs,
  type EncoderChoice,
  type EngineStats,
  type FfmpegEncoder,
} from '../src/studio/engineArgs';

export interface StreamStartOptions {
  server: string;
  /** 비어 있으면 저장된 키를 쓴다 */
  key?: string;
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  encoder: EncoderChoice;
  /** 첫 장면 (방송 화면 창이 그린다) */
  scene: unknown;
}

export type EngineState = { state: 'off' | 'starting' | 'live' | 'stopping'; encoder?: string; error?: string };

/** 1단계 최대 프레임 (원본 프레임을 넘기는 방식이라 60fps는 노트북에 무겁다) */
export const MAX_FPS = 30;

export class StreamEngine {
  private ff: ChildProcess | null = null;
  private program: BrowserWindow | null = null;
  private state: EngineState = { state: 'off' };
  private lastScene: unknown = null;
  private stderr = '';
  private progressBuf = '';
  private waitingDrain = false;
  private pipeDropped = 0;
  private stopping = false;
  private detected = new Map<string, FfmpegEncoder | null>();
  private size = { width: 0, height: 0 };
  private calibrated = false;

  constructor(
    private send: (channel: string, payload: unknown) => void,
    private log: (text: string) => void = (t) => console.log(`[stream] ${t}`),
  ) {}

  // ------------------------------------------------------------------ 준비

  /** ffmpeg 위치: 설치본은 resources/ffmpeg, 개발·테스트는 TOONA_FFMPEG 또는 PATH */
  ffmpegPath(): string | null {
    if (process.env.TOONA_FFMPEG) return process.env.TOONA_FFMPEG;
    const bundled = path.join(process.resourcesPath ?? '', 'ffmpeg', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
    if (app.isPackaged && fs.existsSync(bundled)) return bundled;
    if (fs.existsSync(bundled)) return bundled;
    return app.isPackaged ? null : 'ffmpeg';
  }

  private run(args: string[], timeoutMs = 8000): Promise<{ ok: boolean; err: string }> {
    const bin = this.ffmpegPath();
    if (!bin) return Promise.resolve({ ok: false, err: 'ffmpeg 없음' });
    return new Promise((resolve) => {
      let err = '';
      const p = spawn(bin, args, { windowsHide: true });
      const t = setTimeout(() => p.kill(), timeoutMs);
      p.stderr?.on('data', (d) => (err += d));
      p.on('error', (e) => {
        clearTimeout(t);
        resolve({ ok: false, err: e.message });
      });
      p.on('exit', (code) => {
        clearTimeout(t);
        resolve({ ok: code === 0, err });
      });
    });
  }

  /** 선택한 인코더 중 이 PC에서 되는 첫 번째 (결과는 기억) */
  async detectEncoder(choice: EncoderChoice): Promise<FfmpegEncoder | null> {
    if (this.detected.has(choice)) return this.detected.get(choice)!;
    let found: FfmpegEncoder | null = null;
    for (const enc of candidates(choice)) {
      const r = await this.run(probeArgs(enc));
      this.log(`인코더 시험 ${enc}: ${r.ok ? '가능' : `불가 (${r.err.trim().split('\n').pop()?.slice(0, 120) ?? ''})`}`);
      if (r.ok) {
        found = enc;
        break;
      }
    }
    this.detected.set(choice, found);
    return found;
  }

  /** 송출 설정 화면용: 엔진이 있는지, 자동으로 고를 인코더, 캡처할 수 있는 화면 */
  async capabilities() {
    const bin = this.ffmpegPath();
    const auto = bin ? await this.detectEncoder('auto') : null;
    return {
      available: !!bin && !!auto,
      reason: !bin ? '송출 엔진(ffmpeg)이 설치 파일에 없습니다.' : !auto ? '이 PC에서 쓸 수 있는 영상 인코더를 찾지 못했습니다.' : undefined,
      autoEncoder: auto ? ENCODER_LABEL[auto] : null,
      maxFps: MAX_FPS,
      keySaved: !!this.loadKey(),
      screens: await this.screens(),
    };
  }

  async screens(): Promise<{ id: string; name: string }[]> {
    try {
      const list = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
      return list.map((s, i) => ({ id: s.id, name: list.length > 1 ? `모니터 ${i + 1}` : '주 모니터' }));
    } catch (e) {
      this.log(`화면 목록 실패: ${(e as Error).message}`);
      return [];
    }
  }

  // ------------------------------------------------------------------ 스트림 키 (이 PC에만 암호화 저장)

  private keyFile = () => path.join(app.getPath('userData'), 'stream-key.json');

  saveKey(key: string) {
    const k = key.trim();
    if (!k) return this.clearKey();
    const data = safeStorage.isEncryptionAvailable() ? { enc: safeStorage.encryptString(k).toString('base64') } : { b64: Buffer.from(k).toString('base64') };
    fs.writeFileSync(this.keyFile(), JSON.stringify(data));
  }

  clearKey() {
    try {
      fs.unlinkSync(this.keyFile());
    } catch {
      /* 없으면 그만 */
    }
  }

  private loadKey(): string {
    try {
      const d = JSON.parse(fs.readFileSync(this.keyFile(), 'utf-8')) as { enc?: string; b64?: string };
      if (d.enc) return safeStorage.decryptString(Buffer.from(d.enc, 'base64'));
      if (d.b64) return Buffer.from(d.b64, 'base64').toString();
    } catch {
      /* 저장된 키 없음 */
    }
    return '';
  }

  // ------------------------------------------------------------------ 송출

  getState() {
    return this.state;
  }

  private setState(s: EngineState) {
    this.state = s;
    this.send('stream:state', s);
  }

  async start(o: StreamStartOptions): Promise<{ ok: true } | { ok: false; error: string }> {
    if (this.state.state !== 'off') return { ok: false, error: '이미 송출 중입니다.' };
    const key = (o.key ?? '').trim() || this.loadKey();
    if (key.length < 8) return { ok: false, error: '스트림 키가 없습니다. 송출 설정에서 스트림 키를 넣어 주세요.' };
    const bin = this.ffmpegPath();
    if (!bin) return { ok: false, error: '송출 엔진(ffmpeg)이 설치 파일에 없습니다.' };
    this.setState({ state: 'starting' });
    const encoder = await this.detectEncoder(o.encoder);
    if (!encoder) {
      this.setState({ state: 'off', error: '이 PC에서 쓸 수 있는 영상 인코더를 찾지 못했습니다.' });
      return { ok: false, error: '이 PC에서 쓸 수 있는 영상 인코더를 찾지 못했습니다. 송출 설정에서 인코더를 [자동]으로 바꿔 보세요.' };
    }
    const fps = Math.min(MAX_FPS, Math.max(10, Math.round(o.fps)));
    const width = Math.round(o.width / 2) * 2;
    const height = Math.round(o.height / 2) * 2;
    this.size = { width, height };
    this.lastScene = o.scene;
    this.stderr = '';
    this.progressBuf = '';
    this.pipeDropped = 0;
    this.stopping = false;
    this.calibrated = false;
    // 테스트용: 로컬 RTMP 수신기로 보낼 때만
    const server = process.env.TOONA_RTMP_OVERRIDE || o.server;
    const url = rtmpUrl(server, key);
    this.log(`송출 시작: ${width}x${height} ${fps}fps ${o.bitrate}kbps, 인코더 ${encoder}, 서버 ${server}`);

    const ff = spawn(bin, streamArgs({ encoder, width, height, fps, bitrate: o.bitrate, url }), { stdio: ['pipe', 'pipe', 'pipe', 'pipe'], windowsHide: true });
    this.ff = ff;
    ff.stdin?.on('error', () => undefined);
    (ff.stdio[3] as NodeJS.WritableStream | null)?.on('error', () => undefined);
    ff.stdin?.on('drain', () => (this.waitingDrain = false));
    ff.stderr?.on('data', (d) => {
      this.stderr = (this.stderr + d.toString()).slice(-4000);
    });
    ff.stdout?.on('data', (d) => this.onProgress(d.toString(), encoder));
    ff.on('error', (e) => this.fail(`ffmpeg를 실행하지 못했습니다: ${e.message}`));
    ff.on('exit', (code) => {
      if (this.ff === ff) this.ff = null;
      if (this.state.state === 'off') return; // 이미 실패로 정리됨
      if (this.stopping) {
        this.log('송출 종료');
        this.closeProgram();
        this.setState({ state: 'off' });
      } else {
        this.log(`ffmpeg 종료 (코드 ${code}): ${maskKey(this.stderr.trim().split('\n').slice(-4).join(' | '), key)}`);
        this.fail(explainFfmpegError(this.stderr));
      }
    });

    this.openProgram(width, height, fps);
    // 연결이 안 되면 ffmpeg가 오류로 끝난다. 15초 안에 첫 진행 상황이 없으면 실패로 본다
    setTimeout(() => {
      if (this.ff === ff && this.state.state === 'starting') this.fail('유튜브 서버에 연결하지 못했습니다 (15초). 인터넷 연결과 스트림 키를 확인해 주세요.');
    }, 15_000);
    return { ok: true };
  }

  private onProgress(chunk: string, encoder: FfmpegEncoder) {
    const r = parseProgress(this.progressBuf + chunk);
    this.progressBuf = r.rest;
    for (const s of r.stats) {
      if (this.state.state === 'starting' && s.frame > 0) this.setState({ state: 'live', encoder: ENCODER_LABEL[encoder] });
      const stats: EngineStats = { ...s, dropped: s.dropped + this.pipeDropped };
      this.send('stream:stats', stats);
    }
  }

  private fail(error: string) {
    if (this.state.state === 'off') return;
    this.stopping = true;
    this.ff?.kill();
    this.ff = null;
    this.closeProgram();
    this.setState({ state: 'off', error });
  }

  stop() {
    if (!this.ff) {
      this.closeProgram();
      if (this.state.state !== 'off') this.setState({ state: 'off' });
      return;
    }
    this.stopping = true;
    this.setState({ state: 'stopping' });
    this.closeProgram();
    const ff = this.ff;
    ff.stdin?.end();
    (ff.stdio[3] as NodeJS.WritableStream | null)?.end();
    // 정상 종료(남은 데이터 보내기)를 잠깐 기다리고, 안 끝나면 끝낸다
    setTimeout(() => ff.exitCode === null && ff.kill(), 4000);
  }

  // ------------------------------------------------------------------ 방송 화면 창

  private openProgram(width: number, height: number, fps: number) {
    // 화면 배율(예: 125%)이 있으면 그려지는 비트맵이 커지므로, 창 크기를 배율로 나눠 송출 크기에 맞춘다
    const scale = screen.getPrimaryDisplay().scaleFactor || 1;
    const win = new BrowserWindow({
      width: Math.round(width / scale),
      height: Math.round(height / scale),
      useContentSize: true,
      show: false,
      frame: false,
      backgroundColor: '#000000',
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), offscreen: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    this.program = win;
    win.webContents.setFrameRate(fps);
    win.webContents.on('paint', (_e, _rect, image) => this.onPaint(image));
    win.webContents.on('render-process-gone', (_e, d) => this.fail(`방송 화면이 멈췄습니다 (${d.reason}).`));
    win.webContents.once('did-finish-load', () => this.pushScene());
    const dev = process.env.VITE_DEV_SERVER_URL;
    if (dev) void win.loadURL(`${dev}#/program`);
    else void win.loadFile(path.join(__dirname, '../dist/index.html'), { hash: '/program' });
  }

  private onPaint(image: Electron.NativeImage) {
    const ff = this.ff;
    if (!ff?.stdin || this.state.state === 'stopping') return;
    let img = image;
    const s = img.getSize();
    // 처음 그려진 크기가 송출 크기와 다르면(화면 배율 차이) 창 크기를 한 번 맞춘다. 그동안은 늘리거나 줄여 보낸다
    if (!this.calibrated && this.program && !this.program.isDestroyed()) {
      this.calibrated = true;
      const [cw] = this.program.getContentSize();
      if (s.width !== this.size.width && cw > 0) {
        const ratio = s.width / cw;
        this.program.setContentSize(Math.round(this.size.width / ratio), Math.round(this.size.height / ratio));
        this.log(`방송 화면 배율 맞춤: 그려진 ${s.width}x${s.height}, 배율 ${ratio.toFixed(2)}`);
      }
    }
    if (s.width !== this.size.width || s.height !== this.size.height) img = img.resize({ width: this.size.width, height: this.size.height });
    // ffmpeg가 못 따라오면 프레임을 버린다 (쌓이면 지연이 커진다)
    if (this.waitingDrain) {
      this.pipeDropped++;
      return;
    }
    if (!ff.stdin.write(img.toBitmap())) this.waitingDrain = true;
  }

  private closeProgram() {
    const w = this.program;
    this.program = null;
    if (w && !w.isDestroyed()) w.destroy();
  }

  /** 스튜디오에서 장면·소리 설정이 바뀌면 방송 화면 창에 알린다 */
  setScene(scene: unknown) {
    this.lastScene = scene;
    this.pushScene();
  }

  private pushScene() {
    const w = this.program;
    if (w && !w.isDestroyed() && this.lastScene) w.webContents.send('program:scene', { scene: this.lastScene, width: this.size.width, height: this.size.height });
  }

  /** 방송 화면 창 → 소리(48kHz 스테레오 float32 인터리브) */
  audio(sender: WebContents, buf: ArrayBuffer) {
    if (!this.program || sender !== this.program.webContents) return;
    const out = this.ff?.stdio[3] as NodeJS.WritableStream | null | undefined;
    if (out && this.state.state !== 'stopping') out.write(Buffer.from(buf));
  }

  isProgram(sender: WebContents) {
    return !!this.program && sender === this.program.webContents;
  }
}
