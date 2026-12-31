// 투네이션 서버(개발 서버 dev.toon.at 등) 연동 1단계: 응답 → 리모컨 상태 변환과 명령 매핑 (순수 함수, 테스트 가능).
// 기존 설치형 리모컨(toonation-controller 1.66.0)을 분석해 확인한 규칙을 그대로 옮겼다 (docs/analysis/기존-설치형-리모컨-분석.md).
// 통신 자체는 설치형 메인 프로세스(electron/server/)가 하고, 여기는 순수 함수와 주고받는 모양(타입)만 둔다.
// 쓰는 곳: 서버 백엔드(serverBackend.ts, server/*.ts), 설치형 메인 프로세스(electron/server/), 로그인·설정 화면.
// 차례: 경로 → 값 변환 → 후원(알림 목록·웹소켓) → 리모컨 설정(받기·remote 패킷) → 접속·로그인 세션 → 메인 프로세스와 주고받는 모양 → 공지·배너 → 재생 중인 알림 맞추기
// 2단계 위젯(대기 후원·투표·크루·뽑기·투네애드·게임)의 변환은 serverWidgets.ts에 있다.
import type { AlertKey, Donation, DonationKind, QuickKind, ServerRef, UsageKey, VolumeKey } from '../types';
import { maskAccount } from './toonation';
import { num, str } from './parse';

/**
 * API 경로 (기존 앱 renderer의 엔드포인트 표). {hash} = 로그인 세션의 알림창 해시.
 * 서버 주소(호스트)와 로그인 경로는 설치형 쪽 electron/server/endpoints.ts에 모여 있다.
 */
export const PATHS = {
  alertList: '/service/alertlist/{hash}',
  blockList: '/service/blocklist/{hash}',
  notice: '/service/notice',
  remoteConfig: '/dapi/v2/configure/streamer/fetch/controller_conf/{hash}',
  switchAlert: '/streamer/submit/alert/switch/{hash}',
  volumeSet: '/streamer/submit/alert/volume/{hash}',
  alertSkip: '/streamer/submit/alert/cancel/{hash}',
  paintingSkip: '/streamer/submit/painting/cancel/{hash}',
  rouletteV2Skip: '/streamer/submit/roulette_v2/cancel/{hash}',
  replay: '/streamer/submit/alert/replay/{hash}/{type}',
  blockDonator: '/service/block/donator/{hash}?block={block}&acc={acc}',
} as const;

export function fillPath(path: string, vars: Record<string, string | number>): string {
  return path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(String(vars[k] ?? '')));
}

// ------------------------------------------------------------------ 값 변환

/** 서버 시간은 .NET 틱(1/10,000ms, 0001-01-01 기준) */
const TICK_EPOCH = 621355968e9;
export function tickToMs(tick: string | number | undefined): number {
  const n = typeof tick === 'string' ? parseInt(tick, 10) : tick;
  if (!n || !Number.isFinite(n)) return Date.now();
  // 이미 밀리초(13자리 이하)면 그대로
  if (n < 1e14) return n;
  return Math.floor((n - TICK_EPOCH) / 1e4);
}

/** 이름·메시지의 특수문자 표기($0~$7)를 되돌린다 */
export function decodeText(s: unknown): string {
  if (typeof s !== 'string') return '';
  return s
    .replace(/\$7/g, ';')
    .replace(/\$6/g, '\\')
    .replace(/\$5/g, '"')
    .replace(/\$4/g, "'")
    .replace(/\$3/g, '&')
    .replace(/\$2/g, '>')
    .replace(/\$1/g, '<')
    .replace(/\$0/g, '$');
}

/** replay_data(base64url) → JSON 글자. 읽지 못하면 '' */
function replayText(raw: string): string {
  try {
    const b64 = raw.replace(/[-_]/g, (c) => (c === '-' ? '+' : '/')).replace(/[^A-Za-z0-9+/]/g, '');
    return typeof atob === 'function' ? new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))) : Buffer.from(b64, 'base64').toString('utf-8');
  } catch {
    return '';
  }
}

/** replay_data = base64url(JSON) */
export function decodeReplayData(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw !== 'string') return null;
  try {
    const v = JSON.parse(replayText(raw));
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

/**
 * 시각 키(18자리 .NET 틱)를 글자 그대로. 2^53을 넘는 숫자는 JSON으로 읽힐 때 이미 끝자리가 바뀌었으므로 쓰지 않는다
 * (예: 639319697403044183 → "639319697403044200"이 되어 다시 재생·거절·결과 알림이 다른 후원을 가리킨다)
 */
export function exactTime(v: unknown): string | undefined {
  if (typeof v === 'string') return v.trim() || undefined;
  if (typeof v === 'number' && Number.isSafeInteger(v)) return String(v);
  return undefined;
}

/** replay_data 안의 donate_time. 파싱한 숫자 대신 원본 글자에서 꺼낸다 (electron/alertboxMirror.ts와 같은 방법) */
export function replayDonateTime(raw: unknown): string | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'object') return exactTime((raw as Record<string, unknown>).donate_time);
  if (typeof raw !== 'string') return undefined;
  return /"donate_time"\s*:\s*"?(\d+)/.exec(replayText(raw))?.[1];
}


