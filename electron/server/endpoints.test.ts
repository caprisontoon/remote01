// endpoints.ts(서버 주소 규칙)와 activityLog.ts(기록의 비밀값 가림) 시험.
// 실서버 주소 규칙을 바꿀 때 운영·개발 주소가 그대로인지 여기서 먼저 확인한다.
import { describe, expect, it } from 'vitest';
import { maskFields } from './activityLog';
import { SERVER_HOSTS, defaultApiHost, guessedSocketBases, knownSocketBases, toonaAdHost } from './endpoints';

describe('server address rules', () => {
  it('derives api / ad hosts from the server', () => {
    expect(defaultApiHost(SERVER_HOSTS.production)).toBe('https://api.toon.at');
    expect(defaultApiHost(SERVER_HOSTS.development)).toBe('https://devapi.toon.at');
    expect(defaultApiHost('https://stg.toon.at')).toBe('https://stgapi.toon.at');
    expect(defaultApiHost('http://127.0.0.1:4555')).toBe('http://127.0.0.1:4555');
    expect(toonaAdHost(SERVER_HOSTS.production)).toBe('https://ad.toon.at');
    expect(toonaAdHost(SERVER_HOSTS.development)).toBe('https://devad.toon.at');
  });
  it('lists known and guessed socket bases', () => {
    expect(knownSocketBases('toon.at')).toEqual(['wss://ws.toon.at']);
    expect(knownSocketBases('dev.toon.at')).toEqual(['wss://dev.toon.at:8444']);
    expect(knownSocketBases('127.0.0.1:4555')).toEqual([]);
    expect(guessedSocketBases('dev.toon.at')).toEqual(['wss://dev-ws.toon.at', 'wss://ws-dev.toon.at', 'wss://devws.toon.at', 'wss://ws.dev.toon.at', 'wss://dev.toon.at']);
  });
});

describe('maskFields', () => {
  it('hides passwords completely, even with escaped quotes', () => {
    expect(maskFields('{"username":"a","password":"p\\"w\\"d"}')).toBe('{"username":"a","password":"(가림)"}');
  });
  it('keeps 3 characters of tokens and hashes', () => {
    expect(maskFields('{"accessToken":"abcdef123"}')).toBe('{"accessToken":"abc…(가림)"}');
    expect(maskFields('GET https://dev.toon.at/dapi/streamer/social/accounts?itoken=abcdef123 → 200')).toBe('GET https://dev.toon.at/dapi/streamer/social/accounts?itoken=abc…(가림) → 200');
  });
});
