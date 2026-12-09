// 벽지 (기존 설치형 리모컨의 '벽지 관리창'을 옮김. 분석: docs/server/벽지.md)
// 벽지 = 후원 한 건을 카드로 만들어 방송 화면 위에 배치하는 기능. 리모컨은 배치 편집기이고,
// 디자인(conf: 레이아웃·글꼴·색·이미지 목록)은 크리에이터 페이지(/streamer/widget_wallpaper)에서 정한다.
// 이 파일은 서버 형식·이미지 주소·카드 이동/크기 계산·저장 요청 만들기 같은 순수 계산만 한다 (화면은 shell/Wallpaper.tsx, 테스트는 wallpaper.test.ts).
import type { Donation, DonationKind } from '../types';

/** 디자인 설정 (서버 conf). 리모컨은 읽기만 한다 */
export interface WallpaperConf {
  /** 0 기본, 1 말풍선, 2 콜라주 */
  layout: number;
  cash_font: string;
  cash_font_color: string;
  cash_font_border_color: string;
  /** 1이면 후원에 붙은 이미지를 먼저, 0이면 항상 custom_image_path */
  donation_image_first_type: number;
  text_message: string;
  text_box_color: string;
  text_font: string;
  text_font_color: string;
  custom_image_path: string;
  basic_image: number;
  wallpaper_image_list: { hash: string; image_idx: number }[];
  nickname_color: string;
  [k: string]: unknown;
}

/** 배치된 벽지 하나 (서버 필드 이름 그대로 — 모르는 필드도 그대로 돌려보낸다) */
export interface WallpaperItem {
  wall_paper_idx: number;
  donation_information: WallpaperDonationInfo;
  last_update_time: number;
  /** 이미지 업로드 hash. 비면 기본 이미지 */
  path: string;
  /** 이미지 폴더: 0 없음, 1 추가 알림 이미지, 2 벽지, 3 시그니처 */
  extra_path: number;
  position: { x_coordinate: number; y_coordinate: number };
  size: { width: number; height: number };
  is_changed?: boolean;
  is_deleted?: boolean;
  origin_idx?: number;
  offset?: number;
  [k: string]: unknown;
}

export interface WallpaperDonationInfo {
  donation_log_time: string | number;
  quest_log_time: string | number;
  roulette_v2_log_idx: string | number;
  alert_type: string;
  alert_type_raw: number | string;
  donation_amount: number;
  name: string;
}

/** 후원 리스트의 [벽지]로 보낸 후원. 벽지 창이 자기 디자인 설정으로 카드를 만든다 */
export interface WallpaperEntry {
  key: string;
  info: WallpaperDonationInfo;
  /** 후원에 붙은 이미지 (replay_data.extra_image) */
  extraImage?: string;
  /** 시그니처 이미지 (signature.Signatures[0]) — extra_image가 없을 때 쓴다 */
  signatureImage?: string;
  /** 시그니처 후원인데 썸네일이 없음 */
  signatureNoThumb?: boolean;
  /** 크루 후원의 시그니처 유형 */
  crewSignature?: boolean;
}

export interface WallpaperBoard {
  board_idx: number;
  disabled: boolean;
  conf: WallpaperConf;
  items: WallpaperItem[];
  /** 이미지 주소: 기본 이미지(서버 주소)와 업로드 이미지(CDN) */
  assets: WallpaperAssets;
  /** 크리에이터 페이지 벽지 위젯 설정 주소 */
  settingsUrl: string;
}

export interface WallpaperAssets {
  /** 기본 gif가 있는 서버 주소들 (앞에서부터 시도) */
  hosts: string[];
  /** 업로드 이미지 CDN 접두어들 (앞에서부터 시도) */
  cdns: string[];
}

export interface WallpaperSave {
  board_idx: number;
  disabled: 0 | 1;
  wallpapers: WallpaperItem[];
  add_wallpapers: WallpaperItem[];
}