// ------------------------------------------------------------------ 후원 (종류 · 알림 목록 · 웹소켓 알림 → 리스트 행)

/** 후원 종류 code_ex (기존 앱 LU 표) → 리모컨 종류 */
const CODE_EX_KIND: Record<number, DonationKind> = {
  100: 'text', 111: 'text', 112: 'text',
  200: 'voice', 300: 'video', 400: 'video', 500: 'mini', 600: 'gift', 601: 'gift',
  700: 'roulette', 701: 'draw', 800: 'wishlist', 900: 'vote', 1100: 'drawing', 1200: 'luckybox',
  1301: 'play', 1302: 'play', 1303: 'play', 1400: 'signature', 1500: 'game', 1600: 'crew',
  1010: 'twitchFollow', 1020: 'twitchSubscribe', 1030: 'twitchRaid', 1031: 'twitchRaid', 1032: 'twitchGiftSubCount', 1033: 'twitchGiftSub', 1040: 'twitchBits',
  1110: 'ytSubscribe', 1120: 'ytSuperchat', 1130: 'ytMembership',
  2020: 'chzzkSubscribe', 2040: 'chzzkCheese', 2100: 'creatorTts', 2200: 'quest', 2201: 'quest',
};

/** 웹소켓 알림 code (기존 앱 kU 표) → 리모컨 종류. code_ex가 없을 때 쓴다 */
const ALERT_CODE_KIND: Record<number, DonationKind> = {
  101: 'text', 102: 'twitchSubscribe', 103: 'twitchFollow', 104: 'twitchRaid', 107: 'twitchBits', 113: 'twitchRaid',
  114: 'twitchGiftSubCount', 115: 'twitchGiftSub', 108: 'ytSubscribe', 109: 'ytSuperchat', 110: 'ytMembership',
  123: 'creatorTts', 124: 'drawing', 140: 'chzzkSubscribe', 141: 'chzzkCheese',
};
export const ALERT_CODES = Object.keys(ALERT_CODE_KIND).map(Number);

export function kindOf(codeEx: unknown, code?: unknown): DonationKind {
  const ex = num(codeEx, NaN);
  if (CODE_EX_KIND[ex]) return CODE_EX_KIND[ex];
  return ALERT_CODE_KIND[num(code, NaN)] ?? 'text';
}

/** 다시 재생 요청의 type: 플랫폼 알림(트위치·유튜브·크리에이터TTS·럭키박스)은 2, 그 밖은 1 (기존 앱 규칙) */
const REPLAY_TYPE2_EX = [1010, 1020, 1030, 1040, 1031, 1032, 1033, 1110, 1120, 1130, 2100, 1200];
const REPLAY_TYPE2_CODE = [101, 103, 104, 113, 114, 115, 102, 107, 110, 108, 109, 140, 141];
export function replayTypeOf(replay: Record<string, unknown> | null): 1 | 2 | null {
  if (!replay) return 1;
  const ex = num(replay.code_ex, NaN);
  if (Number.isFinite(ex) && ex) {
    if (ex === 2200 || ex === 2201) return null; // 퀘스트 현상금은 다시 재생 없음
    return REPLAY_TYPE2_EX.includes(ex) ? 2 : 1;
  }
  return REPLAY_TYPE2_CODE.includes(num(replay.code, NaN)) ? 2 : 1;
}

function videoExtra(replay: Record<string, unknown> | null, content?: Record<string, unknown>): Partial<Donation> {
  const v = (replay?.video_info ?? content?.video_info) as Record<string, unknown> | undefined;
  if (!v || typeof v !== 'object') return {};
  const t = v.thumbnail;
  const thumbnail = t && typeof t === 'object' ? str((t as Record<string, unknown>).medium) : str(t);
  const type = str(v.type) ?? 'youtube';
  // 유튜브는 영상 ID(v)로 온다. 재생 구간은 replay_data의 video_begin·video_length (기존 앱 미리보기와 같다)
  const id = str(v.v) ?? str(v.id);
  const url = str(v.url) ?? str(v.link) ?? (type !== 'twitch' && id ? `https://www.youtube.com/watch?v=${id}` : undefined);
  const begin = num(replay?.video_begin, NaN);
  const length = num(replay?.video_length, NaN);
  const out: Partial<Donation> = { title: str(v.title) ?? '', thumbnail: thumbnail || (type !== 'twitch' && id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : undefined), platform: type === 'twitch' ? 'Twitch' : 'Youtube', url };
  if (Number.isFinite(begin)) out.start = begin;
  if (Number.isFinite(begin) && Number.isFinite(length) && length > 0) out.end = begin + length;
  return out;
}

