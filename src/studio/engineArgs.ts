// 송출 엔진(ffmpeg) 명령 만들기 · 진행 상황 읽기 — 메인 프로세스(electron/stream.ts)와 테스트가 같이 쓴다.
// 1단계 구조: 숨은 방송 화면 창(오프스크린)이 그린 화면(BGRA 원본) + 마이크·데스크톱 소리(PCM) → ffmpeg → H.264 + AAC → RTMP(유튜브)
// ffmpeg는 LGPL 빌드를 쓴다 (x264가 없다). 인텔 내장 그래픽은 QuickSync(h264_qsv), 없으면 다른 하드웨어 → 윈도우 기본(h264_mf).

/** 스튜디오 설정의 인코더 선택 → ffmpeg 인코더 */
export type EncoderChoice = 'auto' | 'qsv' | 'nvenc' | 'amf' | 'x264';
export type FfmpegEncoder = 'h264_qsv' | 'h264_nvenc' | 'h264_amf' | 'h264_mf' | 'libx264' | 'libopenh264';

/** 자동 선택 순서: 하드웨어 먼저 (인텔 → 엔비디아 → AMD) → 소프트웨어 */
export const AUTO_ORDER: FfmpegEncoder[] = ['h264_qsv', 'h264_nvenc', 'h264_amf', 'h264_mf', 'libx264', 'libopenh264'];
/** '소프트웨어(CPU)'를 고르면 이 순서로 찾는다 (LGPL 빌드에는 x264가 없어 윈도우 기본 인코더를 쓴다) */
export const SOFTWARE_ORDER: FfmpegEncoder[] = ['libx264', 'h264_mf', 'libopenh264'];

export const ENCODER_LABEL: Record<FfmpegEncoder, string> = {
  h264_qsv: 'Intel QuickSync',
  h264_nvenc: 'NVIDIA NVENC',
  h264_amf: 'AMD AMF',
  h264_mf: 'Windows 기본 인코더',
  libx264: 'x264 (CPU)',
  libopenh264: 'OpenH264 (CPU)',
};

/** 선택 → 시도할 인코더 목록 (앞에서부터 이 PC에서 되는 것) */
export function candidates(choice: EncoderChoice): FfmpegEncoder[] {
  if (choice === 'qsv') return ['h264_qsv'];
  if (choice === 'nvenc') return ['h264_nvenc'];
  if (choice === 'amf') return ['h264_amf'];
  if (choice === 'x264') return SOFTWARE_ORDER;
  return AUTO_ORDER;
}

/** 인코더가 이 PC에서 되는지 짧게 시험하는 명령 (검은 화면 몇 프레임을 인코딩해 버린다) */
export function probeArgs(enc: FfmpegEncoder): string[] {
  return ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=30', '-frames:v', '10', ...encoderArgs(enc, 30, 1000, true), '-f', 'null', '-'];
}

function encoderArgs(enc: FfmpegEncoder, fps: number, kbps: number, probe = false): string[] {
  const rate = ['-b:v', `${kbps}k`, '-maxrate', `${kbps}k`, '-bufsize', `${kbps * 2}k`];
  // 유튜브 권장: 키프레임 2초마다
  const gop = ['-g', String(fps * 2), '-keyint_min', String(fps * 2)];
  const vf = (fmt: string) => (probe ? ['-pix_fmt', fmt] : ['-vf', `format=${fmt}`]);
  switch (enc) {
    case 'h264_qsv':
      return ['-c:v', enc, ...vf('nv12'), '-preset', 'veryfast', ...rate, ...gop, '-bf', '0'];
    case 'h264_nvenc':
      return ['-c:v', enc, ...vf('nv12'), '-preset', 'p4', '-tune', 'll', '-rc', 'cbr', ...rate, ...gop, '-bf', '0'];
    case 'h264_amf':
      return ['-c:v', enc, ...vf('nv12'), '-usage', 'lowlatency', '-rc', 'cbr', ...rate, ...gop];
    case 'h264_mf':
      return ['-c:v', enc, ...vf('nv12'), '-rate_control', 'cbr', '-scenario', 'live_streaming', ...rate, ...gop];
    case 'libx264':
      return ['-c:v', enc, ...vf('yuv420p'), '-preset', 'veryfast', '-tune', 'zerolatency', ...rate, ...gop, '-x264-params', 'nal-hrd=cbr'];
    case 'libopenh264':
      return ['-c:v', enc, ...vf('yuv420p'), ...rate, ...gop];
  }
}

export interface EngineOutput {
  encoder: FfmpegEncoder;
  width: number;
  height: number;
  fps: number;
  /** 영상 비트레이트 (kbps) */
  bitrate: number;
  /** 오디오 비트레이트 (kbps) */
  audioBitrate?: number;
  /** rtmp://…/키 */
  url: string;
}

