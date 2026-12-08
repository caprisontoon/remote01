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
 * - useT()는 글자를 합쳐 만드는 곳(Dock 상태 표시 등)처럼 화면 번역만으로 맞지 않는 곳에서 쓴다.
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

/** strong: 고정 글자(자리 표시 밖)에 한글이 3자 이상 — 이런 패턴만 사전에 없는 한글 값(닉네임·제목 등)을 받아들인다 */
type Pattern = { re: RegExp; order: number[]; out: string; strong: boolean };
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
    const fixedKo = key.replace(/\{\d+\}/g, '').match(/[가-힣]/g)?.length ?? 0;
    list.push({ re: new RegExp(`^${body}$`, 's'), order, out, strong: fixedKo >= 3 });
  }
  // 글자가 많이 고정된(구체적인) 패턴부터
  list.sort((a, b) => b.re.source.length - a.re.source.length);
  patternCache.set(lang, list);
  return list;
}

const HAS_KO = /[가-힣]/;

/** 문구 하나를 번역. 앞뒤 공백은 그대로 두고, 없으면 원문 */
export function translate(text: string, lang: Language, vars?: Record<string, string | number>): string {
  // 여러 줄이면 줄마다 (줄바꿈을 지키려고)
  if (text.includes('\n')) return text.split('\n').map((line) => translate(line, lang, vars)).join('\n');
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
        // 자리 값: 숫자 등 한글이 없으면 그대로, 사전에 있는 한글 문구면 번역.
        // 사전에 없는 한글(시청자 글 등)은 고정 글자가 충분한 패턴에서만 받는다 — "{0}분"이 "오늘 기분"을 바꾸지 않게
        const vals: string[] = [];
        let ok = true;
        for (let i = 0; i < p.order.length; i++) {
          const v = m[i + 1];
          if (!HAS_KO.test(v)) vals.push(v);
          else {
            const tv = translate(v, lang);
            if (tv !== v) vals.push(tv);
            else if (p.strong) vals.push(v);
            else {
              ok = false;
              break;
            }
          }
        }
        if (!ok) continue;
        out = lead + p.out.replace(/\{(\d+)\}/g, (_, n) => {
          const i = p.order.indexOf(Number(n));
          return i >= 0 ? vals[i] : '';
        }) + trail;
        break;
      }
    }
  }
  if (vars) out = out.replace(/\{(\w+)\}/g, (s, k) => (k in vars ? String(vars[k]) : s));
  return out;
}

export function useT() {
  const lang = useStore(settingsStore, (s) => s.language);
  return (text: string, vars?: Record<string, string | number>) => translate(text, lang, vars);
}