/** 크루 후원 내용: "[멤버] 메시지". 서버 메시지에 이미 [멤버]가 붙어 오기도 해서, 그때는 다시 붙이지 않는다 (2.17.22) */
export function crewText(crew: unknown, message: string): string {
  const member = str((crew as { memberName?: unknown } | undefined)?.memberName);
  if (!member || message.startsWith(`[${member}]`)) return message;
  return `[${member}] ${message}`.trim();
}

function build(o: {
  timeRaw: string;
  time: number;
  codeEx: unknown;
  code: unknown;
  cash: unknown;
  name: unknown;
  acc: unknown;
  message: unknown;
  replay: Record<string, unknown> | null;
  content?: Record<string, unknown>;
  decode: boolean;
}): Donation & { server: ServerRef } {
  const kind = kindOf(o.codeEx, o.code);
  const acc = str(o.acc) ?? '';
  const nickname = (o.decode ? decodeText(o.name) : str(o.name)) || '익명';
  const message = o.decode ? decodeText(o.message) : str(o.message) ?? '';
  const text = kind === 'crew' ? crewText(o.content?.crew ?? o.replay?.crew, message) : message;
  const d: Donation & { server: ServerRef } = {
    id: `srv-${o.timeRaw || o.time}-${acc || nickname}`,
    kind,
    donorId: acc ? `acc:${acc}` : `nick:${nickname}`,
    nickname,
    account: maskAccount(acc),
    cash: num(o.cash),
    createdAt: o.time,
    text: text || undefined,
    server: { time: o.timeRaw, replay: replayTypeOf(o.replay ?? { code_ex: o.codeEx, code: o.code }), code: num(o.codeEx || o.code), acc, rawName: str(o.name) },
  };
  if (kind === 'video') Object.assign(d, videoExtra(o.replay, o.content));
  if (kind === 'vote') {
    const v = o.replay?.voting as { hash?: unknown; value?: unknown } | undefined;
    if (v && str(v.hash)) d.server.vote = { hash: str(v.hash)!, value: num(v.value) };
  }
  if (kind === 'drawing') {
    const p = o.replay?.painting as Record<string, unknown> | undefined;
    if (p) d.title = str(p.painting_title);
  }
  // 벽지 카드 이미지 (기존 앱 imagePath·extraPathType이 보는 값 + 시그니처 이미지)
  const w = wallImageOf(o.replay, d.server.code);
  if (w) d.server.wall = w;
  return d;
}

/**
 * 벽지 카드 이미지 정보. 기존 앱은 replay_data.extra_image만 썼는데, 개발 서버의 시그니처 후원은 이 값 없이
 * signature.Signatures[0]에 이미지가 있어 모든 카드가 기본 이미지로 보였다 → 시그니처 이미지도 찾는다.
 * fields: 이미지 관련 원본 값 (벽지 등록할 때 연동 기록에 남겨 원인을 확인한다)
 */
export function wallImageOf(replay: Record<string, unknown> | null | undefined, code: number): ServerRef['wall'] | undefined {
  if (!replay) return undefined;
  const crew = replay.crew as { crew_donation_type?: unknown; signature?: { Signatures?: unknown } } | undefined;
  const sigList = (replay.signature as { Signatures?: unknown } | undefined)?.Signatures ?? crew?.signature?.Signatures;
  const sig0 = Array.isArray(sigList) ? (sigList[0] as Record<string, unknown> | undefined) : undefined;
  const sigRaw = sig0 ? (['Thumbnail', 'thumbnail', 'Image', 'image', 'ImagePath', 'Path', 'Hash', 'hash'].map((k) => str(sig0[k])).find(Boolean) ?? '') : '';
  const extraImage = str(replay.extra_image) || undefined;
  const signatureImage = imageHash(sigRaw) || undefined;
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(replay)) if (/image|signature|thumb/i.test(k)) fields[k] = v;
  if (crew?.signature) fields['crew.signature'] = crew.signature;
  const hasFields = Object.keys(fields).length > 0;
  if (!extraImage && !signatureImage && !crew && !sig0 && !hasFields) return undefined;
  return {
    extraImage,
    signatureImage,
    signatureNoThumb: code === 1400 && !sigRaw,
    crewSignature: crew?.crew_donation_type === 'SIGNATURE',
    fields: hasFields ? JSON.stringify(fields).slice(0, 1500) : undefined,
  };
}

/** 이미지 값 → 업로드 hash (주소면 마지막 경로에서 확장자를 뺀 이름) */
function imageHash(v: string): string {
  if (!v) return '';
  if (!/[/:]/.test(v)) return v.replace(/\.img$/, '');
  const last = v.split('?')[0].split('/').filter(Boolean).pop() ?? '';
  return last.replace(/\.[a-z0-9]+$/i, '');
}

/** GET /service/alertlist/{hash} 의 list 항목 하나 */
export function alertItemToDonation(item: Record<string, unknown>): Donation & { server: ServerRef } {
  const replay = decodeReplayData(item.replay_data);
  const timeRaw = exactTime(item.time) ?? replayDonateTime(item.replay_data) ?? '';
  return build({
    timeRaw,
    // 표시 시각은 밀리초면 되므로 반올림된 숫자여도 쓴다
    time: tickToMs(typeof item.time === 'number' ? item.time : timeRaw),
    codeEx: item.alert_type,
    code: replay?.code,
    cash: item.cash,
    name: item.name,
    acc: item.acc,
    message: item.message,
    replay,
    decode: true,
  });
}