export const DEFAULT_WALLPAPER_CONF: WallpaperConf = {
  layout: 0,
  cash_font: 'Jeju Gothic',
  cash_font_color: '#FFFFFF',
  cash_font_border_color: '#000000',
  donation_image_first_type: 1,
  text_message: '{name}님',
  text_box_color: '#000000',
  text_font: 'Jeju Gothic',
  text_font_color: '#519CFF',
  custom_image_path: '',
  basic_image: 1,
  wallpaper_image_list: [],
  nickname_color: '#519CFF',
};

/** 벽지에 넣을 수 있는 알림 종류 (기존 앱 Wallpaperable). 후원 캐시가 0보다 커야 한다 */
const WALLPAPERABLE = [100, 111, 112, 1200, 1301, 1302, 1303, 200, 300, 400, 500, 600, 601, 700, 701, 800, 900, 1100, 2000, 2201, 1400, 2200, 1600];

const ALERT_TYPE: Record<number, string> = {
  100: 'text',
  111: 'karaoke',
  112: 'karaoke',
  1200: 'luckybox',
  1301: 'playbox',
  1302: 'playbox',
  1303: 'playbox',
  200: 'recorder',
  300: 'mediashare',
  400: 'mediashare',
  500: 'mini',
  601: 'gift',
  700: 'roulette',
  701: 'roulette_v2',
  800: 'wishlist',
  900: 'voting',
  1100: 'painting',
  1400: 'signature',
  1600: 'crew',
};
const alertTypeOf = (code: number) => ALERT_TYPE[code] ?? 'text';

export const canWallpaper = (code: number, cash: number) => WALLPAPERABLE.includes(code) && cash > 0;

/** 후원 정보 (기존 앱 onAddWallpaper의 donation_information) */
function donationInfo(o: { code: number; alertType?: string; timeRaw: string | number; cash: number; name: string }): WallpaperDonationInfo {
  const type = o.alertType ?? alertTypeOf(o.code);
  return {
    donation_log_time: type === 'quest' ? 0 : o.timeRaw,
    quest_log_time: type === 'quest' ? o.timeRaw : 0,
    roulette_v2_log_idx: type === 'roulette_v2' ? o.timeRaw : 0,
    alert_type: type,
    alert_type_raw: o.code,
    donation_amount: o.cash,
    name: o.name,
  };
}

/**
 * 새 카드의 이미지 (path·extra_path). 기존 앱은 둘을 서로 다른 규칙으로 정해 폴더가 어긋나는 경우가 있어,
 * 여기서는 고른 이미지에 맞는 폴더를 함께 정한다.
 */
export function entryImage(e: Pick<WallpaperEntry, 'extraImage' | 'signatureImage' | 'signatureNoThumb' | 'crewSignature' | 'info'>, conf: WallpaperConf | null): { path: string; extra_path: number } {
  const code = Number(e.info.alert_type_raw);
  const signature = code === 1400 || (code === 1600 && !!e.crewSignature);
  // 후원 이미지: extra_image, 없으면 시그니처 이미지
  const own = e.extraImage ? { path: e.extraImage, extra_path: signature ? 3 : 1 } : signature && e.signatureImage ? { path: e.signatureImage, extra_path: 3 } : null;
  if (!conf) return own ?? { path: '', extra_path: 2 };
  const custom = { path: conf.custom_image_path ?? '', extra_path: 2 };
  if (Number(conf.donation_image_first_type) === 0) return custom;
  if (code === 1400 && e.signatureNoThumb && !own) return { path: '', extra_path: 2 };
  return own ?? custom;
}

const NEW_POSITION = { x_coordinate: 0.375, y_coordinate: 0.375 };
const NEW_SIZE = { width: 0.2, height: 0.22 };

/** 후원 → 새 카드 (가운데 근처, 너비 0.2 · 높이 0.22) */
export function itemFromEntry(e: WallpaperEntry, conf: WallpaperConf | null, now = Date.now(), seq = 0): WallpaperItem {
  return {
    wall_paper_idx: now + seq,
    donation_information: { ...e.info },
    last_update_time: now,
    ...entryImage(e, conf),
    position: { ...NEW_POSITION },
    size: { ...NEW_SIZE },
  };
}

