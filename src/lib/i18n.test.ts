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