export function alertListToDonations(res: unknown): Donation[] {
  const list = (res as { list?: unknown })?.list;
  if (!Array.isArray(list)) return [];
  return list.filter((x) => x && typeof x === 'object').map((x) => alertItemToDonation(x as Record<string, unknown>));
}

export interface SocketMessage {
  code?: number;
  code_ex?: number;
  time?: string | number;
  donate_time?: string | number;
  content?: Record<string, unknown>;
  replay_data?: string;
  remote?: unknown;
  remote_sync?: unknown;
  value?: unknown;
  intercept?: number;
  [k: string]: unknown;
}

/** 웹소켓 알림 메시지 → 후원. 알림(content 있음)이 아니거나 퀘스트·럭키박스·플레이 진행 메시지면 null */
export function socketToDonation(msg: SocketMessage): (Donation & { server: ServerRef }) | null {
  const c = msg.content;
  if (!c || typeof c !== 'object' || 'remote' in msg || 'remote_sync' in msg || 'voting' in msg) return null;
  if ('luckybox' in c || 'playbox' in c || 'game' in c || 'toonad' in c) return null;
  const code = num(msg.code, NaN);
  const codeEx = num(msg.code_ex, NaN);
  if (!ALERT_CODES.includes(code) && !CODE_EX_KIND[codeEx]) return null;
  const replay = decodeReplayData(msg.replay_data);
  // 요청(다시 재생·거절·결과 알림)과 id에 쓰는 시각은 글자 그대로인 값만 쓴다
  const timeRaw = exactTime(msg.donate_time) ?? replayDonateTime(msg.replay_data) ?? exactTime(msg.time) ?? '';
  // 표시 시각은 밀리초면 되므로 반올림된 숫자여도 쓴다
  const created = [msg.time, timeRaw, msg.donate_time].find((v) => (typeof v === 'string' && v) || typeof v === 'number');
  const decode = c.message_ver === 2;
  const cash = code === 141 ? c.count : c.amount;
  return build({
    timeRaw,
    time: created !== undefined ? tickToMs(created as string | number) : Date.now(),
    codeEx: msg.code_ex,
    code,
    cash,
    name: c.name,
    acc: c.account,
    message: c.message,
    replay,
    content: c,
    decode,
  });
}

// ------------------------------------------------------------------ 리모컨 설정 (controller_conf)

/** 볼륨: 리모컨 키 → 서버 키 (요청 type은 `${서버 키}_volume`) */
export const VOLUME_FIELD: Record<VolumeKey, string> = {
  tts: 'tts',
  video: 'video',
  voice: 'recorder',
  roulette: 'roulette',
  luckybox: 'luckybox',
  play: 'playbox',
  draw: 'roulette_v2',
};

/** 후원 사용 위젯: 리모컨 키 → 서버 enabled_* (룰렛은 룰렛·뽑기(v2) 두 값을 함께 바꾼다) */
export const USAGE_FIELDS: Record<UsageKey, string[]> = {
  text: ['enabled_tts'],
  mini: ['enabled_mini'],
  voice: ['enabled_recorder'],
  video: ['enabled_mediashare'],
  roulette: ['enabled_roulette', 'enabled_roulette_v2'],
  quest: ['enabled_quest'],
  drawing: ['enabled_painting'],
  gift: ['enabled_gift'],
  luckybox: ['enabled_luckybox'],
  play: ['enabled_playbox'],
  signature: ['enabled_signature'],
  game: ['enabled_game'],
  wishlist: ['enabled_wishlist'],
  vote: ['enabled_voting'],
  crew: ['enabled_crew'],
};

/** 알림 설정 위젯: 리모컨 키 → 서버 키 */
export const ALERT_FIELD: Record<AlertKey, string> = {
  toonation: 'donation',
  toneAd: 'advertise_alert',
  ytSuperchat: 'youtube_schat',
  ytMembership: 'youtube_sponsor',
  chzzkCheese: 'chzzk_donation',
  chzzkSubscribe: 'chzzk_subs',
  twitchBits: 'twitch_cheer',
  twitchSubscribe: 'twitch_subs',
  twitchGiftSub: 'twitch_subgiftone',
  twitchGiftSubCount: 'twitch_subgift',
  twitchRaid: 'twitch_raid',
  twitchFollow: 'twitch_follow',
  twitchHost: 'twitch_host',
  ytSubscribe: 'youtube_subs',
};

/** 퀵 제어: 일시정지 type, 건너뛰기 경로 */
export const PAUSE_TYPE: Record<QuickKind, string> = { alert: 'alert_pause', drawing: 'painting_pause', draw: 'roulette_v2_pause' };
export const SKIP_PATH: Record<QuickKind, string> = { alert: PATHS.alertSkip, drawing: PATHS.paintingSkip, draw: PATHS.rouletteV2Skip };