/** 이미지 주소 후보 (앞에서부터 시도, 안 되면 다음 것) */
export function imageUrls(item: Pick<WallpaperItem, 'path' | 'extra_path'>, conf: WallpaperConf, assets: WallpaperAssets): string[] {
  const basic = assets.hosts.map((h) => `${h}/assets/images/toonation/wallpaper/default_${conf.basic_image || 1}.gif`);
  if (!item.path) return basic;
  const dir = item.extra_path === 1 ? '__special_extra_alert_img__' : item.extra_path === 3 ? '__signature__' : '__streamer_wall_paper__';
  // 시그니처는 웹 벽지창처럼 미리보기 이미지({hash}_thumb.img)를 먼저 쓴다 (원본은 영상일 수 있다)
  const names = dir === '__signature__' ? [`${item.path}_thumb.img`, `${item.path}.img`] : [`${item.path}.img`];
  return [...assets.cdns.flatMap((c) => names.map((n) => `${c}/${dir}/${n}`)), ...basic];
}

/** 업로드 이미지 썸네일 (이미지 바꾸기 창) */
export function uploadedUrls(hash: string, assets: WallpaperAssets): string[] {
  return assets.cdns.map((c) => `${c}/__streamer_wall_paper__/${hash}.img`);
}

/** 서버 주소에 맞는 이미지 주소. 개발·스테이징 서버의 업로드 이미지 위치는 확인되지 않아 운영 CDN도 함께 시도한다 */
export function wallpaperAssets(host: string): WallpaperAssets {
  const h = host.replace(/\/$/, '');
  const prodCdn = 'https://cache.cdn.toona.xyz/prod/uploaded';
  if (/\/\/(www\.)?toon\.at$/.test(h)) return { hosts: [h], cdns: [prodCdn] };
  // 개발 서버 업로드 이미지: dev.cdn.toona.xyz/dev/uploaded (2026-12-04 웹 벽지창의 이미지 주소로 확인). 스테이징은 같은 규칙으로 추정
  const env = /\/\/dev\./.test(h) ? 'dev' : /\/\/stg\./.test(h) ? 'stg' : null;
  return { hosts: [h, 'https://toon.at'], cdns: env ? [`https://${env}.cdn.toona.xyz/${env}/uploaded`, prodCdn] : [prodCdn] };
}

