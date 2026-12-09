// 벽지 계산(lib/wallpaper.ts) 테스트
import { describe, expect, it } from 'vitest';
import type { Donation } from '../types';
import {
  DEFAULT_WALLPAPER_CONF,
  boardFrom,
  canWallpaper,
  confFromPacket,
  copyPosition,
  entryFromDonation,
  entryImage,
  imageUrls,
  itemFromEntry,
  moveBox,
  resizeBox,
  savePayload,
  savedItemsFrom,
  wallpaperAssets,
  type WallpaperItem,
} from './wallpaper';

const donation = (o: Partial<Donation> = {}): Donation => ({ id: 'srv-1', kind: 'text', donorId: 'a', nickname: '후원자', account: '', cash: 1000, createdAt: 0, server: { time: '6390001', replay: 1, code: 100, acc: 'a' }, ...o }) as Donation;

describe('벽지에 넣을 수 있는 후원 (기존 앱 Wallpaperable)', () => {
  it('알림 종류와 캐시', () => {
    expect(canWallpaper(100, 1000)).toBe(true);
    expect(canWallpaper(100, 0)).toBe(false);
    expect(canWallpaper(1010, 1000)).toBe(false); // 트위치 구독 등은 안 됨
  });
  it('후원 → 보낼 정보 (donation_information)', () => {
    const e = entryFromDonation(donation(), 5)!;
    expect(e.info).toEqual({ donation_log_time: '6390001', quest_log_time: 0, roulette_v2_log_idx: 0, alert_type: 'text', alert_type_raw: 100, donation_amount: 1000, name: '후원자' });
    expect(entryFromDonation(donation({ cash: 0 }))).toBeNull();
  });
  it('뽑기 목록 행은 roulette_v2 + 뽑기 idx', () => {
    const e = entryFromDonation(donation({ id: 'rv2:77', kind: 'draw', server: undefined }))!;
    expect(e.info).toMatchObject({ alert_type: 'roulette_v2', alert_type_raw: 701, donation_log_time: '77', roulette_v2_log_idx: '77' });
  });
});

describe('새 카드 이미지', () => {
  const info = { donation_log_time: 1, quest_log_time: 0, roulette_v2_log_idx: 0, alert_type: 'text', alert_type_raw: 100, donation_amount: 1000, name: 'n' };
  it('후원 이미지 우선이면 추가 알림 이미지, 없으면 기본 설정 이미지', () => {
    expect(entryImage({ info, extraImage: 'IMG' }, { ...DEFAULT_WALLPAPER_CONF, custom_image_path: 'C' })).toEqual({ path: 'IMG', extra_path: 1 });
    expect(entryImage({ info }, { ...DEFAULT_WALLPAPER_CONF, custom_image_path: 'C' })).toEqual({ path: 'C', extra_path: 2 });
  });
  it('항상 설정 이미지(first_type 0)면 이미지와 폴더를 함께 벽지 폴더로 (기존 앱의 폴더 어긋남 방지)', () => {
    expect(entryImage({ info: { ...info, alert_type_raw: 300 }, extraImage: 'IMG' }, { ...DEFAULT_WALLPAPER_CONF, donation_image_first_type: 0, custom_image_path: 'C' })).toEqual({ path: 'C', extra_path: 2 });
  });
  it('시그니처: extra_image가 없으면 시그니처 이미지를 시그니처 폴더로', () => {
    expect(entryImage({ info: { ...info, alert_type_raw: 1400 }, signatureImage: 'SIG' }, DEFAULT_WALLPAPER_CONF)).toEqual({ path: 'SIG', extra_path: 3 });
    expect(entryImage({ info: { ...info, alert_type_raw: 1600 }, crewSignature: true, signatureImage: 'CS' }, DEFAULT_WALLPAPER_CONF)).toEqual({ path: 'CS', extra_path: 3 });
    // 일반 후원은 시그니처 이미지를 쓰지 않는다
    expect(entryImage({ info, signatureImage: 'SIG' }, { ...DEFAULT_WALLPAPER_CONF, custom_image_path: 'C' })).toEqual({ path: 'C', extra_path: 2 });
  });
  it('시그니처는 시그니처 폴더, 썸네일 없으면 기본 이미지', () => {
    expect(entryImage({ info: { ...info, alert_type_raw: 1400 }, extraImage: 'S' }, DEFAULT_WALLPAPER_CONF)).toEqual({ path: 'S', extra_path: 3 });
    expect(entryImage({ info: { ...info, alert_type_raw: 1400 }, signatureNoThumb: true }, DEFAULT_WALLPAPER_CONF)).toEqual({ path: '', extra_path: 2 });
  });
  it('새 카드는 가운데 근처 0.2 × 0.22', () => {
    const it0 = itemFromEntry({ key: 'k', info }, DEFAULT_WALLPAPER_CONF, 1000);
    expect(it0).toMatchObject({ wall_paper_idx: 1000, position: { x_coordinate: 0.375, y_coordinate: 0.375 }, size: { width: 0.2, height: 0.22 } });
  });
  it('이미지 주소', () => {
    const a = wallpaperAssets('https://toon.at');
    expect(imageUrls({ path: '', extra_path: 2 }, DEFAULT_WALLPAPER_CONF, a)).toEqual(['https://toon.at/assets/images/toonation/wallpaper/default_1.gif']);
    expect(imageUrls({ path: 'h', extra_path: 1 }, DEFAULT_WALLPAPER_CONF, a)[0]).toBe('https://cache.cdn.toona.xyz/prod/uploaded/__special_extra_alert_img__/h.img');
    expect(wallpaperAssets('https://dev.toon.at').hosts).toEqual(['https://dev.toon.at', 'https://toon.at']);
    // 개발 서버 시그니처: 웹 벽지창과 같은 주소 (dev.cdn.toona.xyz/dev/uploaded/__signature__/{hash}_thumb.img)
    expect(imageUrls({ path: 'O91', extra_path: 3 }, DEFAULT_WALLPAPER_CONF, wallpaperAssets('https://dev.toon.at'))[0]).toBe('https://dev.cdn.toona.xyz/dev/uploaded/__signature__/O91_thumb.img');
  });
});