/** 서버 설정과 맞물리는 리모컨 상태 (state/data.ts RemoteData의 일부. 설치형 메인 프로세스도 이 파일을 쓰므로 직접 import하지 않는다) */
export interface ControlState {
  paused: Record<QuickKind, boolean>;
  volume: Record<VolumeKey, number>;
  usageMaster: boolean;
  usage: Record<UsageKey, boolean>;
  alerts: Record<AlertKey, boolean>;
  video: { autoplay: boolean; audioOnly: boolean };
}
type ConfigPatch = Partial<ControlState>;

/** GET controller_conf 응답(data) → 리모컨 상태. 응답에 없는 값은 현재 값을 유지한다 */
export function configToState(res: unknown, cur: ControlState): ConfigPatch {
  const e = ((res as { data?: unknown })?.data ?? res) as Record<string, unknown> | undefined;
  if (!e || typeof e !== 'object') return {};
  const has = (k: string) => k in e;
  const bool = (k: string, fallback: boolean) => (has(k) ? !!e[k] : fallback);
  const volume = { ...cur.volume };
  for (const [key, field] of Object.entries(VOLUME_FIELD) as [VolumeKey, string][]) {
    if (has(`${field}_volume`)) volume[key] = Math.max(0, Math.min(100, num(e[`${field}_volume`], volume[key])));
  }
  const usage = { ...cur.usage };
  for (const [key, fields] of Object.entries(USAGE_FIELDS) as [UsageKey, string[]][]) {
    const known = fields.filter(has);
    if (known.length) usage[key] = known.some((f) => !!e[f]);
  }
  const alerts = { ...cur.alerts };
  for (const [key, field] of Object.entries(ALERT_FIELD) as [AlertKey, string][]) alerts[key] = bool(field, alerts[key]);
  return {
    volume,
    usage,
    alerts,
    usageMaster: has('disabled_donation') ? !e.disabled_donation : cur.usageMaster,
    paused: {
      alert: bool('alert_pause', cur.paused.alert),
      drawing: bool('painting_pause', cur.paused.drawing),
      draw: bool('roulette_v2_pause', cur.paused.draw),
    },
    video: { autoplay: bool('video_autoplay', cur.video.autoplay), audioOnly: bool('video_hide', cur.video.audioOnly) },
  };
}

// ------------------------------------------------------------------ 다른 기기·크리에이터 페이지에서 바뀐 설정 (웹소켓 remote 패킷)

const REMOTE_VOLUME: Record<number, VolumeKey> = { 204: 'video', 208: 'voice', 209: 'roulette', 210: 'tts', 219: 'luckybox', 259: 'play', 410: 'draw' };
const REMOTE_ALERT: Record<number, AlertKey> = {
  211: 'toonation', 212: 'twitchSubscribe', 213: 'twitchFollow', 214: 'twitchHost', 221: 'ytSubscribe', 215: 'twitchBits', 216: 'twitchRaid', 217: 'twitchGiftSubCount', 218: 'twitchGiftSub',
  222: 'ytSuperchat', 223: 'ytMembership', 460: 'chzzkSubscribe', 461: 'chzzkCheese', 472: 'toneAd',
};
const REMOTE_USAGE: Record<number, UsageKey> = {
  231: 'text', 232: 'voice', 233: 'mini', 240: 'video', 241: 'roulette', 400: 'roulette', 238: 'quest', 243: 'drawing', 242: 'gift',
  310: 'luckybox', 250: 'play', 482: 'signature', 1001: 'game', 1002: 'crew', 236: 'wishlist', 237: 'vote',
};
/** 설정 변경 알림이 아닌 원격 명령 */
export const REMOTE_CANCEL = 201;

/** remote 패킷 { code, value } → 상태 패치. 알 수 없는 코드면 null */
export function remotePacketToState(code: number, value: unknown, cur: ControlState): ConfigPatch | null {
  const on = !!value;
  if (REMOTE_VOLUME[code]) return { volume: { ...cur.volume, [REMOTE_VOLUME[code]]: Math.max(0, Math.min(100, num(value, cur.volume[REMOTE_VOLUME[code]]))) } };
  if (REMOTE_ALERT[code]) return { alerts: { ...cur.alerts, [REMOTE_ALERT[code]]: on } };
  if (REMOTE_USAGE[code]) return { usage: { ...cur.usage, [REMOTE_USAGE[code]]: on } };
  switch (code) {
    case 206:
      return { paused: { ...cur.paused, alert: on } };
    case 245:
      return { paused: { ...cur.paused, drawing: on } };
    case 412:
      return { paused: { ...cur.paused, draw: on } };
    case 230:
      return { usageMaster: !on };
    case 249:
      return { video: { ...cur.video, autoplay: on } };
    case 207:
      return { video: { ...cur.video, audioOnly: on } };
    default:
      return null;
  }
}

// ------------------------------------------------------------------ 접속 · 로그인 세션 (설치형 메인 프로세스와 로그인 화면이 쓴다)

