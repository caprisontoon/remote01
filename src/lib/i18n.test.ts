// 번역 규칙(lib/i18n.ts의 translate) 테스트
import { describe, expect, it } from 'vitest';
import { translate } from './i18n';
import en from '../locales/en';
import ja from '../locales/ja';
import zhTW from '../locales/zh-TW';
import zhCN from '../locales/zh-CN';

describe('다국어 번역', () => {
  it('한국어는 그대로, 사전에 있는 문구는 번역', () => {
    expect(translate('후원 리스트', 'ko')).toBe('후원 리스트');
    expect(translate('후원 리스트', 'en')).toBe(en['후원 리스트']);
    expect(translate('후원 리스트', 'ja')).toBe(ja['후원 리스트']);
  });
  it('앞뒤 공백은 그대로 둔다 (JSX 글자 조각)', () => {
    expect(translate('  후원 리스트 ', 'en')).toBe(`  ${en['후원 리스트']} `);
  });
  it('값이 들어간 문구는 {0} 자리 표시로 맞춘다', () => {
    const key = Object.keys(en).find((k) => k === '{0}분')!;
    expect(key).toBeTruthy();
    expect(translate('15분', 'en')).toBe(en['{0}분'].replace('{0}', '15'));
  });
  it('사전에 없는 문구(후원 메시지 등)는 원문', () => {
    expect(translate('오늘 방송 재밌어요', 'en')).toBe('오늘 방송 재밌어요');
  });
  it('네 언어 사전의 문구가 같고 자리 표시가 빠지지 않는다', () => {
    const keys = Object.keys(en).sort();
    for (const d of [ja, zhTW, zhCN]) expect(Object.keys(d).sort()).toEqual(keys);
    for (const d of [en, ja, zhTW, zhCN]) {
      for (const [k, v] of Object.entries(d)) for (const ph of k.match(/\{\d+\}/g) ?? []) expect(v, k).toContain(ph);
    }
  });
});

describe('자리 표시 패턴이 일반 문장을 잘못 바꾸지 않는다', () => {
  it('짧은 패턴({0}분·{0}일·{0}개)은 한글 값을 받지 않는다', () => {
    for (const s of ['오늘 기분', '생일', '무지개', '응원하는 분']) expect(translate(s, 'en')).toBe(s);
    expect(translate('15분', 'en')).toBe(en['{0}분'].replace('{0}', '15'));
  });
  it('줄바꿈을 지킨다', () => {
    expect(translate('후원 리스트\n후원 리스트', 'en')).toBe(`${en['후원 리스트']}\n${en['후원 리스트']}`);
  });
});

describe('앱이 붙이는 결과 글자', () => {
  it('퀘스트·플레이 결과(– 성공·오답)는 제목이 한글이어도 번역', () => {
    expect(translate('5연킬 달성하기 – 성공', 'en')).toBe('5연킬 달성하기 – Success');
    // 기본 제목 '객관식'은 사전에 있어 함께 번역된다
    expect(translate('객관식 – 오답', 'en')).toBe(`${en['객관식']} – Wrong`);
  });
});