describe('서버 응답', () => {
  it('보드 {code, message:"<JSON>"}', () => {
    const b = boardFrom({ code: 200, message: JSON.stringify({ board_idx: 3, disabled: 1, wall_papers: [{ wall_paper_idx: 2, last_update_time: 9 }, { wall_paper_idx: 1, last_update_time: 5 }], conf: { layout: 2 } }) }, 'https://dev.toon.at')!;
    expect(b).toMatchObject({ board_idx: 3, disabled: true, settingsUrl: 'https://dev.toon.at/streamer/widget_wallpaper' });
    expect(b.conf.layout).toBe(2);
    expect(b.conf.basic_image).toBe(1);
    expect(b.items.map((i) => i.wall_paper_idx)).toEqual([1, 2]); // 고친 순서로 쌓임
    expect(boardFrom({ code: 500, message: 'x' }, 'https://toon.at')).toBeNull();
  });
  it('저장 응답과 웹소켓 480', () => {
    expect(savedItemsFrom({ code: 200, message: JSON.stringify({ wall_papers: [] }) })).toEqual([]);
    expect(savedItemsFrom({ code: 400 })).toBeNull();
    expect(confFromPacket({ code: 480, wall_paper_board_information: JSON.stringify({ conf: { layout: 1 } }) })?.layout).toBe(1);
  });
});

describe('배치 편집', () => {
  it('이동은 화면 안에서만', () => {
    expect(moveBox({ x: 0.7, y: 0.1, w: 0.2, h: 0.2 }, 0.5, -0.5)).toEqual({ x: 0.8, y: 0, w: 0.2, h: 0.2 });
  });
  it('크기 조절은 최소 크기와 경계를 지킨다', () => {
    const b = { x: 0.4, y: 0.4, w: 0.2, h: 0.2 };
    expect(resizeBox(b, 'se', 1, 1, 0.125)).toMatchObject({ w: 0.6, h: 0.6 });
    const nw = resizeBox(b, 'nw', 0.5, 0.5, 0.125);
    expect(nw.w).toBeCloseTo(0.125);
    expect(nw.h).toBeCloseTo(0.125);
    const w = resizeBox(b, 'w', -1, 0, 0.125);
    expect(w.x).toBe(0);
    expect(w.w).toBeCloseTo(0.6);
  });
  it('복사본 위치 = 원본 × 0.9^n', () => {
    expect(copyPosition({ x_coordinate: 0.5, y_coordinate: 0.5 }, 2)).toEqual({ x_coordinate: 0.5 * 0.81, y_coordinate: 0.5 * 0.81 });
  });
  it('저장 요청: 지운 것은 is_deleted, 새 것은 add_wallpapers', () => {
    const mk = (i: number): WallpaperItem => ({ wall_paper_idx: i, donation_information: {} as WallpaperItem['donation_information'], last_update_time: i, path: '', extra_path: 2, position: { x_coordinate: 0, y_coordinate: 0 }, size: { width: 0.2, height: 0.2 } });
    const p = savePayload({ board_idx: 3, disabled: false }, [mk(1), mk(2)], [{ ...mk(2), is_changed: true }, mk(99)], new Set([99]));
    expect(p.board_idx).toBe(3);
    expect(p.disabled).toBe(0);
    expect(p.wallpapers).toEqual([{ ...mk(1), is_deleted: true }, { ...mk(2), is_changed: true }]);
    expect(p.add_wallpapers.map((i) => i.wall_paper_idx)).toEqual([99]);
  });
});