/** 웹소켓 종료 코드 */
export const CLOSE_REASON: Record<number, string> = {
  4001: '다른 곳에서 로그아웃되었습니다.',
  4002: '탈퇴한 계정입니다.',
  4003: 'SNS 계정 연결이 해제되었습니다.',
};

/** 웹소켓 접속 주소: wss://호스트/base64(JSON{auth: 알림창 해시, service}) */
export function socketUrl(wsBase: string, hash: string): string {
  const json = JSON.stringify({ auth: hash, service: 'alertcontroller' });
  const b64 = typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(json))) : Buffer.from(json).toString('base64');
  return `${wsBase.replace(/\/+$/, '')}/${b64}`;
}

/** 웹 리모컨 페이지 등에서 웹소켓 주소를 찾는다 (외부 플랫폼 주소는 제외) */
export function findSocketBase(html: string): string | null {
  const found = html.match(/wss:\/\/[a-z0-9.-]+(?::\d+)?/gi) ?? [];
  const ok = found.filter((u) => /toon|toona/i.test(u) && !/twitch|youtube|chzzk|naver/i.test(u));
  return ok[0] ?? null;
}

/** 로그인 세션 응답(/service/login/session)을 정리한다 */
export interface ServerSession {
  hash: string;
  linktag?: string;
  jwt?: string;
  /** apikey: 2.6.x까지의 API 키 로그인 (이전에 저장된 세션 호환용) */
  method: 'web' | 'apikey' | 'controller' | 'password';
  /** 연결된 방송 채널 (채팅 연결에 쓴다): 트위치 로그인 이름, 치지직 채널 ID, 유튜브 채널 ID */
  channels?: { twitch?: string; chzzk?: string; youtube?: string };
}

