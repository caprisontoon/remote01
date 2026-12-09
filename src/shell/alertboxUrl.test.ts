// 통합 알림창 주소 입력 확인(LiveSettings.tsx의 alertboxUrlError) 테스트
import { describe, expect, it } from 'vitest';
import { alertboxUrlError } from './LiveSettings';

describe('통합 알림창 주소 확인', () => {
  const host = 'https://dev.toon.at';
  it('연결한 서버의 위젯 주소면 통과, 비우면 지우기', () => {
    expect(alertboxUrlError('https://dev.toon.at/widget/alertbox/abc123', host)).toBeNull();
    expect(alertboxUrlError('  ', host)).toBeNull();
  });
  it('형식·서버·리모컨 주소는 막는다', () => {
    expect(alertboxUrlError('abc', host)).toMatch('주소 형식');
    expect(alertboxUrlError('https://toon.at/widget/alertbox/abc', host)).toMatch('dev.toon.at');
    expect(alertboxUrlError('https://dev.toon.at/widget/controller/abc', host)).toMatch('웹 리모컨');
    expect(alertboxUrlError('https://dev.toon.at/streamer/dashboard', host)).toMatch('위젯 주소');
  });
});
