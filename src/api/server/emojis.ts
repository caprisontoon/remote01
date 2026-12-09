// 서버 모드: 치지직 이모지 (emojiId → 이미지 주소).
// 후원 메시지·채팅의 {:emojiId:}를 그림으로 바꾸는 데 쓴다. 받지 못하면 글자 그대로 보여 준다.
// 쓰는 곳: serverBackend.ts (features 목록 — 로그인·다시 받기 때 받는다)
import { chzzkEmojisFrom } from '../serverWidgets';
import type { ServerContext, ServerFeature } from './context';

export class Emojis implements ServerFeature {
  constructor(private ctx: ServerContext) {}

  async onReload() {
    const { ctx } = this;
    const session = ctx.session;
    try {
      const emojis = chzzkEmojisFrom(await ctx.call({ method: 'GET', path: '/dapi/streamer/chzzk_get_emoji_packs/{hash}' }));
      if (session === ctx.session) ctx.set({ emojis });
    } catch {
      /* 이모지 없이 글자로 보여 준다 */
    }
  }
}