/** 연결 계정 응답 → 방송 채널 (1 트위치, 2 구글, 8 네이버/치지직) */
export function channelsFrom(res: unknown): NonNullable<ServerSession['channels']> {
  const list = (res as { linked_accounts?: unknown } | null)?.linked_accounts;
  const out: NonNullable<ServerSession['channels']> = {};
  if (!Array.isArray(list)) return out;
  for (const a of list as { type?: unknown; account?: unknown }[]) {
    const acc = str(a?.account) ?? '';
    const type = num(a?.type, 0);
    if (type === 1) out.twitch = /twitch\.tv\/([^/?#]+)/.exec(acc)?.[1]?.toLowerCase() ?? (acc && !acc.includes('/') ? acc.toLowerCase() : undefined);
    if (type === 2) out.youtube = /channel\/([^/?#]+)/.exec(acc)?.[1];
    if (type === 8) out.chzzk = /(?:channel|live)\/([^/?#]+)/.exec(acc)?.[1] ?? (/^[0-9a-f]{32}$/.test(acc) ? acc : undefined);
  }
  return out;
}

export function parseLoginSession(res: unknown): ServerSession | null {
  if (!res || typeof res !== 'object') return null;
  const r = res as Record<string, unknown>;
  const hash = str(r.hash);
  if (!hash) return null;
  return { hash, linktag: str(r.linktag), jwt: str(r.toonnation_api_jwt), method: 'web' };
}

/**
 * 웹 리모컨 주소(https://<서버>/widget/controller/<알림창 해시>)에서 서버 주소와 해시를 꺼낸다.
 * 이 해시는 로그인 후 받는 세션 해시와 같은 값이다 (기존 앱의 API 키 로그인도 이 주소에서 해시를 꺼낸다).
 */
export function parseControllerUrl(input: string): { host: string; hash: string } | null {
  const s = input.trim();
  let u: URL;
  try {
    u = new URL(/^https?:\/\//.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const hash = /^\/widget\/controller\/([A-Za-z0-9_-]{8,})\/?$/.exec(u.pathname)?.[1];
  return hash ? { host: `${u.protocol}//${u.host}`, hash } : null;
}

/** 운영 서버면 true (조작이 실제 방송에 반영된다) */
export const isProductionHost = (host: string) => /^https:\/\/(www\.)?toon\.at$/.test(host);

/** 로그 기록에 남기기 전에 해시·토큰을 가린다 */
export function maskSecrets(text: string, secrets: (string | undefined)[]): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 6) out = out.split(s).join(`${s.slice(0, 3)}…(가림)`);
  return out;
}

// ------------------------------------------------------------------ 설치형 메인 프로세스와 주고받는 모양

export interface AlertboxPlayingInfo {
  /** 진단: 패킷의 맨 위 항목 이름들 */
  keys?: string;
  time: string;
  donateTime: string;
  replayData: string;
  code: number;
  codeEx: number;
  name: string;
  amount: number;
  codeName: string;
  /** 알림창이 이 알림을 받은 시각(ms, 이 PC 시계). 알림창 대기열에 들어올 때 리모컨이 표시해 둔다. 없으면 0 */
  arrivedAt?: number;
}
export type AlertboxStateInfo = { state: 'off' } | { state: 'loading' } | { state: 'ready' } | { state: 'error'; message: string };

export type ServerEvent =
  | { type: 'chat'; msg: import('../chat/engine').ChatMsg }
  | { type: 'chatStatus'; status: { platform: 'twitch' | 'chzzk'; state: 'connecting' | 'open' | 'error'; message?: string } }
  | { type: 'socket'; state: 'connecting' | 'open' | 'closed'; message?: string; url?: string }
  | { type: 'message'; data: unknown }
  | { type: 'forceLogout'; message: string }
  /** 통합 알림창이 지금 재생 중인 알림 (null = 재생 중인 알림 없음) */
  | { type: 'alertboxPlaying'; playing: AlertboxPlayingInfo | null }
  | { type: 'alertboxState'; state: AlertboxStateInfo }
  /** 웹 로그인 창: 로그인을 마치고 창을 숨긴 채 로그인 정보를 확인하는 중(checking) / 다시 로그인 창을 쓰는 중(waiting) */
  | { type: 'loginCheck'; state: 'checking' | 'waiting' };

export interface ServerInfo {
  host: string;
  wsBase: string;
  /** 통합 API 주소 (직접 지정한 값, 비면 apiDefault 사용) */
  apiHost: string;
  apiDefault: string;
  /** 로그인 토큰(JWT)이 있는지. 웹 리모컨 주소 연결에는 없다 */
  hasToken: boolean;
  /** 연결된 방송 채널 (채팅 연결용) */
  channels: NonNullable<ServerSession['channels']>;
  loggedIn: boolean;
  method?: ServerSession['method'];
  linktag?: string;
}

export interface HttpResult {
  status: number;
  body: unknown;
}

export type ServerFetch = 'alertList' | 'remoteConfig' | 'blockList' | 'notice';

export type ServerCommand =
  | { name: 'pause'; type: string; on: boolean }
  | { name: 'skip'; path: string }
  | { name: 'replay'; time: string; replayType: number }
  | { name: 'volume'; type: string; value: number }
  | { name: 'switch'; type: string; on: boolean }
  | { name: 'block'; acc: string; on: boolean };

/** 2단계 위젯의 범용 요청. base: 'site' = 서버 주소(toon.at), 'api' = 통합 API 주소 */
export interface ServerCall {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  base?: 'site' | 'api';
  path: string;
  vars?: Record<string, string | number>;
  /** 폼 전송 (기존 앱의 api.post, qs 방식) */
  form?: Record<string, unknown>;
  /** JSON 전송 (기존 앱의 api.post.json / api.put.json) */
  json?: unknown;
  /** 응답을 파일로 저장 (기본 파일 이름) */
  download?: string;
}

export type LoginResult = { ok: true } | { ok: false; error: string };

// ------------------------------------------------------------------ 공지 (GET /service/notice, 기존 앱 RequestNotice)

export interface ServerNotice {
  id: string;
  title: string;
  url: string;
  createdAt: number;
}

/**
 * GET /service/notice → 공지 목록. 기존 앱은 응답(배열)의 첫 항목 {time, date, title, link}을 상단(하단 바) 공지로 보여 주고
 * 누르면 link를 열었다. 리모컨은 첫 항목을 상단 공지로, 전체를 알림(종) 목록으로 쓴다.
 */
export function noticesFrom(body: unknown, host: string): ServerNotice[] {
  const b = body as { list?: unknown; data?: unknown; notice?: unknown } | null;
  const list = Array.isArray(body) ? body : Array.isArray(b?.list) ? b.list : Array.isArray(b?.data) ? b.data : Array.isArray(b?.notice) ? b.notice : [];
  const base = host.replace(/\/$/, '');
  return (list as unknown[])
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((n) => {
      const title = decodeText(n.title ?? n.text ?? n.subject).trim();
      const raw = str(n.link) ?? str(n.url) ?? '';
      const url = raw.startsWith('/') ? `${base}${raw}` : raw;
      const createdAt = noticeTime(n.time, n.date);
      return { id: `${str(n.idx) ?? str(n.id) ?? ''}|${createdAt}|${title}`, title, url, createdAt };
    })
    .filter((n) => n.title);
}

/** time: 틱·밀리초·초 중 하나, 없으면 date('YYYY-MM-DD') */
function noticeTime(time: unknown, date: unknown): number {
  const t = typeof time === 'string' && /^\d+$/.test(time) ? Number(time) : typeof time === 'number' ? time : NaN;
  if (Number.isFinite(t) && t > 0) {
    if (t > 1e16) return tickToMs(String(time));
    if (t > 1e11) return t;
    return t * 1000;
  }
  const d = str(date) ?? (typeof time === 'string' ? time : undefined);
  const ms = d ? Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d}T00:00:00` : d.replace(' ', 'T')) : NaN;
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * GET /dapi/service/banner/get/list?area_name=… → 광고 팝업 이미지. 기존 앱(getServiceBannerList): code 200이면 data의 모든 키의 배열을
 * 이어 붙이고 image_path(이미지)·banner_link(누르면 새 창)만 쓴다. 정렬·필터 없음
 */
export function bannersFrom(body: unknown): { image: string; url: string }[] {
  const b = body as { code?: unknown; data?: unknown } | null;
  if (!b || Number(b.code) !== 200 || !b.data || typeof b.data !== 'object') return [];
  const groups = Array.isArray(b.data) ? [b.data] : Object.values(b.data as Record<string, unknown>);
  return groups
    .flatMap((g) => (Array.isArray(g) ? g : []))
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((x) => ({ image: str(x.image_path) ?? '', url: str(x.banner_link) ?? '' }))
    .filter((x) => x.image);
}

// ------------------------------------------------------------------ 재생 중인 알림 맞추기 (통합 알림창 → 후원 리스트 강조, server/playing.ts가 쓴다)

/** 시각 키 비교: 18자리 틱은 JSON 숫자로 읽히면 끝자리가 바뀌므로, 둘 다 숫자면 같은 double인지 본다 */
export function sameTimeKey(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  return /^\d{12,}$/.test(a) && /^\d{12,}$/.test(b) && Number(a) === Number(b);
}

/** 통합 알림창이 재생 중인 알림 → 시각 키가 같은 후원 id (패킷에 시각이 있을 때만) */
export function playingDonationId(p: AlertboxPlayingInfo, donations: { id: string; server?: { time: string } }[]): string | null {
  const keys = [p.donateTime, replayDonateTime(p.replayData) ?? '', p.time].filter(Boolean);
  for (const k of keys) {
    const d = donations.find((x) => x.server?.time && sameTimeKey(x.server.time, k));
    if (d) return d.id;
  }
  return null;
}

type QueueDonation = { id: string; nickname?: string; cash?: number; server?: { code?: number; rawName?: string } };

/** 알림창이 재생하는 알림과 같은 후원인지: 알림 종류(code_ex, 없으면 code)·후원자·금액 */
export function sameAlert(d: QueueDonation, p: AlertboxPlayingInfo): boolean {
  if (!d.server) return false;
  // 플랫폼 알림은 code_ex 없이 code만 온다 (후원의 server.code도 같은 규칙: code_ex || code). 같은 이름의 팔로우·비트가 섞이지 않게 비교한다
  const kind = p.codeEx || p.code;
  if (kind && d.server.code && d.server.code !== kind) return false;
  if (p.amount && d.cash !== p.amount) return false;
  return !p.name || d.server.rawName === p.name || d.nickname === p.name;
}

/**
 * 받은 순서로 맞추기: 실제 알림창이 받는 패킷에는 시각 등 후원을 구분할 값이 없다(2026-12-07 연동 기록:
 * 패킷 항목 code·code_ex·intercept·content·tryCount·confVersionOnQueue). 알림창과 리모컨은 같은 패킷을 같은 순서로 받고
 * 알림창은 받은 순서대로 재생하므로, 리모컨이 알림창을 연 뒤 실시간으로 받은 후원 줄(queue)에서 앞에서부터 같은 알림인 첫 후원을 고른다.
 * 그 앞의 후원은 알림창이 건너뛴 것(꺼 둔 알림 등)으로 보고 줄에서 뺀다. 못 찾으면 줄은 그대로 두고 null.
 */
export function matchFromQueue(queue: string[], donations: QueueDonation[], p: AlertboxPlayingInfo): { id: string | null; queue: string[] } {
  const byId = new Map(donations.map((d) => [d.id, d]));
  const i = queue.findIndex((id) => {
    const d = byId.get(id);
    return !!d && sameAlert(d, p);
  });
  return i < 0 ? { id: null, queue } : { id: queue[i], queue: queue.slice(i + 1) };
}

/** 알림창과 리모컨이 같은 알림을 받는 시각 차이 허용 범위 (같은 서버가 두 연결에 거의 동시에 보낸다) */
export const ARRIVAL_WINDOW_MS = 8000;

/**
 * 받은 시각으로 맞추기: 알림창이 지금 재생하는 알림을 받은 시각(arrivedAt)과 리모컨이 후원을 받은 시각이 가장 가까운,
 * 같은 알림(종류·후원자·금액)인 후원을 고른다. 받은 순서·건너뛴 개수에 기대지 않아, 같은 후원이 연달아 오고
 * 중간에 스킵(알림창은 아직 보여 주지 않은 다음 알림을 버리기도 한다)이 있어도 어긋나지 않는다.
 */
export function matchByArrival(arrivals: { id: string; at: number }[], donations: QueueDonation[], p: AlertboxPlayingInfo): string | null {
  if (!p.arrivedAt) return null;
  const byId = new Map(donations.map((d) => [d.id, d]));
  let best: string | null = null;
  let bestGap = ARRIVAL_WINDOW_MS + 1;
  for (const a of arrivals) {
    const gap = Math.abs(a.at - p.arrivedAt);
    if (gap >= bestGap) continue;
    const d = byId.get(a.id);
    if (d && sameAlert(d, p)) {
      best = a.id;
      bestGap = gap;
    }
  }
  return best;
}
