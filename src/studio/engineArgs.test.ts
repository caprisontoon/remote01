import { describe, expect, it } from 'vitest';
import { candidates, explainFfmpegError, maskKey, parseProgress, rtmpUrl, streamArgs } from './engineArgs';

describe('송출 엔진 명령', () => {
  it('인코더 선택 → 시도 순서', () => {
    expect(candidates('auto')[0]).toBe('h264_qsv');
    expect(candidates('qsv')).toEqual(['h264_qsv']);
    expect(candidates('x264')).toContain('h264_mf');
  });
  it('보낼 주소: 서버 + 키, 백업 서버 쿼리는 키 뒤', () => {
    expect(rtmpUrl('rtmp://a.rtmp.youtube.com/live2', ' abcd-1234 ')).toBe('rtmp://a.rtmp.youtube.com/live2/abcd-1234');
    expect(rtmpUrl('rtmp://b.rtmp.youtube.com/live2?backup=1', 'k')).toBe('rtmp://b.rtmp.youtube.com/live2/k?backup=1');
    expect(rtmpUrl('rtmps://a.rtmps.youtube.com:443/live2/', 'k')).toBe('rtmps://a.rtmps.youtube.com:443/live2/k');
  });
  it('송출 명령: 입력 2개(화면·소리), 2초 키프레임, flv', () => {
    const a = streamArgs({ encoder: 'h264_qsv', width: 1280, height: 720, fps: 30, bitrate: 4000, url: 'rtmp://x/live2/KEY' });
    expect(a).toEqual(expect.arrayContaining(['-s', '1280x720', 'pipe:0', 'pipe:3', 'h264_qsv', '-g', '60', '4000k', 'aac', 'flv']));
    expect(a.at(-1)).toBe('rtmp://x/live2/KEY');
    expect(a.indexOf('-r')).toBeGreaterThan(0);
    expect(a[a.indexOf('-r') + 1]).toBe('30');
  });
  it('진행 상황 읽기 (묶음 단위, 남은 줄은 다음 번에)', () => {
    const chunk = 'frame=30\nfps=29.97\nbitrate=4012.3kbits/s\ndrop_frames=2\nspeed=1.0x\nprogress=continue\nframe=60\nfps=30';
    const r = parseProgress(chunk);
    expect(r.stats).toEqual([{ frame: 30, fps: 30, kbps: 4012, dropped: 2, speed: 1 }]);
    const r2 = parseProgress(`${r.rest}\nbitrate=N/A\nprogress=continue\n`);
    expect(r2.stats[0]).toMatchObject({ frame: 60, fps: 30, kbps: 0 });
  });
  it('스트림 키 가리기 · 오류 안내', () => {
    expect(maskKey('rtmp://a/live2/abcd-efgh-ijkl failed', 'abcd-efgh-ijkl')).toBe('rtmp://a/live2/ab…(가림) failed');
    expect(explainFfmpegError('Connection refused')).toContain('연결하지 못했습니다');
    expect(explainFfmpegError('Unknown encoder h264_qsv')).toContain('인코더');
  });
});
