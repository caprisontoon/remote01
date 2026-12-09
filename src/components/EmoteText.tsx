// 후원 메시지 속 이모티콘 표기(트위치 #emote:숫자, 치지직 {:emojiId:})를 그림으로 바꿔 보여 준다.
// 치지직 이모지 주소는 dataStore.emojis에 있다. 후원 리스트의 내용 칸이 쓴다.
import { Fragment } from 'react';
import { useData } from '../lib/hooks';

/** 메시지 속 이모티콘 표기: 트위치 #emote:<숫자>, 치지직 {:emojiId:} (기존 리모컨과 같은 규칙) */
const TOKEN = /(#emote:[0-9]+|\{:[a-zA-Z0-9]+_?[a-zA-Z0-9]+:\})/g;

/** 글자를 글 조각과 그림 조각으로 나눈다. 치지직 이모지는 주소를 아는 것(emojis)만 그림으로, 모르면 글 그대로 */
export function splitEmotes(text: string, emojis: Record<string, string>): ({ type: 'text'; text: string } | { type: 'img'; src: string; alt: string })[] {
  return text
    .split(TOKEN)
    .filter((s) => s !== '')
    .map((s) => {
      const tw = /^#emote:([0-9]+)$/.exec(s);
      if (tw) return { type: 'img' as const, src: `https://static-cdn.jtvnw.net/emoticons/v1/${tw[1]}/1.0`, alt: s };
      const cz = /^\{:([a-zA-Z0-9_]+):\}$/.exec(s);
      if (cz && emojis[cz[1]]) return { type: 'img' as const, src: emojis[cz[1]], alt: s };
      return { type: 'text' as const, text: s };
    });
}

/** 후원 메시지를 이모티콘 그림과 함께 보여 준다 */
export function EmoteText({ text }: { text: string }) {
  const emojis = useData((d) => d.emojis);
  // TOKEN은 g 플래그 정규식이라 test()가 찾은 위치(lastIndex)를 기억한다 → 다음 검사가 중간부터 시작하지 않게 0으로 되돌린다
  if (!TOKEN.test(text)) return <>{text}</>;
  TOKEN.lastIndex = 0;
  return (
    <>
      {splitEmotes(text, emojis).map((p, i) =>
        p.type === 'text' ? <Fragment key={i}>{p.text}</Fragment> : <img key={i} src={p.src} alt={p.alt} className="inline-block h-5 w-auto align-middle mx-0.5" />,
      )}
    </>
  );
}
