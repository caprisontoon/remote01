// 주소 안전 규칙(urlRules.ts) 시험: 서버 주소·웹소켓 주소·범용 요청 경로가 허용 범위를 벗어나지 않는지.
import { describe, expect, it } from 'vitest';
import { isAllowedCallUrl, isAllowedSocketBase, normalizeHost } from './urlRules';

describe('normalizeHost', () => {
  it('keeps https hosts', () => {
    expect(normalizeHost('dev.toon.at')).toBe('https://dev.toon.at');
    expect(normalizeHost('https://dev.toon.at/path?q')).toBe('https://dev.toon.at');
  });
  it('rejects plain http except this PC', () => {
    expect(normalizeHost('http://dev.toon.at')).toBeNull();
    expect(normalizeHost('http://127.0.0.1:4555')).toBe('http://127.0.0.1:4555');
    expect(normalizeHost('http://localhost:4555')).toBe('http://localhost:4555');
    expect(normalizeHost('ftp://dev.toon.at')).toBeNull();
  });
});

describe('isAllowedSocketBase', () => {
  it('allows wss and local ws only', () => {
    expect(isAllowedSocketBase('wss://dev.toon.at:8444')).toBe(true);
    expect(isAllowedSocketBase('ws://127.0.0.1:4556')).toBe(true);
    expect(isAllowedSocketBase('ws://dev.toon.at')).toBe(false);
  });
});

describe('isAllowedCallUrl', () => {
  const base = 'https://dev.toon.at';
  it('allows listed prefixes', () => {
    expect(isAllowedCallUrl(`${base}/service/alert/list`, base)).toBe(true);
  });
  it('checks the normalised path', () => {
    expect(isAllowedCallUrl(`${base}/service/../admin`, base)).toBe(false);
    expect(isAllowedCallUrl(`${base}/service/%2e%2e/admin`, base)).toBe(false);
    expect(isAllowedCallUrl(`${base}/service/..%2fadmin`, base)).toBe(true);
    expect(isAllowedCallUrl(`${base}/admin`, base)).toBe(false);
  });
  it('rejects another origin', () => {
    expect(isAllowedCallUrl('https://dev.toon.at.evil.com/service/x', base)).toBe(false);
    expect(isAllowedCallUrl(`${base}@evil.com/service/x`, base)).toBe(false);
  });
});
