import { settingsStore } from '../state/app';
import { useStore } from '../state/store';
import type { Language } from '../types';
import en from '../locales/en';
import ja from '../locales/ja';
import zhTW from '../locales/zh-TW';
import zhCN from '../locales/zh-CN';

/**
 * 다국어 (한국어 · English · 日本語 · 繁體中文 · 简体中文).
 * 한국어 문구를 그대로 키로 쓴다. 번역이 없는 문구는 한국어 그대로 보인다.
 * - 화면 글자는 대부분 i18nDom.ts가 그려진 글자를 바로 바꾼다 (코드 곳곳의 한국어를 일일이 감싸지 않아도 되게).
 * - useT()는 글자를 직접 만들어 쓰는 곳(입력칸 placeholder 계산 등)에서 쓴다.
 * - 값이 들어가는 문구는 {0}, {1}… 자리 표시로 등록되어 있어 "{0}분" ↔ "3분"처럼 맞춰 바꾼다.
 */
export const LANGUAGES: { value: Language; label: string; html: string }[] = [
  { value: 'ko', label: '한국어', html: 'ko' },
  { value: 'en', label: 'English', html: 'en' },
  { value: 'ja', label: '日本語', html: 'ja' },
  { value: 'zh-TW', label: '繁體中文', html: 'zh-Hant' },
  { value: 'zh-CN', label: '简体中文', html: 'zh-Hans' },
];

const DICTS: Record<Exclude<Language, 'ko'>, Record<string, string>> = { en, ja, 'zh-TW': zhTW, 'zh-CN': zhCN };

type Pattern = { re: RegExp; order: number[]; out: string };
const patternCache = new Map<Language, Pattern[]>();

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "{0}님의 {1}원" 같은 키를 정규식으로 */
function patternsOf(lang: Exclude<Language, 'ko'>): Pattern[] {
  const hit = patternCache.get(lang);
  if (hit) return hit;
  const list: Pattern[] = [];
  for (const [key, out] of Object.entries(DICTS[lang])) {
    if (!/\{\d+\}/.test(key)) continue;
    const order: number[] = [];
    const body = key
      .split(/(\{\d+\})/)
      .map((part) => {
        const m = /^\{(\d+)\}$/.exec(part);
        if (!m) return escapeRe(part);
        order.push(Number(m[1]));
        return '(.+?)';
      })
      .join('');
    list.push({ re: new RegExp(`^${body}$`, 's'), order, out });
  }
  // 글자가 많이 고정된(구체적인) 패턴부터
  list.sort((a, b) => b.re.source.length - a.re.source.length);
  patternCache.set(lang, list);
  return list;
}

const HAS_KO = /[가-힣]/;

/** 문구 하나를 번역. 앞뒤 공백은 그대로 두고, 없으면 원문 */
export function translate(text: string, lang: Language, vars?: Record<string, string | number>): string {
  let out = text;
  if (lang !== 'ko' && HAS_KO.test(text)) {
    const lead = /^\s*/.exec(text)![0];
    const trail = /\s*$/.exec(text)![0];
    const core = text.trim().replace(/\s+/g, ' ');
    const dict = DICTS[lang];
    const exact = dict[core];
    if (exact !== undefined) out = lead + exact + trail;
    else {
      for (const p of patternsOf(lang)) {
        const m = p.re.exec(core);
        if (!m) continue;
        const vals = p.order.map((_, i) => m[i + 1]);
        out = lead + p.out.replace(/\{(\d+)\}/g, (_, n) => {
          const i = p.order.indexOf(Number(n));
          return i >= 0 ? translate(vals[i], lang) : '';
        }) + trail;
        break;
      }
    }
  }
  if (vars) out = out.replace(/\{(\w+)\}/g, (s, k) => (k in vars ? String(vars[k]) : s));
  return out;
}

/** React 밖(토스트 메시지 등)에서 지금 언어로 번역 */
export const tr = (text: string, vars?: Record<string, string | number>) => translate(text, settingsStore.get().language, vars);

export function useT() {
  const lang = useStore(settingsStore, (s) => s.language);
  return (text: string, vars?: Record<string, string | number>) => translate(text, lang, vars);
}