/** 서버 응답 {code, message:"<JSON>"} → 보드. 실패면 null */
export function boardFrom(res: unknown, host: string): WallpaperBoard | null {
  const r = res as { code?: unknown; message?: unknown } | null;
  if (!r || Number(r.code) !== 200) return null;
  let m: Record<string, unknown> | null = null;
  try {
    m = typeof r.message === 'string' ? JSON.parse(r.message) : (r.message as Record<string, unknown>);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  const items = (Array.isArray(m.wall_papers) ? (m.wall_papers as WallpaperItem[]) : []).filter((x) => x && typeof x === 'object');
  return {
    board_idx: Number(m.board_idx) || 0,
    disabled: Number(m.disabled) === 1,
    conf: { ...DEFAULT_WALLPAPER_CONF, ...((m.conf as Partial<WallpaperConf>) ?? {}) },
    items: sortByUpdate(items),
    assets: wallpaperAssets(host),
    settingsUrl: `${host.replace(/\/$/, '')}/streamer/widget_wallpaper`,
  };
}

/** 저장 응답 → 새 목록. 실패면 null */
export function savedItemsFrom(res: unknown): WallpaperItem[] | null {
  const r = res as { code?: unknown; message?: unknown } | null;
  if (!r || Number(r.code) !== 200) return null;
  try {
    const m = typeof r.message === 'string' ? JSON.parse(r.message) : r.message;
    return Array.isArray(m?.wall_papers) ? sortByUpdate(m.wall_papers) : [];
  } catch {
    return null;
  }
}

/** 웹소켓 480: 크리에이터 페이지에서 바꾼 디자인 설정 */
export function confFromPacket(m: Record<string, unknown>): WallpaperConf | null {
  try {
    const raw = m.wall_paper_board_information;
    const b = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return b?.conf && typeof b.conf === 'object' ? { ...DEFAULT_WALLPAPER_CONF, ...b.conf } : null;
  } catch {
    return null;
  }
}

/** 쌓이는 순서 = 마지막으로 고친 순서 */
export const sortByUpdate = (items: WallpaperItem[]) => [...items].sort((a, b) => Number(a.last_update_time) - Number(b.last_update_time));

/** 크기 최소값 (기존 앱): 너비 max(0.125, 136px), 높이 0.125 */
export const minWidthRatio = (stageWidth: number) => Math.max(0.125, stageWidth > 0 ? 136 / stageWidth : 0.125);
const MIN_HEIGHT_RATIO = 0.125;

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/** 이동: 화면 밖으로 나가지 않게 */
export function moveBox(b: Box, dx: number, dy: number): Box {
  return { ...b, x: clamp(b.x + dx, 0, 1 - b.w), y: clamp(b.y + dy, 0, 1 - b.h) };
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 8방향 크기 조절. 최소 크기와 화면 경계를 지킨다 */
export function resizeBox(b: Box, handle: Handle, dx: number, dy: number, minW: number, minH = MIN_HEIGHT_RATIO): Box {
  let { x, y, w, h } = b;
  if (handle.includes('e')) w = clamp(w + dx, minW, 1 - x);
  if (handle.includes('s')) h = clamp(h + dy, minH, 1 - y);
  if (handle.includes('w')) {
    const nx = clamp(x + dx, 0, x + w - minW);
    w = w + (x - nx);
    x = nx;
  }
  if (handle.includes('n')) {
    const ny = clamp(y + dy, 0, y + h - minH);
    h = h + (y - ny);
    y = ny;
  }
  return { x, y, w, h };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** 복사본 위치: 원본 위치 × 0.9^n (같은 자리에서 여러 번 복사하면 조금씩 겹쳐 보이게) */
export function copyPosition(p: WallpaperItem['position'], n: number) {
  const f = Math.pow(0.9, Math.max(1, n));
  return { x_coordinate: p.x_coordinate * f, y_coordinate: p.y_coordinate * f };
}

/** 저장 요청: 기존 항목은 바뀜·삭제 표시와 함께 전부, 새 항목은 add_wallpapers로 */
export function savePayload(board: Pick<WallpaperBoard, 'board_idx' | 'disabled'>, original: WallpaperItem[], current: WallpaperItem[], added: Set<number>): WallpaperSave {
  const byIdx = new Map(current.map((i) => [i.wall_paper_idx, i]));
  const wallpapers = original.map((o) => {
    const c = byIdx.get(o.wall_paper_idx);
    return c ? c : { ...o, is_deleted: true };
  });
  const add_wallpapers = current.filter((i) => added.has(i.wall_paper_idx));
  return { board_idx: board.board_idx, disabled: board.disabled ? 1 : 0, wallpapers, add_wallpapers };
}

// ------------------------------------------------------------------ 후원 → 벽지


/** 서버 원본 코드가 없는 후원(목업)의 알림 코드 */
const KIND_CODE: Partial<Record<DonationKind, number>> = {
  text: 100,
  voice: 200,
  video: 300,
  mini: 500,
  gift: 601,
  roulette: 700,
  draw: 701,
  wishlist: 800,
  vote: 900,
  drawing: 1100,
  luckybox: 1200,
  play: 1301,
  signature: 1400,
  quest: 2200,
};

/** 후원 리스트의 후원 → 벽지 창으로 보낼 정보. 벽지에 넣을 수 없으면 null */
export function entryFromDonation(d: Donation, now = Date.now()): WallpaperEntry | null {
  // 뽑기 목록(룰렛 v2) 행: 기존 앱과 같이 alert_type roulette_v2, 시각 대신 뽑기 idx
  const rv2 = /^rv2:(.+)$/.exec(d.id)?.[1];
  const code = d.server?.code ?? (rv2 ? 701 : KIND_CODE[d.kind]);
  if (code === undefined || !canWallpaper(code, d.cash)) return null;
  const timeRaw = rv2 ?? d.server?.time ?? String(d.createdAt);
  const { fields: _fields, ...wall } = d.server?.wall ?? {};
  return {
    key: `${d.id}@${now}`,
    info: donationInfo({ code, alertType: rv2 ? 'roulette_v2' : undefined, timeRaw, cash: d.cash, name: d.server?.rawName ?? d.nickname }),
    ...wall,
  };
}