/**
 * 송출 명령.
 * - 입력 0 (stdin): 방송 화면 BGRA 원본 프레임. 그려질 때만 오므로 벽시계 시간으로 타임스탬프를 찍고 고정 fps로 맞춘다.
 * - 입력 1 (파이프 3): 소리 48kHz 스테레오 float32.
 * - 진행 상황은 stdout(-progress pipe:1)으로 1초마다.
 */
export function streamArgs(o: EngineOutput): string[] {
  return [
    '-hide_banner',
    '-loglevel', 'warning',
    '-nostats',
    '-progress', 'pipe:1',
    '-stats_period', '1',
    '-thread_queue_size', '512',
    '-use_wallclock_as_timestamps', '1',
    '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${o.width}x${o.height}`,
    '-i', 'pipe:0',
    '-thread_queue_size', '1024',
    '-use_wallclock_as_timestamps', '1',
    '-f', 'f32le', '-ar', '48000', '-ac', '2',
    '-i', 'pipe:3',
    '-map', '0:v', '-map', '1:a',
    '-fps_mode', 'cfr', '-r', String(o.fps),
    ...encoderArgs(o.encoder, o.fps, o.bitrate),
    '-c:a', 'aac', '-b:a', `${o.audioBitrate ?? 160}k`, '-ar', '48000', '-ac', '2',
    '-af', 'aresample=async=1000',
    '-f', 'flv', '-flvflags', 'no_duration_filesize',
    o.url,
  ];
}

/** 서버 주소 + 스트림 키 → 보낼 주소 (백업 서버 주소의 ?backup=1은 키 뒤로) */
export function rtmpUrl(server: string, key: string): string {
  const [base, query] = server.split('?');
  return `${base.replace(/\/+$/, '')}/${key.trim()}${query ? `?${query}` : ''}`;
}

export interface EngineStats {
  /** 지금까지 보낸 프레임 */
  frame: number;
  fps: number;
  /** 실제 보낸 비트레이트 (kbps, 영상+소리) */
  kbps: number;
  /** ffmpeg가 버린 프레임 */
  dropped: number;
  /** 인코딩 속도 (1.0 = 실시간) */
  speed: number;
}

/** -progress 출력(key=value 줄)에서 한 묶음(progress=… 까지)씩 읽는다. 남은 글자는 돌려준다 */
export function parseProgress(buffer: string): { stats: EngineStats[]; rest: string } {
  const stats: EngineStats[] = [];
  let cur: Record<string, string> = {};
  const lines = buffer.split('\n');
  const rest = lines.pop() ?? '';
  for (const raw of lines) {
    const line = raw.trim();
    const i = line.indexOf('=');
    if (i < 0) continue;
    const k = line.slice(0, i);
    const v = line.slice(i + 1).trim();
    cur[k] = v;
    if (k === 'progress') {
      stats.push({
        frame: Number(cur.frame) || 0,
        fps: Math.round(Number(cur.fps) || 0),
        kbps: Math.round(parseFloat(cur.bitrate) || 0),
        dropped: Number(cur.drop_frames) || 0,
        speed: parseFloat(cur.speed) || 0,
      });
      cur = {};
    }
  }
  // 아직 progress= 를 못 받은 줄은 다음 번에 다시 읽도록 되돌린다
  const pending = Object.entries(cur).map(([k, v]) => `${k}=${v}`);
  return { stats, rest: [...pending, rest].filter(Boolean).join('\n') };
}

/** 기록·오류 문구에서 스트림 키를 가린다 */
export function maskKey(text: string, key: string): string {
  const k = key.trim();
  return k.length >= 4 ? text.split(k).join(`${k.slice(0, 2)}…(가림)`) : text;
}

/** ffmpeg 오류 출력 → 사람이 읽을 안내 */
export function explainFfmpegError(stderr: string): string {
  const s = stderr.toLowerCase();
  if (/connection refused|failed to connect|network is unreachable|could not resolve|name or service not known|no route to host/.test(s)) return '유튜브 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.';
  if (/broken pipe|connection reset|end of file|input\/output error|error writing trailer/.test(s)) return '유튜브와 연결이 끊겼습니다. 스트림 키가 맞는지, 유튜브 라이브 스트리밍이 사용 설정돼 있는지 확인해 주세요.';
  if (/unknown encoder|cannot load|no device available|device creation failed|error initializing output stream|could not open encoder|mfx|qsv/.test(s)) return '영상 인코더를 시작하지 못했습니다. 송출 설정에서 인코더를 [자동] 또는 다른 것으로 바꿔 보세요.';
  return '송출이 멈췄습니다.';
}
